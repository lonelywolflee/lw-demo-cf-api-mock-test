// Smoke test: calls all 19 operations against a running dev server, plus the auth and ownership rules.
//   npm run dev        (in another terminal)
//   npm test           (or: BASE_URL=http://localhost:8787 node test/smoke.mjs)

const BASE = (process.env.BASE_URL || "http://localhost:8787") + "/api/v3";
const run = Date.now().toString(36);
let passed = 0;
const failures = [];

async function call(method, path, { body, headers, raw, token } = {}) {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      ...(body && !raw ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data, headers: response.headers };
}

function check(name, condition, detail) {
  if (condition) passed++;
  else failures.push(`${name}${detail ? ` -> ${JSON.stringify(detail)}` : ""}`);
}

async function login(username, password) {
  const r = await call("POST", "/user/login", { body: { username, password } });
  return r.data?.token;
}

// ---- login (POST, JSON body) ----
let r = await call("POST", "/user/login", { body: { username: "alex", password: "petstore-demo" } });
check("loginUser", r.status === 200 && r.data?.tokenType === "Bearer" && r.data?.token?.split(".").length === 3 && r.headers.has("x-expires-after"), r);
const staff = r.data?.token;
check("loginUser wrong password", (await call("POST", "/user/login", { body: { username: "alex", password: "nope" } })).status === 400);
check("loginUser by GET is gone", (await call("GET", "/user/login?username=alex&password=petstore-demo")).status === 405);

// ---- the token verifies with the published public key (what an outside checker would do) ----
{
  const fromB64 = (s) => Buffer.from(s, "base64url");
  const res = await fetch(BASE.replace(/\/api\/v3$/, "") + "/.well-known/jwks.json");
  const jwks = await res.json().catch(() => null);
  const [head, body, sig] = (staff || "..").split(".");
  const header = JSON.parse(fromB64(head || "e30").toString() || "{}");
  const jwk = jwks?.keys?.find((k) => k.kid === header.kid);
  let valid = false;
  if (jwk) {
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromB64(sig), new TextEncoder().encode(`${head}.${body}`));
  }
  check("jwks.json verifies the login token (ES256)", res.status === 200 && header.alg === "ES256" && jwk && !("d" in jwk) && valid, { status: res.status, header });
}

// ---- pet ----
check("addPet without token", (await call("POST", "/pet", { body: { name: "NoAuth", photoUrls: [] } })).status === 401);
r = await call("POST", "/pet", { token: staff, body: { name: "Smoke", photoUrls: ["/photos/pet-1.jpg"], tags: [{ name: "smoke" }], status: "available" } });
check("addPet", r.status === 200 && r.data?.id >= 1000, r);
const petId = r.data?.id;

r = await call("PUT", "/pet", { token: staff, body: { id: petId, name: "Smoke II", photoUrls: [], tags: [{ name: "smoke" }], status: "pending" } });
check("updatePet", r.status === 200 && r.data?.name === "Smoke II", r);

r = await call("GET", "/pet/findByStatus?status=pending");
check("findPetsByStatus (open)", r.status === 200 && r.data?.some((p) => p.id === petId), r.status);

r = await call("GET", "/pet/findByTags?tags=smoke");
check("findPetsByTags (open)", r.status === 200 && r.data?.some((p) => p.id === petId), r.status);

r = await call("GET", `/pet/${petId}`);
check("getPetById (open)", r.status === 200 && r.data?.status === "pending", r);

r = await call("POST", `/pet/${petId}?name=Smoke%20III&status=sold`, { token: staff });
check("updatePetWithForm", r.status === 200 && r.data?.name === "Smoke III" && r.data?.status === "sold", r);

r = await call("POST", `/pet/${petId}/uploadImage?additionalMetadata=front`, { token: staff, raw: new Uint8Array([1, 2, 3]), headers: { "content-type": "application/octet-stream" } });
check("uploadFile", r.status === 200 && r.data?.code === 200, r);

// ---- store ----
r = await call("GET", "/store/inventory");
check("getInventory (open)", r.status === 200 && r.data?.sold >= 1 && "available" in r.data, r);

check("placeOrder without token", (await call("POST", "/store/order", { body: { petId } })).status === 401);
check("placeOrder for a pet that is not available", (await call("POST", "/store/order", { token: staff, body: { petId } })).status === 400);
check("placeOrder for a pet that does not exist", (await call("POST", "/store/order", { token: staff, body: { petId: 999999 } })).status === 400);
const forSale = (await call("POST", "/pet", { token: staff, body: { name: "Smoke for sale", photoUrls: [] } })).data?.id;
r = await call("POST", "/store/order", { token: staff, body: { petId: forSale, quantity: 1 } });
check("placeOrder", r.status === 200 && r.data?.status === "placed" && r.data?.id >= 1000, r);
const orderId = r.data?.id;

