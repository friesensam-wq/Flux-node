// Grainworld simulation engine.
//
// One rule set drives both the flat world and the planet. A world is a set of cells; each cell can ask for the
// cell above it (up), below it (dn) and S cells beside it (sd: 2 in the flat world, 4 on the planet). "Down" is
// toward the floor in the flat world and toward the core on the planet, so sand, water, fire, plants, animals
// and people follow the same rules in both. The planet works these out with arithmetic instead of tables, so it
// can hold millions of cells.
//
// Per cell: t = element id, m = a small counter whose meaning depends on the element (life left, growth left,
// heading, what a person carries...), v = a random variant (shade, flower colour, creature id), c = the tick it
// last moved (so nothing moves twice in one tick).

const DEFS = [
  ['EMPTY', 'Empty', null, 'empty', ['#000000']],
  // Earth
  ['SAND', 'Sand', 'earth', 'powder', ['#e8c872', '#dfbd63', '#f0d68a', '#d6b058'], { dens: 1.6, desc: 'Piles up, slides, turns to glass in fire.' }],
  ['DIRT', 'Soil', 'earth', 'powder', ['#7a5232', '#6b4528', '#86603b', '#5e3c22'], { dens: 1.7, sticky: 0.75, desc: 'Seeds sprout in it, grass spreads on it, water turns it to mud.' }],
  ['CLAY', 'Clay', 'earth', 'powder', ['#b86a4a', '#a85e40', '#c47a58'], { dens: 1.8, sticky: 0.9, desc: 'Sticky earth from riverbanks. Fire bakes it into brick.' }],
  ['GRAVEL', 'Gravel', 'earth', 'powder', ['#8d8a86', '#77736f', '#a19d98', '#686460'], { dens: 2.2, desc: 'Heavy pebbles. Sinks fast, never melts.' }],
  ['SNOW', 'Snow', 'earth', 'powder', ['#f4f8ff', '#e6eefc', '#ffffff', '#dde8f8'], { dens: 1.1, slow: 0.5, desc: 'Drifts down slowly and melts near anything warm.' }],
  ['SALT', 'Salt', 'earth', 'powder', ['#f2eeea', '#e4ddd8', '#fbfbfb'], { dens: 1.5, desc: 'Dissolves in water and melts ice.' }],
  ['ASH', 'Ash', 'earth', 'powder', ['#9a958f', '#86817c', '#aaa59f'], { dens: 0.9, desc: 'What fire leaves behind. Worms turn it into soil.' }],
  ['STONE', 'Stone', 'earth', 'solid', ['#7c7f8a', '#6e717c', '#8a8d97', '#646771'], { desc: 'Solid rock. People quarry it once they have tools.' }],
  ['ORE', 'Metal ore', 'earth', 'solid', ['#8a6f5e', '#7c7f8a', '#b8754a', '#6e717c'], { desc: 'Rock with metal in it. Smelt it with fire or lava to get metal.' }],
  ['COAL', 'Coal', 'earth', 'solid', ['#26262c', '#1c1c22', '#33333a'], { flam: 0.05, burn: 250, desc: 'Black rock that burns for a very long time. Fuels factories.' }],
  ['METAL', 'Metal', 'earth', 'solid', ['#a9b3bf', '#98a2ae', '#bac4cf', '#8f99a6'], { desc: 'Unbreakable. Carries lightning sparks along itself.' }],
  ['WOOD', 'Wood', 'earth', 'solid', ['#8a5a2b', '#7a4e24', '#976433', '#6f4520'], { flam: 0.08, burn: 90, ash: 1, desc: 'Burns slowly and leaves ash.' }],
  ['GLASS', 'Glass', 'earth', 'solid', ['#bfe6ef', '#cdeef5', '#b0dbe6'], { alpha: 150, desc: 'Clear. Acid cannot eat it.' }],
  ['ICE', 'Ice', 'earth', 'solid', ['#a8dcf5', '#bfe8fa', '#96d0ee'], { alpha: 230, desc: 'Freezes the water it touches, melts near heat.' }],
  // Liquids
  ['WATER', 'Water', 'liquid', 'liquid', ['#2d8fe0', '#2a86d6', '#3398ea'], { dens: 1, alpha: 205, flow: 6, desc: 'Flows, puts out fire, makes things grow.' }],
  ['SALTWATER', 'Sea water', 'liquid', 'liquid', ['#2a9fc4', '#2794b7', '#30a8cc'], { dens: 1.1, alpha: 205, flow: 6, desc: 'Heavier than fresh water. Boils down to salt.' }],
  ['OIL', 'Oil', 'liquid', 'liquid', ['#3b2a1e', '#46321f', '#33251a'], { dens: 0.8, alpha: 235, flow: 4, flam: 0.5, burn: 30, desc: 'Floats on water and burns hot.' }],
  ['LAVA', 'Lava', 'liquid', 'liquid', ['#ff5a1f', '#ff7a29', '#e8401a', '#ff9a3a'], { dens: 2.5, flow: 2, visc: 0.7, glow: 1, desc: 'Sets things alight, boils water and cools into stone.' }],
  ['ACID', 'Acid', 'liquid', 'liquid', ['#8cff3a', '#7aee2c', '#a2ff5c'], { dens: 1.05, alpha: 220, flow: 4, glow: 0.3, desc: 'Eats almost anything except glass and metal.' }],
  ['MUD', 'Mud', 'liquid', 'liquid', ['#5b3d24', '#4f3420', '#664629'], { dens: 1.8, flow: 1, visc: 0.85, desc: 'Thick and slow. Dries into soil.' }],
  ['HONEY', 'Honey', 'liquid', 'liquid', ['#f2a922', '#e09a1a', '#f7b73a'], { dens: 1.4, alpha: 230, flow: 1, visc: 0.92, desc: 'Very slow. Bees make it, ants and people love it.' }],
  // Fire and sky
  ['FIRE', 'Fire', 'air', 'gas', ['#ffdf5a', '#ffa62b', '#ff6a1f', '#e83a14'], { dens: -0.5, glow: 1, desc: 'Flickers upward and spreads to anything that burns.' }],
  ['STEAM', 'Steam', 'air', 'gas', ['#d6e6f2', '#c8dcec'], { dens: -1, alpha: 120, desc: 'Rises and gathers into rain clouds.' }],
  ['SMOKE', 'Smoke', 'air', 'gas', ['#4c4a52', '#5a5860', '#403e46'], { dens: -0.8, alpha: 150, desc: 'Drifts up and fades.' }],
  ['GAS', 'Swamp gas', 'air', 'gas', ['#a6c96a', '#94b85a'], { dens: -1.2, alpha: 110, flam: 1, desc: 'Floats up. One spark and it goes off.' }],
  ['CLOUD', 'Cloud', 'air', 'cloud', ['#eef2f8', '#dfe6ef', '#f8fafd'], { dens: -2, alpha: 215, desc: 'Drifts and rains (or snows, in snowy weather).' }],
  ['LIGHTNING', 'Lightning', 'air', 'bolt', ['#fffbd1', '#d9f2ff'], { glow: 1, desc: 'Strikes down, sets fires, fuses sand into glass, runs through metal.' }],
  ['GUNPOWDER', 'Gunpowder', 'air', 'powder', ['#4a4a52', '#3b3b42', '#5a5960'], { dens: 1.5, flam: 1, desc: 'A small explosion waiting for a spark.' }],
  ['TNT', 'TNT', 'air', 'solid', ['#d8322f', '#c22a28', '#e04440'], { flam: 1, desc: 'A big explosion waiting for a spark.' }],
  // Plants
  ['SEED', 'Flower seeds', 'plants', 'powder', ['#b98a3c', '#a87a30', '#c99a4a'], { dens: 1.2, flam: 0.3, burn: 4, desc: 'Lands on soil near water, sprouts and blooms.' }],
  ['SAPLING', 'Tree seeds', 'plants', 'powder', ['#6f9a3a', '#5f8a30', '#7caa44'], { dens: 1.2, flam: 0.3, burn: 4, desc: 'Grows a trunk and a leafy crown on soil.' }],
  ['GRASS', 'Grass', 'plants', 'plant', ['#5cc84a', '#4fb23f', '#6ad656', '#46a83a'], { flam: 0.4, burn: 6, desc: 'Creeps across soil, faster near water. Deer and rabbits graze it.' }],
  ['BUSH', 'Berry bush', 'plants', 'plant', ['#2f7a34', '#3a8a3c', '#276a2c'], { flam: 0.3, burn: 12, desc: 'Grows berries that animals and people eat. Spreads on soil.' }],
  ['CACTUS', 'Cactus', 'plants', 'plant', ['#4a9a4a', '#3f8a40', '#58aa56'], { flam: 0.1, burn: 20, desc: 'Grows tall on sand where nothing else will.' }],
  ['MUSHROOM', 'Mushrooms', 'plants', 'plant', ['#c8402e', '#e8d8c0', '#a8784a', '#d85a3a'], { flam: 0.2, burn: 4, desc: 'Pop up on soil and wood in the shade and at night.' }],
  ['VINE', 'Vine', 'plants', 'plant', ['#3c9a52', '#2f8a45', '#48aa5e'], { flam: 0.3, burn: 10, desc: 'Hangs from whatever it touches and grows down.' }],
  ['KELP', 'Kelp', 'plants', 'plant', ['#2fa36a', '#3bb878', '#268a59'], { flam: 0.1, burn: 8, desc: 'Grows up through water from the bottom. Fish nibble it.' }],
  ['CORAL', 'Coral', 'plants', 'plant', ['#ff7a8a', '#ff9a4a', '#b07cff', '#ffd23f'], { desc: 'Branches slowly across the sea floor in salt water.' }],
  // Animals
  ['ANT', 'Ants', 'animals', 'critter', ['#2a1a14', '#3a2418', '#b8341f'], { flam: 0.6, burn: 3, desc: 'Dig tunnels, carry soil to the surface, eat honey and multiply.' }],
  ['WORM', 'Worms', 'animals', 'critter', ['#e88a9a', '#d9788a', '#f09aa8'], { flam: 0.5, burn: 3, desc: 'Burrow through soil and turn sand and ash into soil.' }],
  ['BEE', 'Bees', 'animals', 'critter', ['#ffd23f', '#2a2016'], { flam: 0.8, burn: 2, desc: 'Visit flowers, then scatter seeds and drip honey.' }],
  ['FIREFLY', 'Fireflies', 'animals', 'critter', ['#f6ff7a', '#e2ff4a'], { flam: 0.8, burn: 2, glow: 1, desc: 'Drift around and blink, brightest at night.' }],
  ['FISH', 'Fish', 'animals', 'critter', ['#ff8a3a', '#ffb03a', '#ff6a5a', '#6ad0ff'], { flam: 0.3, burn: 3, desc: 'Swim in water, eat kelp and breed.' }],
  ['FROG', 'Frogs', 'animals', 'critter', ['#5ab83a', '#4aa030', '#7acc4a'], { flam: 0.4, burn: 3, desc: 'Hop along shores and catch insects. Need water nearby.' }],
  ['RABBIT', 'Rabbits', 'animals', 'critter', ['#d8c8b0', '#b8a48a', '#f0e6d8'], { flam: 0.6, burn: 3, desc: 'Graze grass and flowers and multiply quickly.' }],
  ['DEER', 'Deer', 'animals', 'critter', ['#a86a3a', '#946030', '#b87a48'], { flam: 0.5, burn: 4, desc: 'Roam grassland eating grass, leaves and berries.' }],
  ['WOLF', 'Wolves', 'animals', 'critter', ['#6a6a72', '#7c7c84', '#58585e'], { flam: 0.5, burn: 4, desc: 'Hunt rabbits and deer. Starve if there is nothing to catch.' }],
  ['BIRD', 'Birds', 'animals', 'critter', ['#3a6ad8', '#e8483a', '#f0f0f0', '#2a2a30'], { flam: 0.7, burn: 2, desc: 'Fly over the land eating seeds, berries and insects.' }],
  // People and what they build
  ['PERSON', 'People', 'people', 'critter', ['#e8b48a', '#c68a5a', '#8a5a3a', '#f0c8a0'], { flam: 0.5, burn: 4, desc: 'Start as hunter-gatherers. As they learn they farm, mine, smelt, build towns and reach the Industrial Revolution, using whatever is around them.' }],
  ['CROP', 'Wheat', 'people', 'plant', ['#6ab83a', '#e8c040'], { flam: 0.5, burn: 4, desc: 'A field crop. Turns gold when ripe; people harvest it.' }],
  ['CAMPFIRE', 'Campfire', 'people', 'solid', ['#ff9a3a', '#ffcf5a', '#e8601a'], { glow: 1, desc: 'Burns as long as someone feeds it wood.' }],
  ['LOGWALL', 'Log wall', 'people', 'solid', ['#9a6a38', '#8a5c30', '#a87842'], { flam: 0.06, burn: 80, ash: 1, desc: 'Timber for huts and cabins.' }],
  ['THATCH', 'Thatch', 'people', 'solid', ['#d8b85a', '#c8a84a', '#e4c86a'], { flam: 0.3, burn: 10, ash: 1, desc: 'A straw roof.' }],
  ['ADOBE', 'Mud brick', 'people', 'solid', ['#c89a6a', '#b88a5a', '#d4a878'], { desc: 'Sun-dried earth bricks.' }],
  ['SNOWBLOCK', 'Snow block', 'people', 'solid', ['#e8f2ff', '#dce8f8', '#f4f8ff'], { desc: 'Packed snow for igloos. Melts near heat.' }],
  ['STONEWALL', 'Stone wall', 'people', 'solid', ['#9aa0ae', '#8a909e', '#aab0bc'], { desc: 'Cut stone blocks.' }],
  ['BRICK', 'Brick', 'people', 'solid', ['#b8503a', '#a84630', '#c45c44'], { desc: 'Fired clay brick.' }],
  ['ROOF', 'Roof tiles', 'people', 'solid', ['#8a2a2a', '#9a3430', '#7a2424'], { desc: 'Tiled roofs for towns.' }],
  ['ROAD', 'Road', 'people', 'solid', ['#5a5a60', '#505056', '#64646a'], { desc: 'Paved paths where people walk most.' }],
  ['LAMP', 'Lamp', 'people', 'solid', ['#fff1a8', '#ffe27a'], { glow: 1, desc: 'Lights the streets at night.' }],
  ['FURNACE', 'Furnace', 'people', 'solid', ['#ff7a2a', '#7c7f8a'], { glow: 0.8, desc: 'A stone furnace for smelting ore into metal.' }],
  ['FACTORY', 'Factory', 'people', 'solid', ['#4a3a38', '#3a2e2c', '#5a4844'], { desc: 'Burns coal to make goods, and lots of smoke.' }],
  ['CONCRETE', 'Concrete', 'people', 'solid', ['#b4b2ac', '#a8a6a0', '#bebcb6', '#9e9c96'], { desc: 'Poured stone for modern towers and bridges.' }],
  ['WINDOW', 'Window', 'people', 'solid', ['#ffe39a', '#7fb4e8', '#5a8cc8', '#ffd27a', '#8ec4f0', '#3a6aa8', '#fff0b8', '#6a9ad8'], { glow: 0.7, desc: 'Glass panes of towers and skyscrapers, some lit from inside.' }],
  ['ASPHALT', 'Asphalt', 'people', 'solid', ['#2e2e32', '#34343a', '#28282c'], { desc: 'Smooth dark streets of a modern city.' }],
  // Strange
  ['CLONE', 'Cloner', 'magic', 'solid', ['#c9a63a', '#b8952a', '#d8b54a'], { desc: 'Copies the first thing that touches it, forever.' }],
  ['VOID', 'Void', 'magic', 'solid', ['#1a0b2a', '#241036', '#2e1442'], { glow: 0.2, desc: 'Swallows anything that touches it.' }],
  ['VIRUS', 'Virus', 'magic', 'solid', ['#c23aff', '#a92ee0', '#d65cff'], { flam: 1, burn: 2, glow: 0.6, desc: 'Infects whatever it touches, then dies off. Fire cures it.' }],
  // Made by the simulation, not in the palette
  ['EMBER', 'Ember', null, 'solid', ['#ff7a2a', '#ffb347', '#d94a1a'], { glow: 1 }],
  ['STEM', 'Stem', null, 'plant', ['#5aa83a', '#4d9631', '#66b844'], { flam: 0.3, burn: 6 }],
  ['LEAF', 'Leaf', null, 'plant', ['#3f9a3c', '#4fb048', '#348a35', '#5cbf4f'], { flam: 0.3, burn: 6 }],
  ['FLOWER', 'Flower', null, 'plant', ['#ff6fa8', '#ffd23f', '#b07cff', '#ff7a4a', '#ffffff', '#5ec8ff'], { flam: 0.4, burn: 4 }],
  ['TRUNK', 'Trunk', null, 'plant', ['#6e4422', '#7c4d27', '#5f3a1d'], { flam: 0.06, burn: 120, ash: 1 }],
  ['BOLT', 'Bolt', null, 'gas', ['#fffbd1', '#cfeeff'], { dens: -3, glow: 1 }],
];

