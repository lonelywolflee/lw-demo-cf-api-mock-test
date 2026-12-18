// Draws every picture the shop uses. All shapes here are original, written by hand
// for this project: no photograph, clip-art or third-party artwork is involved.
//
//   node art/draw.mjs        writes art/svg/*.svg
//   sh art/render.sh         turns them into the jpg/webp files under public/

import { mkdirSync, writeFileSync } from "node:fs";

const INK = "#2b241e";
const C = {
  flour: "#f6f1e7", cream: "#ebe3d4", sage: "#b9c4a7", sky: "#bcd3d6", mustard: "#e3b95f",
  blush: "#e6b9a3", terracotta: "#a3472b", clay: "#c96f45", water: "#8fc1c4", deep: "#4f8f96",
  sand: "#e0cfa8", wood: "#7a5a44", leaf: "#6f8a5b", pink: "#e08f84", white: "#fffaf2",
};

// ---------- animals: each is drawn in a 400 x 400 box, bottom-aligned ----------

const box = (inner) => (x, y, size) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 400 400">${inner}</svg>`;
const eyes = (y, dx = 42, r = 11) =>
  `<circle cx="${200 - dx}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${200 + dx}" cy="${y}" r="${r}" fill="${INK}"/>` +
  `<circle cx="${204 - dx}" cy="${y - 4}" r="${r / 3}" fill="#fff"/><circle cx="${204 + dx}" cy="${y - 4}" r="${r / 3}" fill="#fff"/>`;
const shoulders = (fill, chest) =>
  `<path d="M62 400C62 300 128 276 200 276s138 24 138 124Z" fill="${fill}"/>` +
  (chest ? `<ellipse cx="200" cy="384" rx="56" ry="66" fill="${chest}"/>` : "");
const collar = (fill) =>
  fill ? `<path d="M132 290Q200 324 268 290V308Q200 344 132 308Z" fill="${fill}"/><circle cx="200" cy="334" r="11" fill="${C.mustard}"/>` : "";

