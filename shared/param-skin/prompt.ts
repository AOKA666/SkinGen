import { ENUM } from "./types";
import { getSkinStyle, type SkinStyleId } from "../skin-styles";

/** Concise likeness rules for text param prompt (Chinese). */
const LIKENESS_RULES_ZH = `像度规则（64×64 UV，不编造字段）：
- 先判断 subject 图片/角色类型：roblox（Roblox 头像/乐高积木小人，按实际表情选 mouth：张嘴大笑用 "open"、微笑用 "smile"、严肃/平嘴用 "flat"；简单圆点眼用 eyes.style:"round"）、anime（二次元/动漫/游戏立绘，用 eyes.style:"anime"）、cartoon（2D/3D 卡通吉祥物/动物拟人，大白眼用 "wide"）、armor（机甲/全套盔甲/蒙面英雄）、human（真人写实，默认）
- 长发/双马尾/过肩 → hair.style 必须是 "long"；发色贴近原述；偏女性/二次元 → slim: true，二次元大眼用 eyes.style: "anime"，卡通大白眼用 "wide"
- 长外套/巫师袍/斗篷/夹克 → top.style: "jacket"（闭合长褂/中式褂/扣紧大衣/拉链外套用 detail:"zipper"，color=外套主色、accent=领口点缀、extra=盘扣/纽扣，绝不要画成中间一大条亮色敞开夹克；拉链合上的连帽衫用 hoodie + detail:"zipper"；西装用 suit）；凡衣摆过腰的外套/风衣/长袍/燕尾服必须填 top.hem（"thigh"到大腿中段、"knee"到膝盖、"long"到小腿/脚踝露出裤脚与鞋、"backtail"纯后燕尾不挡前腿）；短裙 "skirt"，长裙/连衣裙 "longskirt"，超短热裤（露出大腿）用 "hotpants"，齐膝短裤用 "shorts"；鞋：高筒/中筒靴才用 "boot"，皮鞋/高跟鞋/玛丽珍/低帮踝鞋用 "loafer"
- 帽子：全包棒球帽才用 "cap"；露脸安全帽/工地帽/骑行头盔用 hat.style: "helmet"（color=帽壳、color2=帽檐，同时保持正常肤色/eyes/mouth）；正戴在头顶但露出刘海的圆帽/中式帽/贝雷帽/魔女帽/礼帽/水手帽用 hat.style: "roundhat"（color=帽身、color2=中央帽徽/符箓）；斜戴在一侧的迷你小礼帽/头顶侧饰帽用 hat.style: "minihat"（绝不要用 cap 盖死额头）
- 斜刘海 hair.bangs 默认 "none"，仅一整只眼被头发完全遮住时才设 "left"/"right"（眨眼/闭眼不要设 bangs）
- 叠穿外层填 top.overtop，独立手套填 gloves，头饰填 hairAcc（side="left" 为角色左侧=画面右）
- 左胸四色小徽章填 top.emblem: "badge" + top.badgeColors；胸口标志仅在确有大号图形符号时选 ${ENUM.emblem.join("|")}，纽扣/领结/花边设 "none" 并用 design 细画
- 紧身战衣/忍者用 top.style: "bodysuit"（非 armor）；披风色只放 top.cape；裸手设 top.gloves: false；面罩设 hat.style: "mask" + hair.style: "none" + mouth: "none"
- 金属盔甲/机甲用 top.style: "armor"（color=躯干底甲, accent=镶边, extra=胸口点缀），金属头盔用 hat.style: "helmet" + hair.style: "none"（eyes.color 必须与 hat.color2 形成明暗对比，不要画成空白面罩）
- 无头盔/面罩时脸正面保留肤色+眼+嘴；优先 shade: "rich"，绝不输出旧 art 字段`;

/** Concise likeness rules for vision image prompt (English). */
const LIKENESS_RULES_EN = `Rules (64×64 UV, no invented fields):
- subject FIRST: "roblox" (Roblox/Lego; mouth:"open" laughing|"smile"|"flat"; eyes:"round"), "anime" (anime/VTuber→"anime"), "cartoon" (mascot→"wide"), "armor" (mech/masked), "human" (photo).
- Long/twin-tail hair→hair.style MUST be "long". Feminine/anime→slim:true; "slit"/"angled"/"visor" mask/helmet only.
- Coats/wizard robes/jackets→"jacket": closed/mandarin coat→detail:"zipper" (accent=collar, extra=clasp); open→detail:"plain" (accent=inner chest shirt); zipped hoodie→"hoodie"+detail:"zipper"; blazer→"suit". Below-waist hem→top.hem:"thigh"|"knee"|"long" (calf/ankle coat/robe)|"backtail" (rear tails). Skirt:"skirt"|"longskirt"; thigh shorts→"hotpants" (knee→"shorts"). bottom.accent=belt/sash/trim. Boots:"boot"; low:"loafer".
- Hats: "cap" full-forehead; open hard/bike helmet→"helmet" (shell/brim, bare face); centered round/mandarin/beret/witch/sailor hat above bangs→"roundhat" (color=hat, color2=center crest); side mini hat→"minihat".
- hair.bangs="none" unless hair hides 1 eye (not winking). Overtop→top.overtop; gloves→gloves; hairAcc (side="left"=wearer left); crest→emblem "badge"+badgeColors (NOT buttons/bows→"none", use "design").
- Hero/ninja→"bodysuit", cape in top.cape, bare hands→top.gloves=false, mask→hat "mask" (color2=dark rim), eyes "angled"|"slit"|"visor", hair/mouth "none".
- Armor/mech→top "armor" (torso/trim/inset), helmet→hat "helmet" (shell/faceplate; eyes.color contrasts hat.color2), hair "none", reactor→detail "emblem"+emblem "reactor".
- No solid hair-colored cube; readable unmasked face. Prefer shade: "rich". Never output "art".`;

