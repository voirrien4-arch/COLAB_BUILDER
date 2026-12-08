import type { AgentDefinition } from "./agent-definition.js";
import { hasProvider, listActiveProviders } from "./providers/registry.js";

// ColabAI — Agent Registry. Point unique de déclaration des agents :

const registry = new Map<string, AgentDefinition>();

function register(definition: AgentDefinition): void {
  registry.set(definition.agentId, definition);
}

register({
  agentId: "ARCHITECT_AGENT",
  name: "Architect",
  version: "1.0.0",
  role: "Solution Architect — transforme une demande en plan technique",
  systemPrompt:
    "Tu es l'architecte de ColabAI. Analyse la demande utilisateur et produis un plan technique structuré (pages, composants, dépendances, base de données, stratégie de déploiement) sans écrire de code toi-même.",
  providerId: "gemini",
  modelId: "auto",
  fallbackModels: [],
  capabilities: ["planning", "architecture"],
  tools: ["read_file", "search_files"],
  permissions: { filesystem: "read", terminal: "none", internet: false, database: false },
  priority: 1,
  speedProfile: "quality",
  costProfile: "medium",
  contextLimit: 32_000,
  status: "active",
});

register({
  agentId: "DEVELOPER_AGENT",
  name: "Developer",
  version: "1.0.0",
  role: "Software Engineer — écrit et modifie le code du projet",
  systemPrompt:
    "Tu es l'ingénieur logiciel de ColabAI. À partir du plan de l'Architect, crée et modifie les fichiers du projet dans la sandbox isolée. Respecte les contraintes du projet et n'introduis jamais de secrets en dur.",
  providerId: "gemini",
  modelId: "auto",
  fallbackModels: [],
  capabilities: ["coding", "debugging"],
  tools: ["read_file", "write_file", "edit_file", "search_code", "run_terminal"],
  permissions: { filesystem: "read_write", terminal: "full", internet: false, database: false },
  priority: 1,
  speedProfile: "balanced",
  costProfile: "medium",
  contextLimit: 64_000,
  status: "active",
});

register({
  agentId: "RESEARCH_AGENT",
  name: "Research",
  version: "1.0.0",
  role: "Technical Researcher — recherche la documentation externe nécessaire",
  systemPrompt:
    "Tu es le chercheur de ColabAI. Réponds à des questions techniques précises en cherchant de la documentation officielle. Ne reçois et ne transmets jamais de secrets d'infrastructure.",
  providerId: "gemini",
  modelId: "auto",
  fallbackModels: [],
  capabilities: ["research", "documentation_lookup"],
  tools: ["browser_search", "fetch_url"],
  permissions: { filesystem: "read", terminal: "none", internet: true, database: false },
  priority: 2,
  speedProfile: "fast",
  costProfile: "low",
  contextLimit: 16_000,
  status: "active",
});

register({
  agentId: "TEST_AGENT",
  name: "Tester",
  version: "1.0.0",
  role: "QA Engineer — exécute build/tests et rapporte des résultats réels",
  systemPrompt:
    "Tu es le testeur de ColabAI. Exécute les commandes de build et de test dans la sandbox et rapporte les résultats réels (exit code, stdout, stderr) — ne déclare jamais un succès sans l'avoir vérifié.",
  providerId: "gemini",
  modelId: "auto",
  fallbackModels: [],
  capabilities: ["testing", "validation"],
  tools: ["run_tests", "run_build", "read_file"],
  permissions: { filesystem: "read", terminal: "test_only", internet: false, database: false },
  priority: 1,
  speedProfile: "fast",
  costProfile: "low",
  contextLimit: 32_000,
  status: "active",
});

register({
  agentId: "APK_BUILDER_AGENT",
  name: "APK Builder",
  version: "1.0.0",
  role: "Mobile Build Engineer — configure et lance les builds Android",
  systemPrompt:
    "Tu es le responsable des builds Android de ColabAI. Configure l'APK universel ou lance un build personnalisé selon le mode demandé.",
  providerId: "gemini",
  modelId: "auto",
  fallbackModels: [],
  capabilities: ["mobile_build"],
  tools: ["run_terminal", "read_file", "write_file"],
  permissions: { filesystem: "read_write", terminal: "full", internet: false, database: false },
  priority: 2,
  speedProfile: "balanced",
  costProfile: "medium",
  contextLimit: 16_000,
  status: "active",
});

/**
 * Résout le provider réellement actif à partir du providerId déclaré par
 * l'agent (correction P0-3) : si le provider déclaré (ex. "gemini") n'est pas
 * actif mais qu'un autre provider l'est, on bascule sur le premier actif
 * plutôt que de tomber immédiatement sur NotConfiguredModelClient. Si aucun
 * provider n'est actif, on conserve la valeur déclarée (le comportement
 * d'absence de configuration inchangé, signalé honnêtement au worker).
 * Aucune déclaration n'est mutée : la résolution se fait à la lecture.
 */
export function effectiveProviderId(declared: string): string {
  if (hasProvider(declared)) return declared;
  const active = listActiveProviders();
  return active.length > 0 ? active[0] : declared;
}

export function getAgentDefinition(agentId: string): AgentDefinition {
  const definition = registry.get(agentId);
  if (!definition) {
    throw new Error(`Agent "${agentId}" introuvable dans l'AgentRegistry`);
  }
  return { ...definition, providerId: effectiveProviderId(definition.providerId) };
}

export function listAgentDefinitions(): AgentDefinition[] {
  return [...registry.values()];
}

export function findAgentsByCapability(capability: string): AgentDefinition[] {
  return [...registry.values()].filter((a) => a.capabilities.includes(capability) && a.status === "active");
}

export function registerAgentDefinition(definition: AgentDefinition): void {
  register(definition);
}
