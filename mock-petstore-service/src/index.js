// Worker entry. Static Assets answer everything except the paths in run_worker_first (see wrangler.jsonc).
// /.well-known/jwks.json is answered here; every /api/* request goes to the one PetStore Durable Object.

import { loadKey } from "./auth.js";

export { PetStore } from "./store.js";

async function jwks(env) {
  try {
    const { jwks } = await loadKey(env.JWT_PRIVATE_KEY);
    return Response.json(jwks, { headers: { "cache-control": "public, max-age=300" } });
  } catch {
    return Response.json({ code: 500, type: "error", message: "JWT_PRIVATE_KEY is not configured" }, { status: 500 });
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/.well-known/jwks.json") return jwks(env);
    const store = env.STORE.get(env.STORE.idFromName("store"));
    return store.fetch(request);
  },
};
