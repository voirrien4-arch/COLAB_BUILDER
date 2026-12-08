import type { FastifyInstance } from "fastify";
import { projectsRoutes } from "./projects.js";
import { creditsRoutes } from "./credits.js";
import { tasksRoutes } from "./tasks.js";
import { healthRoutes } from "./health.js";
import { previewRoutes } from "./preview.js";
import { chatRoutes } from "./chat.js";
import { promptsRoutes } from "./prompts.js";
// Additifs Round 2 — modules B/C/D/I/M/N/R (aucune route existante retirée).
import { checkpointRoutes } from "./checkpoints.js";
import { projectMemoryRoutes } from "./project-memory.js";
import { budgetRoutes } from "./budgets.js";
import { notificationRoutes } from "./notifications.js";
import { searchRoutes } from "./search.js";
import { exportRoutes } from "./export.js";
import { auditRoutes } from "./audit.js";

// ColabAI — point d'entrée unique pour l'enregistrement des routes.
// Tout ce qui touche projets/tâches/crédits vit sous /api, préfixé par
// version pour pouvoir faire évoluer l'API sans casser le frontend existant.
// La preview est publique et hors /api (URL partageable telle quelle).
export async function registerRoutes(app: FastifyInstance) {
  await app.register(healthRoutes);
  await app.register(previewRoutes);
  await app.register(
    async (api) => {
      await api.register(projectsRoutes, { prefix: "/projects" });
      // Checkpoints (C) et mémoire projet (B) rattachés au préfixe /projects.
      await api.register(checkpointRoutes, { prefix: "/projects" });
      await api.register(projectMemoryRoutes, { prefix: "/projects" });
      await api.register(creditsRoutes, { prefix: "/credits" });
      await api.register(tasksRoutes, { prefix: "/tasks" });
      await api.register(chatRoutes, { prefix: "/chat" });
      await api.register(promptsRoutes, { prefix: "/prompts" });
      await api.register(budgetRoutes, { prefix: "/budgets" });
      await api.register(notificationRoutes, { prefix: "/notifications" });
      await api.register(searchRoutes, { prefix: "/search" });
      await api.register(exportRoutes, { prefix: "/exports" });
      await api.register(auditRoutes, { prefix: "/audit" });
    },
    { prefix: "/api/v1" }
  );
}
