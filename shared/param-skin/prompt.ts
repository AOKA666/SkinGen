import { ENUM } from "./types";
import { getSkinStyle, type SkinStyleId } from "../skin-styles";

/** Shared likeness rules for text + image param prompts (Chinese). */
const LIKENESS_RULES_ZH = `像度规则（官方 64×64 UV，不要编造新字段）：
- 长发 / 双马尾 / 披肩发 / 头发明显过肩 → hair.style 必须是 "long"（除非明显短发，否则不要用 short 或 bob）
- 发色尽量贴近参考（青绿/水色用青绿 hex，不要一律写成棕色）
- 偏女性 / 二次元 / 细手臂 → slim: true
- 长外套 / 巫师袍 / 斗篷 / 敞开夹克 → top.style 优先 "jacket"（有帽子兜帽可用 hoodie，西装用 suit）；深色外层 + 内衬/滚边用 color / accent / extra
- 裙子 / 百褶裙 → bottom.style: "skirt"
- 紧身战衣 / 超级英雄面罩 / 忍者服（非金属硬甲）→ top.style 必须用 "bodysuit"，hat.style 必须用 "mask"（不要错用成金属 armor/helmet）；hat.color=面罩主色，hat.color2=深色眼眶/网纹色（如 "#161620"），eyes.style="angled"（或 "slit"/"visor"），eyes.color=眼片色（如白色 "#f5f7fc"）；有蛛网纹路时 top.detail="web"、top.emblem="spider"、top.extra="#161620"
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
- Skirts / pleated → bottom.style: "skirt".
- Fabric superhero suits, spandex bodysuits, ninja/masked outfits (NOT metal armor) → top.style MUST be "bodysuit" and hat.style MUST be "mask" (NEVER metal armor/helmet); hat.color=mask primary color, hat.color2=dark rim/line color (e.g. "#161620"), eyes.style="angled" (for big angled superhero lenses) or "slit"/"visor", eyes.color=lens color (e.g. "#f5f7fc"), hair.style="none", mouth="none"; if webbed set top.detail="web", top.emblem="spider", top.extra="#161620"; top.accent=secondary suit color (e.g. blue sides/legs), bottom.color=secondary leg color.
- Metal armor, mechs, full-body battle suits → top.style MUST be "armor"; color=primary plate, accent=trim/shoulder gold, extra=glow color (chest reactor / palm lights).
- Metal helmet, faceplate, or iron mask covering the face → hat.style MUST be "helmet"; hat.color=shell, hat.color2=faceplate; hair.style "none"; eyes.color = slit/glow eye color.
- Hooded characters → hat.style: "hood"; crowned characters → hat.style: "crown".
- Chest emblem / badge → set top.emblem (${ENUM.emblem.join("|")}); for clear circular chest badge / arc reactor / chest lamp set top.detail "emblem" and top.emblem "reactor" (put the glow hex in top.extra).
- Do NOT paint the entire head as a solid hair-colored cube; without a helmet/mask keep skin + eyes + mouth readable; with a helmet/mask use mask/faceplate + eyes, not a bare skin face.
- Prefer shade: "rich". Do NOT output an "art" pixel array — the renderer paints crisp symmetrical pixel art directly from these semantic fields.`;

/** AI is a Minecraft skin designer; output only one JSON object; no explanation; no code fence. */
export function buildPrompt(t: string, style?: SkinStyleId): string {
  const styleHint = style ? getSkinStyle(style).promptHintZh : "";
  return `你是专业 Minecraft 64×64 像素皮肤设计师。根据用户描述，只输出一个 JSON 对象，不要解释，不要代码块。
字段与可选值：
slim: true 或 false（纤细手臂，女性角色常用）
skin: "#rrggbb" 肤色
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
mouth: ${ENUM.mouth.join("|")}
blush: true 或 false
glasses: true 或 false, glassesColor: "#rrggbb"
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"}（helmet 时 color=盔壳、color2=面甲；mask 时 color=面罩主色、color2=纹路/眼眶色）
top: {style: ${ENUM.top.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, extra: "#rrggbb"}（extra 是领结/徽章/网纹/发光色）
bottom: {style: ${ENUM.bottom.join("|")}, color: "#rrggbb", accent: "#rrggbb"}（accent 用于腰带或裙摆边）
socks: {style: ${ENUM.socks.join("|")}, color: "#rrggbb", stripe: "#rrggbb"}
shoes: {style: ${ENUM.shoes.join("|")}, color: "#rrggbb"}
texture: ${ENUM.texture.join("|")}（可选；默认 fine）
shade: ${ENUM.shade.join("|")}（可选；烘焙光影强度，默认 rich=立体；不要强制 none）
配色要协调，上衣、下装、鞋之间保持明暗对比。立体感靠 shade=rich + art 像素明暗层次，不要把皮肤画成平涂。
${LIKENESS_RULES_ZH}${styleHint ? `\n${styleHint}` : ""}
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
Always include a top-level photo object. Inspect shoulders, neckline, wrists, shirt print and hem separately. Ignore background objects. Include each accessory color as #rrggbb only when visible; omit absent accessories.
photo: {backpack?: color of backpack straps, headphones?: color of headphones resting around neck only, necklace?: chain color, watch?: watch band color, wrist: "left" or "right" from wearer's perspective, waist: "loose" for untucked shirt covering waistband, "belt" only for visible belt, otherwise "plain", fringe: true for tousled short bangs else false, digits: string of 1-4 clearly visible shirt digits or "", ink: print color}
For tees and overshirts include photo.sleeves ("short", "elbow" for rolled or half sleeves, "long" to the wrist). Omit if hidden. Inspect the garment under each shoulder and both sleeves. An open overshirt or flannel over a tee is top.style="jacket". For checks/tartan set detail="plaid", color=outer fabric ground, extra=contrasting check stripe, accent=actual inner shirt. Keep these three colors independent. For a closed check shirt use jacket with detail plaid and accent equal to the ground color.
Ignore buildings, foliage, books, phones and folders when matching garment colors. If cropped at the waist, use visible trouser fabric or neutral dark jeans if unseen. Never sample the shirt or props for trousers. For a backpack set photo.strap to "left", "right" (wearer's shoulder, viewer's opposite) or "both" based on visible straps. Wired earbuds are not neck headphones.
For numeric prints use top.detail="plain" and top.emblem="none". Never replace lettering with a shield or reactor. Separate shoe upper color from white sole and striped socks. Preserve asymmetry. Return strict JSON without optional markers.
skin: "#rrggbb" skin tone
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
mouth: ${ENUM.mouth.join("|")}
blush: true or false
glasses: true or false, glassesColor: "#rrggbb"
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"} (for helmet: color=shell, color2=faceplate)
top: {style: ${ENUM.top.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, emblem: ${ENUM.emblem.join("|")}, extra: "#rrggbb"} (extra is bow / emblem / web / armor glow color)
bottom: {style: ${ENUM.bottom.join("|")}, color: "#rrggbb", accent: "#rrggbb"} (accent is belt or skirt trim)
socks: {style: ${ENUM.socks.join("|")}, color: "#rrggbb", stripe: "#rrggbb"}
shoes: {style: ${ENUM.shoes.join("|")}, color: "#rrggbb"}
texture: ${ENUM.texture.join("|")} (optional; default fine)
shade: ${ENUM.shade.join("|")} (optional baked lighting; default rich for depth; do not force none)
Keep colors coordinated with contrast between top, bottom, and shoes. Prefer shade=rich so the skin is not flat.
${LIKENESS_RULES_EN}${styleHint ? `\n${styleHint}` : ""}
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
