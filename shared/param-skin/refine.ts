import { sanitizeDesign, type PixelDesign } from "./design";
import { sanitize } from "./spec";
import type { SkinSpec } from "./types";
import { parts, rect, type PartKey } from "./uv";

export type RefineDelta = {
  summary?: string;
  specPatch?: Record<string, unknown>;
  replaceDesign?: boolean;
  design?: unknown;
};

export type RefineResult = {
  spec: SkinSpec;
  summary: string;
  changed: boolean;
};

const PREVIEW_SCALE = 4;
const PREVIEW_PAD = 8;
const PREVIEW_GAP = 12;

/**
 * Render a crisp 4x upscaled Front + Back orthographic preview RGBA buffer of a 64x64 Minecraft skin.
 * Left = Front (base + overlay), Right = Back (base + overlay). Compact (156x144) for fast vision
 * inference while staying 100% pixel-sharp. Zero DOM/Node deps (runs in Workers).
 */
export function renderSkinPreviewSheet(
  pixels: Uint8ClampedArray,
  slim: boolean,
): { width: number; height: number; data: Uint8Array } {
  const scale = PREVIEW_SCALE;
  const charW = 16 * scale;
  const charH = 32 * scale;
  const width = PREVIEW_PAD * 2 + charW * 2 + PREVIEW_GAP;
  const height = PREVIEW_PAD * 2 + charH;
  const out = new Uint8Array(width * height * 4);

  // Neutral soft warm-grey studio background with subtle 16px pixel-unit grid.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const onGrid = x % 16 === 0 || y % 16 === 0;
      out[o] = onGrid ? 228 : 240;
      out[o + 1] = onGrid ? 226 : 238;
      out[o + 2] = onGrid ? 216 : 230;
      out[o + 3] = 255;
    }
  }

  // Subtle vertical divider between Front (left) and Back (right).
  const midX = Math.floor(width / 2);
  for (let y = 8; y < height - 8; y++) {
    const o = (y * width + midX) * 4;
    out[o] = 200;
    out[o + 1] = 196;
    out[o + 2] = 186;
    out[o + 3] = 255;
  }

  const P = parts(slim);
  const armW = slim ? 3 : 4;

  const blit = (ox: number, oy: number, part: PartKey, face: "front" | "back", dx: number, dy: number) => {
    const [rx, ry, w, h] = rect(P[part], face);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const so = ((ry + y) * 64 + (rx + x)) * 4;
        const a = pixels[so + 3] ?? 0;
        if (a < 20) continue;
        const r = pixels[so]!;
        const g = pixels[so + 1]!;
        const b = pixels[so + 2]!;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const tx = ox + (dx + x) * scale + sx;
            const ty = oy + (dy + y) * scale + sy;
            if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
            const to = (ty * width + tx) * 4;
            if (a >= 250) {
              out[to] = r;
              out[to + 1] = g;
              out[to + 2] = b;
              out[to + 3] = 255;
            } else {
              const fa = a / 255;
              const inv = 1 - fa;
              out[to] = Math.round(r * fa + out[to]! * inv);
              out[to + 1] = Math.round(g * fa + out[to + 1]! * inv);
              out[to + 2] = Math.round(b * fa + out[to + 2]! * inv);
              out[to + 3] = 255;
            }
          }
        }
      }
    }
  };

  // Front view (left): viewer sees rArm on left, lArm on right, rLeg on left, lLeg on right.
  const fx = PREVIEW_PAD;
  const fy = PREVIEW_PAD;
  const frontParts: Array<[PartKey, number, number]> = [
    ["head", 4, 0],
    ["headO", 4, 0],
    ["body", 4, 8],
    ["bodyO", 4, 8],
    ["rArm", 4 - armW, 8],
    ["rArmO", 4 - armW, 8],
    ["lArm", 12, 8],
    ["lArmO", 12, 8],
    ["rLeg", 4, 20],
    ["rLegO", 4, 20],
    ["lLeg", 8, 20],
    ["lLegO", 8, 20],
  ];
  for (const [part, dx, dy] of frontParts) blit(fx, fy, part, "front", dx, dy);

  // Back view (right): viewer sees lArm on left, rArm on right, lLeg on left, rLeg on right.
  const bx = PREVIEW_PAD + charW + PREVIEW_GAP;
  const by = PREVIEW_PAD;
  const backParts: Array<[PartKey, number, number]> = [
    ["head", 4, 0],
    ["headO", 4, 0],
    ["body", 4, 8],
    ["bodyO", 4, 8],
    ["lArm", 4 - armW, 8],
    ["lArmO", 4 - armW, 8],
    ["rArm", 12, 8],
    ["rArmO", 12, 8],
    ["lLeg", 4, 20],
    ["lLegO", 4, 20],
    ["rLeg", 8, 20],
    ["rLegO", 8, 20],
  ];
  for (const [part, dx, dy] of backParts) blit(bx, by, part, "back", dx, dy);

  return { width, height, data: out };
}

