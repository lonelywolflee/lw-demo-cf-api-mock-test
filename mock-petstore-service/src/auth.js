// JWT (ES256) for the pet store, built on Web Crypto. No library.
//
// Tokens carry: sub (username), iat, exp, jti, iss, and the key id (kid) in the header.
// The signing key is the JWT_PRIVATE_KEY secret: an EC P-256 private key as one-line JSON (JWK).
// Make one with `npm run keygen`. Put it in `.dev.vars` locally, `wrangler secret put JWT_PRIVATE_KEY` when deployed.
// The matching public key is published at /.well-known/jwks.json, so others can check tokens without the secret.

const ISSUER = "mock-petstore-service";
const ALG = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
const encoder = new TextEncoder();

const base64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function fromBase64url(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

// JWK text -> { privateKey, publicKey, kid, jwks }. Cached per text. Rejects anything but an EC P-256 private key.
const keys = new Map();
export function loadKey(text) {
  if (!keys.has(text)) keys.set(text, importKey(text));
  return keys.get(text);
}

async function importKey(text) {
  const jwk = JSON.parse(text);
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d || !jwk.x || !jwk.y) throw new Error("not an EC P-256 private key");
  const pub = { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }; // RFC 7638 member order, so kid is the key's thumbprint
  const kid = base64url(await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(pub))));
  const privateKey = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d }, ALG, false, ["sign"]);
  const publicKey = await crypto.subtle.importKey("jwk", pub, ALG, false, ["verify"]);
  return { privateKey, publicKey, kid, jwks: { keys: [{ ...pub, kid, alg: "ES256", use: "sig" }] } };
}

export async function signToken(key, user, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: ISSUER, sub: user.username, uid: user.id, iat: now, exp: now + ttlSeconds, jti: crypto.randomUUID() };
  const head = base64url(encoder.encode(JSON.stringify({ alg: "ES256", typ: "JWT", kid: key.kid })));
  const body = base64url(encoder.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign(ALG, key.privateKey, encoder.encode(`${head}.${body}`));
  return { token: `${head}.${body}.${base64url(signature)}`, claims };
}

// Returns the claims of a valid token, or a short reason why it is not valid.
export async function verifyToken(key, token) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3) return { error: "malformed token" };
  const [head, body, signature] = parts;
  let header, claims, signatureBytes;
  try {
    header = JSON.parse(new TextDecoder().decode(fromBase64url(head)));
    claims = JSON.parse(new TextDecoder().decode(fromBase64url(body)));
    signatureBytes = fromBase64url(signature);
  } catch {
    return { error: "malformed token" };
  }
  if (header.alg !== "ES256" || header.typ !== "JWT") return { error: "unsupported token algorithm" };
  if (header.kid !== key.kid) return { error: "unknown signing key" };
  const valid = await crypto.subtle.verify(ALG, key.publicKey, signatureBytes, encoder.encode(`${head}.${body}`));
  if (!valid) return { error: "invalid token signature" };
  if (claims.iss !== ISSUER || typeof claims.sub !== "string" || typeof claims.jti !== "string") return { error: "invalid token claims" };
  if (!Number.isInteger(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000)) return { error: "token expired" };
  return { claims };
}

// "Authorization: Bearer <token>" -> "<token>", or null.
export function bearerToken(request) {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "");
  return match ? match[1] : null;
}
