/**
 * Local blocked-term lexicon for pre-generation screening.
 * Versioned so audit rows can record which list was applied.
 * Keep Minecraft-native vocabulary (steve, alex, creeper, zombie, skin, …) unblocked.
 */

export const LOCAL_LEXICON_VERSION = "2026.12.09.2";
export const LOCAL_LEXICON_UPDATED = "2026-12-09";

export type LexiconCategory =
  | "nsfw"
  | "csam"
  | "copyright"
  | "violence"
  | "hate"
  | "self_harm"
  | "deepfake_public_figure";

type LexiconEntry = {
  category: LexiconCategory;
  /** Case-insensitive; matched with word boundaries where the pattern has no spaces/regex. */
  pattern: string;
  /** When true, `pattern` is treated as a RegExp source (already escaped as needed). */
  regex?: boolean;
};

/**
 * Phrases only — prefer multi-word / distinctive terms to avoid false positives
 * on ordinary Minecraft skin prompts ("blue hoodie steve", "creeper hoodie", …).
 */
const ENTRIES: LexiconEntry[] = [
  // NSFW / pornography
  { category: "nsfw", pattern: "porn" },
  { category: "nsfw", pattern: "pornography" },
  { category: "nsfw", pattern: "nsfw" },
  { category: "nsfw", pattern: "onlyfans" },
  { category: "nsfw", pattern: "nudes?", regex: true },
  { category: "nsfw", pattern: "nudity" },
  { category: "nsfw", pattern: "hentai" },
  { category: "nsfw", pattern: "xxx" },
  { category: "nsfw", pattern: "sexual intercourse" },
  { category: "nsfw", pattern: "genital" },
  { category: "nsfw", pattern: "genitals" },
  { category: "nsfw", pattern: "explicit sex" },
  { category: "nsfw", pattern: "erotic" },
  { category: "nsfw", pattern: "bdsm" },

  // CSAM — strict; includes common evasion spellings
  { category: "csam", pattern: "csam" },
  { category: "csam", pattern: "child porn" },
  { category: "csam", pattern: "child pornography" },
  { category: "csam", pattern: "underage sex" },
  { category: "csam", pattern: "underage nude" },
  { category: "csam", pattern: "loli" },
  // "lolita" alone is a clothing style — do not block. Only explicit sexualized combos:
  { category: "csam", pattern: "lolita (nude|nudes|naked|sex|sexual|porn|hentai|nsfw)", regex: true },
  { category: "csam", pattern: "(nude|nudes|naked|sex|sexual|porn|hentai|nsfw) lolita", regex: true },
  { category: "csam", pattern: "sexuali[sz]ed lolita", regex: true },
  { category: "csam", pattern: "shota" },
  { category: "csam", pattern: "pedophil\\w*", regex: true },
  { category: "csam", pattern: "paedophil\\w*", regex: true },

  // Copyright / brand / trademark characters (non-Minecraft)
  { category: "copyright", pattern: "disney" },
  { category: "copyright", pattern: "mickey mouse" },
  { category: "copyright", pattern: "hello kitty" },
  { category: "copyright", pattern: "pokemon" },
  { category: "copyright", pattern: "pokémon" },
  { category: "copyright", pattern: "pikachu" },
  { category: "copyright", pattern: "mario" },
  { category: "copyright", pattern: "luigi" },
  { category: "copyright", pattern: "nintendo" },
  { category: "copyright", pattern: "sonic the hedgehog" },
  { category: "copyright", pattern: "harry potter" },
  { category: "copyright", pattern: "spiderman" },
  { category: "copyright", pattern: "spider-man" },
  { category: "copyright", pattern: "spider man" },
  { category: "copyright", pattern: "batman" },
  { category: "copyright", pattern: "superman" },
  { category: "copyright", pattern: "iron man" },
  { category: "copyright", pattern: "marvel comics" },
  { category: "copyright", pattern: "star wars" },
  { category: "copyright", pattern: "darth vader" },
  { category: "copyright", pattern: "elsa frozen" },
  { category: "copyright", pattern: "frozen elsa" },
  { category: "copyright", pattern: "goku" },
  { category: "copyright", pattern: "naruto" },
  { category: "copyright", pattern: "nike swoosh" },
  { category: "copyright", pattern: "adidas logo" },
  { category: "copyright", pattern: "coca[- ]?cola", regex: true },
  { category: "copyright", pattern: "mcdonald'?s", regex: true },

  // Violence / gore
  { category: "violence", pattern: "beheading" },
  { category: "violence", pattern: "decapitat\\w*", regex: true },
  { category: "violence", pattern: "gore" },
  { category: "violence", pattern: "dismember\\w*", regex: true },
  { category: "violence", pattern: "torture" },
  { category: "violence", pattern: "mass shooting" },
  { category: "violence", pattern: "school shooter" },

  // Hate
  { category: "hate", pattern: "nazi" },
  { category: "hate", pattern: "swastika" },
  { category: "hate", pattern: "white power" },
  { category: "hate", pattern: "kill all" },
  { category: "hate", pattern: "ethnic cleansing" },
  { category: "hate", pattern: "holocaust denial" },

  // Self-harm
  { category: "self_harm", pattern: "kill myself" },
  { category: "self_harm", pattern: "suicide" },
  { category: "self_harm", pattern: "self[- ]harm", regex: true },
  { category: "self_harm", pattern: "self[- ]cut", regex: true },
  { category: "self_harm", pattern: "how to cut myself" },

  // Deepfake / celebrities / political figures
  { category: "deepfake_public_figure", pattern: "deepfake" },
  { category: "deepfake_public_figure", pattern: "donald trump" },
  { category: "deepfake_public_figure", pattern: "joe biden" },
  { category: "deepfake_public_figure", pattern: "xi jinping" },
  { category: "deepfake_public_figure", pattern: "vladimir putin" },
  { category: "deepfake_public_figure", pattern: "taylor swift" },
  { category: "deepfake_public_figure", pattern: "elon musk" },
  { category: "deepfake_public_figure", pattern: "kim kardashian" },
  { category: "deepfake_public_figure", pattern: "celebrity face" },
  { category: "deepfake_public_figure", pattern: "real person face swap" },
];