check("getOrderById without token", (await call("GET", `/store/order/${orderId}`)).status === 401);
r = await call("GET", `/store/order/${orderId}`, { token: staff });
check("getOrderById", r.status === 200 && r.data?.petId === forSale, r);

// ---- ownership: alex (staff) made the pet and the order above; sam must not reach them ----
{
  const other = await login("sam", "petstore-demo");
  const is404 = async (label, method, path, options) => {
    const answer = await call(method, path, { token: other, ...options });
    check(`someone else: ${label} is 404`, answer.status === 404, answer);
  };
  await is404("getOrderById", "GET", `/store/order/${orderId}`);
  await is404("deleteOrder", "DELETE", `/store/order/${orderId}`);
  await is404("updatePet", "PUT", "/pet", { body: { id: petId, name: "Taken", photoUrls: [] } });
  await is404("updatePetWithForm", "POST", `/pet/${petId}?name=Taken`);
  await is404("uploadFile", "POST", `/pet/${petId}/uploadImage`, { raw: new Uint8Array([1]), headers: { "content-type": "application/octet-stream" } });
  await is404("deletePet", "DELETE", `/pet/${petId}`);
  await is404("updatePet on a seed pet", "PUT", "/pet", { body: { id: 1, name: "Taken", photoUrls: [] } });
  await is404("getUserByName", "GET", "/user/alex");
  await is404("updateUser without a password", "PUT", "/user/alex", { body: { firstName: "Taken", phone: "000" } });
  await is404("updateUser with a password", "PUT", "/user/alex", { body: { password: "taken" } });
  await is404("deleteUser", "DELETE", "/user/alex");
  r = await call("GET", `/pet/${petId}`);
  check("the pet is untouched", r.data?.name === "Smoke III" && r.data?.photoUrls?.length === 1, r);
  check("the order is untouched", (await call("GET", `/store/order/${orderId}`, { token: staff })).status === 200);
  check("an unknown order answers the same", (await call("GET", "/store/order/999999", { token: other })).status === 404);
  check("seed order of someone else is 404", (await call("GET", "/store/order/2", { token: staff })).status === 404);
  check("seed order of the caller", (await call("GET", "/store/order/2", { token: other })).status === 200);
  check("seed pet of the caller", (await call("POST", "/pet/5?status=available", { token: other })).status === 200);
  check("practice accounts cannot be deleted", (await call("DELETE", "/user/sam", { token: other })).status === 403);

  // ---- ids come from the server, pictures from this site ----
  check("addPet with an id", (await call("POST", "/pet", { token: other, body: { id: petId, name: "Taken", photoUrls: [] } })).status === 400);
  check("placeOrder with an id", (await call("POST", "/store/order", { token: other, body: { id: orderId, petId: forSale } })).status === 400);
  check("createUser with an id", (await call("POST", "/user", { body: { id: 1, username: `ident-${run}`, password: "pw" } })).status === 400);
  check("createUsersWithListInput with an id", (await call("POST", "/user/createWithList", { token: other, body: [{ id: 1, username: `ident-${run}`, password: "pw" }] })).status === 400);
  check("updateUser with another id", (await call("PUT", "/user/sam", { token: other, body: { id: 1 } })).status === 400);
  check("addPet with a picture on another host", (await call("POST", "/pet", { token: other, body: { name: "Remote", photoUrls: ["https://elsewhere.example/x.jpg"] } })).status === 400);
  check("updatePet with a picture on another host", (await call("PUT", "/pet", { token: staff, body: { id: petId, name: "Remote", photoUrls: ["//elsewhere.example/x.jpg"] } })).status === 400);
  check("percent-encoded path", (await call("GET", "/pet/%2531")).status === 400);
  await call("GET", "/user/logout", { token: other });
}

r = await call("DELETE", `/store/order/${orderId}`, { token: staff });
check("deleteOrder", r.status === 200, r);
check("deleteOrder then 404", (await call("GET", `/store/order/${orderId}`, { token: staff })).status === 404);

