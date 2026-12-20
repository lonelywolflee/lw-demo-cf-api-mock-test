// PetStore Durable Object: the whole Petstore v3 API and its data.
//
// Data lives in three in-memory Maps that mirror Durable Object storage
// (keys "pet:<id>", "order:<id>", "user:<username>"). Reads come from memory,
// every change is written through to storage.
//
// Each pet and order record remembers its owner: the username of the token that created it.
// Only the owner may change a pet, or see or cancel an order.

import { DurableObject } from "cloudflare:workers";
import { SEED_PETS, SEED_ORDERS, SEED_USERS } from "./seed.js";
import { bearerToken, loadKey, signToken, verifyToken } from "./auth.js";

const BASE = "/api/v3";
const PET_STATUS = ["available", "pending", "sold"];
const ORDER_STATUS = ["placed", "approved", "delivered"];
const MAX_JSON_BYTES = 64 * 1024;
const MAX_IMAGE_BYTES = 1024 * 1024;
const SEED_RESTORE_MS = 60 * 60 * 1000;
const SEED_VERSION = 2; // bump when the seed records change shape, so stored copies are replaced at once
const SEED_USERNAMES = SEED_USERS.map((u) => u.username);
// photoUrls may only point at this site's own drawings, never at another host.
const PHOTO_URL = /^\/photos\/[A-Za-z0-9._-]{1,80}\.(jpg|jpeg|png|webp)$/;
const FIRST_AUTO_ID = 1000;
const UPLOADED_PHOTO = "/photos/uploaded.jpg";
const RESERVED_USERNAMES = ["login", "logout", "createWithList"];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- responses ----------

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

const ok = (message) => json({ code: 200, type: "success", message });
const fail = (status, message, headers) => json({ code: status, type: "error", message }, status, headers);

// Operations that need "Authorization: Bearer <JWT>": every change, and anything about one person or order.
// Browsing the shop (findByStatus, findByTags, getPetById, getInventory), signing up and logging in stay open.
const PROTECTED = new Set([
  "addPet", "updatePet", "updatePetWithForm", "deletePet", "uploadFile",
  "placeOrder", "getOrderById", "deleteOrder",
  "createUsersWithListInput", "logoutUser", "getUserByName", "updateUser", "deleteUser",
]);
// Of those, the ones a user may only call on their own account. Any other account looks like a missing one.
const SELF_ONLY = new Set(["getUserByName", "updateUser", "deleteUser"]);

// ---------- input checks ----------

function toId(text, what) {
  if (!/^\d{1,15}$/.test(text)) throw new HttpError(400, `Invalid ${what} supplied`);
  return Number(text);
}

function photoUrl(value) {
  if (typeof value !== "string" || !PHOTO_URL.test(value)) throw new HttpError(400, "photoUrls items must look like /photos/<file>.jpg");
  return value;
}

function optionalId(value, what) {
  if (value === undefined || value === null) return undefined;
  if (!Number.isSafeInteger(value) || value < 0) throw new HttpError(400, `${what} must be a non-negative integer`);
  return value;
}

function text(value, what, max = 100) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > max) throw new HttpError(400, `${what} must be a string of at most ${max} characters`);
  return value;
}

function oneOf(value, allowed, what) {
  if (value === undefined || value === null) return undefined;
  if (!allowed.includes(value)) throw new HttpError(400, `${what} must be one of: ${allowed.join(", ")}`);
  return value;
}

function plainObject(value, what) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, `${what} must be a JSON object`);
  return value;
}

async function readBytes(request, limit) {
  if (Number(request.headers.get("content-length") || 0) > limit) throw new HttpError(413, "Request body is too large");
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > limit) throw new HttpError(413, "Request body is too large");
  return bytes;
}

async function readJson(request) {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
  const bytes = await readBytes(request, MAX_JSON_BYTES);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, "Request body is not valid JSON");
  }
}

// Each of these returns a clean copy holding only the fields the schema knows.

function cleanPet(input) {
  const body = plainObject(input, "Pet");
  const name = text(body.name, "name");
  if (!name) throw new HttpError(400, "name is required");
  if (!Array.isArray(body.photoUrls) || body.photoUrls.length > 10) throw new HttpError(400, "photoUrls is required and holds at most 10 items");
  const pet = {
    id: optionalId(body.id, "id"),
    name,
    photoUrls: body.photoUrls.map(photoUrl),
    tags: [],
    status: oneOf(body.status, PET_STATUS, "status") ?? "available",
  };
  if (body.category != null) {
    const category = plainObject(body.category, "category");
    pet.category = { id: optionalId(category.id, "category.id"), name: text(category.name, "category.name") };
  }
  if (body.tags != null) {
    if (!Array.isArray(body.tags) || body.tags.length > 10) throw new HttpError(400, "tags holds at most 10 items");
    pet.tags = body.tags.map((t) => {
      const tag = plainObject(t, "tags item");
      return { id: optionalId(tag.id, "tag.id"), name: text(tag.name, "tag.name") };
    });
  }
  return pet;
}

