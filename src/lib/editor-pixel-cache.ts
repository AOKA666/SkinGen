/**
 * In-memory copy of the pixel editor's base + overlay layers.
 *
 * The homepage unmounts <PixelEditor> when the user switches back to the
 * Generate step, and SkinPreview3D / Download PNG only knew about `skinUrl`
 * (the generated or imported file). This module keeps the edited layers for
 * the current skin so re-entering Edit restores them (layer split included)
 * and Download / the 3D stage use the edited pixels after leaving Edit.
 *
 * Intentionally not React state: it is written on every stroke and must not
 * re-render the page. Not persisted to storage (same lifetime as the
 * in-memory workbench store).
 */
export type EditorPixelCacheEntry = {
  /** skinUrl the editor was loaded from. A new generated/imported skin invalidates the entry. */
  sourceSkinUrl: string;
  base: Uint8ClampedArray;
  overlay: Uint8ClampedArray;
  /** Full base + overlay composite (same pixels as Download PNG), as a PNG data URL. */
  fullDataUrl: string;
};

let entry: EditorPixelCacheEntry | null = null;

export function getEditorPixelCache(sourceSkinUrl: string | null): EditorPixelCacheEntry | null {
  if (!entry || !sourceSkinUrl || entry.sourceSkinUrl !== sourceSkinUrl) return null;
  return entry;
}

export function setEditorPixelCache(next: EditorPixelCacheEntry): void {
  entry = next;
}

export function clearEditorPixelCache(): void {
  entry = null;
}