export const T = {};
export const EL = DEFS.map(([key, name, cat, kind, cols, x = {}], id) => {
  T[key] = id;
  return { id, key, name, cat, kind, cols, dens: 0, alpha: 255, flam: 0, burn: 0, glow: 0, ...x };
});
export const NT = EL.length;

const KIND = EL.map((e) => e.kind);
const DENS = Float32Array.from(EL, (e) => e.dens);
const FLAM = Float32Array.from(EL, (e) => e.flam);
const tab = (keys) => {
  const a = new Uint8Array(NT);
  for (const k of keys) a[T[k]] = 1;
  return a;
};
const FLUID = Uint8Array.from(EL, (e) => (e.kind === 'liquid' || e.kind === 'gas' || e.kind === 'empty' ? 1 : 0));
const LIQ = Uint8Array.from(EL, (e) => (e.kind === 'liquid' ? 1 : 0));
const GASK = Uint8Array.from(EL, (e) => (e.kind === 'gas' || e.kind === 'cloud' ? 1 : 0));
const CRITTER = Uint8Array.from(EL, (e) => (e.kind === 'critter' ? 1 : 0));
const PLANT = Uint8Array.from(EL, (e) => (e.kind === 'plant' ? 1 : 0));
const WET = tab(['WATER', 'SALTWATER', 'MUD']);
const SOILY = tab(['DIRT', 'MUD', 'GRASS', 'CLAY']);
const TOUGH = tab(['EMPTY', 'GLASS', 'METAL', 'VOID', 'CLONE', 'ACID', 'BOLT', 'LIGHTNING']);
// what people build (so they can recognise their own towns)
export const BUILT = tab(['CAMPFIRE', 'LOGWALL', 'THATCH', 'ADOBE', 'SNOWBLOCK', 'STONEWALL', 'BRICK', 'ROOF', 'LAMP', 'FURNACE', 'FACTORY', 'ROAD', 'CONCRETE', 'WINDOW', 'ASPHALT']);
const WALL = tab(['LOGWALL', 'ADOBE', 'SNOWBLOCK', 'STONEWALL', 'BRICK', 'GLASS', 'METAL', 'FACTORY', 'CONCRETE', 'WINDOW']);
const FIRELIKE = tab(['FIRE', 'EMBER', 'LAVA', 'CAMPFIRE', 'FURNACE']);
const FOODISH = tab(['BUSH', 'CROP', 'RABBIT', 'DEER', 'FISH', 'MUSHROOM']);
// solids with no rule of their own (stone, ore, walls...): the step loops skip them
const ACTIVE_SOLID = ['EMBER', 'CAMPFIRE', 'FURNACE', 'FACTORY', 'LAMP', 'ICE', 'METAL', 'CLONE', 'VOID', 'VIRUS', 'SNOWBLOCK'];
const RAIN = 201; // counter value that marks a falling raindrop on the planet
export const INERT = new Uint8Array(EL.length);
EL.forEach((e) => { if (e.kind === 'solid' && !ACTIVE_SOLID.includes(e.key)) INERT[e.id] = 1; });
INERT[0] = 1;
export const KINDS = { FLUID, LIQ, GASK, CRITTER, PLANT, BUILT };

const {
  EMPTY, SAND, DIRT, CLAY, GRAVEL, SNOW, SALT, ASH, STONE, ORE, COAL, METAL, WOOD, GLASS, ICE, WATER, SALTWATER, OIL,
  LAVA, ACID, MUD, HONEY, FIRE, STEAM, SMOKE, GAS, CLOUD, LIGHTNING, GUNPOWDER, TNT, SEED, SAPLING, GRASS, BUSH,
  CACTUS, MUSHROOM, VINE, KELP, CORAL, ANT, WORM, BEE, FIREFLY, FISH, FROG, RABBIT, DEER, WOLF, BIRD, PERSON, CROP,
  CAMPFIRE, LOGWALL, THATCH, ADOBE, SNOWBLOCK, STONEWALL, BRICK, ROOF, ROAD, LAMP, FURNACE, FACTORY, CLONE, VOID,
  VIRUS, EMBER, STEM, LEAF, FLOWER, TRUNK, BOLT,
} = T;

// Ages of a people. Each needs enough knowledge (earned by gathering, hunting, building, farming, mining,
// smelting) and enough people.
export const ERAS = [
  { name: 'Stone Age', xp: 0, pop: 0, homes: 0, text: 'Hunter-gatherers: they forage, hunt, light campfires and build log huts with thatch roofs.' },
  { name: 'Farming Age', xp: 400, pop: 10, homes: 4, text: 'They have learned to farm. Wheat fields and bigger mud-brick houses with pitched thatch roofs.' },
  { name: 'Bronze & Iron Age', xp: 1800, pop: 16, homes: 9, text: 'They quarry stone, mine ore and coal, and smelt metal. Stone houses with glass windows and furnaces.' },
  { name: 'Middle Ages', xp: 5000, pop: 24, homes: 15, text: 'Tall brick town houses with tiled roofs, paved roads and lamps at night.' },
  { name: 'Industrial Revolution', xp: 11000, pop: 34, homes: 22, text: 'Brick factories with smoking chimneys and apartment blocks. The town keeps growing.' },
  { name: 'Modern Age', xp: 24000, pop: 44, homes: 30, text: 'Electricity, cars and concrete. Towers of concrete and steel rise over asphalt streets with streetlights.' },
  { name: 'Information Age', xp: 45000, pop: 56, homes: 38, text: 'Computers and the internet. Glass skyscrapers reach into the clouds and glitter at night.' },
];

