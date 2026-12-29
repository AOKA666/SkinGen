import { FACES, parts, rect, type Face, type PartKey } from "./uv";
import type { Painter } from "./painter";
import type { SkinSpec } from "./types";

type Patch = { part: PartKey; face: Face; x: number; y: number; rows: string[]; mirror?: boolean };
export type PixelDesign = { palette: Record<string, string>; patches: Patch[] };

const classic = parts(false);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const offset = (n: unknown) => n === undefined ? 0 : typeof n === "number" && Number.isInteger(n) ? n : -1;

// Coordinates always use a classic face. The final arm width is chosen AFTER model inference.
export function sanitizeDesign(raw: unknown): PixelDesign | undefined {
  if (!object(raw) || !object(raw.palette) || !Array.isArray(raw.patches)) return;
  const palette: Record<string, string> = {};
  for (const [key, color] of Object.entries(raw.palette).slice(0, 32)) {
    if (!/^[A-Za-z0-9]$/.test(key) || typeof color !== "string") continue;
    if (/^#[0-9a-f]{6}$/i.test(color)) palette[key] = color.toLowerCase();
    else if (/^#[0-9a-f]{3}$/i.test(color)) {
      palette[key] = ("#" + [...color.slice(1)].map((c) => c + c).join("")).toLowerCase();
    }
  }
  const patches: Patch[] = [];
  for (const item of raw.patches.slice(0, 24)) {
    if (!object(item) || typeof item.part !== "string" || !Object.hasOwn(classic, item.part)) continue;
    const part = item.part as PartKey;
    const face = (item.face ?? "front") as Face;
    if (!FACES.includes(face)) continue;
    const [, , w, h] = rect(classic[part], face);
    const x = offset(item.x), y = offset(item.y);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const input = typeof item.rows === "string" ? item.rows.split("/", 12) : item.rows;
    if (!Array.isArray(input)) continue;
    let ink = false;
    const rows = input.slice(0, h - y).map(row => {
      if (typeof row !== "string") return "";
      return row.slice(0, w - x).replace(/./g, ch => {
        if (palette[ch] || (ch === "-" && part.endsWith("O"))) {
          ink = true;
          return ch;
        }
        return ".";
      });
    });
    if (ink) patches.push({ part, face, x, y, rows, ...(item.mirror === true ? { mirror: true } : {}) });
  }
  return patches.length ? { palette, patches } : undefined;
}

export function paintDesign(p: Painter, s: SkinSpec) {
  const design = s.design;
  if (!design) return;
  const oldLock = p.lockOn;
  p.lockOn = true;
  try {
    for (const patch of design.patches) {
      const { part, face, rows } = patch;
      const width = rect(classic[part], face)[2];
      const paired = /^[rl](Arm|Leg)/.test(part);
      const other = paired ? (part[0] === "r" ? "l" : "r") + part.slice(1) : part;
      const opposite = face === "left" ? "right" : face === "right" ? "left" : face;
      const actual = p.dims(part, face)[0];
      for (let j = 0; j < rows.length; j++) {
        const y = patch.y + j;
        for (let i = 0; i < rows[j]!.length; i++) {
          const key = rows[j]![i]!;
          if (key === ".") continue;
          const x = Math.round((patch.x + i) * (actual - 1) / (width - 1));
          const paint = (k: string, f: string, u: number) => {
            if ((k === "headO" || k === "head") && f === "front" && s.hat.style !== "mask" && s.hat.style !== "helmet"
                && (y === 4 || y === 5) && [1, 2, 5, 6].includes(u) && key !== "-") return;
            if (key === "-") p.clearRect(k, f, u, y, 1, 1);
            else p.px(k, f, u, y, design.palette[key]!, 0);
          };
          paint(part, face, x);
          if (patch.mirror) paint(other, opposite, actual - 1 - x);
        }
      }
    }
  } finally {
    p.lockOn = oldLock;
  }
}