function cleanOrder(input) {
  const body = plainObject(input, "Order");
  const petId = optionalId(body.petId, "petId");
  if (petId === undefined) throw new HttpError(400, "petId is required");
  const quantity = optionalId(body.quantity, "quantity") ?? 1;
  if (quantity < 1 || quantity > 100) throw new HttpError(400, "quantity must be between 1 and 100");
  const shipDate = text(body.shipDate, "shipDate", 40) ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(shipDate))) throw new HttpError(400, "shipDate must be a date-time");
  if (body.complete != null && typeof body.complete !== "boolean") throw new HttpError(400, "complete must be a boolean");
  return {
    id: optionalId(body.id, "id"),
    petId,
    quantity,
    shipDate,
    status: oneOf(body.status, ORDER_STATUS, "status") ?? "placed",
    complete: body.complete ?? false,
  };
}

function cleanUsername(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,40}$/.test(value) || RESERVED_USERNAMES.includes(value)) {
    throw new HttpError(400, "username must be 1-40 characters of letters, digits, '.', '_' or '-'");
  }
  return value;
}

function cleanUser(input) {
  const body = plainObject(input, "User");
  const userStatus = optionalId(body.userStatus, "userStatus");
  return {
    id: optionalId(body.id, "id"),
    username: cleanUsername(body.username),
    firstName: text(body.firstName, "firstName"),
    lastName: text(body.lastName, "lastName"),
    email: text(body.email, "email", 200),
    password: text(body.password, "password"),
    phone: text(body.phone, "phone", 40),
    userStatus: userStatus ?? 1,
  };
}

const publicUser = ({ password, ...rest }) => rest;

// ---------- the Durable Object ----------