// What each age builds. Offsets: a and b across the ground (the flat world only has a), h up from the ground.
const P_CLEAR = -1, P_FOUND = -2;
export function newCiv() {
  return { xp: 0, era: 0, events: [], built: 0, sites: [], projects: [] };
}
function makePlan(era, n, cold, room = 99) {
  let P = [
    { name: 'Log hut', Ra: 1, Rb: 1, wall: T.LOGWALL, wallH: 1, roof: T.THATCH, pitch: true },
    { name: 'Mud-brick house', Ra: 2, Rb: 2, wall: T.ADOBE, wallH: 2, roof: T.THATCH, pitch: true },
    { name: 'Stone house', Ra: 2, Rb: 2, wall: T.STONEWALL, wallH: 3, roof: T.THATCH, pitch: true, windows: true, furnace: true },
    { name: 'Brick town house', Ra: 3, Rb: 2, wall: T.BRICK, wallH: 4, roof: T.ROOF, pitch: true, windows: true, road: true },
    { name: 'Factory', Ra: 3, Rb: 3, wall: T.BRICK, wallH: 4, roof: T.ROOF, pitch: false, windows: true, chimney: true, road: true },
    { name: 'Concrete tower', Ra: 2, Rb: 2, wall: T.CONCRETE, wallH: 9, roof: T.CONCRETE, pitch: false, windows: 'bands', road: T.ASPHALT },
    { name: 'Glass skyscraper', Ra: 2, Rb: 2, wall: T.METAL, wallH: 12, roof: T.METAL, pitch: false, windows: 'curtain', road: T.ASPHALT, antenna: true },
  ][era];
  if (era === 4 && n % 2 === 1) P = { name: 'Apartment block', Ra: 2, Rb: 2, wall: T.BRICK, wallH: 7, roof: T.ROOF, pitch: true, windows: true, road: true };
  if (era === 5 && n % 3 === 1) P = { name: 'Office block', Ra: 3, Rb: 2, wall: T.CONCRETE, wallH: 6, roof: T.CONCRETE, pitch: false, windows: 'bands', road: T.ASPHALT };
  if (era === 6 && n % 3 === 1) P = { name: 'Glass office tower', Ra: 3, Rb: 3, wall: T.METAL, wallH: 9, roof: T.METAL, pitch: false, windows: 'curtain', road: T.ASPHALT };
  if (era === 6 && n % 3 === 2) P = { name: 'Concrete tower', Ra: 2, Rb: 2, wall: T.CONCRETE, wallH: 10, roof: T.CONCRETE, pitch: false, windows: 'bands', road: T.ASPHALT };
  if (era === 0 && cold) P = { ...P, name: 'Igloo', wall: T.SNOWBLOCK, roof: T.SNOWBLOCK };
  // towers are cut down to fit under the sky
  const extra = (P.pitch ? P.Ra + 1 : 1) + (P.chimney ? 6 : 0) + (P.antenna ? 3 : 0);
  if (P.wallH + extra > room) {
    const want = P.wallH;
    P = { ...P, wallH: room - extra };
    if (P.wallH < Math.min(want, 3)) return null;
  }
  const { Ra, Rb, wallH } = P;
  const out = [];
  for (let h = -2; h <= -1; h++) for (let a = -Ra; a <= Ra; a++) for (let b = -Rb; b <= Rb; b++) out.push([a, b, h, P_FOUND]);
  out.push([Ra + 1, 0, -1, P_FOUND]);
  for (let h = 0; h < wallH; h++) for (let a = -Ra; a <= Ra; a++) for (let b = -Rb; b <= Rb; b++) if (Math.abs(a) < Ra && Math.abs(b) < Rb) out.push([a, b, h, P_CLEAR]);
  for (let h = 0; h < Math.min(2, wallH + 1); h++) out.push([Ra + 1, 0, h, P_CLEAR]);
  for (let h = 0; h < wallH; h++)
    for (let a = -Ra; a <= Ra; a++)
      for (let b = -Rb; b <= Rb; b++) {
        if (Math.abs(a) < Ra && Math.abs(b) < Rb) continue;
        const corner = Math.abs(a) === Ra && Math.abs(b) === Rb;
        let type = P.wall;
        if (a === Ra && b === 0 && h < Math.min(2, wallH)) type = P_CLEAR; // the door
        else if (P.windows === 'curtain' && !corner && h >= 1) type = T.WINDOW;
        else if (P.windows === 'bands' && !corner && h >= 1 && h % 3 !== 0) type = T.WINDOW;
        else if (P.windows === true && !corner && h % 2 === 1 && h < wallH && (a + b) % 2 === 0) type = T.GLASS;
        out.push([a, b, h, type]);
      }
  if (P.pitch) {
    for (let st = 0; Ra - st >= 0; st++) {
      const ra = Ra - st, h = wallH + st;
      for (let a = -Ra; a <= Ra; a++)
        for (let b = -Rb; b <= Rb; b++) {
          const aa = Math.abs(a);
          if (st === 0 || aa === ra) out.push([a, b, h, P.roof]);
          else if (aa < ra && Math.abs(b) === Rb) out.push([a, b, h, P.wall]); // gable ends
        }
    }
  } else for (let a = -Ra; a <= Ra; a++) for (let b = -Rb; b <= Rb; b++) out.push([a, b, wallH, P.roof]);
  if (P.furnace) out.push([Ra + 1, Rb, -1, P_FOUND], [Ra + 1, Rb, 0, T.FURNACE]);
  if (P.antenna) for (let h = wallH + 1; h <= wallH + 2; h++) out.push([0, 0, h, h === wallH + 2 ? T.LAMP : T.METAL]);
  if (P.road) {
    for (let a = Ra + 1; a <= Ra + 4; a++) out.push([a, 0, -1, P.road === true ? T.ROAD : P.road]);
    out.push([Ra + 1, 1, -1, P_FOUND], [Ra + 1, 1, 0, T.LAMP]);
  }
  if (P.chimney) {
    for (let h = wallH + 1; h < wallH + 5; h++) out.push([-Ra, -Rb, h, T.BRICK]);
    out.push([-Ra, -Rb, wallH + 5, T.FACTORY]);
    out.push([-1, 0, 0, T.FACTORY], [1, 0, 0, T.METAL]);
  }
  return { name: P.name, Ra, Rb, top: out.reduce((x, e) => Math.max(x, e[2]), 0), list: out };
}
// what a person carries (3 bits): nothing, wood, stone, snow, earth, sand, ore, coal
const C_NONE = 0, C_WOOD = 1, C_STONE = 2, C_SNOW = 3, C_EARTH = 4, C_SAND = 5, C_ORE = 6, C_COAL = 7;

const rnd = Math.random;
const ri = (n) => (Math.random() * n) | 0;

export class World {
  constructor(n, S) {
    this.n = n;
    this.S = S;
    this.t = new Uint8Array(n);
    this.m = new Uint8Array(n);
    this.v = new Uint8Array(n);
    this.c = new Uint8Array(n);
    this.tick = 0;
    this.tb = 0;
    this.counts = new Uint32Array(NT);
    this.flowers = new Int32Array(4096);
    this.nFlowers = 0;
    this.weather = 'clear'; // clear | rain | snow | storm
    this.sun = 1;
    this.pending = [];
    this.scale = 1; // plant heights, crown sizes and blasts scale with the world's detail
    this.fallSteps = 1;
    this.hd = 0;
    this.civ = newCiv();
  }

  // neighbour API; the flat world and the planet each provide these
  up(i) { return -1; }
  dn(i) { return -1; }
  sd(i, s) { return -1; }
  dist2(a, b) { return 0; }
  touch(i) {}
  touchAll() {}
  spawnTop() { return -1; }
  light() { return this.sun; }

  set(i, type, meta = 0) {
    this.t[i] = type;
    this.m[i] = meta;
    this.v[i] = ri(256);
    this.c[i] = this.tb;
    this.touch(i);
  }

  // Put a fresh element down (from the brush or a scene), with the starting counter it needs.
  place(i, type) {
    const sc = this.scale;
    const meta =
      type === VINE ? Math.min(250, Math.round((10 + ri(25)) * sc))
      : type === KELP ? Math.min(250, Math.round((5 + ri(14)) * sc))
      : type === CACTUS ? Math.max(2, Math.min(250, Math.round((3 + ri(5)) * sc)))
      : type === CORAL ? 3 + ri(6)
      : type === ICE ? 3
      : type === FIRE ? 20 + ri(25)
      : type === STEAM || type === SMOKE ? 60 + ri(60)
      : type === CLOUD ? 1 + ri(3)
      : type === LIGHTNING ? 200
      : type === CAMPFIRE ? 250
      : type === FACTORY ? 200
      : type === BUSH ? ri(200)
      : CRITTER[type] ? ri(this.S)
      : 0;
    this.set(i, type, meta);
  }

  clear() {
    this.t.fill(0);
    this.m.fill(0);
    this.civ = newCiv();
    this.touchAll();
  }

  snapshot() {
    return { t: this.t.slice(), m: this.m.slice(), v: this.v.slice(), civ: JSON.parse(JSON.stringify({ ...this.civ, events: [] })) };
  }

  restore(s) {
    this.t.set(s.t);
    this.m.set(s.m);
    this.v.set(s.v);
    if (s.civ) this.civ = { ...newCiv(), ...s.civ, events: [] };
    this.touchAll();
  }

  swap(i, j) {
    const { t, m, v, c } = this;
    let x = t[i];
    t[i] = t[j];
    t[j] = x;
    x = m[i];
    m[i] = m[j];
    m[j] = x;
    x = v[i];
    v[i] = v[j];
    v[j] = x;
    c[i] = c[j] = this.tb;
    this.touch(i);
    this.touch(j);
  }

  nb(i) {
    const r = ri(this.S + 2);
    return r === 0 ? this.up(i) : r === 1 ? this.dn(i) : this.sd(i, r - 2);
  }

  side(i) {
    return this.sd(i, ri(this.S));
  }

  allNb(i) {
    const out = [this.up(i), this.dn(i)];
    for (let s = 0; s < this.S; s++) out.push(this.sd(i, s));
    return out;
  }

  sinks(a, b) {
    return b === EMPTY || (FLUID[b] === 1 && DENS[a] > DENS[b]);
  }

  rises(a, b) {
    return b === EMPTY || (FLUID[b] === 1 && b !== a && DENS[a] < DENS[b] && b !== FIRE && b !== BOLT);
  }

  fall(i, a) {
    let cur = i;
    let moved = -1;
    for (let k = 0; k < this.fallSteps; k++) {
      const d = this.dn(cur);
      if (d < 0 || !this.sinks(a, this.t[d])) break;
      this.swap(cur, d);
      cur = moved = d;
    }
    return moved;
  }

  slide(i, a) {
    const { S, t } = this;
    const o = ri(S);
    for (let k = 0; k < S; k++) {
      const n = this.sd(i, (o + k) % S);
      if (n < 0 || !FLUID[t[n]]) continue;
      const d = this.dn(n);
      if (d >= 0 && this.sinks(a, t[d])) {
        this.swap(i, d);
        return d;
      }
    }
    return -1;
  }

  flow(i, a, steps) {
    const { S, t } = this;
    let cur = i;
    let s = ri(S);
    for (let k = 0; k < steps; k++) {
      const n = this.sd(cur, s);
      if (n < 0 || !(t[n] === EMPTY || (FLUID[t[n]] && DENS[t[n]] < DENS[a]))) {
        if (k > 0) break;
        s = ri(S);
        continue;
      }
      this.swap(cur, n);
      cur = n;
      const d = this.dn(cur);
      if (d >= 0 && this.sinks(a, t[d])) break;
    }
    return cur;
  }

  rise(i, a) {
    const u = this.up(i);
    if (u < 0) return -2;
    if (this.rises(a, this.t[u])) {
      this.swap(i, u);
      return u;
    }
    const n = this.side(i);
    if (n >= 0) {
      const un = this.up(n);
      if (un >= 0 && this.rises(a, this.t[un]) && FLUID[this.t[n]]) {
        this.swap(i, un);
        return un;
      }
      if (this.rises(a, this.t[n]) && rnd() < 0.5) {
        this.swap(i, n);
        return n;
      }
    }
    return -1;
  }

  ignite(j) {
    const tj = this.t[j];
    const f = FLAM[tj];
    if (!f || rnd() > f) return false;
    if (tj === GUNPOWDER) this.pending.push([j, 3]);
    else if (tj === TNT) this.pending.push([j, 9]);
    else if (tj === GAS) this.pending.push([j, 2]);
    else if (tj === OIL) {
      this.set(j, FIRE, 40 + ri(30));
      return true;
    } else if (tj === VIRUS || CRITTER[tj]) {
      this.set(j, FIRE, 10 + ri(10));
      return true;
    } else {
      const e = EL[tj];
      this.set(j, EMBER, Math.min(250, e.burn + ri(e.burn)));
      this.v[j] = e.ash ? 1 : 0;
      return true;
    }
    this.t[j] = FIRE;
    this.m[j] = 10;
    this.touch(j);
    return true;
  }

