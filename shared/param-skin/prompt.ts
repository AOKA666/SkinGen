import { ENUM } from "./types";
import { getSkinStyle, type SkinStyleId } from "../skin-styles";

/** Shared likeness rules for text + image param prompts (Chinese). */
const LIKENESS_RULES_ZH = `像度规则（官方 64×64 UV，不要编造新字段）：
- 长发 / 双马尾 / 披肩发 / 头发明显过肩 → hair.style 必须是 "long"（除非明显短发，否则不要用 short 或 bob）
- 发色尽量贴近参考（青绿/水色用青绿 hex，不要一律写成棕色）
- 偏女性 / 二次元 / 细手臂 → slim: true
- 长外套 / 巫师袍 / 斗篷 / 敞开夹克 → top.style 优先 "jacket"（有帽子兜帽可用 hoodie，西装用 suit）；深色外层 + 内衬/滚边用 color / accent / extra
- 短裙 / 百褶裙 → bottom.style: "skirt"；长裙 / 连衣裙 / 过膝裙 → bottom.style: "longskirt"
- 左胸口有校徽/小贴章（如四色盾牌徽章） → top.emblem: "badge"，若看得出 4 个象限色可填写 top.badgeColors: ["#左上", "#右上", "#左下", "#右下"]
- 明显的大眼白卡通眼睛（如欧美卡通大白眼珠） → eyes.style: "wide"
- **不对称斜刘海遮单眼**：**默认必须是 "none"**。**仅当原图中一整只眼睛被一大绺长发完全遮住看不见时**（如哥特/偏分独眼造型），才设 hair.bangs: "left"（遮角色左眼=画面右侧）或 "right"（遮角色右眼=画面左侧）；只要**两只眼睛都能看见**（包括齐刘海、偏分短发、带发卡的波波头），必须设 "none"，绝不能遮住眼睛！
- **叠穿服饰**（例如 T 恤外穿吊带背心/马甲/围裙） → 底衣写在 top，外叠层写在 top.overtop: { style: "camisole"|"vest"|"apron", color: "#rrggbb", trim?: "#rrggbb" }，胸口图案（如爱心）仍写在 top.emblem
- **独立手套/半指手套/护腕**（非紧身战衣也能用） → gloves: { style: "fingerless"|"full", color: "#rrggbb", cuff?: "#rrggbb" }
- 头上可见发卡、发夹、蝴蝶结、小花、发箍、猫耳或星星头饰等装饰物件 → 必须填写 hairAcc: { style: "clip"|"bow"|"flower"|"headband"|"ears"|"star", color: "#rrggbb", side: "left"|"right"|"both" }（注意视角：side="left" 是角色左侧，即画面右边；side="right" 是角色右侧，即画面左边；双侧/居中对称填 "both"）
- 紧身战衣 / 超级英雄服 / 忍者服（非金属硬甲）：
  - top.style 必须用 "bodysuit"（不要错用成金属 armor）。
  - **严格区分披风与身体**：绝不要把背后的披风颜色污染到手臂、躯干两侧或大腿上！有披风时把披风颜色单独写进 top.cape（如超人 "#be1e28"），无披风则省略 top.cape。
  - **有面罩/头套**（如蜘蛛侠/忍者）：hat.style="mask"，hat.color=面罩主色，hat.color2=深色眼眶/网纹色（如 "#161620"），eyes.style="angled"（或 "slit"/"visor"），eyes.color=眼片色（如 "#f5f7fc"），hair.style="none"，mouth="none"；有蛛网纹路时 top.detail="web"、top.emblem="spider"、top.extra="#161620"。
  - **无面罩经典英雄**（如超人/神奇女侠/美队）：hat.style="none"，保留真实发型与发色（如短发 "short"），保留清晰面部与嘴巴（mouth 用 "flat" 或 "smile"，不要用 "none"）；top.color=主战衣色（如蓝），top.accent=徽章底/辅色（如红），top.extra=徽章主符号色（如亮黄 "#f2c429"，绝不要写黑）；露出肉色双手时设 top.gloves=false，戴手套时设 top.gloves=true；有外穿三角裤/短裤配腰带时 bottom.style="shorts"、bottom.color=短裤色（如红）、bottom.accent=腰带色（如金黄）；靴子颜色单独写在 shoes.color（如红靴 "#c62028"），shoes.style="boot"。
- 金属盔甲 / 机甲 / 全身战甲 → top.style 必须是 "armor"；主色=装甲主色，accent=镶边/肩甲高光色，extra=发光部位颜色（如胸口反应堆/手掌光）
- 有金属头盔/铁面甲盖住脸 → hat.style 必须是 "helmet"；hat.color=盔体外壳色，hat.color2=面甲色；hair.style 用 "none"；eyes.color 用眼缝/发光眼色
- 兜帽角色用 hat.style: "hood"；王冠角色用 hat.style: "crown"
- 胸口有明显徽章/标志 → top.emblem 可选 ${ENUM.emblem.join("|")}；有圆形发光反应堆/胸口灯时 top.detail 用 "emblem"、top.emblem 用 "reactor"（发光色写在 top.extra）
- 不要把整颗头涂成头发色实心方块；无头盔/面罩时脸正面必须保留肤色 + 眼睛 + 嘴巴可读；有头盔/面罩时不要画裸肤脸
- 优先 shade: "rich"；不要输出 art 像素数组（渲染器会根据以上语义字段自动生成精准对称的高清像素细节）`;

