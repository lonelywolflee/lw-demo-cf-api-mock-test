// PetStore Durable Object: the whole Petstore v3 API and its data.
//
// Data lives in three in-memory Maps that mirror Durable Object storage
// (keys "pet:<id>", "order:<id>", "user:<username>"). Reads come from memory,
// every change is written through to storage.

import { DurableObject } from "cloudflare:workers";
import { SEED_PETS, SEED_ORDERS, SEED_USERS } from "./seed.js";
import { bearerToken, loadKey, signToken, verifyToken } from "./auth.js";

const BASE = "/api/v3";
const PET_STATUS = ["available", "pending", "sold"];
const ORDER_STATUS = ["placed", "approved", "delivered"];
const MAX_JSON_BYTES = 64 * 1024;
const MAX_IMAGE_BYTES = 1024 * 1024;
const SEED_RESTORE_MS = 60 * 60 * 1000;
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
// Of those, the ones a user may only call on their own account.
const SELF_ONLY = new Set(["getUserByName", "updateUser", "deleteUser"]);

// ---------- input checks ----------

function toId(text, what) {
  if (!/^\d{1,15}$/.test(text)) throw new HttpError(400, `Invalid ${what} supplied`);
  return Number(text);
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
    photoUrls: body.photoUrls.map((u) => text(u, "photoUrls item", 500) ?? ""),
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

  async put(kind, key, value, seed = false) {
    const map = this.kinds[kind];
    const old = map.get(String(key));
    // An edited seed record is still a seed record: the cap below never drops it.
    const record = { value, seed: seed || Boolean(old?.seed), at: old?.at ?? Date.now() };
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
    if (!this.get("user", claims.sub)) throw new HttpError(401, "user no longer exists");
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
    if (Date.now() - this.seededAt < SEED_RESTORE_MS) return;
    for (const pet of SEED_PETS) await this.put("pet", pet.id, structuredClone(pet), true);
    for (const order of SEED_ORDERS) await this.put("order", order.id, structuredClone(order), true);
    for (const user of SEED_USERS) await this.put("user", user.username, structuredClone(user), true);
    this.seededAt = Date.now();
    await this.ctx.storage.put("seededAt", this.seededAt);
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

    let parts;
    try {
      parts = url.pathname.slice(BASE.length + 1).split("/").map(decodeURIComponent);
    } catch {
      throw new HttpError(400, "Invalid path");
    }
    const [group, a, b, extra] = parts;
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
      if (SELF_ONLY.has(name) && ctx.claims.sub !== a) throw new HttpError(403, "You can only access your own account");
    }
    return handler.call(this, ctx);
  }

  // ----- pet -----

  async addPet({ request }) {
    const pet = cleanPet(await readJson(request));
    pet.id ??= await this.newId("pet");
    await this.put("pet", pet.id, pet);
    return json(pet);
  }

  async updatePet({ request }) {
    const pet = cleanPet(await readJson(request));
    if (pet.id === undefined) throw new HttpError(400, "id is required");
    if (!this.get("pet", pet.id)) throw new HttpError(404, "Pet not found");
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

  async updatePetWithForm({ a, url }) {
    const id = toId(a, "ID");
    const pet = this.get("pet", id);
    if (!pet) throw new HttpError(404, "Pet not found");
    const name = text(url.searchParams.get("name"), "name");
    const status = oneOf(url.searchParams.get("status"), PET_STATUS, "status");
    const updated = { ...pet, name: name || pet.name, status: status ?? pet.status };
    await this.put("pet", id, updated);
    return json(updated);
  }

  async deletePet({ a }) {
    if (!(await this.remove("pet", toId(a, "pet value")))) throw new HttpError(404, "Pet not found");
    return ok("Pet deleted");
  }

  async uploadFile({ a, request, url }) {
    const id = toId(a, "ID");
    const pet = this.get("pet", id);
    if (!pet) throw new HttpError(404, "Pet not found");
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

  async placeOrder({ request }) {
    const order = cleanOrder(await readJson(request));
    order.id ??= await this.newId("order");
    await this.put("order", order.id, order);
    return json(order);
  }

  getOrderById({ b }) {
    const order = this.get("order", toId(b, "ID"));
    if (!order) throw new HttpError(404, "Order not found");
    return json(order);
  }

  async deleteOrder({ b }) {
    if (!(await this.remove("order", toId(b, "ID")))) throw new HttpError(404, "Order not found");
    return ok("Order deleted");
  }

  // ----- user -----

  async saveNewUser(input) {
    const user = cleanUser(input);
    if (this.get("user", user.username)) throw new HttpError(400, `username '${user.username}' is already taken`);
    user.id ??= await this.newId("user");
    await this.put("user", user.username, user);
    return user;
  }

  async createUser({ request }) {
    return json(publicUser(await this.saveNewUser(await readJson(request))));
  }

  async createUsersWithListInput({ request }) {
    const list = await readJson(request);
    if (!Array.isArray(list) || list.length === 0 || list.length > 20) throw new HttpError(400, "Body must be an array of 1 to 20 users");
    // All or nothing: check every user, and that no name is taken or repeated, before saving any.
    const users = list.map(cleanUser);
    const names = new Set();
    for (const { username } of users) {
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

    const { token, claims } = await signToken(await this.key(), user.username, this.ttl);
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
    // The path names the user. Fields left out (or null) keep their current value.
    const changes = Object.fromEntries(Object.entries(body).filter(([, value]) => value != null));
    const user = cleanUser({ ...current, ...changes, username: a, id: current.id });
    await this.put("user", a, user);
    return json(publicUser(user));
  }

  // Deleting your account also ends the token that did it.
  async deleteUser({ a, claims }) {
    if (!(await this.remove("user", a))) throw new HttpError(404, "User not found");
    await this.revoke(claims);
    return ok("User deleted");
  }
}
