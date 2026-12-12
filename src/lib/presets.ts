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

/** Homepage grouping: the first four looks are "Starting looks"; the rest are "Remix a look". */
export const STARTING_LOOKS: PresetLook[] = PRESETS.slice(0, 4);
export const REMIX_LOOKS: PresetLook[] = PRESETS.slice(4);
