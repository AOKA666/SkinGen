import type { PresetLookId } from "@contracts/types";
import type { SkinSpec } from "./param-skin-client";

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
];

/** Homepage grouping: the first four looks are "Starting looks"; the rest are "Remix a look". */
export const STARTING_LOOKS: PresetLook[] = PRESETS.slice(0, 4);
export const REMIX_LOOKS: PresetLook[] = PRESETS.slice(4);

/**
 * Parameter-painted default preset looks (new). Each carries a reusable
 * SkinSpec — parameters and colors — that the client-side param-skin painter
 * renders into a real 64×64 wearable file, so no static PNG asset is needed.
 * Guests and members can apply them for free; the result flows through the
 * same preview / edit / download path as every other preset output.
 */
export interface ParamPresetLook {
  id: string;
  name: string;
  tint: string;
  alt: string;
  spec: SkinSpec;
}

export const PARAM_PRESETS: ParamPresetLook[] = [
  {
    id: "param-emerald-rogue",
    name: "Emerald rogue",
    tint: "tint-sage",
    alt: "Parameter-painted preset look: a moss-green beanie and hoodie with a gold clasp, dark jeans, and leather boots.",
    spec: {
      slim: true,
      seed: 42,
      texture: "mid",
      shade: "rich",
      skin: "#e9b98f",
      hair: { style: "short", color: "#2a1e18" },
      eyes: { style: "anime", color: "#2f6b4f" },
      mouth: "smile",
      blush: false,
      glasses: false,
      glassesColor: "#2a2220",
      hat: { style: "beanie", color: "#2f7d4f", color2: "#e8dcc0" },
      top: { style: "hoodie", color: "#2f7d4f", accent: "#d8b36a", detail: "emblem", extra: "#1f5a38" },
      bottom: { style: "jeans", color: "#3a4a63", accent: "#2b1d14" },
      socks: { style: "ankle", color: "#f1f2f6", stripe: "#2f7d4f" },
      shoes: { style: "boot", color: "#3a2a1e" },
    },
  },
  {
    id: "param-frost-alchemist",
    name: "Frost alchemist",
    tint: "tint-sky",
    alt: "Parameter-painted preset look: an ice-blue bob, glasses, a pale coat with cyan trim, shorts, striped knee socks, and loafers.",
    spec: {
      slim: true,
      seed: 7,
      texture: "mid",
      shade: "rich",
      skin: "#f6d3bd",
      hair: { style: "bob", color: "#7fc7e8" },
      eyes: { style: "round", color: "#2f6bb0" },
      mouth: "flat",
      blush: true,
      glasses: true,
      glassesColor: "#1e3a5f",
      hat: { style: "beanie", color: "#bfe6f7", color2: "#ffffff" },
      top: { style: "tshirt", color: "#eef4fb", accent: "#3f8fd2", detail: "stripes", extra: "#9fd3ef" },
      bottom: { style: "shorts", color: "#4a5f7d", accent: "#2c3a4d" },
      socks: { style: "knee", color: "#f1f4fb", stripe: "#3f8fd2" },
      shoes: { style: "loafer", color: "#2a2220" },
    },
  },
  {
    id: "param-sunset-miner",
    name: "Sunset miner",
    tint: "tint-gold",
    alt: "Parameter-painted preset look: an amber cap and work jacket over coal-dark trim, canvas trousers, and steel-toe boots.",
    spec: {
      slim: false,
      seed: 123,
      texture: "mid",
      shade: "rich",
      skin: "#c98f66",
      hair: { style: "spiky", color: "#1d1d26" },
      eyes: { style: "normal", color: "#4a3426" },
      mouth: "smile",
      blush: false,
      glasses: false,
      glassesColor: "#2a2220",
      hat: { style: "cap", color: "#e08a2e", color2: "#fff3d9" },
      top: { style: "jacket", color: "#d97a2a", accent: "#5a4632", detail: "plain", extra: "#f2b25c" },
      bottom: { style: "jeans", color: "#4a4339", accent: "#2e2a22" },
      socks: { style: "ankle", color: "#efe6d6", stripe: "#d97a2a" },
      shoes: { style: "boot", color: "#3a2f24" },
    },
  },
];