function dog({ fur, ear, muzzle = C.white, ears = "flop", patch, tongue, tag }) {
  const flop = `<ellipse cx="102" cy="198" rx="36" ry="80" transform="rotate(13 102 198)" fill="${ear}"/><ellipse cx="298" cy="198" rx="36" ry="80" transform="rotate(-13 298 198)" fill="${ear}"/>`;
  const point = `<path d="M110 152 96 50 182 110Z" fill="${ear}"/><path d="M290 152 304 50 218 110Z" fill="${ear}"/><path d="M122 132 116 82 158 112Z" fill="${C.pink}"/><path d="M278 132 284 82 242 112Z" fill="${C.pink}"/>`;
  return box(
    shoulders(fur, muzzle) + collar(tag) + (ears === "point" ? point : "") +
    `<ellipse cx="200" cy="186" rx="100" ry="92" fill="${fur}"/>` +
    (patch ? `<ellipse cx="154" cy="166" rx="36" ry="40" fill="${patch}"/>` : "") +
    (ears === "flop" ? flop : "") +
    `<ellipse cx="200" cy="228" rx="52" ry="42" fill="${muzzle}"/>` + eyes(170) +
    (tongue ? `<path d="M188 242Q200 247 212 242V258Q200 274 188 258Z" fill="${C.pink}"/>` : "") +
    `<path d="M181 202Q200 193 219 202 215 221 200 223 185 221 181 202Z" fill="${INK}"/>` +
    `<path d="M200 223V237M200 237Q186 251 172 241M200 237Q214 251 228 241" stroke="${INK}" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  );
}

function cat({ fur, inner = C.pink, muzzle = C.white, eye = "#e3b95f", stripes, mask, chest }) {
  const whisker = (s) => `<path d="M${200 - s * 46} 228 ${200 - s * 104} 218M${200 - s * 46} 234 ${200 - s * 104} 240" stroke="${INK}" stroke-width="2.5" stroke-linecap="round" opacity=".55"/>`;
  return box(
    shoulders(fur, chest) +
    `<path d="M106 152 100 56 188 108Z" fill="${mask || fur}"/><path d="M294 152 300 56 212 108Z" fill="${mask || fur}"/>` +
    `<path d="M120 132 116 86 160 112Z" fill="${inner}"/><path d="M280 132 284 86 240 112Z" fill="${inner}"/>` +
    `<ellipse cx="200" cy="190" rx="104" ry="86" fill="${fur}"/>` +
    (mask ? `<ellipse cx="200" cy="212" rx="64" ry="54" fill="${mask}"/>` : `<ellipse cx="200" cy="230" rx="42" ry="28" fill="${muzzle}"/>`) +
    (stripes ? `<path d="M200 110V140M178 116V138M222 116V138M100 196H122M102 214H120M300 196H278M298 214H280" stroke="${stripes}" stroke-width="9" stroke-linecap="round"/>` : "") +
    `<ellipse cx="158" cy="180" rx="15" ry="17" fill="${eye}"/><ellipse cx="242" cy="180" rx="15" ry="17" fill="${eye}"/>` +
    `<ellipse cx="158" cy="180" rx="5" ry="13" fill="${INK}"/><ellipse cx="242" cy="180" rx="5" ry="13" fill="${INK}"/>` +
    `<circle cx="162" cy="174" r="3" fill="#fff"/><circle cx="246" cy="174" r="3" fill="#fff"/>` +
    `<path d="M190 212H210L200 224Z" fill="${mask ? INK : C.pink}"/>` +
    `<path d="M200 224V232Q190 244 178 236M200 232Q210 244 222 236" stroke="${INK}" stroke-width="3.5" stroke-linecap="round" fill="none"/>` +
    whisker(1) + whisker(-1),
  );
}

function rabbit({ fur, inner = C.pink, cheek = C.white, lop }) {
  const up = `<ellipse cx="158" cy="92" rx="27" ry="84" transform="rotate(-8 158 92)" fill="${fur}"/><ellipse cx="242" cy="92" rx="27" ry="84" transform="rotate(8 242 92)" fill="${fur}"/>` +
    `<ellipse cx="158" cy="98" rx="12" ry="58" transform="rotate(-8 158 98)" fill="${inner}"/><ellipse cx="242" cy="98" rx="12" ry="58" transform="rotate(8 242 98)" fill="${inner}"/>`;
  const down = `<ellipse cx="94" cy="222" rx="30" ry="80" transform="rotate(11 94 222)" fill="${fur}"/><ellipse cx="306" cy="222" rx="30" ry="80" transform="rotate(-11 306 222)" fill="${fur}"/>` +
    `<ellipse cx="96" cy="232" rx="13" ry="52" transform="rotate(11 96 232)" fill="${inner}" opacity=".7"/><ellipse cx="304" cy="232" rx="13" ry="52" transform="rotate(-11 304 232)" fill="${inner}" opacity=".7"/>`;
  return box(
    shoulders(fur, cheek) + (lop ? "" : up) +
    `<ellipse cx="200" cy="204" rx="92" ry="84" fill="${fur}"/>` + (lop ? down : "") +
    `<ellipse cx="170" cy="236" rx="34" ry="26" fill="${cheek}"/><ellipse cx="230" cy="236" rx="34" ry="26" fill="${cheek}"/>` + eyes(192, 44, 10) +
    `<rect x="193" y="238" width="14" height="13" rx="3" fill="#fff"/>` +
    `<path d="M191 216H209L200 227Z" fill="${C.pink}"/><path d="M200 227V238" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`,
  );
}

function bird({ body, belly, face, wing, beak = "#e59a4a", cheek = C.pink }) {
  return box(
    `<path d="M186 300 168 398H232L214 300Z" fill="${wing}"/>` +
    `<rect x="36" y="332" width="328" height="15" rx="7.5" fill="${C.wood}"/><path d="M330 332Q352 296 384 306 366 338 330 332Z" fill="${C.leaf}"/>` +
    `<ellipse cx="200" cy="236" rx="84" ry="106" fill="${body}"/><ellipse cx="200" cy="264" rx="56" ry="70" fill="${belly}"/>` +
    `<path d="M118 214Q98 292 152 326 152 262 140 198Z" fill="${wing}"/><path d="M282 214Q302 292 248 326 248 262 260 198Z" fill="${wing}"/>` +
    `<circle cx="200" cy="140" r="70" fill="${face}"/>` + eyes(132, 30, 8.5) +
    `<circle cx="150" cy="162" r="10" fill="${cheek}"/><circle cx="250" cy="162" r="10" fill="${cheek}"/>` +
    `<path d="M185 150Q200 141 215 150 211 177 200 181 189 177 185 150Z" fill="${beak}"/>` +
    `<path d="M176 334V322M186 334V322M214 334V322M224 334V322" stroke="${beak}" stroke-width="6" stroke-linecap="round"/>`,
  );
}

function fish({ body, fin, belly = C.white, kind = "guppy" }) {
  const tails = {
    guppy: `<path d="M268 200Q338 116 382 150 362 200 382 250 338 284 268 200Z" fill="${fin}"/><path d="M168 152Q206 104 248 152Z" fill="${fin}"/>`,
    betta: `<path d="M252 200Q326 64 394 118 372 200 394 292 326 336 252 200Z" fill="${fin}"/><path d="M146 152Q206 54 292 140 232 150 190 162Z" fill="${fin}"/><path d="M168 246Q200 334 274 272 232 252 200 240Z" fill="${fin}"/>`,
    gold: `<path d="M272 200Q322 132 376 138 352 200 376 262 322 268 272 200Z" fill="${fin}"/><path d="M160 150Q206 96 256 152Z" fill="${fin}"/>`,
  };
  const ry = kind === "gold" ? 72 : 58;
  return box(
    tails[kind] + `<ellipse cx="185" cy="200" rx="105" ry="${ry}" fill="${body}"/>` +
    `<path d="M92 216Q185 ${222 + ry} 278 216 185 ${196 + ry} 92 216Z" fill="${belly}" opacity=".75"/>` +
    `<path d="M136 ${200 - ry / 2}Q152 200 136 ${200 + ry / 2}" stroke="${INK}" stroke-width="4" stroke-linecap="round" fill="none" opacity=".3"/>` +
    `<path d="M166 206Q202 216 192 248 172 236 166 206Z" fill="${fin}"/>` +
    `<circle cx="112" cy="188" r="14" fill="#fff"/><circle cx="110" cy="188" r="7.5" fill="${INK}"/>` +
    `<path d="M82 212Q90 216 96 212" stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"/>`,
  );
}

