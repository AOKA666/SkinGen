export const ENUM = {
  subject: ["human", "anime", "roblox", "cartoon", "armor"] as const,
  hair: ["none", "short", "long", "bob", "spiky"] as const,
  bangs: ["none", "left", "right"] as const,
  overtop: ["none", "camisole", "vest", "apron"] as const,
  gloves: ["none", "fingerless", "full"] as const,
  eyes: ["normal", "anime", "round", "wide", "angled", "slit", "visor"] as const,
  mouth: ["smile", "flat", "open", "none"] as const,
  hat: ["none", "cap", "beanie", "minihat", "roundhat", "helmet", "mask", "hood", "crown"] as const,
  hairAcc: ["none", "clip", "bow", "flower", "headband", "ears", "star"] as const,
  hairAccSide: ["left", "right", "both"] as const,
  top: ["tshirt", "hoodie", "sailor", "jacket", "armor", "bodysuit", "suit"] as const,
  hem: ["waist", "thigh", "knee", "long", "backtail"] as const,
  detail: ["plain", "stripes", "emblem", "web", "vneck", "zipper", "plaid"] as const,
  emblem: ["none", "spider", "reactor", "star", "heart", "lightning", "shield", "crest", "badge"] as const,
  bottom: ["jeans", "shorts", "hotpants", "skirt", "longskirt"] as const,
  socks: ["none", "knee", "ankle"] as const,
  shoes: ["sneaker", "boot", "loafer", "barefoot"] as const,
  texture: ["none", "fine", "mid"] as const,
  shade: ["none", "soft", "rich"] as const,
};

export type SubjectType = (typeof ENUM.subject)[number];
export type HairStyle = (typeof ENUM.hair)[number];
export type BangsSide = (typeof ENUM.bangs)[number];
export type OvertopStyle = (typeof ENUM.overtop)[number];
export type GlovesStyle = (typeof ENUM.gloves)[number];
export type EyesStyle = (typeof ENUM.eyes)[number];
export type MouthStyle = (typeof ENUM.mouth)[number];
export type HatStyle = (typeof ENUM.hat)[number];
export type HairAccStyle = (typeof ENUM.hairAcc)[number];
export type HairAccSide = (typeof ENUM.hairAccSide)[number];
export type TopStyle = (typeof ENUM.top)[number];
export type HemStyle = (typeof ENUM.hem)[number];
export type DetailStyle = (typeof ENUM.detail)[number];
export type EmblemStyle = (typeof ENUM.emblem)[number];
export type BottomStyle = (typeof ENUM.bottom)[number];
export type SocksStyle = (typeof ENUM.socks)[number];
export type ShoesStyle = (typeof ENUM.shoes)[number];
export type TextureStyle = (typeof ENUM.texture)[number];
export type ShadeStyle = (typeof ENUM.shade)[number];

/**
 * Direct palette-indexed pixel-art grids painted over the base template.
 * '.' or ' ' leaves the underlying base pixel (or transparent overlay) untouched.
 */
export type SkinPixelArt = {
  palette: Record<string, string>;
  headFront?: string[];
  headBack?: string[];
  headSide?: string[];
  headTop?: string[];
  headOverlay?: string[];
  bodyFront?: string[];
  bodyBack?: string[];
  bodySide?: string[];
  bodyOverlay?: string[];
  armFront?: string[];
  armBack?: string[];
  legFront?: string[];
  legBack?: string[];
};

