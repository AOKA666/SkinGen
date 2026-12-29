import { ENUM } from "./types";
import { getSkinStyle, type SkinStyleId } from "../skin-styles";

/** Concise likeness rules for text param prompt (Chinese). */
const LIKENESS_RULES_ZH = `像度规则（64×64 UV，不编造字段）：
- 长发/双马尾/过肩 → hair.style 必须是 "long"；发色贴近原述；偏女性/二次元 → slim: true，二次元大眼用 eyes.style: "anime"，卡通大白眼用 "wide"
- 长外套/巫师袍/斗篷/敞开夹克 → top.style: "jacket"（兜帽用 hoodie，西装用 suit）；短裙 "skirt"，长裙/连衣裙 "longskirt"，超短热裤（露出大腿）用 "hotpants"，齐膝短裤用 "shorts"；鞋：高筒/中筒靴才用 "boot"，皮鞋/高跟鞋/玛丽珍/低帮踝鞋用 "loafer"
- 帽子：全包棒球帽才用 "cap"；斜戴迷你小礼帽/贝雷帽/头顶一侧装饰帽（露出刘海）必须用 hat.style: "minihat"（绝不要用 cap 盖死额头）
- 斜刘海 hair.bangs 默认 "none"，仅一整只眼被完全遮住时才设 "left"/"right"
- 叠穿外层填 top.overtop，独立手套填 gloves，头饰填 hairAcc（side="left" 为角色左侧=画面右）
- 左胸四色小徽章填 top.emblem: "badge" + top.badgeColors；胸口标志仅在确有大号图形符号时选 ${ENUM.emblem.join("|")}，纽扣/领结/花边设 "none" 并用 design 细画
- 紧身战衣/忍者用 top.style: "bodysuit"（非 armor）；披风色只放 top.cape；裸手设 top.gloves: false；面罩设 hat.style: "mask" + hair.style: "none" + mouth: "none"
- 金属盔甲/机甲用 top.style: "armor"（color=主甲, accent=镶边, extra=发光），金属头盔用 hat.style: "helmet" + hair.style: "none"
- 无头盔/面罩时脸正面保留肤色+眼+嘴；优先 shade: "rich"，绝不输出旧 art 字段`;

/** Concise likeness rules for vision image prompt (English). */
const LIKENESS_RULES_EN = `Rules (64×64 UV, no invented fields):
- Long/twin-tail/past-shoulder hair→hair.style MUST be "long". Match hex. Feminine/anime→slim:true, eyes "anime" (cartoon→"wide"; "slit"/"angled"/"visor" mask/helmet only).
- Long coats/wizard robes/cloaks/open jackets→top.style "jacket" (top.accent=inner chest shirt; hooded:"hoodie", blazer+tie:"suit"). Mini skirt:"skirt"; long skirt/gown:"longskirt"; short shorts showing thigh→"hotpants" (knee-length→"shorts"). bottom.accent=belt/sash/trim. Shoes:"boot" for tall boots only; heels/pumps/low shoes→"loafer".
- Hats: "cap" ONLY for full-forehead caps; tilted mini top-hats/berets/side hats showing bangs→"minihat".
- hair.bangs defaults "none"; "left"/"right" ONLY if one eye is fully hidden.
- Overtop→top.overtop; standalone gloves→gloves; clip/bow/flower/headband/ears/star→hairAcc (side="left"=wearer left/viewer right); chest crest→emblem "badge"+badgeColors. Use top.emblem ONLY for literal graphic icons (NOT buttons/bows/cravats→set "none", paint in "design").
- Fabric hero/ninja suit→top.style "bodysuit" (not armor); cape ONLY in top.cape; bare hands→top.gloves=false; masked→hat.style "mask" (color2=dark rim), eyes "angled"|"slit"|"visor", hair "none", mouth "none".
- Metal armor/mech→top.style "armor" (color=plate,accent=trim,extra=glow); helmet→hat.style "helmet" (color=shell,color2=faceplate), hair "none"; chest reactor→detail "emblem", emblem "reactor".
- Never turn head into a solid hair-colored cube; keep face readable if unmasked. Prefer shade: "rich". Never output legacy "art".`;