// A fish needs water, so anywhere it sits among the others it sits in a bowl.
const bowl = (theFish) => (x, y, size) =>
  `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 400 400">` +
  `<circle cx="200" cy="238" r="152" fill="${C.water}"/><path d="M62 180H338" stroke="#fff" stroke-width="5" opacity=".6"/>` +
  `<path d="M150 388Q138 330 158 300M250 388Q262 340 244 312" stroke="${C.leaf}" stroke-width="9" stroke-linecap="round" fill="none"/>` +
  theFish(95, 150, 210) + `<circle cx="258" cy="212" r="7" fill="none" stroke="#fff" stroke-width="3"/><circle cx="274" cy="190" r="4.5" fill="none" stroke="#fff" stroke-width="3"/>` +
  `<rect x="110" y="78" width="180" height="16" rx="8" fill="${C.deep}"/></svg>`;

// ---------- the cast ----------

const PETS = {
  1: dog({ fur: "#f1dfc0", ear: "#c98f5a", tag: C.terracotta }),
  2: dog({ fur: "#d9a05b", ear: "#b3763a", tongue: true, tag: C.deep }),
  3: dog({ fur: "#5b4336", ear: "#3f2e25", muzzle: "#d9b48a", ears: "point", tag: C.mustard }),
  4: cat({ fur: "#9aa0a6", eye: "#e3b95f", chest: "#c5c9cc" }),
  5: cat({ fur: "#3a332e", eye: "#a9c46c", muzzle: "#4a423c", inner: "#6a5f54" }),
  6: cat({ fur: "#d98b4a", stripes: "#b5652b", eye: "#7fa36a", chest: C.white }),
  7: bird({ body: "#e9cf58", belly: "#f3e28f", face: "#f0d862", wing: "#9bb35a", cheek: "#7fa7c9" }),
  8: bird({ body: "#7fae6a", belly: "#a9cc8e", face: "#f0a57f", wing: "#5d8c52", beak: "#e8d9b0", cheek: "#e37f62" }),
  9: rabbit({ fur: "#f3ead9", cheek: "#fffaf2", lop: true }),
  10: rabbit({ fur: "#a9805c", cheek: "#e6d2b8" }),
  11: fish({ body: "#5fa7a0", fin: "#e58a4a", kind: "guppy" }),
  12: fish({ body: "#c9503c", fin: "#e37f62", belly: "#f0b9a3", kind: "betta" }),
};
const corgi = dog({ fur: "#d99a55", ear: "#d99a55", ears: "point", patch: undefined, tag: C.deep });
const lab = dog({ fur: "#ecd9b4", ear: "#d3b785", tag: C.terracotta });
const siamese = cat({ fur: "#efe2cc", mask: "#5b4336", eye: "#7fb3d1", chest: C.white });
const kitten = cat({ fur: "#6a5546", stripes: "#3f2e25", eye: "#e3b95f", chest: "#e6d2b8" });