export type SkinSpec = {
  armor?: { arms: string; forearms: string; thighs: string; panel?: string; palms?: string; luminousEyes: boolean; lowFeet: boolean };
  /** Classified image/character type so Roblox, anime, cartoon, armor, and human photo render pipelines never contaminate each other. */
  subject?: SubjectType;
  slim: boolean;
  seed: number;
  texture: TextureStyle;
  shade: ShadeStyle;
  skin: string;
  hair: { style: HairStyle; color: string; bangs?: BangsSide };
  eyes: { style: EyesStyle; color: string };
  mouth: MouthStyle;
  blush: boolean;
  glasses: boolean;
  glassesColor: string;
  hat: { style: HatStyle; color: string; color2: string };
  /**
   * Optional decorative hair/head accessory painted on headO (locked against muddy shading).
   * Perspective: side "left" = wearer's left (viewer's right); "right" = wearer's right (viewer's left).
   */
  hairAcc?: { style: HairAccStyle; color: string; side?: HairAccSide };
  top: {
    style: TopStyle;
    color: string;
    accent: string;
    detail: DetailStyle;
    extra: string;
    emblem?: EmblemStyle;
    /** Optional 4-color quadrants [TL, TR, BL, BR] for the 2x2 left-chest school/club badge patch. */
    badgeColors?: [string, string, string, string];
    /** Optional layered outer garment worn over the base shirt (e.g. camisole over tee). */
    overtop?: { style: Exclude<OvertopStyle, "none">; color: string; trim?: string };
    /** Optional back cape hex color rendered on body back + bodyO back without bleeding onto arms/legs. */
    cape?: string;
    /** Optional lower coat/tunic hem extending below the waist onto rLegO/lLegO (waist|thigh|knee|long|backtail). */
    hem?: HemStyle;
    /** Optional glove override for bodysuit: true = gloved hands, false = bare skin hands. */
    gloves?: boolean;
  };
  bottom: { style: BottomStyle; color: string; accent: string };
  socks: { style: SocksStyle; color: string; stripe: string };
  shoes: { style: ShoesStyle; color: string };
  /** Optional standalone gloves / fingerless gloves / arm warmers for ANY outfit (rendered raised on armO). */
  gloves?: { style: Exclude<GlovesStyle, "none">; color: string; cuff?: string };
  photo?: {
    backpack?: string;
    sleeves?: "sleeveless" | "short" | "elbow" | "long" | "none";
    slitDress?: "left" | "right";
    armBand?: string;
    strap?: "left" | "right" | "both";
    headphones?: string;
    necklace?: string;
    watch?: string;
    wrist: "left" | "right";
    waist: "loose" | "belt" | "plain";
    fringe: boolean;
    digits: string;
    ink: string;
  };
  art?: SkinPixelArt;
  design?: import("./design").PixelDesign;
};

export const DEFAULT_SPEC: SkinSpec = {
  slim: false,
  seed: 7,
  texture: "fine",
  shade: "rich",
  skin: "#f1c7a5",
  hair: { style: "short", color: "#4a3426" },
  eyes: { style: "normal", color: "#3a6ea5" },
  mouth: "smile",
  blush: false,
  glasses: false,
  glassesColor: "#222a33",
  hat: { style: "none", color: "#c62d2d", color2: "#ffffff" },
  top: { style: "tshirt", color: "#3f7fd0", accent: "#ffffff", detail: "plain", extra: "#c62d2d" },
  bottom: { style: "jeans", color: "#34425e", accent: "#4b3524" },
  socks: { style: "none", color: "#f2f4fa", stripe: "#1f3a73" },
  shoes: { style: "sneaker", color: "#2e2e36" },
};

export const TEX_AMP: Record<TextureStyle, number> = { none: 0, fine: 3, mid: 6 };

/**
 * True ONLY when `hat.style === "helmet"` represents a closed full-face metal faceplate
 * (e.g. Iron Man / mech / Mandalorian). Open-face helmets (construction hard hats, bike/skate
 * helmets where the wearer's face/mouth/normal eyes are visible on a non-armored outfit) return false.
 */
export function isFullFaceHelmet(S: SkinSpec): boolean {
  if (S.hat.style !== "helmet") return false;
  if (S.subject === "armor") return true;
  if (S.top.style === "armor" || S.top.style === "bodysuit") return true;
  if (S.eyes.style === "slit" || S.eyes.style === "visor" || S.eyes.style === "angled") return true;
  if (S.subject === "roblox") return false;
  return S.mouth === "none" && S.hair.style === "none";
}

export type MaskReport = {
  stray: number;
  partial: number;
  baseHole: number;
  colors: number;
  cover: Record<string, number>;
};

export type RenderResult = {
  pixels: Uint8ClampedArray;
  width: 64;
  height: 64;
  rep: MaskReport;
};

export type Preset = { name: string; spec: Record<string, unknown> };
