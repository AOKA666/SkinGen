import { sanitizeDesign, type PixelDesign } from "./design";
import { sanitize } from "./spec";
import { isFullFaceHelmet, type SkinSpec } from "./types";
import { parts, rect, type PartKey } from "./uv";

export type RefineDelta = {
  noChange?: boolean;
  no_change?: boolean;
  summary?: string;
  specPatch?: Record<string, unknown>;
  replaceDesign?: boolean;
  design?: unknown;
};

export type ApplyRefineOptions = {
  /** True when the user left refine focus blank (conservative auto-audit mode). */
  autoMode?: boolean;
};

export type RefineResult = {
  spec: SkinSpec;
  summary: string;
  changed: boolean;
};

const PREVIEW_SCALE = 4;
const PREVIEW_PAD = 8;
const PREVIEW_GAP = 10;

/**
 * Render a crisp 4x upscaled Front | Side (right) | Back orthographic preview RGBA buffer of a 64x64 Minecraft skin.
 * Left = Front, Middle = Right Side profile, Right = Back (all base + overlay). Compact (196x144) for fast
 * vision inference while showing full 3D silhouette (coat length, sleeves, hair, hat, boots). Zero DOM/Node deps.
 */
export function renderSkinPreviewSheet(
  pixels: Uint8ClampedArray,
  slim: boolean,
): { width: number; height: number; data: Uint8Array } {
  const scale = PREVIEW_SCALE;
  const frontW = 16 * scale;
  const sideW = 8 * scale;
  const backW = 16 * scale;
  const charH = 32 * scale;
  const width = PREVIEW_PAD * 2 + frontW + PREVIEW_GAP + sideW + PREVIEW_GAP + backW;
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

  const fx = PREVIEW_PAD;
  const sx = fx + frontW + PREVIEW_GAP;
  const bx = sx + sideW + PREVIEW_GAP;

  // Subtle vertical dividers between Front | Side | Back.
  for (const divX of [fx + frontW + Math.floor(PREVIEW_GAP / 2), sx + sideW + Math.floor(PREVIEW_GAP / 2)]) {
    for (let y = 8; y < height - 8; y++) {
      const o = (y * width + divX) * 4;
      out[o] = 200;
      out[o + 1] = 196;
      out[o + 2] = 186;
      out[o + 3] = 255;
    }
  }

  const P = parts(slim);
  const armW = slim ? 3 : 4;

  const blit = (ox: number, oy: number, part: PartKey, face: "front" | "back" | "right", dx: number, dy: number) => {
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
          for (let sxOff = 0; sxOff < scale; sxOff++) {
            const tx = ox + (dx + x) * scale + sxOff;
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

  // Right-side profile view (middle): head right (8x8), torso/arm right (4x12), leg right (4x12).
  const sy = PREVIEW_PAD;
  const sideParts: Array<[PartKey, number, number]> = [
    ["head", 0, 0],
    ["headO", 0, 0],
    ["body", 2, 8],
    ["bodyO", 2, 8],
    ["rArm", 2, 8],
    ["rArmO", 2, 8],
    ["rLeg", 2, 20],
    ["rLegO", 2, 20],
  ];
  for (const [part, dx, dy] of sideParts) blit(sx, sy, part, "right", dx, dy);

  // Back view (right): viewer sees lArm on left, rArm on right, lLeg on left, rLeg on right.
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

  const combined = [...base.patches, ...remappedPatches].slice(-32);
  const mergedClear = [...new Set([...(base.clear ?? []), ...(incoming.clear ?? [])])];
  if (!combined.length && !mergedClear.length) return undefined;
  return { palette, patches: combined, ...(mergedClear.length ? { clear: mergedClear } : {}) };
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

function countDesignCells(design: PixelDesign, targetPart: PartKey): number {
  let n = 0;
  for (const p of design.patches) {
    const matchesDirect = p.part === targetPart;
    const matchesMirror =
      p.mirror === true &&
      ((p.part === "rArmO" && targetPart === "lArmO") ||
        (p.part === "lArmO" && targetPart === "rArmO") ||
        (p.part === "rLegO" && targetPart === "lLegO") ||
        (p.part === "lLegO" && targetPart === "rLegO"));
    if (!matchesDirect && !matchesMirror) continue;
    for (const row of p.rows) {
      for (const ch of row) if (ch !== "." && ch !== "-") n++;
    }
  }
  return n;
}

/**
 * Strip destructive AI-refine artifacts that routinely degrade clean parametric skins:
 * - Clearing `headO` when unmasked/haired without repainting replacement 3D hair/hat (>=24 cells)
 * - Clearing limb overlays (`rArmO`/`lArmO`/`rLegO`/`lLegO`) without painting replacement pixels on them
 * - Painting hand-drawn ASCII face pixels onto `head.front` facial zone (y=2..7, x=1..6) when unmasked
 * - Scribbling noisy patches over base limb layers (`rArm`/`lArm`/`rLeg`/`lLeg`) instead of overlays
 * - In blank auto-audit mode on shorts/hotpants, painting coat-tail flaps onto `rLegO.front`/`lLegO.front`
 *   over bare thighs (back coat tails belong on `rLegO.back` and rear `rLegO.right`, not front thighs!)
 */
function guardRefineDesign(
  design: PixelDesign | undefined,
  spec: SkinSpec,
  opts?: ApplyRefineOptions,
): PixelDesign | undefined {
  if (!design) return undefined;
  const unmasked = spec.hat.style !== "mask" && !isFullFaceHelmet(spec);
  const autoMode = opts?.autoMode === true;
  const exposedFrontThighs = spec.bottom.style === "shorts" || spec.bottom.style === "hotpants";
  const headOInk = countDesignCells(design, "headO");

  const nextPatches: PixelDesign["patches"] = [];
  for (const p of design.patches) {
    // Base limbs carry parametric shading, bare hands, pants, socks, and sneakers.
    // Refine must layer garment details on overlays (rArmO/lArmO/rLegO/lLegO) instead of overwriting base limbs.
    if (p.part === "rArm" || p.part === "lArm" || p.part === "rLeg" || p.part === "lLeg") {
      continue;
    }

    // In conservative blank auto-audit mode, protect bare front thighs on shorts/hotpants
    // from speculative coat-tail flaps painted onto rLegO.front/lLegO.front (y=1..5).
    if (autoMode && exposedFrontThighs && (p.part === "rLegO" || p.part === "lLegO") && p.face === "front") {
      let hasInk = false;
      const filteredRows = p.rows.map((row, j) => {
        const y = p.y + j;
        if (y >= 1 && y <= 5) {
          // Keep explicit '-' erasures if any, strip added ink over bare front thighs
          return row.replace(/[^.-]/g, ".");
        }
        if (/[^.]/.test(row)) hasInk = true;
        return row;
      });
      if (hasInk || filteredRows.some((r) => r.includes("-"))) {
        nextPatches.push({ ...p, rows: filteredRows });
      }
      continue;
    }

    if (unmasked && p.part === "head" && p.face === "front") {
      let hasInk = false;
      const filteredRows = p.rows.map((row, j) => {
        const y = p.y + j;
        let out = "";
        for (let i = 0; i < row.length; i++) {
          const ch = row[i]!;
          const x = p.x + i;
          if (ch !== "." && y >= 2 && y <= 7 && x >= 1 && x <= 6) {
            out += ".";
          } else {
            if (ch !== ".") hasInk = true;
            out += ch;
          }
        }
        return out;
      });
      if (hasInk) nextPatches.push({ ...p, rows: filteredRows });
      continue;
    }

    nextPatches.push(p);
  }

  const guardedForCount: PixelDesign = { palette: design.palette, patches: nextPatches };
  const nextClear = (design.clear ?? []).filter((part) => {
    if (part === "headO" && unmasked && spec.hair.style !== "none" && headOInk < 24) return false;
    if (part === "rArmO" || part === "lArmO" || part === "rLegO" || part === "lLegO") {
      return countDesignCells(guardedForCount, part) > 0;
    }
    return true;
  });

  if (!nextPatches.length && !nextClear.length) return undefined;
  return {
    palette: design.palette,
    patches: nextPatches,
    ...(nextClear.length ? { clear: nextClear } : {}),
  };
}

/**
 * Apply an AI visual-critique delta onto the current SkinSpec safely:
 * - Supports explicit `noChange: true` so conservative auto-audit can decline unnecessary edits.
 * - Preserves slim/seed/shade/texture and untouched face/body fields.
 * - Deep-merges whitelisted garment/hair/accessory fields in specPatch.
 * - Guards against destructive headO hair wipes, double-exposed ASCII faces, base-limb scribbles,
 *   and speculative bare-thigh front-overlay flaps in auto-audit mode.
 * - Layers incremental V2 design patches on top of existing patches (or replaces if replaceDesign=true).
 */
export function applyRefineDelta(
  baseSpec: SkinSpec,
  rawDelta: unknown,
  opts?: ApplyRefineOptions,
): RefineResult {
  const delta = isRecord(rawDelta) ? (rawDelta as RefineDelta) : {};
  const explicitNoChange = delta.noChange === true || delta.no_change === true;
  const summary =
    typeof delta.summary === "string" && delta.summary.trim()
      ? delta.summary.trim().slice(0, 160)
      : explicitNoChange
        ? "Your skin already matches the reference cleanly — no changes needed."
        : "Refined outfit and surface details.";

  if (explicitNoChange) {
    return { spec: baseSpec, summary, changed: false };
  }

  const mergedRaw: Record<string, unknown> = JSON.parse(JSON.stringify(baseSpec)) as Record<string, unknown>;
  const patch = isRecord(delta.specPatch) ? delta.specPatch : {};

  const allowedKeys = [
    "subject",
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
    "photo",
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

  // Sanitize structural fields first so design guards know final hat/hair/bottom styles.
  const structuralSpec = sanitize({ ...mergedRaw, design: undefined });
  const incomingDesign = guardRefineDesign(sanitizeDesign(delta.design), structuralSpec, opts);
  const nextDesign = mergePixelDesigns(baseSpec.design, incomingDesign, delta.replaceDesign === true);
  if (nextDesign) mergedRaw.design = nextDesign;
  else delete mergedRaw.design;

  const nextSpec = sanitize(mergedRaw);
  nextSpec.slim = baseSpec.slim;
  const changed = JSON.stringify(nextSpec) !== JSON.stringify(baseSpec);
  return {
    spec: changed ? nextSpec : baseSpec,
    summary: changed ? summary : "No clear visual fixes were needed — original skin kept.",
    changed,
  };
}

/** Build a disciplined visual-critique prompt: preserve clean parametric face/hair/shading, fix real gaps via specPatch first, then surgical overlay patches. */
export function buildRefinePrompt(
  currentSpec: SkinSpec,
  opts: { instruction?: string; hasReferenceImage: boolean; originalPrompt?: string },
): string {
  const compactSpec = {
    ...(currentSpec.subject ? { subject: currentSpec.subject } : {}),
    skin: currentSpec.skin,
    mouth: currentSpec.mouth,
    blush: currentSpec.blush,
    glasses: currentSpec.glasses,
    ...(currentSpec.glasses ? { glassesColor: currentSpec.glassesColor } : {}),
    hair: currentSpec.hair,
    eyes: currentSpec.eyes,
    hat: currentSpec.hat,
    ...(currentSpec.hairAcc ? { hairAcc: currentSpec.hairAcc } : {}),
    top: currentSpec.top,
    bottom: currentSpec.bottom,
    socks: currentSpec.socks,
    shoes: currentSpec.shoes,
    ...(currentSpec.gloves ? { gloves: currentSpec.gloves } : {}),
    ...(currentSpec.photo ? { photo: currentSpec.photo } : {}),
    ...(currentSpec.design ? { design: currentSpec.design } : {}),
  };
  const instruction = String(opts.instruction || "").trim();
  const originalPrompt = String(opts.originalPrompt || "").trim();
  const imageDesc = opts.hasReferenceImage
    ? "Image 1 = original reference. Image 2 = CURRENT 64x64 Minecraft skin (Left=Front, Middle=Right Side, Right=Back)."
    : `Current 64x64 Minecraft skin (Left=Front, Middle=Right Side, Right=Back). Original description: ${originalPrompt || "(none)"}`;

  const modeTask = instruction
    ? `GUIDED REFINE — USER REQUEST (strictly prioritize this): ${instruction}
SCOPE LOCK: Focus changes on what the user requested. Do NOT alter unrelated regions that already look clean (e.g. if asked to fix hat/hair, leave torso/legs/shoes untouched; if asked to fix legs/socks/shoes, leave head/torso untouched).`
    : `CONSERVATIVE AUTO-AUDIT MODE (no user focus given):
Audit Image 1 (Reference) vs Image 2 (Front, Side, Back) for UNMISTAKABLE, high-confidence visual defects ONLY (wrong headwear/hat, clearly wrong sock/shoe/bottom cut, glaringly wrong color, obviously missing signature collar/bow/emblem).
DO NOT invent risky changes just to modify something! If the current skin already looks clean and reasonably faithful with no glaring defect, return:
{"noChange":true,"summary":"Skin already matches cleanly — pick a focus chip or describe a specific tweak if you want changes.","specPatch":{}}
AUTO-AUDIT GUARDRAILS: Prefer clean semantic specPatch fixes over speculative overlay patches; keep design.patches <= 6 crisp high-confidence patches; NEVER cover clean bare front thighs (rLegO.front/lLegO.front) on shorts/hotpants.`;

  return `You are a senior Minecraft 64x64 pixel-art skin artist doing a precision visual critique & refinement. Output ONE compact JSON object (no prose/fence).
${imageDesc}
Current spec: ${JSON.stringify(compactSpec)}
${modeTask}
Return JSON:
{"noChange":false,"summary":"short English summary <=18 words","specPatch":{...changed semantic fields},"design":{"palette":{"A":"#rrggbb"},"patches":[{"part":"bodyO","face":"front","x":2,"y":2,"rows":"..AA../.AAAA."}]}}
CRITICAL QUALITY & DO-NO-HARM RULES:
1. SEMANTIC specPatch FIRST: Always fix skin tone/brightness, hair style/color/bangs, eyes style/color, mouth (smile|flat|open|none), blush, glasses, jacket/hoodie/tshirt/suit/armor/bodysuit style & colors, coat length below waist via top.hem (waist|thigh|knee|long|backtail), pants/shorts/skirt, sleeve length (photo.sleeves), waist (photo.waist), shoes, gloves, hat, hairAcc, overtop, and cape via specPatch — the parametric renderer paints them with crisp 3D hue-shifted shading and symmetry.
2. NEVER DESTROY FACE, HAIR, OR BARE THIGHS:
   - NEVER paint face/eyes/mouth pixels onto head.front (unless hat.style is "mask" or "helmet") — always use specPatch.skin / eyes / mouth / blush / glasses!
   - NEVER put "headO" in design.clear when the character has hair — clearing headO erases all 3D hair bangs!
   - NEVER overwrite base limbs (rArm/lArm/rLeg/lLeg) with noisy patches — that ruins clean shaded hands, pants, and sneakers.
   - BACK COAT TAILS vs FULL COAT: When a character wears shorts/hotpants with exposed front thighs and coat tails hanging BEHIND them, paint the tails ONLY on rLegO.back and rear columns of rLegO.right (mirror:true) — NEVER paint dark flaps onto rLegO.front over bare thighs! Only paint rLegO.front when the coat/robe visibly wraps across the FRONT of the legs in Image 1.
3. SURGICAL OVERLAY design.patches ONLY WHEN specPatch CANNOT EXPRESS IT:
   - If specPatch alone already makes the skin match Image 1 cleanly, OMIT "design" completely!
   - Focal motifs (shirt graphic/print, collar bow/cravat/tie, scarf, belt buckle, shoulder trim, visible glowing butterflies/runes/gems using bright #fff4c0 core + saturated halo on dark fabric): use 1-4 crisp patches on bodyO/rArmO/rLegO.back (or center inner shirt of body.front).
   - Long coats / trenchcoats / tailcoats / robes / cloaks / dresses extending below the waist: body(8x12) stops at waist y=11, so continue the coat hem onto rLegO(4x12, mirror:true) across back + right (side), plus front ONLY if Image 1 shows the garment covering the front of the legs (y=0..3 mid-thigh, y=0..6 knee, y=0..8 calf, y=0..10 floor).
   - ONLY set "replaceDesign":true and design.clear (only bodyO|rLegO|lLegO|rArmO|lArmO, NEVER headO) when an existing overlay silhouette actively conflicts with the new garment shape.
4. 360° CONSISTENCY & SHADING: When painting overlay garments (like coat tails or scarves), cover the appropriate faces using 2-3 shaded tones (light/mid/shadow) — never flat single-color blocks or noisy random speckles.
5. Format & budget: compact "/"-joined rows, up to ${instruction ? "16" : "6"} patches, <=${instruction ? "320" : "140"} painted cells, <=14 single-char palette keys. "." skips, "-" clears single overlay pixel. part: body(8x12), bodyO/headO/rArmO/lArmO/rLegO/lLegO (r=wearer right). face: front|back|left|right|top|bottom. mirror:true mirrors r<->l parts automatically.
6. Structural specPatch enums: subject(human|anime|roblox|cartoon|armor), skin("#hex"), mouth(smile|flat|open|none), blush(bool), glasses(bool), hair.style(none|short|long|bob|spiky), hair.bangs(none|left|right), eyes.style(normal|anime|round|wide|angled|slit|visor), hat.style(none|cap|beanie|minihat|roundhat|helmet|mask|hood|crown), hairAcc({style:"clip"|"bow"|"flower"|"headband"|"ears"|"star",color:"#hex",side:"left"|"right"|"both"}|null), top.style(tshirt|hoodie|sailor|jacket|armor|bodysuit|suit), top.hem(waist|thigh|knee|long|backtail), top.detail(plain|stripes|emblem|web|vneck|zipper|plaid), top.emblem(none|spider|reactor|star|heart|lightning|shield|crest|badge), top.overtop({style:"camisole"|"vest"|"apron",color:"#hex",trim?:"#hex"}|null), top.cape("#hex"|null), bottom.style(jeans|shorts|hotpants|skirt|longskirt), socks.style(none|knee|ankle), shoes.style(sneaker|boot|loafer|barefoot), gloves({style:"fingerless"|"full",color:"#hex",cuff?:"#hex"}|null), photo.sleeves(sleeveless|short|elbow|long|none), photo.waist(loose|belt|plain).`.trim();
}