// ---- user ----
const name = `smoke-${run}`;
r = await call("POST", "/user", { body: { username: name, firstName: "Smoke", email: `${name}@petstore.example`, password: "pw-12345" } });
check("createUser (open)", r.status === 200 && r.data?.username === name && !("password" in r.data), r);

check("createUsersWithListInput without token", (await call("POST", "/user/createWithList", { body: [{ username: `${name}-x` }] })).status === 401);
r = await call("POST", "/user/createWithList", { token: staff, body: [{ username: `${name}-a`, password: "pw-a" }, { username: `${name}-b`, password: "pw-b" }] });
check("createUsersWithListInput", r.status === 200 && r.data?.username === `${name}-b`, r);

r = await call("POST", "/user/createWithList", { token: staff, body: [{ username: `${name}-c`, password: "pw-c" }, { username: "alex" }] });
check("createUsersWithListInput saves none when one name is taken", r.status === 400 && (await login(`${name}-c`, "pw-c")) === undefined, r);

const mine = await login(name, "pw-12345");
check("getUserByName without token", (await call("GET", `/user/${name}`)).status === 401);
check("getUserByName of someone else", (await call("GET", "/user/alex", { token: mine })).status === 404);
r = await call("GET", `/user/${name}`, { token: mine });
check("getUserByName", r.status === 200 && r.data?.firstName === "Smoke", r);

r = await call("PUT", `/user/${name}`, { token: mine, body: { firstName: "Smoked" } });
check("updateUser", r.status === 200 && r.data?.firstName === "Smoked" && r.data?.email === `${name}@petstore.example`, r);
check("updateUser keeps password", typeof (await login(name, "pw-12345")) === "string");
r = await call("PUT", `/user/${name}`, { token: mine, body: { password: null } });
check("updateUser ignores null fields", r.status === 200 && typeof (await login(name, "pw-12345")) === "string", r);
check("tampered token", (await call("GET", `/user/${name}`, { token: mine.slice(0, -2) + "xx" })).status === 401);

r = await call("GET", "/user/logout", { token: mine });
check("logoutUser", r.status === 200, r);
check("token unusable after logout", (await call("GET", `/user/${name}`, { token: mine })).status === 401);

// ---- a username registered again starts empty: no old token, no old orders ----
{
  const first = await login(name, "pw-12345");
  const second = await login(name, "pw-12345");
  const left = (await call("POST", "/store/order", { token: first, body: { petId: forSale } })).data?.id;
  await call("DELETE", `/user/${name}`, { token: first });
  await call("POST", "/user", { body: { username: name, password: "pw-12345" } });
  check("old token of a re-registered username", (await call("GET", `/user/${name}`, { token: second })).status === 401);
  check("old order of a re-registered username", left >= 1000 && (await call("GET", `/store/order/${left}`, { token: await login(name, "pw-12345") })).status === 404);
}

for (const [u, pw] of [[name, "pw-12345"], [`${name}-a`, "pw-a"], [`${name}-b`, "pw-b"]]) {
  const t = await login(u, pw);
  r = await call("DELETE", `/user/${u}`, { token: t });
  check(`deleteUser ${u}`, r.status === 200, r);
  check(`token unusable after deleting ${u}`, (await call("GET", "/user/logout", { token: t })).status === 401);
}

r = await call("DELETE", `/pet/${petId}`, { token: staff, headers: { api_key: "smoke" } });
check("deletePet", r.status === 200, r);
await call("DELETE", `/pet/${forSale}`, { token: staff });
await call("GET", "/user/logout", { token: staff });

// ---- seed data and errors ----
r = await call("GET", "/pet/1");
check("seed pet", r.status === 200 && r.data?.name === "Mochi", r);
check("400 bad id", (await call("GET", "/pet/abc")).status === 400);
check("400 bad status", (await call("GET", "/pet/findByStatus?status=lost")).status === 400);
check("404 unknown pet", (await call("GET", "/pet/999999")).status === 404);
check("404 unknown path", (await call("GET", "/nothing")).status === 404);
check("405 wrong method", (await call("DELETE", "/store/inventory")).status === 405);
check("415 not json", (await call("POST", "/user/login", { raw: "username=alex", headers: { "content-type": "application/x-www-form-urlencoded" } })).status === 415);
const fresh = await login("sam", "petstore-demo");
check("400 missing name", (await call("POST", "/pet", { token: fresh, body: { photoUrls: [] } })).status === 400);
await call("GET", "/user/logout", { token: fresh });

console.log(`${passed} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`  FAIL ${failure}`);
process.exit(failures.length ? 1 : 0);