/** Compact V2 pixel-design protocol: lightweight by default, compact slash-rows only when base fields miss key motifs. */
function designRules(style?: SkinStyleId) {
  return `V2 pixel design (optional, MUST be last key):
Renderer paints hue-shifted hair strands, shine, blush & cloth folds.
- Lightweight mode: simple photos/everyday clothes matched above→OMIT "design".
- Detailed anime/fantasy/costume characters: use 2-4 focused patches on bodyO.front / rLegO.front / headO.front for focal details missed above (cravat/buttons, waist bow/gem, thigh garter, prints). Never duplicate base clothes.
- Compact "/"-joined rows: "design":{"palette":{"A":"#247788","B":"#71ddee"},"patches":[{"part":"bodyO","face":"front","x":2,"y":3,"rows":".AA./ABBA/.AA."}]}
- Limit: 1-4 patches, <=80 cells, <=8 single-char keys. "." skips, "-" clears overlay.
- part: head(8x8), body(8x12), rArm/lArm/rLeg/lLeg(4x12), +O=overlay (r=wearer right). face: front|back|left|right|top|bottom. mirror:true reflects opposite side. Keep eyes clear unless masked.
${style && style !== "classic" ? "Themed outfit replaces body/limbs: only design head/hair." : ""}`.trim();
}

export function buildPrompt(t: string, style?: SkinStyleId): string {
  const styleHint = style ? getSkinStyle(style).promptHintZh : "";
  return `你是 Minecraft 64×64 皮肤设计师。只输出一个 JSON 对象，无解释、无代码块。
字段：
slim: bool, skin: "#rrggbb", mouth: ${ENUM.mouth.join("|")}, blush: bool, glasses: bool, glassesColor: "#rrggbb"
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb", bangs?: "none"|"left"|"right"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"}
hairAcc?: {style: ${ENUM.hairAcc.join("|")}, color: "#rrggbb", side: "left"|"right"|"both"}
top: {style: ${ENUM.top.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, emblem: ${ENUM.emblem.join("|")}, extra: "#rrggbb", overtop?: {style: "camisole"|"vest"|"apron", color: "#rrggbb", trim?: "#rrggbb"}, badgeColors?: [4 hex], cape?: "#rrggbb", gloves?: bool}
gloves?: {style: "fingerless"|"full", color: "#rrggbb", cuff?: "#rrggbb"}
bottom: {style: ${ENUM.bottom.join("|")}, color: "#rrggbb", accent: "#rrggbb"}
socks: {style: ${ENUM.socks.join("|")}, color: "#rrggbb", stripe: "#rrggbb"}
shoes: {style: ${ENUM.shoes.join("|")}, color: "#rrggbb"}
texture: ${ENUM.texture.join("|")}, shade: ${ENUM.shade.join("|")}
${LIKENESS_RULES_ZH}${styleHint ? `\n${styleHint}` : ""}
${designRules(style)}
描述：${t}`;
}

export const IMAGE_PARAM_PROMPT =
  "Inspect the image and output ONE compact JSON object (no prose/fence) for a 64x64 Minecraft skin. Match true colors, face/mask, eye style, hair (long/twin-tails stay hair.style long), outfit cut (robes/coats->jacket, fabric hero suits->bodysuit+mask, metal armor->armor+helmet+emblem glow), gloves, footwear.";