export class PetStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.max = Math.max(50, Number(env.MAX_RECORDS) || 300);
    this.kinds = { pet: new Map(), order: new Map(), user: new Map() };
    this.seededAt = 0;
    this.nextId = { pet: FIRST_AUTO_ID, order: FIRST_AUTO_ID, user: FIRST_AUTO_ID };
    this.ttl = Math.max(60, Number(env.TOKEN_TTL_SECONDS) || 3600);
    this.revoked = new Map(); // jti -> exp (seconds) of tokens ended by logout or account deletion

    // Runs before any request is handled.
    ctx.blockConcurrencyWhile(async () => {
      for (const kind of Object.keys(this.kinds)) {
        const stored = await ctx.storage.list({ prefix: `${kind}:` });
        for (const [key, record] of stored) this.kinds[kind].set(key.slice(kind.length + 1), record);
        this.nextId[kind] = (await ctx.storage.get(`seq:${kind}`)) ?? FIRST_AUTO_ID;
      }
      this.seededAt = (await ctx.storage.get("seededAt")) ?? 0;
      this.seedVersion = await ctx.storage.get("seedVersion");
      for (const [key, exp] of await ctx.storage.list({ prefix: "revoked:" })) this.revoked.set(key.slice(8), exp);
    });
  }

  // ----- storage helpers -----

  get(kind, key) {
    return this.kinds[kind].get(String(key))?.value;
  }

  values(kind) {
    return [...this.kinds[kind].values()].map((r) => r.value);
  }

  // The pet or order with this id, if the caller owns it. Someone else's record answers exactly like
  // a missing one (404), so ids cannot be probed. The refusal is logged with who asked.
  owned(kind, id, claims, what) {
    const record = this.kinds[kind].get(String(id));
    if (record && record.owner === claims.sub) return record.value;
    if (record) console.warn(JSON.stringify({ event: "access-denied", kind, id, by: claims.sub }));
    throw new HttpError(404, `${what} not found`);
  }

  async put(kind, key, value, { seed = false, owner } = {}) {
    const map = this.kinds[kind];
    const old = map.get(String(key));
    // An edited seed record is still a seed record: the cap below never drops it. The owner never changes.
    const record = { value, seed: seed || Boolean(old?.seed), at: old?.at ?? Date.now(), owner: old?.owner ?? owner };
    map.set(String(key), record);
    await this.ctx.storage.put(`${kind}:${key}`, record);

    // Keep the store bounded: drop the oldest records that are not seed data.
    if (map.size > this.max) {
      const oldest = [...map.entries()].filter(([, r]) => !r.seed).sort((a, b) => a[1].at - b[1].at);
      for (const [oldKey] of oldest.slice(0, map.size - this.max)) await this.remove(kind, oldKey);
    }
  }

  async remove(kind, key) {
    const existed = this.kinds[kind].delete(String(key));
    if (existed) await this.ctx.storage.delete(`${kind}:${key}`);
    return existed;
  }

  // Ids are always given out here. A request can never choose one.
  async newId(kind) {
    let id = this.nextId[kind];
    while (kind !== "user" && this.kinds[kind].has(String(id))) id++;
    this.nextId[kind] = id + 1;
    await this.ctx.storage.put(`seq:${kind}`, this.nextId[kind]);
    return id;
  }

  // ----- tokens -----

  async key() {
    try {
      return await loadKey(this.env.JWT_PRIVATE_KEY);
    } catch {
      throw new HttpError(500, "JWT_PRIVATE_KEY is not configured");
    }
  }

  // Claims of the request's bearer token, or a 401.
  async authenticate(request) {
    const token = bearerToken(request);
    if (!token) throw new HttpError(401, "Authorization: Bearer <token> is required");
    const { claims, error } = await verifyToken(await this.key(), token);
    if (error) throw new HttpError(401, error);
    if (this.revoked.has(claims.jti)) throw new HttpError(401, "token has been revoked");
    // uid ties the token to one account, so it dies with it even if the username is registered again.
    if (this.get("user", claims.sub)?.id !== claims.uid) throw new HttpError(401, "user no longer exists");
    return claims;
  }

  // Ends a token before it expires. Expired entries are dropped, so the list stays small.
  async revoke(claims) {
    const now = Math.floor(Date.now() / 1000);
    for (const [jti, exp] of this.revoked) {
      if (exp <= now) {
        this.revoked.delete(jti);
        await this.ctx.storage.delete(`revoked:${jti}`);
      }
    }
    this.revoked.set(claims.jti, claims.exp);
    await this.ctx.storage.put(`revoked:${claims.jti}`, claims.exp);
  }

  async restoreSeedIfDue() {
    if (Date.now() - this.seededAt < SEED_RESTORE_MS && this.seedVersion === SEED_VERSION) return;
    // Remove first, so a restored record gets its seed owner back whatever was stored before.
    for (const { owner, ...pet } of SEED_PETS) {
      await this.remove("pet", pet.id);
      await this.put("pet", pet.id, structuredClone(pet), { seed: true, owner });
    }
    for (const { owner, ...order } of SEED_ORDERS) {
      await this.remove("order", order.id);
      await this.put("order", order.id, structuredClone(order), { seed: true, owner });
    }
    for (const user of SEED_USERS) await this.put("user", user.username, structuredClone(user), { seed: true });
    this.seededAt = Date.now();
    this.seedVersion = SEED_VERSION;
    await this.ctx.storage.put("seededAt", this.seededAt);
    await this.ctx.storage.put("seedVersion", SEED_VERSION);
  }

  // ----- request handling -----

  async fetch(request) {
    try {
      await this.restoreSeedIfDue();
      return await this.route(request);
    } catch (error) {
      if (error instanceof HttpError) {
        return fail(error.status, error.message, error.status === 401 ? { "www-authenticate": 'Bearer realm="petstore"' } : undefined);
      }
      console.error(error);
      return fail(500, "Unexpected error");
    }
  }

  async route(request) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${BASE}/`)) return fail(404, "Not found");
    // No path here needs percent-encoding (ids are digits, usernames are plain), so none is decoded:
    // "%2561" can never turn into something else on a second decode.
    if (url.pathname.includes("%")) throw new HttpError(400, "Invalid path");
    const [group, a, b, extra] = url.pathname.slice(BASE.length + 1).split("/");
    if (extra !== undefined) return fail(404, "Not found");
    const ctx = { request, url, a, b };

    // Path shape -> { METHOD: handler }
    let methods;
    if (group === "pet") {
      if (a === undefined) methods = { POST: this.addPet, PUT: this.updatePet };
      else if (b === undefined && a === "findByStatus") methods = { GET: this.findPetsByStatus };
      else if (b === undefined && a === "findByTags") methods = { GET: this.findPetsByTags };
      else if (b === undefined) methods = { GET: this.getPetById, POST: this.updatePetWithForm, DELETE: this.deletePet };
      else if (b === "uploadImage") methods = { POST: this.uploadFile };
    } else if (group === "store") {
      if (a === "inventory" && b === undefined) methods = { GET: this.getInventory };
      else if (a === "order" && b === undefined) methods = { POST: this.placeOrder };
      else if (a === "order") methods = { GET: this.getOrderById, DELETE: this.deleteOrder };
    } else if (group === "user") {
      if (a === undefined) methods = { POST: this.createUser };
      else if (b !== undefined) methods = undefined;
      else if (a === "createWithList") methods = { POST: this.createUsersWithListInput };
      else if (a === "login") methods = { POST: this.loginUser };
      else if (a === "logout") methods = { GET: this.logoutUser };
      else methods = { GET: this.getUserByName, PUT: this.updateUser, DELETE: this.deleteUser };
    }

    if (!methods) return fail(404, "Not found");
    const handler = methods[request.method];
    if (!handler) return fail(405, "Method not allowed", { allow: Object.keys(methods).join(", ") });

    const name = handler.name;
    if (PROTECTED.has(name)) {
      ctx.claims = await this.authenticate(request);
      if (SELF_ONLY.has(name) && ctx.claims.sub !== a) {
        console.warn(JSON.stringify({ event: "access-denied", kind: "user", id: a, by: ctx.claims.sub }));
        throw new HttpError(404, "User not found");
      }
    }
    return handler.call(this, ctx);
  }

  // ----- pet -----

  async addPet({ request, claims }) {
    const pet = cleanPet(await readJson(request));
    if (pet.id !== undefined) throw new HttpError(400, "id is assigned by the server and must be left out");
    pet.id = await this.newId("pet");
    await this.put("pet", pet.id, pet, { owner: claims.sub });
    return json(pet);
  }

  async updatePet({ request, claims }) {
    const pet = cleanPet(await readJson(request));
    if (pet.id === undefined) throw new HttpError(400, "id is required");
    this.owned("pet", pet.id, claims, "Pet");
    await this.put("pet", pet.id, pet);
    return json(pet);
  }

  findPetsByStatus({ url }) {
    const wanted = (url.searchParams.getAll("status").join(",") || "available").split(",").filter(Boolean);
    for (const status of wanted) oneOf(status, PET_STATUS, "status");
    return json(this.values("pet").filter((p) => wanted.includes(p.status)));
  }

  findPetsByTags({ url }) {
    const wanted = url.searchParams.getAll("tags").join(",").split(",").map((t) => t.trim()).filter(Boolean);
    if (wanted.length > 20) throw new HttpError(400, "At most 20 tags");
    return json(this.values("pet").filter((p) => p.tags.some((t) => wanted.includes(t.name))));
  }

  getPetById({ a }) {
    const pet = this.get("pet", toId(a, "ID"));
    if (!pet) throw new HttpError(404, "Pet not found");
    return json(pet);
  }

  async updatePetWithForm({ a, url, claims }) {
    const id = toId(a, "ID");
    const pet = this.owned("pet", id, claims, "Pet");
    const name = text(url.searchParams.get("name"), "name");
    const status = oneOf(url.searchParams.get("status"), PET_STATUS, "status");
    const updated = { ...pet, name: name || pet.name, status: status ?? pet.status };
    await this.put("pet", id, updated);
    return json(updated);
  }

  async deletePet({ a, claims }) {
    const id = toId(a, "pet value");
    this.owned("pet", id, claims, "Pet");
    await this.remove("pet", id);
    return ok("Pet deleted");
  }

  async uploadFile({ a, request, url, claims }) {
    const id = toId(a, "ID");
    const pet = this.owned("pet", id, claims, "Pet");
    if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/octet-stream")) {
      throw new HttpError(415, "Content-Type must be application/octet-stream");
    }
    const bytes = await readBytes(request, MAX_IMAGE_BYTES);
    if (bytes.byteLength === 0) throw new HttpError(400, "No file uploaded");

    // The bytes are not kept. The pet gets a fixed drawing instead.
    if (!pet.photoUrls.includes(UPLOADED_PHOTO) && pet.photoUrls.length < 10) {
      await this.put("pet", id, { ...pet, photoUrls: [...pet.photoUrls, UPLOADED_PHOTO] });
    }
    const note = text(url.searchParams.get("additionalMetadata"), "additionalMetadata", 200);
    return json({ code: 200, type: "success", message: `${note ? `additionalMetadata: ${note}\n` : ""}File uploaded (${bytes.byteLength} bytes)` });
  }

  // ----- store -----

  getInventory() {
    const counts = Object.fromEntries(PET_STATUS.map((s) => [s, 0]));
    for (const pet of this.values("pet")) counts[pet.status]++;
    return json(counts);
  }

  async placeOrder({ request, claims }) {
    const order = cleanOrder(await readJson(request));
    if (order.id !== undefined) throw new HttpError(400, "id is assigned by the server and must be left out");
    if (this.get("pet", order.petId)?.status !== "available") throw new HttpError(400, "petId must be a pet that is available");
    order.id = await this.newId("order");
    await this.put("order", order.id, order, { owner: claims.sub });
    return json(order);
  }

  getOrderById({ b, claims }) {
    return json(this.owned("order", toId(b, "ID"), claims, "Order"));
  }

  async deleteOrder({ b, claims }) {
    const id = toId(b, "ID");
    this.owned("order", id, claims, "Order");
    await this.remove("order", id);
    return ok("Order deleted");
  }

  // ----- user -----

  async saveNewUser(input) {
    const user = cleanUser(input);
    if (this.get("user", user.username)) throw new HttpError(400, `username '${user.username}' is already taken`);
    user.id = await this.newId("user");
    await this.put("user", user.username, user);
    return user;
  }

  async createUser({ request }) {
    const user = cleanUser(await readJson(request));
    if (user.id !== undefined) throw new HttpError(400, "id is assigned by the server and must be left out");
    return json(publicUser(await this.saveNewUser(user)));
  }

  async createUsersWithListInput({ request }) {
    const list = await readJson(request);
    if (!Array.isArray(list) || list.length === 0 || list.length > 20) throw new HttpError(400, "Body must be an array of 1 to 20 users");
    // All or nothing: check every user, and that no name is taken or repeated, before saving any.
    const users = list.map(cleanUser);
    const names = new Set();
    for (const { id, username } of users) {
      if (id !== undefined) throw new HttpError(400, "id is assigned by the server and must be left out");
      if (this.get("user", username) || names.has(username)) throw new HttpError(400, `username '${username}' is already taken`);
      names.add(username);
    }
    let last;
    for (const user of users) last = await this.saveNewUser(user);
    return json(publicUser(last));
  }

  // POST /user/login with {"username", "password"} -> a signed JWT. Credentials never go in the URL.
  async loginUser({ request }) {
    const body = plainObject(await readJson(request), "Login");
    const username = text(body.username, "username", 40);
    const password = text(body.password, "password");
    const user = username ? this.get("user", username) : undefined;
    if (!user || !password || user.password !== password) throw new HttpError(400, "Invalid username/password supplied");

    const { token, claims } = await signToken(await this.key(), user, this.ttl);
    const expiresAt = new Date(claims.exp * 1000).toISOString();
    return json({ token, tokenType: "Bearer", expiresAt }, 200, {
      "x-rate-limit": "5000",
      "x-expires-after": expiresAt,
    });
  }

  // The token used for this call stops working at once.
  async logoutUser({ claims }) {
    await this.revoke(claims);
    return ok("User logged out");
  }

  getUserByName({ a }) {
    const user = this.get("user", a);
    if (!user) throw new HttpError(404, "User not found");
    return json(publicUser(user));
  }

  async updateUser({ a, request }) {
    const current = this.get("user", a);
    if (!current) throw new HttpError(404, "User not found");
    const body = plainObject(await readJson(request), "User");
    if (body.id != null && body.id !== current.id) throw new HttpError(400, "id cannot be changed");
    // The path names the user. Fields left out (or null) keep their current value.
    const changes = Object.fromEntries(Object.entries(body).filter(([, value]) => value != null));
    const user = cleanUser({ ...current, ...changes, username: a, id: current.id });
    await this.put("user", a, user);
    return json(publicUser(user));
  }

  // Deleting your account also ends the token that did it, and takes the account's pets and orders with it,
  // so nobody who registers the same username later inherits them.
  async deleteUser({ a, claims }) {
    if (SEED_USERNAMES.includes(a)) throw new HttpError(403, "The practice accounts cannot be deleted");
    if (!(await this.remove("user", a))) throw new HttpError(404, "User not found");
    for (const kind of ["pet", "order"]) {
      for (const [id, record] of [...this.kinds[kind]]) if (record.owner === a) await this.remove(kind, id);
    }
    await this.revoke(claims);
    return ok("User deleted");
  }
}
