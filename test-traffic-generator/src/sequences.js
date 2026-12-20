// The sequence set: normal ways people use the pet store.
// Each sequence gets a client (see client.js) and calls the API step by step,
// using what earlier steps returned. Together they touch all 19 operations.

const SEED_USERS = ["alex", "sam", "jordan"];
const SEED_PASSWORD = "petstore-demo";
const TAGS = ["friendly", "small", "playful", "calm", "vocal", "trained"];
const NAMES = ["Poppy", "Miso", "Tofu", "Basil", "Nori", "Maple", "Pebble", "Comet"];
const CATEGORIES = [
  { id: 1, name: "Dogs" },
  { id: 2, name: "Cats" },
  { id: 3, name: "Birds" },
  { id: 4, name: "Rabbits" },
  { id: 5, name: "Fish" },
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const suffix = () => crypto.randomUUID().slice(0, 8);

function newUser(prefix) {
  const username = `${prefix}-${suffix()}`;
  return {
    username,
    firstName: pick(["Robin", "Casey", "Morgan", "Riley", "Quinn"]),
    lastName: pick(["Choi", "Jung", "Han", "Yoon", "Seo"]),
    email: `${username}@petstore.example`,
    password: `pw-${suffix()}`,
    phone: "000-0000-0000",
    userStatus: 1,
  };
}

const newPet = () => ({
  name: pick(NAMES),
  category: pick(CATEGORIES),
  photoUrls: ["/photos/uploaded.jpg"],
  tags: [{ name: pick(TAGS) }],
  status: "available",
});

// POST /user/login with a JSON body; the JWT it returns rides on every later call of this sequence.
async function login(api, username, password) {
  const answer = await api.call("POST", "/user/login", { body: { username, password } });
  api.setToken(answer.token);
  return answer;
}
const loginAsStaff = (api) => login(api, pick(SEED_USERS), SEED_PASSWORD);
async function logout(api) {
  await api.call("GET", "/user/logout");
  api.setToken("");
}

export const SEQUENCES = [
  {
    id: "browse",
    title: "Look around the shop",
    weight: 5,
    async run(api) {
      const pets = await api.call("GET", "/pet/findByStatus", { query: { status: "available" } });
      for (let i = 0; i < 2 && pets.length > 0; i++) await api.call("GET", `/pet/${pick(pets).id}`);
      await api.call("GET", "/pet/findByTags", { query: { tags: pick(TAGS) } });
    },
  },
  {
    id: "inventory-check",
    title: "Check what is in stock",
    weight: 2,
    async run(api) {
      await api.call("GET", "/store/inventory");
      await api.call("GET", "/pet/findByStatus", { query: { status: "pending" } });
      await api.call("GET", "/pet/findByStatus", { query: { status: "sold" } });
    },
  },
  {
    id: "signup-and-order",
    title: "Sign up, then place a first order",
    weight: 3,
    async run(api) {
      const user = newUser("customer");
      await api.call("POST", "/user", { body: user });
      await login(api, user.username, user.password);
      const pets = await api.call("GET", "/pet/findByStatus", { query: { status: "available" } });
      const pet = pets.length > 0 ? await api.call("GET", `/pet/${pick(pets).id}`) : { id: 1 };
      const order = await api.call("POST", "/store/order", { body: { petId: pet.id, quantity: 1 } });
      await api.call("GET", `/store/order/${order.id}`);
      await logout(api);
    },
  },
  {
    id: "returning-order-cancel",
    title: "A returning customer orders, then cancels",
    weight: 3,
    async run(api) {
      const username = pick(SEED_USERS);
      await login(api, username, SEED_PASSWORD);
      await api.call("GET", `/user/${username}`);
      // Only a pet that is still available can be ordered.
      const pets = await api.call("GET", "/pet/findByStatus", { query: { status: "available" } });
      const order = await api.call("POST", "/store/order", { body: { petId: pets.length > 0 ? pick(pets).id : 1, quantity: 1 } });
      await api.call("GET", `/store/order/${order.id}`);
      await api.call("DELETE", `/store/order/${order.id}`);
      await logout(api);
    },
  },
  {
    id: "profile-update",
    title: "Edit a profile, then close the account",
    weight: 2,
    async run(api) {
      const user = newUser("member");
      await api.call("POST", "/user", { body: user });
      await login(api, user.username, user.password);
      const profile = await api.call("GET", `/user/${user.username}`);
      await api.call("PUT", `/user/${user.username}`, { body: { ...profile, phone: "000-1111-2222", lastName: "Kang" } });
      await api.call("GET", `/user/${user.username}`);
      // Closing the account also ends its token, so there is no logout after it.
      await api.call("DELETE", `/user/${user.username}`);
      api.setToken("");
    },
  },
  {
    id: "staff-add-pet",
    title: "Staff registers a new pet, then takes the listing down",
    weight: 2,
    async run(api) {
      await loginAsStaff(api);
      const pet = await api.call("POST", "/pet", { body: newPet() });
      await api.call("POST", `/pet/${pet.id}/uploadImage`, {
        query: { additionalMetadata: "front" },
        bytes: crypto.getRandomValues(new Uint8Array(2048)),
      });
      const saved = await api.call("GET", `/pet/${pet.id}`);
      await api.call("PUT", "/pet", { body: { ...saved, tags: [...saved.tags, { name: "new" }] } });
      await api.call("POST", `/pet/${pet.id}`, { query: { status: "pending" } });
      await api.call("GET", "/store/inventory");
      // Take the listing down again, so generator pets do not pile up on the shelf.
      await api.call("DELETE", `/pet/${pet.id}`);
      await logout(api);
    },
  },
  {
    id: "staff-sell-and-remove",
    title: "Staff sells a pet and clears its listing",
    weight: 2,
    async run(api) {
      await loginAsStaff(api);
      const pet = await api.call("POST", "/pet", { body: newPet() });
      const order = await api.call("POST", "/store/order", { body: { petId: pet.id, quantity: 1, status: "approved" } });
      await api.call("POST", `/pet/${pet.id}`, { query: { status: "sold" } });
      await api.call("GET", `/store/order/${order.id}`);
      await api.call("DELETE", `/pet/${pet.id}`, { headers: { api_key: "staff-desk" } });
      await logout(api);
    },
  },
  {
    id: "staff-onboarding",
    title: "Create staff accounts in one go",
    weight: 1,
    async run(api) {
      const staff = [newUser("staff"), newUser("staff")];
      await loginAsStaff(api);
      await api.call("POST", "/user/createWithList", { body: staff });
      await logout(api);
      // Each new account signs in once, checks itself, then is closed by its own token.
      for (const user of staff) {
        await login(api, user.username, user.password);
        await api.call("GET", `/user/${user.username}`);
        await api.call("DELETE", `/user/${user.username}`);
        api.setToken("");
      }
    },
  },
];

// Weighted random choice; the same sequence may be picked more than once.
export function pickSequences(count) {
  const total = SEQUENCES.reduce((sum, s) => sum + s.weight, 0);
  return Array.from({ length: count }, () => {
    let roll = Math.random() * total;
    return SEQUENCES.find((s) => (roll -= s.weight) < 0) ?? SEQUENCES[0];
  });
}
