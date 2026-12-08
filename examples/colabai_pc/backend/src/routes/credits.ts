import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { supabaseAdmin } from "../db/supabase.js";
import { requireAuth, getUserId } from "../middleware/auth.js";
import { estimateTaskCost } from "../orchestrator/cost.js";
import type { AgentRole } from "../types/database.js";

// ColabAI — routes /api/v1/credits
// Volontairement en LECTURE SEULE ici. Le débit réel des crédits ne se
// produit jamais via une route HTTP directe : il passe uniquement par
// reserve_credits/commit_credits/release_credits, appelées depuis le worker
// au moment de l'exécution réelle d'une tâche. Ça évite tout endpoint
// "POST /credits/spend" qui deviendrait une cible triviale à abuser.

export async function creditsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  // POST /api/v1/credits/estimate — estimation indicative (module D).
  // Aucune réservation, aucun débit : le barème serveur (orchestrator/cost.ts)
  // est simplement multiplié par le nombre demandé. `estimation: true` et
  // `charged: false` rendent l'absence d'écriture explicite pour le client.
  const estimateSchema = z.object({
    agent_role: z.enum(["architect", "developer", "research", "testing", "apk_builder"]),
    type: z.string().min(1).max(60).optional().default("generic"),
    count: z.coerce.number().int().min(1).max(50).optional().default(1),
  });
  app.post("/estimate", async (request, reply) => {
    const parsed = estimateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", details: parsed.error.flatten() });
    }
    const { agent_role, type, count } = parsed.data;
    const unitCost = estimateTaskCost(agent_role as AgentRole, type);
    return {
      estimate: unitCost * count,
      unit_cost: unitCost,
      count,
      agent_role,
      type,
      estimation: true,
      charged: false,
      currency: "credits",
      note: "Estimation indicative fournie par le barème serveur — aucun crédit réservé ou débité.",
    };
  });

  // GET /api/v1/credits — solde courant
  app.get("/", async (request, reply) => {
    const userId = getUserId(request);

    const { data, error } = await supabaseAdmin
      .from("credits")
      .select("balance, reserved, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      request.log.error({ error }, "failed to fetch credits");
      return reply.code(500).send({ error: "internal_error" });
    }
    if (!data) {
      return reply.code(404).send({ error: "no_credits_record" });
    }

    return {
      balance: data.balance,
      reserved: data.reserved,
      available: data.balance - data.reserved,
      updated_at: data.updated_at,
    };
  });

  // GET /api/v1/credits/transactions — historique
  app.get("/transactions", async (request, reply) => {
    const userId = getUserId(request);

    const { data, error } = await supabaseAdmin
      .from("credit_transactions")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      request.log.error({ error }, "failed to fetch credit transactions");
      return reply.code(500).send({ error: "internal_error" });
    }

    return { transactions: data };
  });
}