  // Warmth reaching cell j. power 1 = fire or lava, 2 = the heat brush.
  heat(j, power) {
    const tj = this.t[j];
    switch (tj) {
      case WATER:
        if (rnd() < power * 0.5) this.set(j, STEAM, 60 + ri(60));
        return;
      case SALTWATER:
        if (rnd() < power * 0.4) this.set(j, rnd() < 0.3 ? SALT : STEAM, 60 + ri(60));
        return;
      case ICE:
      case SNOW:
      case SNOWBLOCK:
        if (rnd() < power * 0.5) this.set(j, WATER);
        return;
      case MUD:
        if (rnd() < power * 0.1) this.set(j, DIRT);
        return;
      case CLAY:
        if (rnd() < power * 0.05) this.set(j, BRICK);
        return;
      case SAND:
        if (rnd() < power * 0.03) this.set(j, GLASS);
        return;
      case ORE:
        if (rnd() < power * 0.01) this.set(j, METAL);
        return;
      case STONE:
        if (power > 1 && rnd() < 0.05) this.set(j, LAVA);
        return;
      case HONEY:
        if (rnd() < power * 0.05) this.set(j, FIRE, 20);
        return;
      default:
        if (FLAM[tj]) this.ignite(j);
    }
  }

  chill(j, power) {
    const tj = this.t[j];
    if (tj === WATER || tj === SALTWATER) {
      if (rnd() < power) this.set(j, ICE, 0);
    } else if (tj === LAVA) {
      if (rnd() < power) this.set(j, STONE);
    } else if (tj === STEAM) {
      if (rnd() < power) this.set(j, WATER);
    } else if (tj === FIRE || tj === BOLT) {
      this.set(j, EMPTY);
    } else if (tj === EMBER) {
      this.set(j, this.v[j] ? ASH : EMPTY);
    } else if (tj === MUD) {
      if (rnd() < power * 0.3) this.set(j, ICE, 0);
    } else if (tj === CAMPFIRE) {
      this.set(j, ASH);
    }
  }

  // breadth-first walk over all neighbours up to graph distance r; fn(i, d) returns false to stop spreading there
  around(i0, r, fn) {
    const seen = new Map([[i0, 0]]);
    const q = [i0];
    for (let h = 0; h < q.length; h++) {
      const i = q[h];
      const d = seen.get(i);
      if (fn(i, d) === false || d >= r) continue;
      for (const j of this.allNb(i)) {
        if (j >= 0 && !seen.has(j)) {
          seen.set(j, d + 1);
          q.push(j);
        }
      }
    }
  }

  explode(i0, r) {
    const { t } = this;
    r = Math.max(1, Math.round(r * this.scale));
    this.around(i0, r, (i, d) => {
      const ti = t[i];
      if (ti === METAL || ti === VOID || ti === CLONE) return false;
      if (i !== i0 && (ti === TNT || ti === GUNPOWDER || ti === GAS)) {
        this.pending.push([i, ti === TNT ? 9 : ti === GAS ? 2 : 3]);
        this.set(i, FIRE, 20);
      } else if (WET[ti] && ti !== MUD) {
        this.set(i, STEAM, 40 + ri(40));
      } else if (ti !== GLASS || rnd() < 0.5) {
        if (d < r * 0.6 || rnd() < 0.6) this.set(i, FIRE, 8 + ri(20));
        else if (ti === EMPTY || FLUID[ti]) this.set(i, SMOKE, 30 + ri(40));
        else if (rnd() < 0.5) this.set(i, ti === STONE || ti === GRAVEL ? GRAVEL : ASH);
      }
    });
  }

  // Fill empty cells around i (up to distance r) with type, each with probability p.
  sprout(i0, type, r, p, v) {
    const { t } = this;
    this.around(i0, r, (i) => {
      if (i !== i0 && t[i] === EMPTY && rnd() < p) {
        this.set(i, type);
        if (v !== undefined) this.v[i] = v;
      }
      return i === i0 || t[i] === EMPTY || t[i] === type;
    });
  }

  // Is something matching test close to i? A short random walk: cheap and probabilistic.
  near(i, test, steps = 4) {
    let cur = i;
    for (let k = 0; k < steps; k++) {
      cur = this.nb(cur);
      if (cur < 0) return false;
      if (test(this.t[cur])) return true;
    }
    return false;
  }

  // flat-world tick: every cell, bottom row first, alternating direction
  step() {
    this.beginTick();
    const { t, c, counts } = this;
    const tb = this.tb;
    counts.fill(0);
    this.nFlowers = 0;
    const order = this.orders[this.tick & 1];
    for (let k = 0, n = order.length; k < n; k++) {
      const i = order[k];
      const a = t[i];
      if (a === EMPTY) continue;
      counts[a]++;
      if (a === FLOWER && this.nFlowers < 4096) this.flowers[this.nFlowers++] = i;
      if (INERT[a] || c[i] === tb) continue;
      this.update(i, a);
    }
    this.endTick();
  }

  beginTick() {
    this.tick++;
    this.tb = this.tick & 255;
  }

  endTick() {
    for (let h = 0; h < this.pending.length && h < 400; h++) this.explode(...this.pending[h]);
    this.pending.length = 0;
    this.weatherStep();
    this.civStep();
  }

  civStep() {
    const civ = this.civ;
    const next = ERAS[civ.era + 1];
    if (next && civ.xp >= next.xp && this.counts[PERSON] >= next.pop && civ.built >= next.homes) {
      civ.era++;
      civ.events.push(civ.era);
    }
  }

  weatherStep() {
    const w = this.weather;
    if (w === 'clear') return;
    const rate = this.rainRate || 2;
    for (let k = 0; k < rate; k++) {
      const i = this.spawnTop();
      if (i < 0 || this.t[i] !== EMPTY) continue;
      if (w === 'snow') {
        if (rnd() < 0.5) this.set(i, SNOW);
      } else this.set(i, WATER, this.S === 4 ? RAIN : 0);
    }
    if (w === 'storm' && rnd() < 0.006) {
      const i = this.spawnTop();
      if (i >= 0) this.set(i, LIGHTNING, 200);
    }
  }

  update(i, a) {
    switch (KIND[a]) {
      case 'powder':
        return this.powder(i, a);
      case 'liquid':
        return this.liquid(i, a);
      case 'gas':
        return this.gas(i, a);
      case 'cloud':
        return this.cloud(i);
      case 'bolt':
        return this.bolt(i);
      case 'plant':
        return this.plant(i, a);
      case 'critter':
        return this.critter(i, a);
      case 'solid':
        return this.solid(i, a);
    }
  }

  powder(i, a) {
    const { t } = this;
    if (a === SALT || a === SEED || a === SAPLING || a === SNOW || a === DIRT) {
      const j = this.nb(i);
      if (j >= 0) {
        const tj = t[j];
        if (a === SALT) {
          if (tj === WATER && rnd() < 0.1) {
            this.set(j, SALTWATER);
            this.set(i, EMPTY);
            return;
          }
          if ((tj === ICE || tj === SNOW) && rnd() < 0.05) this.set(j, WATER);
        } else if (a === SNOW) {
          if ((tj === WATER || tj === SALTWATER) && rnd() < 0.02) {
            this.set(i, WATER);
            return;
          }
        } else if (a === DIRT) {
          if (tj === WATER && rnd() < 0.004) {
            this.set(i, MUD);
            this.set(j, EMPTY);
            return;
          }
        } else if (this.germinate(i, a)) return;
      }
    }
    const def = EL[a];
    if (def.slow && rnd() < def.slow) return;
    if (this.fall(i, a) >= 0) return;
    if (def.sticky && rnd() < def.sticky) return;
    this.slide(i, a);
  }

  germinate(i, a) {
    const { t, m } = this;
    const d = this.dn(i);
    if (d < 0) return false;
    const below = t[d];
    if (!(below === DIRT || below === MUD || below === GRASS || (below === SAND && a === SEED))) return false;
    if (rnd() > 0.02) return false;
    const wet = below === MUD || this.near(i, (x) => WET[x] === 1, 6) || this.near(d, (x) => WET[x] === 1, 6);
    if ((!wet && rnd() > 0.12) || rnd() > 0.3 + this.light(i)) return false;
    const sc = this.scale;
    if (a === SEED) {
      t[i] = STEM;
      m[i] = Math.max(2, Math.min(250, Math.round((4 + ri(10)) * sc)));
    } else {
      t[i] = TRUNK;
      m[i] = Math.max(3, Math.min(250, Math.round((7 + ri(9)) * sc)));
    }
    this.touch(i);
    return true;
  }