/** Shared likeness rules (English) for vision image prompt. */
const LIKENESS_RULES_EN = `Likeness rules (official 64×64 UV only; do not invent fields):
- Long hair, twin-tails, pigtails, or hair past the shoulders → hair.style MUST be "long" (never short/bob unless the hair is clearly short).
- Match hair color closely (teal/aqua → a teal hex, not brown).
- Feminine / anime / slim arms → slim: true when appropriate.
- Long coats, wizard robes, cloaks, open jackets → prefer top.style "jacket" (or "hoodie" if hooded, "suit" for formal blazer+tie); dark outer + accent lining/trim via color/accent/extra.
- Short skirts / pleated mini skirts → bottom.style: "skirt"; long skirts / maxi dresses / gowns → bottom.style: "longskirt".
- Small school crest / patch on the left chest (e.g. 4-color mini shield) → set top.emblem: "badge" and optionally top.badgeColors: [TL, TR, BL, BR] hex array.
- Expressive cartoon eyes with prominent white sclera → eyes.style: "wide".
- **Asymmetric side-swept bangs covering one eye**: **DEFAULT MUST BE "none"**. ONLY set hair.bangs: "left" (viewer's RIGHT eye hidden) or "right" (viewer's LEFT eye hidden) when **one entire eye is completely hidden/obscured behind a heavy hair curtain**. Whenever **both eyes are visible** (even with side-parted hair, fluffy bangs, or a hair clip), hair.bangs MUST be "none" — never cover visible eyes!
- **Layered overtop** (e.g. camisole/crop tank, vest, or apron worn OVER a shirt) → keep the inner shirt in top, and put the outer layer in top.overtop: { style: "camisole"|"vest"|"apron", color: "#rrggbb", trim?: "#rrggbb" }. Keep any graphic on the camisole (e.g. heart) in top.emblem + top.extra.
- **Standalone gloves / fingerless gloves / arm warmers** (for ANY outfit, not just bodysuits) → set gloves: { style: "fingerless"|"full", color: "#rrggbb", cuff?: "#rrggbb" }.
- ANY visible hair clip, hairpin, barrette, bow/ribbon, flower, headband, cat/animal ears, or star ornament on the head → ALWAYS set hairAcc: { style: "clip"|"bow"|"flower"|"headband"|"ears"|"star", color: "#rrggbb", side: "left"|"right"|"both" }. Perspective: side="left" is the wearer's left (viewer's RIGHT side of the photo); side="right" is the wearer's right (viewer's LEFT side); symmetrical/centered uses "both".
- Fabric superhero suits, spandex bodysuits, ninja/masked outfits (NOT metal armor):
  - top.style MUST be "bodysuit" (NEVER metal armor).
  - **Separate capes from the body**: NEVER bleed a cape's color onto the arms, torso sides, or thighs! Put any cape color in top.cape (e.g. "#be1e28" for Superman); omit top.cape if there is no cape.
  - **Masked heroes** (e.g. Spider-Man, ninja): hat.style="mask", hat.color=mask primary, hat.color2=dark rim/line color (e.g. "#161620"), eyes.style="angled" (or "slit"/"visor"), eyes.color=lens color (e.g. "#f5f7fc"), hair.style="none", mouth="none"; if webbed set top.detail="web", top.emblem="spider", top.extra="#161620"; top.accent=secondary suit color, bottom.color=secondary leg color, shoes.color=boot color.
  - **Unmasked classic heroes** (e.g. Superman, Wonder Woman): hat.style="none", keep real hair.style (e.g. "short") and hair color, keep visible face with mouth="flat" or "smile" (NOT "none"); top.color=main suit color (e.g. blue), top.accent=emblem/trim color (e.g. red), top.extra=emblem symbol color (e.g. bright yellow "#f2c429"); set top.gloves=false when bare skin hands are visible (true when gloved); for trunks over tights use bottom.style="shorts", bottom.color=trunks color (e.g. red), bottom.accent=belt color (e.g. gold/yellow); ALWAYS put boot color in shoes.color (e.g. red "#c62028") with shoes.style="boot".
- Metal armor, mechs, full-body battle suits → top.style MUST be "armor"; color=primary plate, accent=trim/shoulder gold, extra=glow color (chest reactor / palm lights).
- Metal helmet, faceplate, or iron mask covering the face → hat.style MUST be "helmet"; hat.color=shell, hat.color2=faceplate; hair.style "none"; eyes.color = slit/glow eye color.
- Hooded characters → hat.style: "hood"; crowned characters → hat.style: "crown".
- Chest emblem / badge → set top.emblem (${ENUM.emblem.join("|")}); for clear circular chest badge / arc reactor / chest lamp set top.detail "emblem" and top.emblem "reactor" (put the glow hex in top.extra).
- Do NOT paint the entire head as a solid hair-colored cube; without a helmet/mask keep skin + eyes + mouth readable; with a helmet/mask use mask/faceplate + eyes, not a bare skin face.
- Prefer shade: "rich". Do NOT output an "art" pixel array — the renderer paints crisp symmetrical pixel art directly from these semantic fields.`;

