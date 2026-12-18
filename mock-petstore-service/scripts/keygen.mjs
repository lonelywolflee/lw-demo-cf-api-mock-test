// Prints a new EC P-256 private key (JWK, one line) for the JWT_PRIVATE_KEY secret.
//   local:    npm run keygen --silent | sed 's/^/JWT_PRIVATE_KEY=/' > .dev.vars
//   deployed: npm run keygen --silent | npx wrangler secret put JWT_PRIVATE_KEY
const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }) + "\n");
