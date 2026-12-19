# 核对报告：prerender 产物、内页互链与结构化数据

基线提交：b0f5a2cca62d（task_5bfab3afcac44424a6dc）

## 1. FAQ JSON-LD 是否随预渲染/客户端路由输出（不被剥离）

结论：**保留，无需修复**。

- `scripts/prerender.mjs` 用 `loadBody()` 以 `readFileSync(..., "utf8")` 原样读取 `src/content/faq.html`，再通过字符串替换把 body 直接插入 `<div id="root"></div>` 之后的 `<div id="prerender">` 内。整个过程是纯字符串拼接，不经过任何 HTML 解析/DOM sanitizer，因此 `faq.html` 末尾的 `<script type="application/ld+json">`（FAQPage，18 个 Question）原样写入 `dist/faq/index.html`。
- `src/pages/StaticPage.tsx` 用 `dangerouslySetInnerHTML={{ __html: body }}` 注入同一份 raw 内容。浏览器在 innerHTML 赋值时会创建 `<script>` 元素但不执行它——元素本身保留在 DOM 中，对爬虫/富结果解析可见。
- `src/App.tsx` 通过 `faq.html?raw` 引入内容，Vite raw 导入不会改写文件内容。
- `package.json` 的 build 为 `tsc --noEmit && vite build && node scripts/prerender.mjs`，生产构建（`build:production`）会在 dist 产物中带上该 JSON-LD。

## 2. 「登录送/赠送 Emerald」残留 grep（src/content/**）

结论：**无残留**。

逐文件核对 `src/content/**`：
- `faq.html`：现为「Guests get 3 successful generations per calendar month … signing in does not grant any free Emeralds」「After the free allowance the only way to keep generating is to buy Emeralds」，符合现行规则（3 次用完只能购买）。
- `pricing.html`：Free 卡片「3 successful generations per calendar month, no login required」；「There is no sign-in bonus: Google sign-in grants no free Emeralds」。✓
- `about.html`：「After the 3 free generations, continuing to generate requires buying Emeralds; optional Google sign-in is required only to buy or hold an Emerald balance — it grants no free Emeralds.」✓
- `how-to-apply.html` / `image-to-minecraft-skin.html`：均为「3 次免费 → 之后只能购买 Emeralds；Google sign-in required only to buy」。✓
- 其余页面（terms/privacy/cookies/contact/refund 等）未出现「登录赠送 Emerald」的营销承诺措辞。

备注（不阻塞，超出本任务可写范围）：`terms.html` 第 2 节与 `privacy.html` 第 1 节仍有旧句「login … only adds a 1 free Emerald bonus」，`cookies.html` 的 guest cookie 行仍写「1 successful generation per calendar month」。这些是历史措辞残留，与营销页无冲突但建议后续内容迭代统一；属 `src/content/**` 内容文件，不在本任务可写声明内，未改动。

## 3. 内页互链路由核对（shared/routes.ts）

结论：**全部存在**。

`PAGE_ROUTES` 包含 `/`、`/how-to-apply`、`/image-to-minecraft-skin`、`/faq`、`/about`、`/contact`、`/privacy`、`/terms`、`/cookies`、`/acceptable-use`、`/pricing`、`/refund`、`/login`、`/account`、`/editor`。内容页出现的所有内部链接（`/faq#faq`、`/pricing`、`/refund`、`/contact`、`/about`、`/how-to-apply`、`/image-to-minecraft-skin`、`/privacy`、`/terms`、`/cookies`、`/acceptable-use`、`/`）均命中 `isKnownPage`。页面锚点 `#faq`（faq.html `<h1 id="faq">`）存在。

备注：`faq.html` 与 `how-to-apply.html` 中有指向 `/image-to-minecraft-skin#how-to-use` 的链接，但该页没有 `id="how-to-use"` 锚点（路由本身存在，未命中时浏览器停在页首，属小瑕疵，建议后续内容迭代补锚点 id）。

## 4. 更新日期 / 价格引用抽查

- `how-to-apply.html`：Content updated 2026-12-17；价格「$5.00 for 20, $15.00 for 100」与 pricing 一致。✓
- `image-to-minecraft-skin.html`：Content updated 2026-12-13；价格引用一致。✓
- `faq.html` JSON-LD 答案文本与页面可见答案、pricing（$5.00/$15.00、无订阅、无自动续费、登录仅购买必需）一致。✓

## 5. 结论

- JSON-LD 在预渲染产物中保留：**是**（prerender.mjs 与 StaticPage.tsx 均不会剥离 script 标签）。
- 无登录赠送 Emerald 残留：**是**。
- 所有互链路由存在：**是**。
- 是否需要修改 `scripts/prerender.mjs` 或 `shared/routes.ts`：**否**。本任务仅新增本报告。
