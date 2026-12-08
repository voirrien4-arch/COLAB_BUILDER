import type { FastifyReply, FastifyRequest } from "fastify";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../lib/env.js";
import { createSecretKey } from "node:crypto";

// ColabAI — vérification du JWT émis par Supabase Auth.
// On ne fait JAMAIS confiance à un user_id envoyé dans le body/query :
// l'unique source de vérité est le token décodé ici, sur chaque requête.
//
// Deux modes de signature Supabase sont supportés, choisis d'après l'algorithme
// réellement présent dans le header du token (jamais supposé) :
//   - HS256 : anciens projets — vérification avec le JWT secret partagé
//     (SUPABASE_JWT_SECRET, Project Settings → API → JWT Settings)
//   - ES256 (et RS256) : nouvelles clés de signature Supabase — vérification
//     via le JWKS public du projet ({SUPABASE_URL}/auth/v1/.well-known/jwks.json)

declare module "fastify" {
  interface FastifyRequest {
    userId?: string;
  }
}

const secretKey = createSecretKey(Buffer.from(env.SUPABASE_JWT_SECRET, "utf-8"));

// createRemoteJWKSet met en cache les clés et gère leur rotation — une seule
// instance par process, créée paresseusement au premier token asymétrique reçu.
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function getJwks() {
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
  }
  return jwks;
}

function decodeHeaderAlg(token: string): string | null {
  // Un JWT compact comporte exactement 3 segments séparés par des ".".
  // Toute autre forme est rejetée sans décodage (jamais de confiance au
  // corps d'un token malformé).
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) return null;
  const [header] = parts;
  try {
    const decoded = JSON.parse(Buffer.from(header, "base64url").toString("utf-8")) as {
      alg?: unknown;
      typ?: unknown;
    };
    if (typeof decoded.typ === "string" && decoded.typ !== "JWT") return null;
    return typeof decoded.alg === "string" ? decoded.alg : null;
  } catch {
    return null;
  }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  const authHeader = request.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return reply.code(401).send({ error: "missing_authorization", message: "Token manquant" });
  }

  const token = authHeader.slice("Bearer ".length);

  try {
    const alg = decodeHeaderAlg(token);
    let payload;

    if (alg === "HS256") {
      // Liste d'algorithmes explicite (jamais "none" ni un algorithme
      // symétrique/ asymétrique inattendu) + petite tolérance d'horloge.
      ({ payload } = await jwtVerify(token, secretKey, {
        algorithms: ["HS256"],
        clockTolerance: 5,
      }));
    } else if (alg === "ES256" || alg === "RS256" || alg === "EdDSA") {
      ({ payload } = await jwtVerify(token, getJwks(), {
        algorithms: [alg],
        clockTolerance: 5,
      }));
    } else {
      // Algorithme absent, illisible ou non prévu : refus net plutôt qu'un
      // essai aveugle (un token "alg: none" ne doit jamais passer).
      request.log.warn({ alg }, "JWT avec algorithme non supporté");
      return reply.code(401).send({ error: "invalid_token", message: "Algorithme de token non supporté" });
    }

    if (!payload.sub) {
      return reply.code(401).send({ error: "invalid_token", message: "Token invalide" });
    }

    // payload.sub = auth.users.id — c'est la SEULE valeur qu'on fait confiance
    // pour identifier l'utilisateur dans toute la suite de la requête.
    request.userId = payload.sub;
  } catch (err) {
    request.log.warn({ err }, "JWT verification failed");
    return reply.code(401).send({ error: "invalid_token", message: "Token invalide ou expiré" });
  }
}

// Petit garde-fou utilisé dans les handlers : lève si jamais appelé sans
// être passé par requireAuth au préalable (erreur de câblage de route).
export function getUserId(request: FastifyRequest): string {
  if (!request.userId) {
    throw new Error("getUserId() appelé sans middleware requireAuth — route mal configurée");
  }
  return request.userId;
}