/** AI is a Minecraft skin designer; output only one JSON object; no explanation; no code fence. */
// Keep optional detail last so an interrupted detail block can fall back to the complete base.
function designRules(style?: SkinStyleId) {
  return `V2 pixel design: finish all normal fields first. Then add one final top-level "design" object to draw the most distinctive details that the base fields miss. Use it for unusual shapes, prints, color boundaries, layered clothing, face markings or asymmetric features. Do not duplicate basic features or invent decorations. Omit for a simple subject with no missing details.
Schema example for an imaginary two-tone diamond only (never copy unless requested): "design":{"palette":{"A":"#247788","B":"#71ddee"},"patches":[{"part":"bodyO","face":"front","x":2,"y":3,"rows":[".AA.","ABBA",".AA."]}]}.
Choose 1-8 small patches, at most 160 painted cells total. Palette keys are single letters or digits. Each rows string is one horizontal row. Dot leaves existing pixels untouched. Dash clears overlay only. Use base for flat designs and suffix O for raised details or to replace existing outer pixels. Base lies under overlay.
part: head (8x8), body (8x12), rArm/lArm/rLeg/lLeg (4x12), or add O to any part. r means wearer's right (viewer left on front). face: front/back/left/right/top/bottom. Depth 4 except head depth 8. x,y zero-based from top left looking at that face. mirror:true adds a reflected copy on opposite limb or half. Keep eyes visible unless masked. Match colors across seams. Prefer front and visible sides. Never output legacy art.
${style && style !== "classic" ? "The outfit will be replaced. Only design the head and hair." : ""}`;
}

