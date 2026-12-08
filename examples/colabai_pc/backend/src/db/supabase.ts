import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";
import { env } from "../lib/env.js";
import type { Database } from "../types/database.js";

// ColabAI backend — client unique avec service_role.
// Cette instance contourne la RLS : elle ne doit être utilisée QUE dans des
// routes/jobs qui appliquent eux-mêmes les vérifications d'autorisation
// (ex. filtrer explicitement par user_id vérifié via le JWT).
//
// Note realtime : le backend n'utilise JAMAIS le realtime Supabase, mais le
// constructeur RealtimeClient exige un WebSocket disponible dès createClient.
// Node < 22 n'a pas de WebSocket natif → on fournit `ws` en transport de
// secours, sinon createClient lève au démarrage du serveur (bug vérifié sur
// Node 20). Aucun canal realtime n'est jamais ouvert pour autant.
export const supabaseAdmin = createClient<Database>(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    ...(typeof globalThis.WebSocket === "undefined"
      ? { realtime: { transport: WebSocket as unknown as typeof globalThis.WebSocket } }
      : {}),
  }
);
