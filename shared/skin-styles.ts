/**
 * Single source of truth for the 5 selectable generation style presets.
 * Every non-classic style keeps the user's exact face, skin tone, eyes, and
 * hair unchanged while restyling only the outfit.
 * Safe, trusted prompt hints are injected server-side ONLY after user prompt
 * safety screening so they never trigger false-positive moderation hits.
 */

export const SKIN_STYLE_IDS = [
  "classic",
  "christmas",
  "movie",
  "dungeons",
  "halloween",
] as const;

export type SkinStyleId = (typeof SKIN_STYLE_IDS)[number];

export interface SkinStyleDef {
  id: SkinStyleId;
  label: string;
  tagline: string;
  skin: string;
  tint: string;
  badge?: string;
  promptHintZh: string;
  promptHintEn: string;
}

export const SKIN_STYLES: readonly SkinStyleDef[] = [
  {
    id: "classic",
    label: "Classic",
    tagline: "Your photo, as it is.",
    skin: "/assets/skins/teen.png",
    tint: "tint-sage",
    promptHintZh: "",
    promptHintEn: "",
  },
  {
    id: "christmas",
    label: "Christmas",
    tagline: "Your face, in a festive Christmas outfit.",
    skin: "/assets/skins/styles/christmas.png",
    tint: "tint-peach",
    badge: "NEW",
    promptHintZh:
      "风格换装（圣诞节）：必须完全保留参考图/描述中的肤色、眼睛、表情与发色发型不变，只更换服装——配红白毛边圣诞帽（不遮挡脸部）、深红至亮红有明暗层次褶皱的圣诞外套配白毛领/袖口/下摆（top.color=\"#b31e28\"，top.accent=\"#eaeef2\"，绝不要大面积平涂纯红）、深色皮腰带配金色腰带扣（top.extra=\"#ebb838\"）、深红长裤与深棕冬靴，shade=\"rich\"、texture=\"mid\"。",
    promptHintEn:
      "Style outfit swap (Christmas): Keep the exact face, skin tone, eyes, expression, hair color, and hair style unchanged — ONLY change the clothing into a richly shaded festive Christmas outfit: red-and-white Santa cap with fluffy multi-tone fur brim above the forehead (do not hide the face), layered crimson coat with fabric fold shading and white fur collar/cuffs/hem (top.color=\"#b31e28\", top.accent=\"#eaeef2\", never flat solid red), dark belt with gold buckle (top.extra=\"#ebb838\"), deep red trousers, and dark winter boots. Use shade=\"rich\" and texture=\"mid\" for crisp pixel shading with zero large flat areas.",
  },
  {
    id: "movie",
    label: "Movie",
    tagline: "Your face, in a classic movie hero outfit.",
    skin: "/assets/skins/styles/movie.png",
    tint: "tint-sky",
    promptHintZh:
      "风格换装（电影主角风）：必须完全保留参考图/描述中的肤色、眼睛、表情与发色发型不变，只更换服装——经典亮青色粗布卷袖衬衫（top.color=\"#2caad0\"，带明显明暗褶皱与像素纹理，绝不大面积平涂）、靛蓝牛仔裤配膝盖高光与卷边（bottom.color=\"#304682\"）、棕色工装靴，shade=\"rich\"、texture=\"mid\"。",
    promptHintEn:
      "Style outfit swap (Movie hero look): Keep the exact face, skin tone, eyes, expression, hair color, and hair style unchanged — ONLY change the clothing into a richly shaded blocky movie hero outfit: bright teal/cyan rugged shirt with organic fold clusters and cuff depth (top.color=\"#2caad0\", never flat solid cyan), textured indigo denim jeans with knee highlights and dark seams (bottom.color=\"#304682\"), brown leather belt, and rugged boots. Use shade=\"rich\" and texture=\"mid\".",
  },
  {
    id: "dungeons",
    label: "Dungeons",
    tagline: "Your face, in a heroic dungeon outfit.",
    skin: "/assets/skins/styles/dungeons.png",
    tint: "tint-gold",
    promptHintZh:
      "风格换装（地下城冒险风）：必须完全保留参考图/描述中的肤色、眼睛、表情与发色发型不变，只更换服装——高细节 RPG 冒险家盔甲与绯红披风（top.style=\"armor\"，精钢护肩/胸甲与红黑内搭层叠，top.color=\"#941b24\"，top.accent=\"#a2aebd\"，腰带镶发光粉紫宝石扣 top.extra=\"#ef7fcf\"），配护膝绑带与深棕皮靴，shade=\"rich\"、texture=\"mid\"，拒绝大面积平涂。",
    promptHintEn:
      "Style outfit swap (Dungeons adventure gear): Keep the exact face, skin tone, eyes, expression, hair color, and hair style unchanged — ONLY change the clothing into a richly detailed layered RPG adventurer outfit: crimson tunic with steel shoulder pauldrons and chest trim (top.style=\"armor\", top.color=\"#941b24\", top.accent=\"#a2aebd\"), wide leather belt with a glowing magenta/silver clasp (top.extra=\"#ef7fcf\"), dark sleeves, crimson/steel strapped greaves, and brown boots. Use shade=\"rich\" and texture=\"mid\" with rich folds and highlights.",
  },
  {
    id: "halloween",
    label: "Halloween",
    tagline: "Your face, in a Halloween costume.",
    skin: "/assets/skins/styles/halloween.png",
    tint: "tint-lilac",
    promptHintZh:
      "风格换装（万圣节）：必须完全保留参考图/描述中的肤色、眼睛、表情与发色发型不变，只更换服装——做旧稻草人/秋日破边棕色斗篷长衫（top.style=\"jacket\"，top.color=\"#453025\"，衣摆、袖口、裤脚带金黄稻草破边纹理 top.accent=\"#c9a655\"，南瓜橙点缀 top.extra=\"#df6c1e\"），搭配头顶迷你南瓜帽冠（不遮挡脸部），深橄榄灰做旧长裤与深靴，shade=\"rich\"、texture=\"mid\"，拒绝大面积平涂。",
    promptHintEn:
      "Style outfit swap (Halloween costume): Keep the exact face, skin tone, eyes, expression, hair color, and hair style unchanged — ONLY change the clothing into a richly textured scarecrow/autumn Halloween outfit: weathered dark-brown tattered cloak/tunic with vertical cloth folds (top.style=\"jacket\", top.color=\"#453025\") and frayed golden-straw edges on wrists, waist, and ankles (top.accent=\"#c9a655\"), pumpkin-orange accents (top.extra=\"#df6c1e\"), optional mini pumpkin crown above the forehead (do not hide the face), dark weathered olive-charcoal trousers, and boots. Use shade=\"rich\" and texture=\"mid\".",
  },
];

export const DEFAULT_SKIN_STYLE: SkinStyleId = "classic";

export function parseSkinStyle(raw: unknown): SkinStyleId {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return (SKIN_STYLE_IDS as readonly string[]).includes(s) ? (s as SkinStyleId) : DEFAULT_SKIN_STYLE;
}

export function getSkinStyle(id: unknown): SkinStyleDef {
  const valid = parseSkinStyle(id);
  return SKIN_STYLES.find((s) => s.id === valid) ?? SKIN_STYLES[0]!;
}
