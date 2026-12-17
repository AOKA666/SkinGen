/**
 * Crisp 16×16 pixel-art Minecraft-style Emerald icon (tall octagonal faceted green gem).
 * Uses integer SVG rects with shapeRendering="crispEdges" so pixels stay sharp at any DPI.
 */
const PIXELS: readonly string[] = [
  "......OOOO......",
  ".....OHHLGO.....",
  "....OHWLLGDO....",
  "...OHLLMMGGDO...",
  "...OHLMMMMGDO...",
  "...OLLMWLMGDO...",
  "...OLMMLLMGDO...",
  "...OLMMLMGGDO...",
  "...OGMMMMGDDO...",
  "...OGMMMGGDDO...",
  "...OGGMGGDDDO...",
  "....OGGGDDDO....",
  ".....OGDDDO.....",
  "......OOOO......",
];

const PALETTE: Record<string, string> = {
  O: "#0a421e",
  D: "#006e2e",
  G: "#009e40",
  M: "#17dd62",
  L: "#5ff594",
  H: "#a9fcc5",
  W: "#eafff1",
};

type Run = { x: number; y: number; w: number; fill: string };

const RUNS: readonly Run[] = (() => {
  const out: Run[] = [];
  PIXELS.forEach((row, rIdx) => {
    const y = rIdx + 1;
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      const fill = PALETTE[ch];
      if (!fill) {
        x++;
        continue;
      }
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      out.push({ x, y, w: end - x, fill });
      x = end;
    }
  });
  return out;
})();

export function EmeraldIcon({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
      style={{ display: "inline-block", verticalAlign: "-0.18em", flexShrink: 0 }}
    >
      {RUNS.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </svg>
  );
}

export default EmeraldIcon;
