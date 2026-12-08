import { getModelClient } from "../lib/model-client.js";
import type { ModelMessage } from "../lib/model-client.js";
import { assertProjectPath } from "../lib/paths.js";
import type { AgentDefinition } from "./agent-definition.js";
import type { AgentTask } from "./task.js";
import type { SandboxProvider, SandboxHandle } from "../sandbox/provider.js";

// ColabAI — exécuteur générique : remplace les implémentations codées en
// dur (agents/architect.ts, developer.ts, etc.) par UNE seule fonction qui
// fait tourner n'importe quel AgentDefinition. Ajouter un nouvel agent
// devient une entrée dans agent-registry.ts, plus un fichier de comportement
// séparé — exactement l'objectif de l'étape 4.
//
// Ce que fait un agent concrètement, pour l'instant (volontairement simple,
// conforme à "le premier test doit être minuscule") :
//   1. construit les messages (system prompt de l'agent + objectif + contexte)
//   2. appelle le modèle via ModelClient.generate()
//   3. attend une réponse structurée : soit du texte à écrire dans un
//      fichier, soit une liste d'actions fichier — format minimal défini
//      ci-dessous, volontairement pas encore le function-calling complet
//      du cahier des charges (viendra avec le routage/tools avancés)
//   4. applique les actions via SandboxProvider
//   5. retourne le résultat

export interface GenericAgentRunParams {
  definition: AgentDefinition;
  task: AgentTask;
  sandbox: SandboxProvider;
  sandboxHandle: SandboxHandle;
  reportProgress: (percent: number) => Promise<void>;
}

export interface GenericAgentResult {
  success: boolean;
  output: Record<string, unknown>;
  error?: string;
  filesWritten: string[];
}

/**
 * Format de réponse minimal attendu du modèle pour un agent qui écrit du
 * code. Volontairement simple pour le premier test de bout en bout (une
 * page HTML) — le format s'enrichira (edit_file, delete_file, commandes
 * terminal...) une fois ce chemin de base validé.
 */
interface AgentFileAction {
  path: string;
  content: string;
}
interface AgentModelOutput {
  summary: string;
  files: AgentFileAction[];
}

function buildMessages(definition: AgentDefinition, task: AgentTask): ModelMessage[] {
  const contextLines: string[] = [];
  if (task.context.requirements.length > 0) {
    contextLines.push(`Exigences connues :\n- ${task.context.requirements.join("\n- ")}`);
  }
  if (task.context.decisions.length > 0) {
    contextLines.push(`Décisions déjà prises :\n- ${task.context.decisions.join("\n- ")}`);
  }
  if (task.context.priorErrors.length > 0) {
    contextLines.push(`Erreurs précédentes à corriger :\n- ${task.context.priorErrors.join("\n- ")}`);
  }
  if (task.context.constraints.length > 0) {
    contextLines.push(`Contraintes :\n- ${task.context.constraints.join("\n- ")}`);
  }

  // Instruction adaptée à la permission de l'agent : un agent SANS droit
  // d'écriture (Architect, Research...) doit livrer tout son travail dans
  // "summary" et laisser files vide — sinon la garde plus bas échouerait la
  // tâche pour une simple tentation du modèle de produire des fichiers.
  const canWrite = definition.permissions.filesystem === "read_write";
  const responseFormatInstruction = canWrite
    ? `Réponds UNIQUEMENT avec un JSON de cette forme, sans texte avant/après ni balises markdown :
{"summary": "résumé court de ce que tu as fait", "files": [{"path": "chemin/relatif.ext", "content": "contenu complet du fichier"}]}
Les chemins doivent être relatifs à la racine du projet (jamais absolus, jamais de "..").`
    : `Réponds UNIQUEMENT avec un JSON de cette forme, sans texte avant/après ni balises markdown :
{"summary": "ton livrable COMPLET ici (plan, analyse, diagnostic...)", "files": []}
Tu n'as PAS la permission d'écrire des fichiers : "files" doit être un tableau vide, mets tout dans "summary".`;

  return [
    { role: "system", content: definition.systemPrompt },
    { role: "system", content: responseFormatInstruction },
    {
      role: "user",
      content: [`Objectif : ${task.objective}`, ...contextLines].join("\n\n"),
    },
  ];
}

export async function runGenericAgent(params: GenericAgentRunParams): Promise<GenericAgentResult> {
  const { definition, task, sandbox, sandboxHandle, reportProgress } = params;

  await reportProgress(10);

  const modelClient = getModelClient(definition.agentId, definition.providerId, definition.modelId);
  const messages = buildMessages(definition, task);

  let modelOutput: AgentModelOutput;
  try {
    const response = await modelClient.generate(messages);
    modelOutput = parseAgentModelOutput(response.content);
  } catch (err) {
    return {
      success: false,
      output: {},
      filesWritten: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }

  await reportProgress(50);

  const filesWritten: string[] = [];
  if (definition.permissions.filesystem === "read_write") {
    for (const file of modelOutput.files) {
      // Les chemins viennent du modèle : jamais écrits tels quels. Un chemin
      // absolu ou traversant ("../../...") fait échouer la tâche ici, avant
      // d'atteindre la sandbox ou la base.
      const safePath = assertProjectPath(file.path);
      await sandbox.writeFile(sandboxHandle, safePath, file.content);
      filesWritten.push(safePath);
    }
  } else if (modelOutput.files.length > 0) {
    // L'agent a essayé d'écrire des fichiers sans en avoir la permission —
    // signal fort d'un problème de config (mauvais agent pour cette tâche),
    // pas quelque chose à ignorer silencieusement.
    return {
      success: false,
      output: { summary: modelOutput.summary },
      filesWritten: [],
      error: `agent "${definition.agentId}" a tenté d'écrire ${modelOutput.files.length} fichier(s) sans permission filesystem read_write`,
    };
  }

  await reportProgress(100);

  return {
    success: true,
    output: { summary: modelOutput.summary, files: modelOutput.files.map((f) => f.path) },
    filesWritten,
  };
}

function parseAgentModelOutput(raw: string): AgentModelOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`réponse du modèle non-JSON : ${raw.slice(0, 300)}`);
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("summary" in parsed) ||
    !("files" in parsed) ||
    !Array.isArray((parsed as Record<string, unknown>).files)
  ) {
    throw new Error(`réponse du modèle ne correspond pas au format attendu {summary, files[]}: ${raw.slice(0, 300)}`);
  }

  const candidate = parsed as { summary: unknown; files: unknown[] };
  const files: AgentFileAction[] = candidate.files.map((f, i) => {
    if (typeof f !== "object" || f === null || !("path" in f) || !("content" in f)) {
      throw new Error(`fichier #${i} dans la réponse du modèle ne correspond pas au format {path, content}`);
    }
    const fileObj = f as Record<string, unknown>;
    if (typeof fileObj.path !== "string" || typeof fileObj.content !== "string") {
      throw new Error(`fichier #${i} : path/content doivent être des chaînes`);
    }
    return { path: fileObj.path, content: fileObj.content };
  });

  return { summary: String(candidate.summary ?? ""), files };
}
