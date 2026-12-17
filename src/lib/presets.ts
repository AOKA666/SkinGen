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
