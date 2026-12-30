export {
  CLASSIC_UNUSED_TEXELS,
  CLASSIC_USED_TEXELS,
  FACES,
  hash,
  hex,
  mask,
  mix,
  mul,
  parts,
  rect,
  rgb,
  usedTexelCount,
  type Face,
  type Part,
  type PartKey,
  type Parts,
} from "./uv";
export { Painter, paintDebug, paintHead, paintSkin, SIDES } from "./painter";
export type { Painter as SkinPainter } from "./painter";
export {
  DEFAULT_SPEC,
  ENUM,
  enforceSheet,
  hasPixelArt,
  isDebugSkin,
  isFullFaceHelmet,
  PRESETS,
  randomSpec,
  render,
  sanitize,
  unusedTransparency,
  type MaskReport,
  type Preset,
  type RenderResult,
  type SkinPixelArt,
  type SkinSpec,
} from "./spec";
export type {
  BangsSide,
  BottomStyle,
  DetailStyle,
  EmblemStyle,
  EyesStyle,
  GlovesStyle,
  HairAccSide,
  HairAccStyle,
  HairStyle,
  HatStyle,
  MouthStyle,
  OvertopStyle,
  ShadeStyle,
  ShoesStyle,
  SocksStyle,
  SubjectType,
  TextureStyle,
  TopStyle,
} from "./types";
export { buildPrompt, buildImagePrompt, extractJsonObject, IMAGE_PARAM_PROMPT, textOf } from "./prompt";
export { apply as applyLighting, col as hueShiftCol, makeRamp, tone as lightingTone, SHADE_STRENGTH, type ColorRamp } from "./lighting";

export {
  convertSkinArmModelRgba,
  detectSkinArmModel,
  ensureSkinArmModelRgba,
  type ArmModel,
} from "./model-convert";
export { refineSpecColorsFromImage, detectArmorCues, findCharacterBounds, type RgbaBuffer, type ArmorCueReport } from "./sample-colors";
export {
  applyRefineDelta,
  buildRefinePrompt,
  mergePixelDesigns,
  renderSkinPreviewSheet,
  type RefineDelta,
  type RefineResult,
} from "./refine";