  liquid(i, a) {
    const { t } = this;
    if (this.m[i] === RAIN) {
      // a raindrop on the planet: fall, and when it lands on the sea become part of it
      const d = this.dn(i);
      if (d >= 0 && this.sinks(a, t[d])) {
        const p = this.fall(i, a);
        if (p >= 0) return;
      } else if (d >= 0 && (t[d] === WATER || t[d] === SALTWATER)) {
        this.set(i, EMPTY);
        return;
      }
      this.m[i] = 0;
    }
    if (this.m[i] >= 10 && a !== LAVA && a !== ACID) {
      // settled: stay put unless the ground below has opened up
      const d = this.dn(i);
      if (d >= 0 && !this.sinks(a, t[d])) {
        // a lone drop resting on open water just becomes part of it
        if ((a === WATER || a === SALTWATER) && (t[d] === WATER || t[d] === SALTWATER)) {
          const sdn = this.sd(i, ri(this.S));
          if (sdn >= 0 && t[sdn] === EMPTY) {
            this.set(i, EMPTY);
            return;
          }
        }
        if (rnd() < 0.94) return;
      }
    }
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if (a === LAVA) {
        if (tj === WATER || tj === SALTWATER) {
          this.set(j, STEAM, 60 + ri(60));
          if (rnd() < 0.5) {
            this.set(i, STONE);
            return;
          }
        } else if (tj === ICE || tj === SNOW) {
          this.set(j, WATER);
          if (rnd() < 0.2) {
            this.set(i, STONE);
            return;
          }
        } else if (tj === EMPTY) {
          if (j === this.up(i) && rnd() < 0.003) this.set(j, rnd() < 0.5 ? FIRE : SMOKE, 20);
          if (rnd() < 0.0015) {
            this.set(i, STONE); // lava open to the air crusts over
            return;
          }
        } else this.heat(j, 1);
      } else if (a === ACID) {
        if (!TOUGH[tj] && rnd() < 0.15) {
          this.set(j, rnd() < 0.2 ? SMOKE : EMPTY, 20);
          if (rnd() < 0.35) {
            this.set(i, EMPTY);
            return;
          }
        }
      } else if (a === WATER) {
        if (tj === EMPTY && j === this.up(i) && rnd() < 0.0002 * this.light(i)) {
          this.set(i, STEAM, 80 + ri(80)); // sunshine lifts water back into the sky
          return;
        }
        if (tj === SALT && rnd() < 0.05) {
          this.set(i, SALTWATER);
          this.set(j, EMPTY);
        }
      } else if (a === MUD) {
        if (!this.near(i, (x) => x === WATER, 2) && rnd() < 0.002) {
          this.set(i, DIRT);
          return;
        }
      } else if (a === OIL) {
        if (FIRELIKE[tj]) this.ignite(i);
      }
    }
    const def = EL[a];
    const m = this.m;
    let p = this.fall(i, a);
    if (p < 0) p = this.slide(i, a);
    if (p >= 0) {
      m[p] = 0; // it found somewhere lower to go
      return;
    }
    // liquid that has only shuffled sideways for a while settles, so still pools and seas cost nothing
    if (m[i] >= 10 && rnd() < 0.94) return;
    if (def.visc && rnd() < def.visc) return;
    const q = this.flow(i, a, def.flow);
    if (q !== i && m[q] < 200) m[q]++; // stays below RAIN
  }

  gas(i, a) {
    const { t, m } = this;
    if (a === FIRE || a === BOLT) {
      if (m[i] === 0) {
        this.set(i, a === FIRE && rnd() < 0.25 ? SMOKE : EMPTY, 30 + ri(30));
        return;
      }
      m[i]--;
      this.touch(i);
      for (let k = 0; k < 2; k++) {
        const j = this.nb(i);
        if (j < 0) continue;
        const tj = t[j];
        if (tj === WATER || tj === SALTWATER) {
          this.heat(j, 0.6);
          this.set(i, STEAM, 40);
          return;
        }
        if (tj !== EMPTY && tj !== FIRE) this.heat(j, 0.8);
      }
      if (a === BOLT) return;
      if (rnd() < 0.5) this.rise(i, a);
      else {
        const n = this.side(i);
        if (n >= 0 && t[n] === EMPTY) this.swap(i, n);
      }
      return;
    }
    if (a === STEAM || a === SMOKE) {
      if (m[i] > 0) m[i]--;
      if (m[i] === 0 && rnd() < 0.05) {
        this.set(i, a === STEAM && rnd() < 0.3 ? WATER : EMPTY);
        return;
      }
      if (a === STEAM) {
        const j = this.nb(i);
        if (j >= 0 && (t[j] === ICE || t[j] === SNOW) && rnd() < 0.2) {
          this.set(i, WATER);
          return;
        }
      }
    } else if (a === GAS) {
      const j = this.nb(i);
      if (j >= 0 && (FIRELIKE[t[j]] || t[j] === BOLT)) {
        this.pending.push([i, 2]);
        this.set(i, FIRE, 15);
        return;
      }
    }
    if (rnd() < 0.15) return;
    const r = this.rise(i, a);
    if (r === -2) {
      if (a === STEAM && rnd() < 0.08) this.set(i, CLOUD, 1);
      else if (a !== STEAM && rnd() < 0.03) this.set(i, EMPTY);
      else {
        const n = this.side(i);
        if (n >= 0 && t[n] === EMPTY) this.swap(i, n);
      }
    }
  }

  cloud(i) {
    const { t, m } = this;
    if (rnd() < 0.08) {
      const n = this.side(i);
      if (n >= 0 && t[n] === EMPTY) {
        this.swap(i, n);
        i = n;
      }
    }
    const d = this.dn(i);
    if (m[i] > 0) {
      if (d >= 0 && t[d] === EMPTY && rnd() < 0.006) {
        if (this.weather === 'snow') this.set(d, SNOW);
        else this.set(d, WATER, this.S === 4 ? RAIN : 0);
        m[i]--;
      }
    } else if (rnd() < 0.0004) {
      this.set(i, EMPTY);
      return;
    }
    if (this.weather === 'storm' && rnd() < 0.00008 && d >= 0 && t[d] === EMPTY) this.set(d, LIGHTNING, 200);
    const j = this.nb(i);
    if (j >= 0 && t[j] === STEAM) {
      this.set(j, EMPTY);
      if (m[i] < 250) m[i] += 1;
    }
  }

  bolt(i) {
    const { t, m } = this;
    let cur = i;
    const steps = 6 * Math.max(1, Math.round(this.scale));
    for (let k = 0; k < steps; k++) {
      let nx = this.dn(cur);
      if (rnd() < 0.45) {
        const s = this.side(cur);
        if (s >= 0) nx = this.dn(s) >= 0 ? this.dn(s) : s;
      }
      if (nx < 0 || m[cur] === 0) {
        this.set(cur, FIRE, 6);
        return;
      }
      const tn = t[nx];
      if (tn === EMPTY || GASK[tn] || tn === BOLT) {
        const life = m[cur] - 1;
        this.set(nx, LIGHTNING, life);
        this.set(cur, BOLT, 3 + ri(3));
        cur = nx;
        continue;
      }
      this.set(cur, BOLT, 4);
      if (tn === METAL) m[nx] = 10;
      else if (tn === SAND) {
        let g = nx;
        for (let q = 0; q < 10; q++) {
          if (g >= 0 && t[g] === SAND) this.set(g, GLASS);
          g = this.nb(g);
          if (g < 0) g = nx;
        }
      } else if (WET[tn]) this.explode(nx, 2);
      else {
        this.heat(nx, 1);
        if (CRITTER[tn]) this.set(nx, FIRE, 10);
        this.pending.push([cur, 1]);
      }
      return;
    }
  }

  plant(i, a) {
    const { t, m, v } = this;
    const lit = this.light(i);
    switch (a) {
      case STEM: {
        if (m[i] > 0 && rnd() < 0.03 * (0.2 + lit)) {
          const u = this.up(i);
          if (m[i] === 1 || u < 0 || !(t[u] === EMPTY || t[u] === WATER)) {
            if (u >= 0 && (t[u] === EMPTY || t[u] === WATER)) {
              this.set(u, FLOWER);
              v[u] = v[i];
              this.sprout(u, FLOWER, Math.max(1, Math.round(this.scale * 0.8)), 0.7, v[i]);
            }
            m[i] = 0;
            return;
          }
          let to = u;
          if (rnd() < 0.2) {
            const s = this.side(u);
            if (s >= 0 && t[s] === EMPTY) to = s;
          }
          const keep = v[i];
          this.set(to, STEM, m[i] - 1);
          v[to] = keep;
          m[i] = 0;
          if (rnd() < 0.3) {
            const s = this.side(i);
            if (s >= 0 && t[s] === EMPTY) this.set(s, LEAF);
          }
        }
        const d = this.dn(i);
        if (d >= 0 && t[d] === EMPTY && !this.supported(i)) this.set(i, EMPTY);
        return;
      }
      case TRUNK: {
        if (m[i] > 0 && rnd() < 0.02 * (0.2 + lit)) {
          const u = this.up(i);
          if (m[i] === 1 || u < 0 || t[u] !== EMPTY) {
            this.sprout(i, LEAF, Math.max(2, Math.round(2.5 * this.scale)), 0.75);
            m[i] = 0;
            return;
          }
          this.set(u, TRUNK, m[i] - 1);
          m[i] = 0;
          if (m[u] < 4 * this.scale && rnd() < 0.25) {
            const s = this.side(u);
            if (s >= 0 && t[s] === EMPTY) this.set(s, TRUNK, Math.max(1, Math.round(2 * this.scale)));
          }
        }
        return;
      }
      case GRASS: {
        if (rnd() < 0.01 * (0.2 + lit)) {
          const s = this.side(i);
          if (s < 0) return;
          if (!this.near(i, (x) => WET[x] === 1, 6) && rnd() < 0.7) return;
          for (const c of [s, this.up(s), this.dn(s)]) {
            if (c >= 0 && t[c] === EMPTY) {
              const dc = this.dn(c);
              if (dc >= 0 && (t[dc] === DIRT || t[dc] === MUD)) {
                this.set(c, GRASS);
                break;
              }
            }
          }
        }
        const d = this.dn(i);
        if (d >= 0 && t[d] === EMPTY) this.swap(i, d);
        else {
          const u = this.up(i);
          if (u >= 0 && KIND[t[u]] === 'powder' && t[u] !== SNOW && rnd() < 0.01) this.set(i, DIRT);
        }
        return;
      }
      case BUSH: {
        // m counts up to ripe berries (200); spreads slowly on soil
        if (m[i] < 200 && rnd() < 0.05 * (0.2 + lit)) {
          m[i]++;
          if (m[i] === 200) this.touch(i);
        }
        if (rnd() < 0.0008 * (0.2 + lit)) {
          const s = this.side(i);
          const c = s >= 0 ? (t[s] === EMPTY ? s : this.up(s)) : -1;
          if (c >= 0 && t[c] === EMPTY) {
            const dc = this.dn(c);
            if (dc >= 0 && (SOILY[t[dc]] || t[dc] === BUSH)) this.set(c, BUSH);
          }
        }
        const d = this.dn(i);
        if (d >= 0 && t[d] === EMPTY) this.swap(i, d);
        return;
      }
      case CACTUS: {
        if (m[i] > 1 && rnd() < 0.006) {
          const u = this.up(i);
          if (u >= 0 && t[u] === EMPTY) {
            this.set(u, CACTUS, m[i] - 1);
            m[i] = 0;
            if (rnd() < 0.2) {
              const s = this.side(i);
              if (s >= 0 && t[s] === EMPTY) this.set(s, CACTUS, 2);
            }
          }
        }
        const d = this.dn(i);
        if (d >= 0 && t[d] === EMPTY && !this.supported(i)) this.swap(i, d);
        return;
      }
      case MUSHROOM: {
        const u = this.up(i);
        const shaded = lit < 0.35 || (u >= 0 && t[u] !== EMPTY);
        if (shaded && rnd() < 0.004) {
          const s = this.side(i);
          if (s >= 0)
            for (const c of [s, this.up(s), this.dn(s)]) {
              if (c >= 0 && t[c] === EMPTY) {
                const dc = this.dn(c);
                if (dc >= 0 && (SOILY[t[dc]] || t[dc] === WOOD || t[dc] === TRUNK || t[dc] === LOGWALL)) {
                  this.set(c, MUSHROOM);
                  break;
                }
              }
            }
        } else if (!shaded && rnd() < 0.0005) this.set(i, EMPTY);
        const d = this.dn(i);
        if (d >= 0 && t[d] === EMPTY) this.swap(i, d);
        return;
      }
      case VINE: {
        if (m[i] > 1 && rnd() < 0.03 * (0.2 + lit)) {
          let to = this.dn(i);
          if (rnd() < 0.15) {
            const s = this.side(i);
            if (s >= 0) to = s;
          }
          if (to >= 0 && (t[to] === EMPTY || t[to] === WATER)) {
            this.set(to, VINE, m[i] - 1);
            m[i] = 1;
          }
        }
        return;
      }
      case KELP: {
        const u = this.up(i);
        if (m[i] > 1 && u >= 0 && (t[u] === WATER || t[u] === SALTWATER) && rnd() < 0.02) {
          this.set(u, KELP, m[i] - 1);
          m[i] = 1;
        }
        const d = this.dn(i);
        if (d >= 0 && FLUID[t[d]] && t[d] !== EMPTY) {
          if (rnd() < 0.3) this.swap(i, d);
        } else if (d >= 0 && t[d] === EMPTY) this.swap(i, d);
        if (!this.near(i, (x) => WET[x] === 1, 2) && rnd() < 0.01) this.set(i, ASH);
        return;
      }
      case CORAL: {
        if (m[i] > 1 && rnd() < 0.004) {
          const r = rnd();
          const to = r < 0.6 ? this.up(i) : this.side(i);
          if (to >= 0 && t[to] === SALTWATER) {
            const keep = v[i];
            this.set(to, CORAL, m[i] - 1);
            v[to] = keep;
            if (r < 0.6) m[i] = 1;
          }
        }
        if (!this.near(i, (x) => x === SALTWATER || x === WATER, 2) && rnd() < 0.005) this.set(i, SAND);
        const d = this.dn(i);
        if (d >= 0 && FLUID[t[d]] && !this.supported(i)) this.swap(i, d);
        return;
      }
      case CROP: {
        // m: growth up to 250 (ripe). Needs soil underneath.
        const d = this.dn(i);
        if (d >= 0 && !(SOILY[t[d]] || t[d] === CROP)) {
          if (t[d] === EMPTY || FLUID[t[d]]) this.swap(i, d);
          else if (rnd() < 0.01) this.set(i, EMPTY);
          return;
        }
        if (m[i] < 250 && rnd() < 0.4 * (0.2 + lit)) {
          m[i]++;
          if (m[i] === 250 || m[i] === 125) this.touch(i);
        }
        return;
      }
      case LEAF: {
        if (rnd() < 0.002) {
          const d = this.dn(i);
          if (d >= 0 && t[d] === EMPTY && !this.supported(i)) this.set(i, EMPTY);
        }
        return;
      }
    }
  }

  supported(i) {
    const { t, S } = this;
    const d = this.dn(i);
    if (d >= 0 && t[d] !== EMPTY) return true;
    for (let s = 0; s < S; s++) {
      const n = this.sd(i, s);
      if (n >= 0 && t[n] !== EMPTY && !FLUID[t[n]]) return true;
    }
    const u = this.up(i);
    return u >= 0 && t[u] !== EMPTY && !FLUID[t[u]];
  }

  solid(i, a) {
    const { t, m, v } = this;
    switch (a) {
      case EMBER: {
        if (m[i] === 0) {
          this.set(i, v[i] === 1 ? ASH : rnd() < 0.3 ? SMOKE : EMPTY, 30);
          return;
        }
        m[i]--;
        this.touch(i);
        const u = this.up(i);
        if (u >= 0 && t[u] === EMPTY && rnd() < 0.35) this.set(u, FIRE, 6 + ri(12));
        const j = this.nb(i);
        if (j >= 0) {
          const tj = t[j];
          if (WET[tj] && tj !== MUD) {
            this.set(j, STEAM, 40);
            this.set(i, v[i] === 1 ? ASH : EMPTY);
            return;
          }
          this.heat(j, 0.7);
        }
        return;
      }
      case CAMPFIRE:
      case FURNACE: {
        // a campfire burns down slowly unless fed; both send up a little smoke and warm what is next to them
        if (a === CAMPFIRE) {
          if (rnd() < 0.05) {
            if (m[i] === 0) {
              this.set(i, ASH);
              return;
            }
            m[i]--;
          }
          if (rnd() < 0.2) this.touch(i); // flicker
        }
        const u = this.up(i);
        if (u >= 0 && t[u] === EMPTY && rnd() < 0.01) this.set(u, SMOKE, 30 + ri(30));
        const j = this.nb(i);
        if (j >= 0) {
          const tj = t[j];
          if (WET[tj] && tj !== MUD && a === CAMPFIRE) {
            this.set(i, ASH);
            return;
          }
          if (tj === ORE || tj === SAND || tj === CLAY || tj === SNOW || tj === ICE) this.heat(j, 0.6);
          else if (FLAM[tj] && rnd() < 0.002) this.ignite(j); // a stray spark
        }
        return;
      }
      case FACTORY: {
        const u = this.up(i);
        if (u >= 0 && t[u] === EMPTY && rnd() < (m[i] > 0 ? 0.06 : 0.008)) {
          this.set(u, SMOKE, 80 + ri(80));
          if (m[i] > 0) m[i]--;
          this.civ.xp += 0.3;
        }
        return;
      }
      case LAMP:
        return;
      case ICE: {
        const j = this.nb(i);
        if (j < 0) return;
        const tj = t[j];
        if ((tj === WATER || (tj === SALTWATER && rnd() < 0.3)) && m[i] > 0 && rnd() < 0.01) this.set(j, ICE, m[i] - 1);
        else if (tj === STEAM && rnd() < 0.2) this.set(j, WATER);
        return;
      }
      case METAL: {
        if (m[i] > 0) {
          if (m[i] === 10) {
            for (const n of this.allNb(i)) {
              if (n < 0) continue;
              if (t[n] === METAL && m[n] === 0) m[n] = 11;
              else if (t[n] !== METAL) this.heat(n, 0.4);
            }
          }
          m[i]--;
          this.touch(i);
        }
        return;
      }
      case CLONE: {
        const j = this.nb(i);
        if (j < 0) return;
        const tj = t[j];
        if (m[i] === 0) {
          if (tj !== EMPTY && tj !== CLONE && tj !== VOID && tj !== BOLT) m[i] = tj;
        } else if (tj === EMPTY && rnd() < 0.25) this.place(j, m[i]);
        else if (tj === m[i] && LIQ[tj] && rnd() < 0.15) {
          // a liquid spring under pressure pushes up through its own liquid to the surface
          let cur = j;
          for (let k = 0; k < 600 && cur >= 0 && t[cur] === tj; k++) cur = this.up(cur);
          if (cur >= 0 && (t[cur] === EMPTY || (tj === LAVA && (t[cur] === STONE || t[cur] === ASH || t[cur] === GRAVEL)))) this.place(cur, tj);
        }
        return;
      }
      case VOID: {
        const j = this.nb(i);
        if (j >= 0 && t[j] !== EMPTY && t[j] !== VOID && t[j] !== CLONE && t[j] !== METAL) this.set(j, EMPTY);
        return;
      }
      case VIRUS: {
        if (m[i] < 255) m[i]++;
        if (m[i] > 140 + (v[i] & 63)) {
          this.set(i, rnd() < 0.5 ? EMPTY : ASH);
          return;
        }
        if (m[i] > 60) return;
        const j = this.nb(i);
        if (j >= 0 && !TOUGH[t[j]] && t[j] !== VIRUS && t[j] !== FIRE && rnd() < 0.12) this.set(j, VIRUS, 0);
        return;
      }
      case SNOWBLOCK: {
        const j = this.nb(i);
        if (j >= 0 && FIRELIKE[t[j]] && t[j] !== CAMPFIRE && rnd() < 0.1) this.set(i, WATER);
        return;
      }
    }
  }

  // Animals ------------------------------------------------------------------------------------------------------
  critter(i, a) {
    switch (a) {
      case ANT: return this.ant(i);
      case WORM: return this.worm(i);
      case BEE:
      case BIRD: return this.flyer(i, a);
      case FIREFLY: return this.firefly(i);
      case FISH: return this.fish(i);
      case FROG: return this.frog(i);
      case RABBIT:
      case DEER:
      case WOLF: return this.grazer(i, a);
      case PERSON: return this.person(i);
    }
  }

  // Falls, swims up, drowns slowly. Returns -1 if the creature is gone, the new index if it moved, i if it
  // stands on solid ground.
  landPhysics(i, canSwim) {
    const { t } = this;
    const d = this.dn(i);
    const under = d >= 0 ? t[d] : STONE;
    const u = this.up(i);
    const inLiquid = LIQ[under] || (u >= 0 && LIQ[t[u]]);
    if (inLiquid) {
      if (under === LAVA || (u >= 0 && t[u] === LAVA)) {
        this.set(i, FIRE, 10);
        return -1;
      }
      if (rnd() < (canSwim ? 0.001 : 0.01)) {
        this.set(i, EMPTY);
        return -1;
      }
      if (u >= 0 && (t[u] === EMPTY || LIQ[t[u]]) && rnd() < 0.6) {
        this.swap(i, u);
        return u;
      }
      const s = this.side(i);
      if (s >= 0 && (t[s] === EMPTY || LIQ[t[s]])) {
        this.swap(i, s);
        return s;
      }
      return i;
    }
    if (under === EMPTY || GASK[under]) {
      this.swap(i, d);
      return d;
    }
    return i;
  }

  // Walk one step along heading dir over the surface: climb one step, avoid cliffs and water. Sets this.hd.
  stroll(i, dir, avoidWater) {
    const { t, S } = this;
    this.hd = dir;
    const n = this.sd(i, dir);
    if (n < 0) {
      this.hd = ri(S);
      return i;
    }
    const tn = t[n];
    if (tn === EMPTY || (GASK[tn] && tn !== FIRE)) {
      const d2 = this.dn(n);
      if (d2 >= 0) {
        const t2 = t[d2];
        if ((avoidWater && LIQ[t2]) || t2 === LAVA || t2 === FIRE) {
          this.hd = ri(S);
          return i;
        }
        if (t2 === EMPTY) {
          const d3 = this.dn(d2);
          if (d3 >= 0 && t[d3] === EMPTY && rnd() < 0.9) {
            this.hd = ri(S);
            return i;
          }
        }
      }
      this.swap(i, n);
      return n;
    }
    const un = this.up(n), ui = this.up(i);
    if (un >= 0 && ui >= 0 && t[un] === EMPTY && t[ui] === EMPTY && !LIQ[tn]) {
      this.swap(i, un);
      return un;
    }
    this.hd = ri(S);
    return i;
  }

  // make a baby of type a next to i
  breed(i, a, cap) {
    if (this.counts[a] >= cap) return;
    const s = this.side(i);
    if (s >= 0 && this.t[s] === EMPTY) {
      this.place(s, a);
      this.counts[a]++;
    }
  }

  // ant m: bits 0-1 heading, bit 2 carrying, bit 3 carrying sand (else soil), bits 4-7 time in water
  ant(i) {
    const { t, m, S } = this;
    let mm = m[i];
    const d = this.dn(i);
    const under = d >= 0 ? t[d] : STONE;
    const u = this.up(i);
    if (LIQ[under] || (u >= 0 && WET[t[u]])) {
      const wet = (mm >> 4) + 1;
      if (wet > 14) {
        this.set(i, EMPTY);
        return;
      }
      m[i] = (mm & 15) | (wet << 4);
      if (u >= 0 && rnd() < 0.5 && (t[u] === EMPTY || LIQ[t[u]])) this.swap(i, u);
      return;
    }
    if (under === EMPTY || GASK[under]) {
      this.swap(i, d);
      return;
    }
    if (rnd() < 0.4) return;
    let dir = (mm & 3) % S;
    const carrying = mm & 4;
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if ((tj === HONEY || tj === SEED || (tj === LEAF && rnd() < 0.2)) && rnd() < 0.05) {
        this.set(j, EMPTY);
        if (tj === HONEY && rnd() < 0.4) this.breed(i, ANT, 800);
      }
    }
    if (carrying && u >= 0 && t[u] === EMPTY && rnd() < 0.2) {
      const s = this.sd(i, (dir + 1) % S);
      const spot = s >= 0 && t[s] === EMPTY ? s : u;
      this.set(spot, mm & 8 ? SAND : DIRT);
      mm &= ~12;
    }
    const n = this.sd(i, dir);
    if (n < 0) dir = ri(S);
    else {
      const tn = t[n];
      if (tn === EMPTY) {
        this.swap(i, n);
        i = n;
      } else if ((tn === DIRT || tn === SAND || tn === MUD) && !carrying && rnd() < 0.35) {
        mm |= 4 | (tn === SAND ? 8 : 0);
        this.set(n, EMPTY);
        this.swap(i, n);
        i = n;
      } else {
        const un = this.up(n);
        const ui = this.up(i);
        if (un >= 0 && ui >= 0 && t[un] === EMPTY && t[ui] === EMPTY && rnd() < 0.7) {
          this.swap(i, un);
          i = un;
        } else if (!carrying && d >= 0 && (under === DIRT || under === SAND) && rnd() < 0.15) {
          mm |= 4 | (under === SAND ? 8 : 0);
          this.set(d, EMPTY);
          this.swap(i, d);
          i = d;
        } else dir = ri(S);
      }
    }
    if (rnd() < 0.03) dir = ri(S);
    m[i] = (mm & 12) | (dir & 3);
  }

  worm(i) {
    const { t } = this;
    const d = this.dn(i);
    if (d >= 0 && (t[d] === EMPTY || GASK[t[d]])) {
      this.swap(i, d);
      return;
    }
    if (rnd() < 0.6) return;
    const j = this.nb(i);
    if (j < 0) return;
    const tj = t[j];
    if (tj === SAND && rnd() < 0.01) this.set(j, DIRT);
    else if (tj === ASH && rnd() < 0.1) this.set(j, DIRT);
    else if (tj === DIRT || tj === MUD || tj === SAND || tj === ASH || tj === CLAY) this.swap(i, j);
    else if (tj === EMPTY && j !== this.up(i) && rnd() < 0.3) this.swap(i, j);
  }

  // Bees head for flowers and spread seeds and honey; birds roam just above the ground eating seeds and bugs.
  // m bit 0: bee carrying pollen.
  flyer(i, a) {
    const { t, m, v } = this;
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if (WET[tj] && rnd() < 0.3) {
        this.set(i, EMPTY);
        return;
      }
      if (a === BEE) {
        if (tj === FLOWER && !(m[i] & 1) && rnd() < 0.3) m[i] |= 1;
      } else {
        const tasty = tj === SEED || tj === ANT || tj === BEE || tj === WORM || tj === FIREFLY || (tj === BUSH && m[j] >= 200) || (tj === CROP && m[j] >= 250);
        if (tasty && rnd() < 0.05) {
          if (tj === BUSH || tj === CROP) {
            m[j] = 0;
            this.touch(j);
          } else this.set(j, EMPTY);
          if (rnd() < 0.15) this.breed(i, BIRD, 300);
        }
        if (rnd() < 0.0003) {
          this.set(i, EMPTY); // old age
          return;
        }
      }
    }
    if (rnd() < 0.15) return;
    if (a === BEE && m[i] & 1) {
      const d = this.dn(i);
      if (d >= 0 && t[d] === EMPTY) {
        if (rnd() < 0.008) {
          this.set(d, SEED);
          m[i] &= ~1;
        } else if (rnd() < 0.003) this.set(d, HONEY);
      }
    }
    let target = -1;
    if (a === BEE && !(m[i] & 1) && this.nFlowers > 0) target = this.flowers[(v[i] * 131 + (this.tick >> 7)) % this.nFlowers];
    let height = 0;
    if (a === BIRD) {
      let q = this.dn(i);
      while (q >= 0 && t[q] === EMPTY && height < 8) {
        height++;
        q = this.dn(q);
      }
    }
    const cand = this.allNb(i);
    let best = -1;
    let bestScore = 1e9;
    for (let k = 0; k < cand.length; k++) {
      const c = cand[k];
      if (c < 0 || t[c] !== EMPTY) continue;
      let score = rnd() * (target >= 0 ? 1.5 : 10);
      if (target >= 0) score += Math.sqrt(this.dist2(c, target));
      if (k === 0 && this.up(c) < 0) score += 5;
      if (a === BIRD) {
        if (k === 0 && height > 5) score += 8;
        if (k === 1 && height < 2) score += 8;
      }
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best >= 0) this.swap(i, best);
  }

  // fish m: heading in bits 0-1, out-of-water time in bits 2-7
  fish(i) {
    const { t, m, S } = this;
    const isW = (x) => x === WATER || x === SALTWATER;
    let mm = m[i];
    let inWater = false;
    for (const n of this.allNb(i)) if (n >= 0 && isW(t[n])) inWater = true;
    if (!inWater) {
      const d = this.dn(i);
      if (d >= 0 && (t[d] === EMPTY || GASK[t[d]])) {
        this.swap(i, d);
        return;
      }
      const dry = (mm >> 2) + 1;
      if (dry > 50) {
        this.set(i, EMPTY);
        return;
      }
      m[i] = (mm & 3) | (dry << 2);
      if (rnd() < 0.1) {
        const s = this.side(i);
        if (s >= 0 && (t[s] === EMPTY || isW(t[s]))) this.swap(i, s);
      }
      return;
    }
    mm &= 3;
    if (rnd() < 0.35) {
      m[i] = mm;
      return;
    }
    const j = this.nb(i);
    if (j >= 0) {
      const tj = t[j];
      if ((tj === KELP || tj === SEED) && rnd() < 0.01) this.set(j, WATER);
      if (tj === FISH && rnd() < 0.004 && this.counts[FISH] < 800) {
        const k = this.nb(i);
        if (k >= 0 && isW(t[k])) {
          this.place(k, FISH);
          this.counts[FISH]++;
        }
      }
    }
    let dir = mm % S;
    let to = this.sd(i, dir);
    const r = rnd();
    if (r < 0.15) to = this.up(i);
    else if (r < 0.3) to = this.dn(i);
    if (to >= 0 && isW(t[to])) {
      this.swap(i, to);
      i = to;
    } else dir = ri(S);
    if (rnd() < 0.05) dir = ri(S);
    m[i] = dir & 3;
  }

  firefly(i) {
    const { t } = this;
    if (rnd() < 0.5) return;
    const j = this.nb(i);
    if (j < 0) return;
    if (WET[t[j]] && rnd() < 0.2) {
      this.set(i, EMPTY);
      return;
    }
    if (t[j] === EMPTY && !(j === this.up(i) && this.up(j) < 0)) this.swap(i, j);
  }

  // frog m: heading bits 0-1, dryness bits 2-7
  frog(i) {
    const { t, m, S } = this;
    const p = this.landPhysics(i, true);
    if (p !== i) return;
    if (rnd() < 0.6) return;
    const mm = m[i];
    const wetNear = this.near(i, (x) => WET[x] === 1, 6);
    const dry = wetNear ? 0 : (mm >> 2) + (rnd() < 0.2 ? 1 : 0);
    if (dry > 60) {
      this.set(i, EMPTY);
      return;
    }
    const j = this.nb(i);
    if (j >= 0 && (t[j] === ANT || t[j] === BEE || t[j] === FIREFLY) && rnd() < 0.3) {
      this.set(j, EMPTY);
      if (wetNear && rnd() < 0.25) this.breed(i, FROG, 300);
    }
    let dir = (mm & 3) % S;
    const u = this.up(i);
    if (rnd() < 0.3 && u >= 0 && t[u] === EMPTY) {
      const f = this.sd(u, dir);
      if (f >= 0 && t[f] === EMPTY) {
        this.swap(i, f);
        i = f;
      }
    } else {
      i = this.stroll(i, dir, false);
      dir = this.hd;
    }
    if (rnd() < 0.1) dir = ri(S);
    m[i] = (dir & 3) | (Math.min(63, dry) << 2);
  }

  // rabbits, deer and wolves. m: heading bits 0-1, hunger bits 2-7 (0..63)
  grazer(i, a) {
    const { t, m, S } = this;
    const p = this.landPhysics(i, a !== RABBIT);
    if (p !== i) return;
    if (rnd() < (a === RABBIT ? 0.5 : a === DEER ? 0.6 : 0.4)) return;
    const mm = m[i];
    let hunger = mm >> 2;
    if (rnd() < (a === WOLF ? 0.03 : 0.02)) hunger++;
    if (hunger > 63 || rnd() < 0.00008) {
      this.set(i, EMPTY);
      return;
    }
    const dI = this.dn(i);
    const j = rnd() < 0.5 ? this.nb(i) : dI >= 0 ? this.nb(dI) : -1;
    if (j >= 0 && j !== i) {
      const tj = t[j];
      let ate = false;
      if (a === WOLF) {
        if ((tj === RABBIT || tj === DEER || (tj === PERSON && rnd() < 0.05)) && rnd() < 0.4) {
          this.set(j, EMPTY);
          ate = true;
        }
      } else if (tj === GRASS || tj === FLOWER || (tj === LEAF && a === DEER) || tj === MUSHROOM) {
        if (rnd() < 0.15) {
          this.set(j, EMPTY);
          ate = true;
        }
      } else if ((tj === BUSH && m[j] >= 200) || (tj === CROP && m[j] >= 200)) {
        m[j] = 0;
        this.touch(j);
        ate = true;
      }
      if (ate) {
        hunger = Math.max(0, hunger - (a === WOLF ? 40 : 12));
        const cap = a === RABBIT ? 900 : a === DEER ? 500 : 150;
        if (hunger < 20 && rnd() < (a === RABBIT ? 0.12 : a === DEER ? 0.06 : 0.25)) this.breed(i, a, cap);
      }
    }
    let dir = (mm & 3) % S;
    i = this.stroll(i, dir, true);
    dir = this.hd;
    if (rnd() < 0.08) dir = ri(S);
    m[i] = (dir & 3) | (Math.min(63, hunger) << 2);
  }

  // People ---------------------------------------------------------------------------------------------------------
  // m: heading bits 0-1, carrying bits 2-4, hunger bits 5-7
  person(i) {
    const { t, m, S, civ } = this;
    const p = this.landPhysics(i, true);
    if (p !== i) return;
    if (rnd() < 0.45) return;
    const mm = m[i];
    let dir = (mm & 3) % S;
    let carry = (mm >> 2) & 7;
    let hunger = mm >> 5;
    const era = civ.era;
    if (rnd() < 0.003) hunger++;
    civ.xp += 0.006 + 0.002 * era; // everyday learning: more people, faster progress
    if (hunger > 7 || rnd() < 0.00002) {
      this.set(i, EMPTY); // starved, or old age
      return;
    }
    const d = this.dn(i);
    const under = d >= 0 ? t[d] : STONE;
    // look around: a neighbour of us, or of the ground beside us
    let j = this.nb(i);
    if (rnd() < 0.4) {
      const s = this.side(i);
      if (s >= 0) j = rnd() < 0.5 ? s : this.dn(s);
    }
    if (hunger >= 2 && j >= 0 && !FOODISH[t[j]]) {
      // hungry: look a little further for game, fish, berries or ripe wheat
      for (let k = 0; k < 3; k++) {
        const sq = this.side(i);
        const q = this.nb(sq >= 0 ? sq : i);
        if (q >= 0 && FOODISH[t[q]]) {
          j = q;
          break;
        }
      }
    }
    if (j >= 0) {
      const tj = t[j];
      let food = 0;
      if (tj === BUSH && m[j] >= 200) {
        m[j] = 0;
        this.touch(j);
        food = 2;
      } else if (tj === CROP && m[j] >= 250) {
        m[j] = 0;
        this.touch(j);
        food = 3;
      } else if ((tj === RABBIT || tj === DEER) && rnd() < 0.5) {
        this.set(j, EMPTY);
        food = 4;
      } else if (tj === FISH && rnd() < 0.2) {
        this.set(j, WATER);
        food = 3;
      } else if ((tj === FLOWER || tj === MUSHROOM || tj === HONEY || tj === SEED || (tj === LEAF && hunger > 3)) && hunger > 1 && rnd() < 0.3) {
        this.set(j, EMPTY);
        food = 1;
      }
      if (food) {
        hunger = 0;
        civ.xp += food;
        // well fed near a hearth or home, families grow
        const settled = this.near(i, (x) => FIRELIKE[x] === 1 || BUILT[x] === 1, 6);
        if (rnd() < (settled ? 0.3 : 0.12) + 0.03 * era) this.breed(i, PERSON, this.homeCap());
      } else if (carry === C_NONE && j !== d) {
        // gather building stuff from what is around
        const building = civ.projects.length > 0;
        let got = 0, pc = 0.3;
        if (tj === TRUNK || tj === WOOD) got = C_WOOD;
        else if (tj === GRAVEL || tj === STONE) (got = C_STONE), (pc = era >= 1 ? 0.2 : 0.06);
        else if (tj === SNOW || tj === ICE) got = C_SNOW;
        else if (tj === CLAY || tj === MUD) got = C_EARTH;
        else if (tj === DIRT || tj === GRASS) (got = C_EARTH), (pc = building ? 0.15 : 0.01);
        else if (tj === SAND) (got = C_SAND), (pc = building || era >= 2 ? 0.12 : 0);
        else if (tj === ORE && era >= 2) got = C_ORE;
        else if (tj === COAL && era >= 2) got = C_COAL;
        if (got && rnd() < pc) {
          this.set(j, EMPTY);
          carry = got;
          civ.xp += got >= C_ORE ? 3 : 1;
        }
      } else if (carry === C_NONE && j === d && era >= 2 && (tj === STONE || tj === ORE || tj === COAL) && rnd() < 0.01) {
        this.set(d, EMPTY); // mining down
        carry = tj === ORE ? C_ORE : tj === COAL ? C_COAL : C_STONE;
        civ.xp += 2;
      }
    }
    if (hunger <= 1 && rnd() < 0.003 && this.near(i, (x) => FIRELIKE[x] === 1 || BUILT[x] === 1, 5)) this.breed(i, PERSON, this.homeCap());
    // the building sites: start one now and then, carry loads there and build
    const prs = civ.projects;
    if (prs.length < Math.min(5, 1 + Math.floor(this.counts[PERSON] / 14)) && rnd() < 0.015 && d >= 0 && !LIQ[under] && under !== EMPTY) this.startProject(i);
    let pr = null, pd = 1e9;
    for (const q of prs) {
      const dq = this.dist2(i, q.site);
      if (dq < pd) (pd = dq), (pr = q);
    }
    if (pr) {
      if (pd <= (pr.Ra + 3.5) ** 2) {
        if (rnd() < 0.45) {
          if (this.workProject(pr, carry !== C_NONE)) {
            carry = C_NONE;
            civ.xp += 2;
          }
          if (pr.next >= pr.cells.length) this.finishProject(pr);
        }
      } else if ((carry !== C_NONE && rnd() < 0.8) || (pd > 15 * 15 && rnd() < 0.3)) {
        // head for the site
        let best = -1, bd = pd;
        for (let s = 0; s < S; s++) {
          const n = this.sd(i, s);
          if (n < 0) continue;
          const dn2 = this.dist2(n, pr.site);
          if (dn2 < bd) (bd = dn2), (best = s);
        }
        if (best >= 0) dir = best;
      }
    }
    // craft and fuel with what we carry
    if (carry !== C_NONE && rnd() < 0.08) {
      const done = this.useCarry(i, carry, era);
      if (done) {
        carry = C_NONE;
        civ.xp += done;
      }
    }
    // farming: plant wheat on soil beside us, near water
    if (era >= 1 && rnd() < 0.02) {
      const s = this.side(i);
      if (s >= 0 && t[s] === EMPTY) {
        const ds = this.dn(s);
        if (ds >= 0 && (t[ds] === DIRT || t[ds] === GRASS || t[ds] === MUD) && this.near(i, (x) => FIRELIKE[x] === 1 || BUILT[x] === 1 || x === CROP || WET[x] === 1, 8)) {
          if (t[ds] === GRASS) this.set(ds, DIRT);
          this.set(s, CROP, 0);
          civ.xp += 2;
        }
      }
    }
    // roads and lamps in towns
    if (era >= 3 && d >= 0 && (under === GRASS || under === DIRT) && rnd() < 0.01 && this.near(i, (x) => BUILT[x] === 1, 6)) this.set(d, ROAD);
    if (era >= 3 && under === ROAD && rnd() < 0.0015) {
      const s = this.side(i);
      if (s >= 0 && t[s] === EMPTY && !this.near(i, (x) => x === LAMP, 6)) this.set(s, LAMP);
    }
    // walk, staying close to home
    const atHome = this.near(i, (x) => BUILT[x] === 1 || x === CROP, 4);
    const before = i;
    i = this.stroll(i, dir, true);
    dir = this.hd;
    if (i === before && carry === C_NONE && era >= 2 && rnd() < 0.1) {
      // blocked: tunnel into the hillside for stone, ore and coal
      const n = this.sd(i, (mm & 3) % S);
      if (n >= 0 && (t[n] === STONE || t[n] === ORE || t[n] === COAL)) {
        carry = t[n] === ORE ? C_ORE : t[n] === COAL ? C_COAL : C_STONE;
        this.set(n, EMPTY);
        civ.xp += 2;
      }
    }
    if (rnd() < (atHome ? 0.25 : 0.04)) dir = ri(S);
    m[i] = (dir & 3) | (carry << 2) | (Math.min(7, hunger) << 5);
  }

  // Returns knowledge earned if the carried thing was used up.
  useCarry(i, carry, era) {
    const { t, m } = this;
    const hasFire = this.near(i, (x) => FIRELIKE[x] === 1, 5);
    // a free spot beside us on solid ground (or on top of a wall)
    const s = this.side(i);
    if (s < 0) return 0;
    let spot = -1;
    if (t[s] === EMPTY) {
      const ds = this.dn(s);
      if (ds >= 0 && t[ds] !== EMPTY && !FLUID[t[ds]] && !CRITTER[t[ds]] && t[ds] !== CROP) spot = s;
    } else if (WALL[t[s]] && rnd() < 0.6) {
      // add to the wall beside us: find its top
      let q = s;
      for (let k = 0; k < 8 && q >= 0 && WALL[t[q]]; k++) q = this.up(q);
      if (q >= 0 && t[q] === EMPTY) spot = q;
    }
    const j = this.nb(i);
    const tj = j >= 0 ? t[j] : EMPTY;
    if (carry === C_WOOD) {
      if (tj === CAMPFIRE && m[j] < 200) {
        m[j] = 250;
        return 2;
      }
      if (tj === FACTORY) {
        m[j] = Math.min(250, m[j] + 40);
        return 3;
      }
      if (!hasFire && spot >= 0 && rnd() < 0.5) {
        this.place(spot, era >= 2 && rnd() < 0.5 ? FURNACE : CAMPFIRE);
        return 3;
      }
    }
    if (carry === C_COAL) {
      if (tj === FACTORY) {
        m[j] = 250;
        return 6;
      }
      if (tj === CAMPFIRE) {
        m[j] = 250;
        return 2;
      }
      if (era >= 4 && spot >= 0 && this.near(i, (x) => WALL[x] === 1, 5) && rnd() < 0.3) {
        this.place(spot, FACTORY);
        return 10;
      }
    }
    if ((carry === C_ORE || carry === C_SAND) && hasFire && spot >= 0) {
      this.place(spot, carry === C_ORE ? METAL : GLASS);
      return 8;
    }
    if (spot < 0 || this.civ.projects.length) return 0; // loads are for the building site
    if (rnd() < 0.03) {
      // no use for it now: put it down
      this.place(spot, carry === C_STONE ? GRAVEL : carry === C_SAND ? SAND : carry === C_EARTH ? DIRT : carry === C_COAL ? COAL : carry === C_SNOW ? SNOW : carry === C_WOOD ? WOOD : ORE);
      return 0.0001;
    }
    return 0;
  }

  // Building projects -----------------------------------------------------------------------------------------------
  homeCap() {
    const c = this.civ;
    return Math.min(160, 8 + c.built * (c.era >= 3 ? 4 : 3)); // a ceiling keeps big towns quick to run
  }

  offset(g, a, b, h) {
    let c = g;
    for (let k = 0; k < Math.abs(a) && c >= 0; k++) c = this.sd(c, a > 0 ? 0 : 1);
    if (this.S > 2) for (let k = 0; k < Math.abs(b) && c >= 0; k++) c = this.sd(c, b > 0 ? 2 : 3);
    for (let k = 0; k < Math.abs(h) && c >= 0; k++) c = h > 0 ? this.up(c) : this.dn(c);
    return c;
  }

  // a person standing at g looks for room for the next building here
  startProject(g) {
    const { t, civ } = this;
    const cold = this.near(g, (x) => x === SNOW || x === ICE, 6);
    let room = 0;
    for (let c = g; c >= 0 && room < 40; c = this.up(c)) room++;
    const plan = makePlan(civ.era, civ.built + civ.projects.length, cold, room - 2);
    if (!plan) return;
    const { Ra, Rb } = plan;
    const fail = () => {
      civ.fails = (civ.fails || 0) + 1;
    };
    let nearest = 1e9;
    for (const s of civ.sites) nearest = Math.min(nearest, this.dist2(g, s));
    if (nearest < (Ra + 5) ** 2) return;
    if (civ.sites.length && nearest > 28 * 28) return; // keep the village together
    for (const q of civ.projects) if (this.dist2(g, q.site) < (Ra + q.Ra + 4) ** 2) return;
    if (this.offset(g, 0, 0, plan.top + 2) < 0) return; // no headroom
    const bm = this.S > 2 ? Rb + 1 : 0;
    let hill = 0, gap = 0, n = 0;
    for (let a = -Ra - 1; a <= Ra + 1; a++)
      for (let b = -bm; b <= bm; b++) {
        const c0 = this.offset(g, a, b, 0);
        const c1 = c0 >= 0 ? this.dn(c0) : -1;
        if (c1 < 0) return;
        const t0 = t[c0], t1 = t[c1];
        const inside = Math.abs(a) <= Ra && Math.abs(b) <= Rb;
        if ((inside && (LIQ[t0] || LIQ[t1])) || BUILT[t0] || BUILT[t1] || WALL[t0] || WALL[t1] || t0 === CROP) return fail();
        if (t0 !== EMPTY && !PLANT[t0] && !GASK[t0] && !CRITTER[t0]) hill++;
        if (t1 === EMPTY || GASK[t1]) gap++;
        n++;
      }
    const tol = 0.45 + Math.min(0.4, (civ.fails || 0) / 400);
    if (hill > n * tol || gap > n * (tol + 0.15)) return fail();
    civ.fails = 0;
    const cells = [], types = [];
    for (const [a, b, h, type] of plan.list) {
      if (this.S === 2 && b !== 0) continue;
      const c = this.offset(g, a, b, h);
      if (c < 0) continue;
      cells.push(c);
      types.push(type);
    }
    civ.projects.push({ site: g, name: plan.name, Ra, cells, types, next: 0, blocks: types.filter((x) => x >= 0).length, laid: 0 });
  }

  // Do the next steps of a building. Clearing and foundations are free; a block needs a load. True if it used one.
  workProject(pr, loaded) {
    const { t } = this;
    let free = 0;
    while (pr.next < pr.cells.length) {
      const c = pr.cells[pr.next], ty = pr.types[pr.next];
      const tc = t[c];
      if (ty === P_FOUND) {
        if (tc === EMPTY || LIQ[tc] || GASK[tc] || PLANT[tc] || (CRITTER[tc] && tc !== PERSON)) this.set(c, this.civ.era >= 2 ? STONE : DIRT);
      } else if (tc === PERSON) {
        // someone is standing there: come back to it later
        pr.cells.push(c);
        pr.types.push(ty);
        pr.next++;
        if (pr.cells.length > 4000) pr.next = pr.cells.length;
        return false;
      } else if (ty === P_CLEAR) {
        if (tc !== EMPTY) this.set(c, EMPTY);
      } else if (tc === ty) {
        pr.laid++;
      } else {
        if (!loaded) return false;
        this.place(c, ty);
        pr.next++;
        pr.laid++;
        return true;
      }
      pr.next++;
      if (++free > 10) return false;
    }
    return false;
  }

  finishProject(pr) {
    const civ = this.civ;
    civ.projects.splice(civ.projects.indexOf(pr), 1);
    civ.built++;
    civ.sites.push(pr.site);
    if (civ.sites.length > 300) civ.sites.shift();
    civ.xp += 25 * (civ.era + 1);
    civ.events.push({ built: pr.name, n: civ.built });
    // a family moves in at the door
    for (let k = 0; k < 2 && this.counts[PERSON] < this.homeCap(); k++) {
      const c = this.offset(pr.site, pr.Ra + 1 + k, 0, 0);
      if (c >= 0 && this.t[c] === EMPTY) {
        this.place(c, PERSON);
        this.counts[PERSON]++;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The flat world: W x H, cell i = y * W + x, y = 0 is the top row.
export class FlatWorld extends World {
  constructor(W, H) {
    super(W * H, 2);
    this.W = W;
    this.H = H;
    const n = W * H;
    const a = new Int32Array(n), b = new Int32Array(n);
    let k = 0;
    for (let y = H - 1; y >= 0; y--)
      for (let x = 0; x < W; x++) {
        a[k] = y * W + x;
        b[k] = y * W + (W - 1 - x);
        k++;
      }
    this.orders = [a, b];
    this.scale = W / 160;
    this.fallSteps = Math.max(1, Math.round(W / 140));
    this.rainRate = Math.max(1, Math.round(W / 60));
  }
  up(i) { return i >= this.W ? i - this.W : -1; }
  dn(i) { return i < this.n - this.W ? i + this.W : -1; }
  sd(i, s) {
    const x = i % this.W;
    return s === 0 ? (x > 0 ? i - 1 : -1) : x < this.W - 1 ? i + 1 : -1;
  }
  dist2(a, b) {
    const W = this.W;
    const dx = (a % W) - (b % W), dy = ((a / W) | 0) - ((b / W) | 0);
    return dx * dx + dy * dy;
  }
  spawnTop() {
    return ri(this.W);
  }
}

export function makeFlat(W, H) {
  return new FlatWorld(W, H);
}