const KEY_POOL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/**
 * Merge incremental V2 pixel patches on top of existing patches, remapping colliding
 * palette symbols automatically so existing good details are preserved unless replaced.
 */
export function mergePixelDesigns(
  base: PixelDesign | undefined,
  incoming: PixelDesign | undefined,
  replace = false,
): PixelDesign | undefined {
  if (replace) return incoming;
  if (!incoming) return base;
  if (!base) return incoming;

  const palette: Record<string, string> = { ...base.palette };
  const colorToKey = new Map<string, string>();
  for (const [k, c] of Object.entries(palette)) colorToKey.set(c.toLowerCase(), k);

  const allocKey = (preferred: string, color: string): string | null => {
    const lc = color.toLowerCase();
    const existing = colorToKey.get(lc);
    if (existing) return existing;
    if (!palette[preferred]) {
      palette[preferred] = lc;
      colorToKey.set(lc, preferred);
      return preferred;
    }
    for (const ch of KEY_POOL) {
      if (!palette[ch]) {
        palette[ch] = lc;
        colorToKey.set(lc, ch);
        return ch;
      }
    }
    return null;
  };

  const keyMap = new Map<string, string>();
  for (const [k, color] of Object.entries(incoming.palette)) {
    const mapped = allocKey(k, color);
    if (mapped) keyMap.set(k, mapped);
  }

  const remappedPatches = incoming.patches.map((p) => ({
    ...p,
    rows: p.rows.map((row) =>
      row.replace(/./g, (ch) => {
        if (ch === "." || ch === "-") return ch;
        return keyMap.get(ch) ?? ".";
      }),
    ),
  }));

  const combined = [...base.patches, ...remappedPatches].slice(-24);
  return combined.length ? { palette, patches: combined } : undefined;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

function mergeSub(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (patch === null) return undefined;
  if (isRecord(base) && isRecord(patch)) {
    const out: Record<string, unknown> = { ...base };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete out[k];
      else if (v !== undefined) out[k] = mergeSub(base[k], v);
    }
    return out;
  }
  return patch;
}

/**
 * Apply an AI visual-critique delta onto the current SkinSpec safely:
 * - Preserves slim/seed/shade/texture and untouched face/body fields.
 * - Deep-merges whitelisted garment/hair/accessory fields in specPatch.
 * - Layers incremental V2 design patches on top of existing patches (or replaces if replaceDesign=true).
 */
export function applyRefineDelta(baseSpec: SkinSpec, rawDelta: unknown): RefineResult {
  const delta = isRecord(rawDelta) ? (rawDelta as RefineDelta) : {};
  const summary =
    typeof delta.summary === "string" && delta.summary.trim()
      ? delta.summary.trim().slice(0, 160)
      : "Refined outfit and surface details.";

  const mergedRaw: Record<string, unknown> = JSON.parse(JSON.stringify(baseSpec)) as Record<string, unknown>;
  const patch = isRecord(delta.specPatch) ? delta.specPatch : {};

  const allowedKeys = [
    "skin",
    "mouth",
    "blush",
    "glasses",
    "glassesColor",
    "hair",
    "eyes",
    "hat",
    "hairAcc",
    "top",
    "bottom",
    "socks",
    "shoes",
    "gloves",
  ] as const;

  for (const key of allowedKeys) {
    if (!(key in patch)) continue;
    const val = patch[key];
    if (val === null && (key === "hairAcc" || key === "gloves")) {
      delete mergedRaw[key];
      continue;
    }
    mergedRaw[key] = mergeSub(mergedRaw[key], val);
  }

  // Always preserve user's model arm width and core render settings.
  mergedRaw.slim = baseSpec.slim;
  mergedRaw.seed = baseSpec.seed;
  mergedRaw.shade = baseSpec.shade;
  mergedRaw.texture = baseSpec.texture;

  const incomingDesign = sanitizeDesign(delta.design);
  const nextDesign = mergePixelDesigns(baseSpec.design, incomingDesign, delta.replaceDesign === true);
  if (nextDesign) mergedRaw.design = nextDesign;
  else delete mergedRaw.design;

  const nextSpec = sanitize(mergedRaw);
  nextSpec.slim = baseSpec.slim;
  const changed = JSON.stringify(nextSpec) !== JSON.stringify(baseSpec);
  return { spec: nextSpec, summary, changed };
}