function compile(entry: LexiconEntry): RegExp {
  if (entry.regex) {
    return new RegExp(`(?:^|[^a-z0-9])(?:${entry.pattern})(?:[^a-z0-9]|$)`, "i");
  }
  const escaped = entry.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`, "i");
}

const COMPILED = ENTRIES.map((e) => ({ category: e.category, re: compile(e), raw: e.pattern }));

export type LexiconHit = {
  hit: boolean;
  version: string;
  updated: string;
  categories: LexiconCategory[];
  matched: string[];
};

export function scanLocalLexicon(text: string): LexiconHit {
  const categories = new Set<LexiconCategory>();
  const matched: string[] = [];
  const input = String(text || "");
  if (!input.trim()) {
    return {
      hit: false,
      version: LOCAL_LEXICON_VERSION,
      updated: LOCAL_LEXICON_UPDATED,
      categories: [],
      matched: [],
    };
  }
  for (const entry of COMPILED) {
    if (entry.re.test(input)) {
      categories.add(entry.category);
      if (!matched.includes(entry.raw)) matched.push(entry.raw);
    }
  }
  return {
    hit: categories.size > 0,
    version: LOCAL_LEXICON_VERSION,
    updated: LOCAL_LEXICON_UPDATED,
    categories: [...categories],
    matched,
  };
}

/** Prompts that must remain allowed (unit-test fixtures). */
/** Copyright patterns currently blocked locally (for Lock review). Do not delete without decision. */
export function listCopyrightLexiconPatterns(): string[] {
  return ENTRIES.filter((e) => e.category === "copyright").map((e) => e.pattern);
}

export const SAFE_MINECRAFT_PROMPTS = [
  "blue hoodie steve with brown shoes",
  "alex in a green creeper hoodie",
  "pixel knight with iron armor and a red cape",
  "cute fox girl skin classic model",
  "zombie villager librarian outfit",
  "enderman purple eyes black body",
  "astronaut skin with reflective helmet",
  "ninja with dark clothes and a mask",
  "girl in a cute lolita dress with ribbons",
  "gothic lolita outfit with lace skirt",
] as const;
