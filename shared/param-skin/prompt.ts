import { ENUM } from "./types";

/** Shared likeness rules for text + image param prompts (Chinese). */
const LIKENESS_RULES_ZH = `像度规则（官方 64×64 UV，不要编造新字段）：
- 长发 / 双马尾 / 披肩发 / 头发明显过肩 → hair.style 必须是 "long"（除非明显短发，否则不要用 short 或 bob）
- 发色尽量贴近参考（青绿/水色用青绿 hex，不要一律写成棕色）
- 偏女性 / 二次元 / 细手臂 → slim: true
- 长外套 / 巫师袍 / 斗篷 / 敞开夹克 → top.style 优先 "jacket"（有帽子兜帽可用 hoodie）；深色外层 + 内衬/滚边用 color / accent / extra
- 裙子 / 百褶裙 → bottom.style: "skirt"
- 金属盔甲 / 机甲 / 全身战甲 → top.style 必须是 "armor"；主色=装甲主色，accent=镶边/肩甲高光色，extra=发光部位颜色（如胸口反应堆/手掌光）
- 有头盔/面甲/铁面具盖住脸 → hat.style 必须是 "helmet"；hat.color=盔体外壳色，hat.color2=面甲色；hair.style 用 "none"；eyes.color 用眼缝/发光眼色
- 胸口有明显圆形徽章/反应堆/胸口灯 → top.detail 用 "emblem"（发光色写在 top.extra）
- 不要把整颗头涂成头发色实心方块；无头盔时脸正面必须保留肤色 + 眼睛 + 嘴巴可读；有头盔时用面甲+眼缝，不要画裸肤脸
- 优先 shade: "rich"`;

/** Shared likeness rules (English) for vision image prompt. */
const LIKENESS_RULES_EN = `Likeness rules (official 64×64 UV only; do not invent fields):
- Long hair, twin-tails, pigtails, or hair past the shoulders → hair.style MUST be "long" (never short/bob unless the hair is clearly short).
- Match hair color closely (teal/aqua → a teal hex, not brown).
- Feminine / anime / slim arms → slim: true when appropriate.
- Long coats, wizard robes, cloaks, open jackets → prefer top.style "jacket" (or "hoodie" if hooded); dark outer + accent lining/trim via color/accent/extra.
- Skirts / pleated → bottom.style: "skirt".
- Metal armor, mechs, full-body battle suits → top.style MUST be "armor"; color=primary plate, accent=trim/shoulder gold, extra=glow color (chest reactor / palm lights).
- Helmet, faceplate, or iron mask covering the face → hat.style MUST be "helmet"; hat.color=shell, hat.color2=faceplate; hair.style "none"; eyes.color = slit/glow eye color.
- Clear circular chest badge / arc reactor / chest lamp → top.detail "emblem" (put the glow hex in top.extra).
- Do NOT paint the entire head as a solid hair-colored cube; without a helmet keep skin + eyes + mouth readable; with a helmet use faceplate + eye slits, not a bare skin face.
- Prefer shade: "rich".`;

/** AI is a Minecraft skin designer; output only one JSON object; no explanation; no code fence. */
export function buildPrompt(t: string): string {
  return `你是 Minecraft 皮肤设计师。根据用户描述，只输出一个 JSON 对象，不要解释，不要代码块。
字段与可选值：
slim: true 或 false（纤细手臂，女性角色常用）
skin: "#rrggbb" 肤色
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
mouth: ${ENUM.mouth.join("|")}
blush: true 或 false
glasses: true 或 false, glassesColor: "#rrggbb"
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"}（helmet 时 color=盔壳，color2=面甲）
top: {style: ${ENUM.top.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, extra: "#rrggbb"}（extra 是领结/图标/盔甲发光色）
bottom: {style: ${ENUM.bottom.join("|")}, color: "#rrggbb", accent: "#rrggbb"}（accent 用于腰带或裙摆边）
socks: {style: ${ENUM.socks.join("|")}, color: "#rrggbb", stripe: "#rrggbb"}
shoes: {style: ${ENUM.shoes.join("|")}, color: "#rrggbb"}
texture: ${ENUM.texture.join("|")}（可选；默认 fine）
shade: ${ENUM.shade.join("|")}（可选；烘焙光影强度，默认 rich=立体；不要强制 none）
配色要协调，上衣、下装、鞋之间保持明暗对比。立体感靠 shade=rich，不要把皮肤画成平涂。
${LIKENESS_RULES_ZH}
用户描述：${t}`;
}

export const IMAGE_PARAM_PROMPT =
  "Look at the attached reference image and describe the character as a Minecraft skin using only one JSON object. Do not explain and do not use a code fence. Infer slim, skin color, hair, eyes, mouth, clothing, and shoes from what is visible. If something is not visible, use a sensible default that matches the look. Preserve distinctive silhouette cues: long/twin-tail hair must stay hair.style long; robes/coats must map to jacket (or hoodie if hooded); metal armor/mechs must map to top.style armor with hat.helmet when a helmet/faceplate is visible, and chest glow as detail emblem + extra; never collapse armor into a plain tshirt, and never collapse long hair/robes into short hair + tshirt.";

/** Same field contract as text design; used with a vision model and an attached image. */
export function buildImagePrompt(notes: string): string {
  const n = String(notes || "").trim();
  return `${IMAGE_PARAM_PROMPT}
Fields and allowed values:
slim: true or false (slim arms; often true for feminine looks)
skin: "#rrggbb" skin tone
hair: {style: ${ENUM.hair.join("|")}, color: "#rrggbb"}
eyes: {style: ${ENUM.eyes.join("|")}, color: "#rrggbb"}
mouth: ${ENUM.mouth.join("|")}
blush: true or false
glasses: true or false, glassesColor: "#rrggbb"
hat: {style: ${ENUM.hat.join("|")}, color: "#rrggbb", color2: "#rrggbb"} (for helmet: color=shell, color2=faceplate)
top: {style: ${ENUM.top.join("|")}, color: "#rrggbb", accent: "#rrggbb", detail: ${ENUM.detail.join("|")}, extra: "#rrggbb"} (extra is bow / emblem / armor glow color)
bottom: {style: ${ENUM.bottom.join("|")}, color: "#rrggbb", accent: "#rrggbb"} (accent is belt or skirt trim)
socks: {style: ${ENUM.socks.join("|")}, color: "#rrggbb", stripe: "#rrggbb"}
shoes: {style: ${ENUM.shoes.join("|")}, color: "#rrggbb"}
texture: ${ENUM.texture.join("|")} (optional; default fine)
shade: ${ENUM.shade.join("|")} (optional baked lighting; default rich for depth; do not force none)
Keep colors coordinated with contrast between top, bottom, and shoes. Prefer shade=rich so the skin is not flat.
${LIKENESS_RULES_EN}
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
