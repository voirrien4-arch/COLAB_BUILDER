// ColabAI — un Agent est une CONFIGURATION, pas une classe de comportement
// fixe. Modèle ≠ Agent (cahier des charges section 3) : le modèle est le
// moteur de raisonnement interchangeable ; l'Agent définit le rôle, les
// outils autorisés, les permissions et les contraintes dans lesquelles ce
// modèle opère. Le même modèle peut servir plusieurs agents ; le même agent
// peut changer de modèle sans que sa définition de rôle change.

export type ToolName =
  | "read_file"
  | "write_file"
  | "edit_file"
  | "delete_file"
  | "search_files"
  | "search_code"
  | "run_terminal"
  | "install_package"
  | "run_tests"
  | "run_build"
  | "git_status"
  | "git_diff"
  | "git_commit"
  | "create_folder"
  | "browser_search"
  | "fetch_url"
  | "preview";

export interface AgentPermissions {
  filesystem: "none" | "read" | "read_write";
  terminal: "none" | "test_only" | "full";
  internet: boolean;
  database: boolean;
}

export type SpeedProfile = "fast" | "balanced" | "quality";
export type CostProfile = "low" | "medium" | "high";

/**
 * Définition statique d'un agent — sa configuration, pas son état runtime.
 * Enregistrée dans l'AgentRegistry. Correspond à ce que le cahier des
 * charges décrit section 4 (agent_id, role, provider, model, capabilities,
 * tools, permissions, priority, speed_profile, cost_profile...).
 */
export interface AgentDefinition {
  agentId: string; // identifiant stable, ex. "FRONTEND_AGENT"
  name: string;
  version: string;
  role: string; // description humaine du rôle, ex. "Senior Frontend Engineer"
  systemPrompt: string;

  // Résolution du modèle : providerId pointe vers core/providers/registry.ts,
  // modelId est le nom du modèle chez ce provider (ex. "gpt-4o", "auto").
  providerId: string;
  modelId: string;
  fallbackModels: Array<{ providerId: string; modelId: string }>;

  capabilities: string[];
  tools: ToolName[];
  permissions: AgentPermissions;

  priority: number;
  speedProfile: SpeedProfile;
  costProfile: CostProfile;
  contextLimit: number;

  status: "active" | "disabled" | "experimental";
}