export function buildPrompt(t: string, style?: SkinStyleId): string {
  const styleHint = style ? getSkinStyle(style).promptHintZh : "";
  return `你是专业 Minecraft 64×64 像素皮肤设计师。根据用户描述，只输出一个 JSON 对象，不要解释，不要代码块。
字段与可选值：
slim: true 或 false（纤细手臂，女性角色常用）
skin: "#rrggbb" 肤色
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb", bangs?: "none"|"left"|"right"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
mouth: ${ENUM.mouth.join("|")}
blush: true 或 false
glasses: true 或 false, glassesColor: "#rrggbb"
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"}（helmet 时 color=盔壳、color2=面甲；mask 时 color=面罩主色、color2=纹路/眼眶色）
hairAcc: {style: ${ENUM.hairAcc.join("|")}, color: "#rrggbb", side: "left"|"right"|"both"}（可选；头饰如发卡 clip/蝴蝶结 bow/小花 flower/发箍 headband/猫耳 ears/星星 star）
top: {style: ${ENUM.top.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, emblem: ${ENUM.emblem.join("|")}, extra: "#rrggbb", overtop?: {style: "camisole"|"vest"|"apron", color: "#rrggbb", trim?: "#rrggbb"}, badgeColors?: ["#rrggbb","#rrggbb","#rrggbb","#rrggbb"], cape?: "#rrggbb", gloves?: true|false}（extra 是领结/徽章/网纹/发光色；overtop 为叠穿外层；badgeColors 为 2×2 左胸校徽四色；cape 仅在有披风时填写披风颜色；gloves 仅用于战衣，false=裸手）
gloves?: {style: "fingerless"|"full", color: "#rrggbb", cuff?: "#rrggbb"}（任意服饰通用的独立手套/半指手套/护腕）
bottom: {style: ${ENUM.bottom.join("|")}, color: "#rrggbb", accent: "#rrggbb"}（accent 用于腰带或裙摆边）
socks: {style: ${ENUM.socks.join("|")}, color: "#rrggbb", stripe: "#rrggbb"}
shoes: {style: ${ENUM.shoes.join("|")}, color: "#rrggbb"}
texture: ${ENUM.texture.join("|")}（可选；默认 fine）
shade: ${ENUM.shade.join("|")}（可选；烘焙光影强度，默认 rich=立体；不要强制 none）
配色要协调，上衣、下装、鞋之间保持明暗对比。立体感靠 shade=rich + art 像素明暗层次，不要把皮肤画成平涂。
${LIKENESS_RULES_ZH}${styleHint ? `\n${styleHint}` : ""}
${designRules(style)}
用户描述：${t}`;
}

export const IMAGE_PARAM_PROMPT =
  "Look carefully at the attached reference image and design a high-likeness 64x64 Minecraft skin as a single JSON object (no explanation, no code fence). Study the character's exact colors, mask/face, eye shape, hair silhouette, clothing cut, color-blocking, emblems, webbing/patterns, gloves, and boots. Preserve distinctive silhouette cues: long/twin-tail hair must stay hair.style long; robes/coats must map to jacket (or hoodie if hooded); fabric masked suits must map to top.style bodysuit + hat.style mask (never metal armor); metal armor/mechs must map to top.style armor with hat.helmet when a helmet/faceplate is visible, and chest glow as detail emblem + extra; never collapse armor into a plain tshirt, and never collapse long hair/robes into short hair + tshirt.";