/** Compact V2 pixel-design protocol: lightweight by default, compact slash-rows only when base fields miss key motifs. */
function designRules(style?: SkinStyleId) {
  return `V2 pixel design (optional, last key; renderer shades):
- Lightweight mode: simple photos matched above→OMIT "design".
- Anime/fantasy/costume: 2-4 patches on bodyO.front/rLegO.back/rArmO/headO.front (cravat, buttons, waist bow, coat tails, prints). Visible glowing motifs (fire butterflies/runes/gems): bright core (#fff4c0)+halo (#ff8a24) on dark bodyO/rArmO/rLegO.back!
- Compact "/"-joined rows: "design":{"palette":{"A":"#247788","B":"#71ddee"},"patches":[{"part":"bodyO","face":"front","x":2,"y":3,"rows":".AA./ABBA/.AA."}]}
- Limit: 1-4 patches, <=80 cells, <=8 keys. "." skips, "-" clears overlay.
- part: head(8x8), body(8x12), rArm/lArm/rLeg/lLeg(4x12), +O=overlay (r=wearer right). face: front|back|left|right|top|bottom. mirror:true mirrors side. Keep eyes clear.
- Zones: body y=1-5 chest, 7-9 waist; leg y=1-4 thigh, 5-8 coat-hem emblem/trim (rLegO/lLegO.front), 6-9 sock, 10-11 low shoe.
${style && style !== "classic" ? "Themed outfit replaces body/limbs: only design head/hair." : ""}`.trim();
}

export function buildPrompt(t: string, style?: SkinStyleId): string {
  const styleHint = style ? getSkinStyle(style).promptHintZh : "";
  return `你是 Minecraft 64×64 皮肤设计师。只输出一个 JSON 对象，无解释、无代码块。
字段：
subject: ${ENUM.subject.join("|")}, slim: bool, skin: "#rrggbb", mouth: ${ENUM.mouth.join("|")}, blush: bool, glasses: bool, glassesColor: "#rrggbb"
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb", bangs?: "none"|"left"|"right"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"}
hairAcc?: {style: ${ENUM.hairAcc.join("|")}, color: "#rrggbb", side: "left"|"right"|"both"}
top: {style: ${ENUM.top.join("|")}, hem?: ${ENUM.hem.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, emblem: ${ENUM.emblem.join("|")}, extra: "#rrggbb", overtop?: {style: "camisole"|"vest"|"apron", color: "#rrggbb", trim?: "#rrggbb"}, badgeColors?: [4 hex], cape?: "#rrggbb", gloves?: bool}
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
  "Image to 64x64 Minecraft skin. Compact JSON object only. Match colors, face, hair (twin tails: hair.style long), armor, helmet and footwear. No invented emblem or glow unless visible.";

/** Concise vision prompt matching the SkinSpec + compact V2 design contract. */
export function buildImagePrompt(notes: string, style?: SkinStyleId): string {
  const n = String(notes || "").trim();
  const styleHint = style ? getSkinStyle(style).promptHintEn : "";
  return `${IMAGE_PARAM_PROMPT}
Schema:
subject:${ENUM.subject.join("|")}, slim:bool, skin:hex, mouth:${ENUM.mouth.join("|")}, blush:bool, glasses:bool, glassesColor:hex
hair:{style:${ENUM.hair.join("|")},color:hex,bangs?:"none"|"left"|"right"}
eyes:{style:${ENUM.eyes.join("|")},color:hex}
hat:{style:${ENUM.hat.join("|")},color:hex,color2:hex}
hairAcc?:{style:${ENUM.hairAcc.join("|")},color:hex,side:"left"|"right"|"both"}
top:{style:${ENUM.top.join("|")},hem?:${ENUM.hem.join("|")},color:hex,accent:hex,detail:${ENUM.detail.join("|")},emblem:${ENUM.emblem.join("|")},extra:hex,overtop?:{style:"camisole"|"vest"|"apron",color:hex,trim?:hex},badgeColors?:[4 hex],cape?:hex,gloves?:bool}
gloves?:{style:"fingerless"|"full",color:hex,cuff?:hex}
bottom:{style:${ENUM.bottom.join("|")},color:hex,accent:hex}
socks:{style:${ENUM.socks.join("|")},color:hex,stripe:hex}
shoes:{style:${ENUM.shoes.join("|")},color:hex}
texture:${ENUM.texture.join("|")}, shade:${ENUM.shade.join("|")}
photo:{sleeves?:"sleeveless"|"short"|"elbow"|"long",waist:"loose"|"belt"|"plain",fringe:bool,digits:str,ink:hex,backpack?:hex,strap?:"left"|"right"|"both",headphones?:hex,necklace?:hex,watch?:hex,wrist?:"left"|"right"}
armor?:{arms:hex,forearms:hex,thighs:hex,panel?:hex,palms?:hex,luminousEyes:bool,lowFeet:bool}
- Mechs: top=torso, armor.panel=chest plate (extra=inset), fists=gloves, bottom=shin/greave, lowFeet=short feet. No chest eyes. Reactor/palms/luminousEyes if lit.
Omit absent; ignore background; waist-cropped→dark jeans:
- longskirt: photo.slitDress=exposed leg (wearer left/right). photo.armBand=hex.
- Tank/sleeveless→sleeves="sleeveless", tshirt plain, accent=color, no overtop. Jackets/hoodies/coats→sleeves="long" unless short/rolled. waist="belt" ONLY if visible. No headband from hair shine.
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
