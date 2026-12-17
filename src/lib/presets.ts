import type { PresetLookId } from "@contracts/types";

export interface PresetLook {
  id: PresetLookId;
  name: string;
  tint: string;
  card: string;
  skin: string;
  alt: string;
}

export const PRESETS: PresetLook[] = [
  {
    id: "orange-hoodie",
    name: "Orange hoodie",
    tint: "tint-peach",
    card: "/assets/skins/remix/card-orange-hoodie.png",
    skin: "/assets/skins/remix/remix-orange-hoodie-64.png",
    alt: "Converted player-skin look: an orange pullover hoodie with white drawstrings, dark navy jeans, and white sneakers.",
  },
  {
    id: "trail-backpacker",
    name: "Trail backpacker",
    tint: "tint-gold",
    card: "/assets/skins/remix/card-trail-backpacker.png",
    skin: "/assets/skins/remix/remix-trail-backpacker-64.png",
    alt: "Converted player-skin look: a brown leather jacket with a sage-green backpack, blue jeans, and buckled dark boots.",
  },
  {
    id: "crowned-knight",
    name: "Crowned knight",
    tint: "tint-sky",
    card: "/assets/skins/remix/card-crowned-knight.png",
    skin: "/assets/skins/remix/remix-crowned-knight-64.png",
    alt: "Converted player-skin look: a golden crown with a red gem, silver chest armor, dark slate pants, and armored boots.",
  },
  {
    id: "heart-tee-scholar",
    name: "Heart tee scholar",
    tint: "tint-sage",
    card: "/assets/skins/remix/card-heart-tee-scholar.png",
    skin: "/assets/skins/remix/remix-heart-tee-scholar-64.png",
    alt: "Converted player-skin look: round glasses, a cream t-shirt with a red heart emblem, olive shorts, and striped socks.",
  },
  {
    id: "scarf-sweater",
    name: "Scarf sweater",
    tint: "tint-lilac",
    card: "/assets/skins/remix/card-scarf-sweater.png",
    skin: "/assets/skins/remix/remix-scarf-sweater-64.png",
    alt: "Converted player-skin look: a pink headband, a cream sweater with a crimson scarf, slate trousers, and brown boots.",
  },
  {
    id: "crimson-tie-coat",
    name: "Crimson tie coat",
    tint: "tint-lilac",
    card: "/assets/skins/remix/card-crimson-tie-coat.png",
    skin: "/assets/skins/remix/remix-crimson-tie-coat-64.png",
    alt: "Converted player-skin look: long dark-brown hair, a charcoal coat with a crimson tie and red trim, and tall black boots.",
  },
  {
    id: "crimson-gold-mech",
    name: "Crimson gold mech",
    tint: "tint-peach",
    card: "/assets/skins/remix/card-crimson-gold-mech.png",
    skin: "/assets/skins/remix/remix-crimson-gold-mech-64.png",
    alt: "Converted player-skin look: red and gold plated armor with glowing cyan visor eyes and a matching chest core.",
  },
  {
    id: "sailor-uniform",
    name: "Sailor uniform",
    tint: "tint-sky",
    card: "/assets/skins/remix/card-sailor-uniform.png",
    skin: "/assets/skins/remix/remix-sailor-uniform-64.png",
    alt: "Converted player-skin look: a red-and-white cap, a navy-trimmed white sailor uniform with a red bow, pleated skirt, and striped knee socks.",
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk",
    tint: "tint-sky",
    card: "/assets/skins/remix/skin.png",
    skin: "/assets/skins/remix/skin.png",
    alt: "Converted player-skin look: a neon-trimmed cyberpunk jacket with glowing circuit accents, dark techwear pants, and futuristic boots.",
  },
  {
    id: "demon-king",
    name: "Demon King",
    tint: "tint-peach",
    card: "/assets/skins/remix/skin%20(1).png",
    skin: "/assets/skins/remix/skin%20(1).png",
    alt: "Converted player-skin look: a horned demon king with dark crimson armor, a flowing black cape, and burning ember eyes.",
  },
  {
    id: "cat-ear-girl",
    name: "Cat-ear Girl",
    tint: "tint-sage",
    card: "/assets/skins/remix/skin%20(2).png",
    skin: "/assets/skins/remix/skin%20(2).png",
    alt: "Converted player-skin look: a girl with soft cat ears, a cozy pastel dress, striped stockings, and little paw shoes.",
  },
  {
    id: "shadow-assassin",
    name: "Shadow Assassin",
    tint: "tint-lilac",
    card: "/assets/skins/remix/skin%20(3).png",
    skin: "/assets/skins/remix/skin%20(3).png",
    alt: "Converted player-skin look: a hooded shadow assassin in all-black wrappings, a concealed face mask, and twin blades at the belt.",
  },
  {
    id: "one-eyed-swordsman",
    name: "One-eyed Swordsman",
    tint: "tint-gold",
    card: "/assets/skins/remix/skin%20(4).png",
    skin: "/assets/skins/remix/skin%20(4).png",
    alt: "Converted player-skin look: a scarred swordsman with an eyepatch, a worn travel cloak, leather belts, and a sheathed longsword.",
  },
  {
    id: "golden-hunter",
    name: "Golden Hunter",
    tint: "tint-peach",
    card: "/assets/skins/remix/skin%20(5).png",
    skin: "/assets/skins/remix/skin%20(5).png",
    alt: "Converted player-skin look: a hunter in ornate golden armor with amber plating, a fur-lined mantle, and tall gilded boots.",
  },
  {
    id: "paladin",
    name: "Paladin",
    tint: "tint-sky",
    card: "/assets/skins/remix/skin%20(6).png",
    skin: "/assets/skins/remix/skin%20(6).png",
    alt: "Converted player-skin look: a shining paladin in white and gold plate armor with a blue tabard and a winged helm.",
  },
  {
    id: "desert-wanderer",
    name: "Desert Wanderer",
    tint: "tint-gold",
    card: "/assets/skins/remix/skin%20(7).png",
    skin: "/assets/skins/remix/skin%20(7).png",
    alt: "Converted player-skin look: a desert wanderer in a sun-bleached robe, a wrapped headscarf, dusty boots, and a travel satchel.",
  },
  {
    id: "bionic-eye",
    name: "Bionic Eye",
    tint: "tint-sky",
    card: "/assets/skins/remix/skin%20(8).png",
    skin: "/assets/skins/remix/skin%20(8).png",
    alt: "Converted player-skin look: a cybernetic operative with a glowing bionic eye implant, a sleek tech suit, and reinforced gauntlets.",
  },
  {
    id: "frost-queen",
    name: "Frost Queen",
    tint: "tint-lilac",
    card: "/assets/skins/remix/skin%20(9).png",
    skin: "/assets/skins/remix/skin%20(9).png",
    alt: "Converted player-skin look: a frost queen in an icy blue gown with crystalline trim, a silver crown, and pale winter hair.",
  },
  {
    id: "flame-mage",
    name: "Flame Mage",
    tint: "tint-peach",
    card: "/assets/skins/remix/skin%20(10).png",
    skin: "/assets/skins/remix/skin%20(10).png",
    alt: "Converted player-skin look: a flame mage in crimson robes with ember-orange trim, a pointed hat, and glowing fire motifs.",
  },
  {
    id: "panda-hoodie",
    name: "Panda Hoodie",
    tint: "tint-sage",
    card: "/assets/skins/remix/skin%20(11).png",
    skin: "/assets/skins/remix/skin%20(11).png",
    alt: "Converted player-skin look: a black-and-white panda hoodie with rounded ears, soft paw pockets, and cozy dark pants.",
  },
  {
    id: "wolf-ear-boy",
    name: "Wolf-ear Boy",
    tint: "tint-sage",
    card: "/assets/skins/remix/skin%20(12).png",
    skin: "/assets/skins/remix/skin%20(12).png",
    alt: "Converted player-skin look: a boy with gray wolf ears, a rugged fur-trimmed tunic, leather straps, and sturdy boots.",
  },
  {
    id: "woodland-ranger",
    name: "Woodland Ranger",
    tint: "tint-sage",
    card: "/assets/skins/remix/skin%20(13).png",
    skin: "/assets/skins/remix/skin%20(13).png",
    alt: "Converted player-skin look: a woodland ranger in a deep-green cloak, a leather quiver, brown gloves, and laced travel boots.",
  },
  {
    id: "little-devil",
    name: "Little Devil",
    tint: "tint-peach",
    card: "/assets/skins/remix/skin%20(14).png",
    skin: "/assets/skins/remix/skin%20(14).png",
    alt: "Converted player-skin look: a mischievous little devil with tiny red horns, a pointed tail, a playful outfit, and imp wings.",
  },
  {
    id: "vampire",
    name: "Vampire",
    tint: "tint-lilac",
    card: "/assets/skins/remix/skin%20(15).png",
    skin: "/assets/skins/remix/skin%20(15).png",
    alt: "Converted player-skin look: a pale vampire noble in a black tailcoat with a crimson-lined cape and a high collar.",
  },
  {
    id: "ninja",
    name: "Ninja",
    tint: "tint-lilac",
    card: "/assets/skins/remix/skin%20(16).png",
    skin: "/assets/skins/remix/skin%20(16).png",
    alt: "Converted player-skin look: a ninja in dark navy wrappings, a face-covering mask, a belt of shuriken, and silent tabi boots.",
  },
  {
    id: "elf-archer",
    name: "Elf Archer",
    tint: "tint-sage",
    card: "/assets/skins/remix/skin%20(17).png",
    skin: "/assets/skins/remix/skin%20(17).png",
    alt: "Converted player-skin look: an elf archer with pointed ears, a leaf-green tunic, a longbow across the back, and light leather armor.",
  },
  {
    id: "pirate-captain",
    name: "Pirate Captain",
    tint: "tint-peach",
    card: "/assets/skins/remix/skin%20(18).png",
    skin: "/assets/skins/remix/skin%20(18).png",
    alt: "Converted player-skin look: a pirate captain in a tricorn hat, a rich captain's coat with gold buttons, and tall buckled boots.",
  },
  {
    id: "mage-apprentice",
    name: "Mage Apprentice",
    tint: "tint-sky",
    card: "/assets/skins/remix/skin%20(19).png",
    skin: "/assets/skins/remix/skin%20(19).png",
    alt: "Converted player-skin look: a mage apprentice in a blue scholar robe with star embroidery, a round cap, and a spellbook satchel.",
  },
  {
    id: "astronaut",
    name: "Astronaut",
    tint: "tint-sky",
    card: "/assets/skins/remix/skin%20(20).png",
    skin: "/assets/skins/remix/skin%20(20).png",
    alt: "Converted player-skin look: an astronaut in a white pressure suit with orange accents, a reflective visor helmet, and space boots.",
  },
  {
    id: "punk-rocker",
    name: "Punk Rocker",
    tint: "tint-lilac",
    card: "/assets/skins/remix/skin%20(21).png",
    skin: "/assets/skins/remix/skin%20(21).png",
    alt: "Converted player-skin look: a punk rocker with a spiked studded jacket, torn dark jeans, dyed hair streaks, and heavy boots.",
  },
  {
    id: "polar-explorer",
    name: "Polar Explorer",
    tint: "tint-sky",
    card: "/assets/skins/remix/skin%20(22).png",
    skin: "/assets/skins/remix/skin%20(22).png",
    alt: "Converted player-skin look: a polar explorer in a thick insulated parka with a fur-lined hood, snow goggles, and heavy winter boots.",
  },
  {
    id: "ocean-princess",
    name: "Ocean Princess",
    tint: "tint-sky",
    card: "/assets/skins/remix/skin%20(23).png",
    skin: "/assets/skins/remix/skin%20(23).png",
    alt: "Converted player-skin look: an ocean princess in a flowing sea-blue gown with pearl trim, a coral tiara, and wavy aqua hair.",
  },
  {
    id: "zombie",
    name: "Zombie",
    tint: "tint-sage",
    card: "/assets/skins/remix/skin%20(24).png",
    skin: "/assets/skins/remix/skin%20(24).png",
    alt: "Converted player-skin look: a shambling zombie in a torn tattered shirt, mottled green skin, and ragged broken pants.",
  },
];