/** Same field contract as text design; used with a vision model and an attached image. */
export function buildImagePrompt(notes: string, style?: SkinStyleId): string {
  const n = String(notes || "").trim();
  const styleHint = style ? getSkinStyle(style).promptHintEn : "";
  return `${IMAGE_PARAM_PROMPT}
Fields and allowed values:
slim: true or false (slim arms; often true for feminine looks)
Always include a top-level photo object, also for drawings. Follow the coat hem down the legs. For open robes or long coats reaching below the knees set top.style="jacket", photo.robe=true, top.color=outer panels, top.accent=inner garment, bottom.style="jeans", bottom.color=visible trousers, bottom.accent=sash color and photo.waist="belt" for a visible sash. Set photo.trim to hex color only for visible decorative hem embroidery. Omit robe on hip-length jackets.
For two long locks visibly draped down the chest set hair.style="long", photo.frontLocks=true. For a horizontal band across the forehead set hairAcc.style="headband", hairAcc.color=band color and photo.foreheadBand=true. For a visible plume also set photo.feather to its hex color and hairAcc.side to its wearer side. Omit absent details. Inspect shoulders, neckline, wrists, shirt print and hem separately. Ignore background objects. Include each accessory color as #rrggbb only when visible; omit absent accessories.
photo: {backpack?: color of backpack straps, headphones?: color of headphones resting around neck only, necklace?: chain color, watch?: watch band color, wrist: "left" or "right" from wearer's perspective, waist: "loose" for untucked shirt covering waistband, "belt" only for visible belt, otherwise "plain", fringe: true for tousled short bangs else false, digits: string of 1-4 clearly visible shirt digits or "", ink: print color}
Use "sleeveless" for a single tank or sleeveless shirt with exposed shoulders. Set top.style="tshirt", color=visible fabric, accent=same color for solid fabric, detail="plain" if unprinted, omit overtop. A sliver of lining at the armhole is not a second shirt. Require distinct visible garments for vest/jacket layering. Never infer a headband from a hairline, part or shine. Omit uncertain accessories. Jeans alone do not imply a belt.
For tees and overshirts include photo.sleeves ("sleeveless", "short", "elbow" for rolled or half sleeves, "long" to the wrist). Omit if hidden. Inspect the garment under each shoulder and both sleeves. An open overshirt or flannel over a tee is top.style="jacket". For checks/tartan set detail="plaid", color=outer fabric ground, extra=contrasting check stripe, accent=actual inner shirt. Keep these three colors independent. For a closed check shirt use jacket with detail plaid and accent equal to the ground color.
Ignore buildings, foliage, books, phones and folders when matching garment colors. If cropped at the waist, use visible trouser fabric or neutral dark jeans if unseen. Never sample the shirt or props for trousers. For a backpack set photo.strap to "left", "right" (wearer's shoulder, viewer's opposite) or "both" based on visible straps. Wired earbuds are not neck headphones.
For numeric prints use top.detail="plain" and top.emblem="none". Never replace lettering with a shield or reactor. Separate shoe upper color from white sole and striped socks. Preserve asymmetry. Return strict JSON without optional markers.
skin: "#rrggbb" skin tone
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb", bangs?: "none"|"left"|"right"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
mouth: ${ENUM.mouth.join("|")}
blush: true or false
glasses: true or false, glassesColor: "#rrggbb"
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"} (for helmet: color=shell, color2=faceplate)
hairAcc: {style: ${ENUM.hairAcc.join("|")}, color: "#rrggbb", side: "left"|"right"|"both"} (optional; ALWAYS fill when a hair clip, bow, flower, headband, animal ears, or star pin is visible; side="left" = wearer's left / viewer's RIGHT)
top: {style: ${ENUM.top.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, emblem: ${ENUM.emblem.join("|")}, extra: "#rrggbb", overtop?: {style: "camisole"|"vest"|"apron", color: "#rrggbb", trim?: "#rrggbb"}, badgeColors?: ["#rrggbb","#rrggbb","#rrggbb","#rrggbb"], cape?: "#rrggbb", gloves?: true|false} (extra is bow / emblem symbol / web / armor glow color; overtop is an outer layer over the base shirt; badgeColors is optional 2x2 chest crest colors; cape only when a cape is worn; gloves=false for bare hands on a bodysuit)
gloves?: {style: "fingerless"|"full", color: "#rrggbb", cuff?: "#rrggbb"} (top-level standalone gloves / fingerless gloves / arm warmers for ANY outfit)
bottom: {style: ${ENUM.bottom.join("|")}, color: "#rrggbb", accent: "#rrggbb"} (accent is belt or skirt trim)
socks: {style: ${ENUM.socks.join("|")}, color: "#rrggbb", stripe: "#rrggbb"}
shoes: {style: ${ENUM.shoes.join("|")}, color: "#rrggbb"}
texture: ${ENUM.texture.join("|")} (optional; default fine)
shade: ${ENUM.shade.join("|")} (optional baked lighting; default rich for depth; do not force none)
Keep colors coordinated with contrast between top, bottom, and shoes. Prefer shade=rich so the skin is not flat.
${LIKENESS_RULES_EN}${styleHint ? `\n${styleHint}` : ""}
${designRules(style)}
${n ? `User notes: ${n}` : "No extra user notes."}`;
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
