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
    id: "pit-miner",
    name: "Pit miner",
    tint: "tint-peach",
    card: "/assets/skins/remix/card-pit-miner.png",
    skin: "/assets/skins/remix/remix-pit-miner-64.png",
    alt: "Original player-skin look: a pit miner with a charcoal suit and an amber headlamp. Not an official character.",
  },
  {
    id: "reed-archer",
    name: "Reed archer",
    tint: "tint-sage",
    card: "/assets/skins/remix/card-reed-archer.png",
    skin: "/assets/skins/remix/remix-reed-archer-64.png",
    alt: "Original player-skin look: a reed archer in a cream tunic with a sage hood. Not an official character.",
  },
  {
    id: "snowfield-scout",
    name: "Snowfield scout",
    tint: "tint-sky",
    card: "/assets/skins/remix/card-snowfield-scout.png",
    skin: "/assets/skins/remix/remix-snowfield-scout-64.png",
    alt: "Original player-skin look: a snowfield scout in a cream parka with a sky-blue scarf. Not an official character.",
  },
  {
    id: "ash-road-walker",
    name: "Ash road walker",
    tint: "tint-lilac",
    card: "/assets/skins/remix/card-ash-road-walker.png",
    skin: "/assets/skins/remix/remix-ash-road-walker-64.png",
    alt: "Original player-skin look: an ash road walker in a burgundy coat with a soot hem. Not an official character.",
  },
  {
    id: "dock-rigger",
    name: "Dock rigger",
    tint: "tint-gold",
    card: "/assets/skins/remix/card-dock-rigger.png",
    skin: "/assets/skins/remix/remix-dock-rigger-64.png",
    alt: "Original player-skin look: a dock rigger in a navy shirt with sand stripes. Not an official character.",
  },
  {
    id: "mesa-kiln-hand",
    name: "Mesa kiln hand",
    tint: "tint-peach",
    card: "/assets/skins/remix/card-mesa-kiln-hand.png",
    skin: "/assets/skins/remix/remix-mesa-kiln-hand-64.png",
    alt: "Original player-skin look: a mesa kiln hand in terracotta with a cream apron. Not an official character.",
  },
  {
    id: "lantern-clerk",
    name: "Lantern clerk",
    tint: "tint-sky",
    card: "/assets/skins/remix/card-lantern-clerk.png",
    skin: "/assets/skins/remix/remix-lantern-clerk-64.png",
    alt: "Original player-skin look: a lantern clerk in a plum coat with a belt lantern. Not an official character.",
  },
  {
    id: "greenhouse-tinker",
    name: "Greenhouse tinker",
    tint: "tint-sage",
    card: "/assets/skins/remix/card-greenhouse-tinker.png",
    skin: "/assets/skins/remix/remix-greenhouse-tinker-64.png",
    alt: "Original player-skin look: a greenhouse tinker in a copper shirt with a leaf-green apron. Not an official character.",
  },
];

export const DISCLAIMER =
  "NOT AN OFFICIAL MINECRAFT PRODUCT OR SERVICE. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.";
