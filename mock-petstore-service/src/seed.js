// Initial data. The store puts these back once an hour, so the shop never stays empty.

const pet = (id, name, category, categoryId, tags, status) => ({
  id,
  name,
  category: { id: categoryId, name: category },
  photoUrls: [`/photos/pet-${id}.jpg`],
  tags: tags.map((t) => ({ id: TAG_IDS[t], name: t })),
  status,
  owner: SEED_OWNERS[Math.floor((id - 1) / 4)], // 1-4, 5-8, 9-12
});

// Every pet and order has an owner. The seed ones are split between the three practice accounts.
const SEED_OWNERS = ["alex", "sam", "jordan"];

const TAG_IDS = {
  friendly: 1, small: 2, playful: 3, trained: 4, large: 5,
  calm: 6, indoor: 7, vocal: 8, colorful: 9,
};

export const SEED_PETS = [
  pet(1, "Mochi", "Dogs", 1, ["friendly", "small"], "available"),
  pet(2, "Biscuit", "Dogs", 1, ["playful"], "available"),
  pet(3, "Juno", "Dogs", 1, ["trained", "large"], "pending"),
  pet(4, "Nabi", "Cats", 2, ["calm", "indoor"], "available"),
  pet(5, "Pepper", "Cats", 2, ["playful"], "available"),
  pet(6, "Olive", "Cats", 2, ["calm"], "sold"),
  pet(7, "Kiwi", "Birds", 3, ["vocal", "small"], "available"),
  pet(8, "Sunny", "Birds", 3, ["vocal"], "pending"),
  pet(9, "Clover", "Rabbits", 4, ["calm", "small"], "available"),
  pet(10, "Hazel", "Rabbits", 4, ["friendly"], "sold"),
  pet(11, "Finn", "Fish", 5, ["small"], "available"),
  pet(12, "Coral", "Fish", 5, ["small", "colorful"], "available"),
];

const user = (id, username, firstName, lastName) => ({
  id,
  username,
  firstName,
  lastName,
  email: `${username}@petstore.example`,
  password: "petstore-demo",
  phone: "000-0000-0000",
  userStatus: 1,
});

export const SEED_USERS = [
  user(1, "alex", "Alex", "Kim"),
  user(2, "sam", "Sam", "Lee"),
  user(3, "jordan", "Jordan", "Park"),
];

export const SEED_ORDERS = [
  { id: 1, petId: 6, quantity: 1, shipDate: "2026-01-05T09:00:00.000Z", status: "delivered", complete: true, owner: "alex" },
  { id: 2, petId: 10, quantity: 1, shipDate: "2026-01-12T09:00:00.000Z", status: "approved", complete: false, owner: "sam" },
  { id: 3, petId: 3, quantity: 1, shipDate: "2026-01-19T09:00:00.000Z", status: "placed", complete: false, owner: "jordan" },
];