/** Concise vision prompt matching the SkinSpec + compact V2 design contract. */
export function buildImagePrompt(notes: string, style?: SkinStyleId): string {
  const n = String(notes || "").trim();
  const styleHint = style ? getSkinStyle(style).promptHintEn : "";
  return `${IMAGE_PARAM_PROMPT}
Schema:
slim:bool, skin:hex, mouth:${ENUM.mouth.join("|")}, blush:bool, glasses:bool, glassesColor:hex
hair:{style:${ENUM.hair.join("|")},color:hex,bangs?:"none"|"left"|"right"}
eyes:{style:${ENUM.eyes.join("|")},color:hex}
hat:{style:${ENUM.hat.join("|")},color:hex,color2:hex}
hairAcc?:{style:${ENUM.hairAcc.join("|")},color:hex,side:"left"|"right"|"both"}
top:{style:${ENUM.top.join("|")},color:hex,accent:hex,detail:${ENUM.detail.join("|")},emblem:${ENUM.emblem.join("|")},extra:hex,overtop?:{style:"camisole"|"vest"|"apron",color:hex,trim?:hex},badgeColors?:[4 hex],cape?:hex,gloves?:bool}
gloves?:{style:"fingerless"|"full",color:hex,cuff?:hex}
bottom:{style:${ENUM.bottom.join("|")},color:hex,accent:hex}
socks:{style:${ENUM.socks.join("|")},color:hex,stripe:hex}
shoes:{style:${ENUM.shoes.join("|")},color:hex}
texture:${ENUM.texture.join("|")}, shade:${ENUM.shade.join("|")}
photo:{sleeves?:"sleeveless"|"short"|"elbow"|"long",waist:"loose"|"belt"|"plain",fringe:bool,digits:str,ink:hex,robe?:bool,trim?:hex,frontLocks?:bool,foreheadBand?:bool,feather?:hex,backpack?:hex,strap?:"left"|"right"|"both",headphones?:hex,necklace?:hex,watch?:hex,wrist?:"left"|"right"}
Photo cues (omit absent; ignore background; waist-cropped→dark jeans):
- Tank/sleeveless→photo.sleeves="sleeveless", top.style="tshirt", detail="plain", accent=color, omit overtop. waist="belt" ONLY if visible. Never infer headband from hairline/shine.
- Open knee+ robe/coat→jacket+photo.robe=true, top.accent=visible inner chest shirt/tunic (NOT sleeve lining), bottom.accent=waist sash/belt hex, photo.trim=hem hex if embroidered. Chest locks→hair="long"+photo.frontLocks=true. Forehead band→hairAcc="headband"+photo.foreheadBand=true (+photo.feather).
- Plaid overshirt→jacket+detail="plaid", color=ground, extra=check, accent=inner shirt (or ground if closed). Numeric shirt→detail="plain", emblem="none", photo.digits+ink.
${LIKENESS_RULES_EN}${styleHint ? `\n${styleHint}` : ""}
${designRules(style)}
${n ? `Notes: ${n}` : ""}`.trim();
}

export function extractJsonObject(text: string): unknown {
  const s = String(text || "");
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("The model did not return a JSON object.");
  return JSON.parse(s.slice(a, b + 1));
}

/** Parse Responses API output_text, output[].content[].text, or chat choices fallback. */
export function textOf(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const j = body as Record<string, unknown>;
  if (typeof j.output_text === "string" && j.output_text.trim()) return j.output_text;
  if (Array.isArray(j.output)) {
    const parts: string[] = [];
    for (const item of j.output) {
      if (!item || typeof item !== "object") continue;
      const content = (item as { content?: unknown }).content;
      if (typeof content === "string") parts.push(content);
      if (Array.isArray(content)) {
        for (const c of content) {
          if (!c || typeof c !== "object") continue;
          const rec = c as Record<string, unknown>;
          if (typeof rec.text === "string") parts.push(rec.text);
        }
      }
    }
    if (parts.join("").trim()) return parts.join("");
  }
  const choices = j.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const msg = (choices[0] as { message?: { content?: unknown }; text?: unknown }).message;
    const content = msg && typeof msg === "object" ? msg.content : undefined;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .map((c) => (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string" ? (c as { text: string }).text : ""))
        .join("");
    }
    const text = (choices[0] as { text?: unknown }).text;
    if (typeof text === "string") return text;
  }
  if (typeof j.text === "string") return j.text;
  return "";
}