// ---------- scenes ----------

const svg = (w, h, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>\n`;
const ground = (w, h, base, floor) => `<rect width="${w}" height="${h}" fill="${base}"/>` + (floor ? `<rect y="${h * 0.84}" width="${w}" height="${h * 0.16}" fill="${floor}"/>` : "");
const arch = (cx, bottom, width, height, fill) =>
  `<path d="M${cx - width / 2} ${bottom}V${bottom - height + width / 2}a${width / 2} ${width / 2} 0 0 1 ${width} 0V${bottom}Z" fill="${fill}"/>`;
const water = (w, h, base) =>
  `<rect width="${w}" height="${h}" fill="${base}"/><rect y="${h * 0.86}" width="${w}" height="${h * 0.14}" fill="${C.sand}"/>` +
  [0.1, 0.2, 0.86].map((x, i) => `<path d="M${w * x} ${h * 0.88}q${-30 + i * 20} ${-h * 0.2} 0 ${-h * 0.34}t0 ${-h * 0.2}" stroke="${C.leaf}" stroke-width="${w / 50}" stroke-linecap="round" fill="none"/>`).join("") +
  [[0.72, 0.3, 14], [0.76, 0.2, 9], [0.3, 0.16, 11]].map(([x, y, r]) => `<circle cx="${w * x}" cy="${h * y}" r="${r * w / 800}" fill="none" stroke="#fff" stroke-width="${w / 200}" opacity=".8"/>`).join("");

// One animal in front of an arch: the catalogue tiles (800 x 600) and other single portraits.
function portrait(w, h, animal, { base, shape, floor, scale = 0.87 }) {
  const size = h * scale;
  return svg(w, h, ground(w, h, base, floor) + arch(w / 2, h * 0.84, size * 0.86, size * 0.98, shape) + animal((w - size) / 2, h - size, size));
}
const swim = (w, h, theFish, base, scale = 0.8) => svg(w, h, water(w, h, base) + theFish((w - h * scale) / 2, h * (1 - scale) / 2 - h * 0.04, h * scale));

const TILE = {
  1: { base: C.sage, shape: C.flour, floor: "#9fae8b" },
  2: { base: C.sky, shape: C.flour, floor: "#9fbcc0" },
  3: { base: C.mustard, shape: C.flour, floor: "#cba24a" },
  4: { base: C.blush, shape: C.flour, floor: "#d49f86" },
  5: { base: "#e9d9a8", shape: C.clay, floor: "#d3c18c" },
  6: { base: C.sage, shape: C.cream, floor: "#9fae8b" },
  7: { base: C.sky, shape: C.flour, floor: "#9fbcc0" },
  8: { base: C.cream, shape: C.mustard, floor: "#d6cab4" },
  9: { base: C.blush, shape: C.terracotta, floor: "#d49f86" },
  10: { base: C.sage, shape: C.flour, floor: "#9fae8b" },
};

const files = {};
for (let id = 1; id <= 10; id++) files[`pet-${id}`] = portrait(800, 600, PETS[id], TILE[id]);
files["pet-11"] = swim(800, 600, PETS[11], C.water);
files["pet-12"] = swim(800, 600, PETS[12], "#7fb4ba");

// What a pet gets after an image upload: a paw print, since the uploaded bytes are not kept.
files["uploaded"] = svg(800, 600, ground(800, 600, C.cream) + arch(400, 600, 420, 540, C.flour) +
  `<g fill="${C.terracotta}"><ellipse cx="400" cy="370" rx="92" ry="78"/><ellipse cx="290" cy="270" rx="38" ry="50" transform="rotate(-18 290 270)"/><ellipse cx="362" cy="212" rx="38" ry="52" transform="rotate(-6 362 212)"/><ellipse cx="438" cy="212" rx="38" ry="52" transform="rotate(6 438 212)"/><ellipse cx="510" cy="270" rx="38" ry="50" transform="rotate(18 510 270)"/></g>`);

// Shop page
files["art-hero"] = svg(1920, 1280, ground(1920, 1280, C.clay, "#8f3d25") + `<circle cx="560" cy="330" r="230" fill="${C.mustard}"/>` +
  arch(1450, 1075, 780, 990, "#e6b08a") + kitten(1000, 140, 900) +
  `<rect x="150" y="930" width="150" height="150" rx="10" fill="${C.terracotta}"/><path d="M225 930Q150 760 205 640M225 930Q300 770 262 660M225 930Q225 780 232 600" stroke="${C.leaf}" stroke-width="26" stroke-linecap="round" fill="none"/>`);
files["art-step-choose"] = svg(1040, 780, ground(1040, 780, C.cream, "#d6cab4") +
  [[190, C.sage, PETS[1]], [520, C.blush, PETS[4]], [850, C.sky, PETS[9]]].map(([cx, fill, a]) => arch(cx, 655, 280, 500, fill) + a(cx - 150, 355, 300)).join("") +
  `<rect x="40" y="655" width="960" height="18" rx="9" fill="${C.wood}"/>`);
files["art-step-order"] = svg(1040, 780, ground(1040, 780, C.sky, "#9fbcc0") + arch(520, 655, 520, 600, C.flour) + PETS[2](290, 120, 460) +
  `<path d="M250 470H790L750 720H290Z" fill="#c99a63"/><path d="M250 470H790L810 520H230Z" fill="#b3824d"/><rect x="460" y="570" width="120" height="78" rx="8" fill="${C.flour}"/><path d="M482 598H558M482 620H536" stroke="${INK}" stroke-width="7" stroke-linecap="round" opacity=".6"/>`);
files["art-step-home"] = svg(960, 720, ground(960, 720, C.mustard, "#cba24a") +
  `<rect x="80" y="90" width="250" height="300" rx="14" fill="${C.sky}"/><path d="M205 90V390M80 240H330" stroke="${C.flour}" stroke-width="14"/>` +
  `<ellipse cx="560" cy="640" rx="330" ry="52" fill="${C.terracotta}"/>` + lab(330, 150, 500));
files["art-lookup"] = svg(1200, 900, ground(1200, 900, C.sage, "#9fae8b") + arch(760, 756, 600, 700, C.flour) + siamese(470, 190, 620) +
  `<g transform="rotate(-8 250 480)"><rect x="140" y="300" width="230" height="360" rx="10" fill="${C.white}"/><path d="M175 360H335M175 410H335M175 460H290M175 540H335M175 590H260" stroke="${INK}" stroke-width="10" stroke-linecap="round" opacity=".45"/><circle cx="315" cy="600" r="22" fill="${C.terracotta}"/></g>`);
files["art-account"] = portrait(840, 1050, corgi, { base: C.blush, shape: C.flour, floor: "#d49f86", scale: 0.74 });
files["art-closing"] = svg(1400, 600, ground(1400, 600, C.blush, "#d49f86") +
  [PETS[1], PETS[6], PETS[7], PETS[10], bowl(PETS[11])].map((a, i) => arch(190 + i * 255, 504, 230, 400, i % 2 ? C.flour : "#f0d2c0") + a(45 + i * 255, 214, 290)).join(""));

// Staff page
files["art-manage-hero"] = svg(1200, 741, ground(1200, 741, "#37302a", INK) + arch(700, 622, 520, 560, C.mustard) + lab(450, 122, 500) +
  `<g transform="rotate(6 1010 330)"><rect x="930" y="200" width="170" height="250" rx="12" fill="${C.flour}"/><rect x="975" y="182" width="80" height="36" rx="8" fill="${C.terracotta}"/><path d="M958 262H1072M958 306H1072M958 350H1040M958 394H1072" stroke="${INK}" stroke-width="9" stroke-linecap="round" opacity=".5"/></g>`);

// Link preview image
files["share"] = svg(1200, 750, ground(1200, 750, C.clay, "#8f3d25") +
  [[250, PETS[1]], [600, kitten], [950, PETS[9]]].map(([cx, a], i) => arch(cx, 630, 300, 520, i === 1 ? C.mustard : "#e6b08a") + a(cx - 170, 290, 340)).join(""));

const out = new URL("./svg/", import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, text] of Object.entries(files)) writeFileSync(new URL(`${name}.svg`, out), text);
console.log(`${Object.keys(files).length} drawings written to art/svg`);