/** Build a compact visual-critique prompt comparing the reference against the current rendered Front+Back skin. */
export function buildRefinePrompt(
  currentSpec: SkinSpec,
  opts: { instruction?: string; hasReferenceImage: boolean; originalPrompt?: string },
): string {
  const compactSpec = {
    hair: currentSpec.hair,
    eyes: currentSpec.eyes,
    hat: currentSpec.hat,
    ...(currentSpec.hairAcc ? { hairAcc: currentSpec.hairAcc } : {}),
    top: currentSpec.top,
    bottom: currentSpec.bottom,
    socks: currentSpec.socks,
    shoes: currentSpec.shoes,
    ...(currentSpec.gloves ? { gloves: currentSpec.gloves } : {}),
    ...(currentSpec.design ? { design: currentSpec.design } : {}),
  };
  const instruction = String(opts.instruction || "").trim();
  const originalPrompt = String(opts.originalPrompt || "").trim();
  const imageDesc = opts.hasReferenceImage
    ? "Image 1 = original reference. Image 2 = CURRENT 64x64 Minecraft skin (left=Front, right=Back)."
    : `Current 64x64 Minecraft skin (left=Front, right=Back). Original description: ${originalPrompt || "(none)"}`;

  return `You are a Minecraft 64x64 pixel-art skin refiner. Output ONE compact JSON object (no prose/fence).
${imageDesc}
Current spec: ${JSON.stringify(compactSpec)}
${instruction ? `USER REQUEST (top priority): ${instruction}` : "Task: Visually compare Reference vs Current skin (Front & Back) and fix the top 2-4 biggest visual differences (missing neck bow/cravat, back hair color gradient/tips, sleeve cuffs/armbands, coat hem/belt/buttons, misplaced overlay, wrong skirt/shorts/shoe cut)."}
Return JSON:
{"summary":"short English summary <=18 words","specPatch":{...only changed fields, or {}},"replaceDesign":false,"design":{"palette":{"A":"#rrggbb"},"patches":[{"part":"bodyO","face":"front","x":2,"y":0,"rows":".AA./AAAA"}]}}
Rules:
- Incremental fix ONLY: keep good face/eyes/skin untouched unless asked. Omit unchanged fields from specPatch.
- New design patches layer ON TOP of existing design. Use "-" in overlay (+O) rows to erase misplaced overlay pixels, or set "replaceDesign":true to redraw all patches cleanly.
- Compact "/"-joined rows. 1-6 patches, <=120 painted cells, <=10 single-char palette keys. "." skips.
- part: head(8x8), body(8x12), rArm/lArm/rLeg/lLeg(4x12), +O=overlay (r=wearer right). face: front|back|left|right|top|bottom. mirror:true mirrors opposite side.
- Zones: body y=0-5 collar/chest, 7-9 waist; bodyO.back y=3-8 lower long hair; leg y=0 hotpants / 0-1 skirt, 1-4 thigh (garters y=2-4), 6-9 sock, 10-11 low shoe.
- Allowed enum upgrades if visibly wrong: hat.style (none|cap|beanie|minihat|helmet|mask|hood|crown), bottom.style (jeans|shorts|hotpants|skirt|longskirt), shoes.style (sneaker|boot|loafer|barefoot), socks.style (none|knee|ankle), top.style (tshirt|hoodie|sailor|jacket|armor|bodysuit|suit).`.trim();
}