/**
 * Single preset source for the homepage "Remix a look" section. To add a
 * skin (e.g. the 25 incoming ones), append one entry here — a new PresetLookId,
 * its card image and its 64x64 PNG path — and it renders automatically with
 * the same "Remix this look" CTA. No consumer code changes required.
 */

/**
 * Guest-allowed default parameter presets: reusable parameter/color
 * definitions a signed-out visitor can generate from for free. Specs are
 * plain objects on purpose — the param-skin sanitizer validates every field
 * at apply time, so unknown keys/colors fall back to safe defaults.
 */
export interface ParamPreset {
  name: string;
  spec: Record<string, unknown>;
}

export const DEFAULT_PARAM_PRESETS: ParamPreset[] = [
  {
    name: "Forest ranger",
    spec: {
      slim: false,
      seed: 12,
      texture: "mid",
      shade: "rich",
      skin: "#e9b98f",
      hair: { style: "short", color: "#3d2b1f" },
      eyes: { style: "normal", color: "#2f6bb0" },
      mouth: "smile",
      hat: { style: "cap", color: "#4a6741", color2: "#e8dcc0" },
      top: { style: "jacket", color: "#4a6741", accent: "#e8dcc0", detail: "stripes" },
      bottom: { style: "jeans", color: "#3a4a63", accent: "#2b1d14" },
      socks: { style: "ankle", color: "#e8dcc0", stripe: "#4a6741" },
      shoes: { style: "boot", color: "#3a2a1e" },
    },
  },
  {
    name: "Star wizard",
    spec: {
      slim: true,
      seed: 77,
      texture: "mid",
      shade: "rich",
      skin: "#f6d3bd",
      hair: { style: "long", color: "#d8b36a" },
      eyes: { style: "round", color: "#4a3a8a" },
      mouth: "smile",
      blush: true,
      glasses: false,
      glassesColor: "#2a2f4a",
      hat: { style: "beanie", color: "#3b2f7a", color2: "#f4e4a6" },
      top: { style: "tshirt", color: "#3b2f7a", accent: "#f4e4a6", detail: "emblem", extra: "#f4e4a6" },
      bottom: { style: "jeans", color: "#2e2a52", accent: "#f4e4a6" },
      socks: { style: "ankle", color: "#f4e4a6", stripe: "#3b2f7a" },
      shoes: { style: "boot", color: "#2a2220" },
    },
  },
];
