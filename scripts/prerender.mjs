/**
 * After Vite build, write a foldered HTML file for each route with title,
 * description, robots, and a prerendered first-packet body (H1 + prose).
 *
 * Canonical / og:url are emitted only when SITE_URL / VITE_SITE_URL is a
 * confirmed production origin. Preview / empty SITE_URL stays sitewide
 * noindex, nofollow and must not invent canonicals.
 *
 * When SITE_URL is confirmed, pages with indexableLater become index,follow.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const contentDir = join(root, "src/content");
const indexPath = join(dist, "index.html");
if (!existsSync(indexPath)) {
  console.error("dist/index.html missing. Run vite build first.");
  process.exit(1);
}

const siteUrl = (process.env.VITE_SITE_URL || process.env.SITE_URL || "").trim();
const confirmed = Boolean(siteUrl) && !/\[DOMAIN\]/i.test(siteUrl);
// Preview / unbound must stay noindex even if a page is a later index candidate.
const forceNoindex = !confirmed;

function loadBody(name) {
  return readFileSync(join(contentDir, name), "utf8");
}

const homeBody = `
<div class="first-screen">
  <main id="prerender-main" class="first-tool">
    <div class="wrap workbench is-generate">
      <div class="bench-header">
        <div class="bench-header-main">
          <h1><span class="h1-brand">SkinGen</span> — Minecraft AI <span class="h1-accent">skin generator</span> from image</h1>
          <p class="subhead">Upload a photo or drawing, or switch to describe a character.</p>
        </div>
      </div>
      <nav class="workbench-steps workbench-steps-pills" role="tablist" aria-label="Generate or edit">
        <button type="button" role="tab" class="workbench-step is-on" aria-selected="true"><span class="workbench-step-num" aria-hidden="true">1</span>Generate</button>
        <span class="workbench-step-rule" aria-hidden="true"></span>
        <button type="button" role="tab" class="workbench-step" aria-selected="false" disabled aria-disabled="true"><span class="workbench-step-num" aria-hidden="true">2</span>Edit skin</button>
      </nav>
      <div class="bench-columns">
        <div class="bench-left">
          <form class="gen-card" aria-label="Image to skin and text to skin" action="/" method="get">
            <div class="gen-mode-tabs" role="tablist" aria-label="Generate mode">
              <button type="button" role="tab" class="gen-mode-tab is-on" aria-selected="true">From image</button>
              <button type="button" role="tab" class="gen-mode-tab" aria-selected="false">From text</button>
            </div>
            <div class="gen-field">
              <div class="gen-field-label">Photo or drawing</div>
              <div class="drop-zone">
                <div class="drop-zone-title">Drop an image here</div>
                <button type="button" id="prerender-skin-image-pick" class="btn btn-upload">Choose a file</button>
                <div class="drop-zone-meta">PNG, JPEG or WebP, up to 8 MB</div>
              </div>
            </div>
            <div class="model-type" role="group" aria-label="Arm width">
              <div class="gen-field-label">Model type</div>
              <div class="model-type-tabs">
                <button type="button" class="model-type-tab is-on" aria-pressed="true">Classic · 4px arms</button>
                <button type="button" class="model-type-tab" aria-pressed="false">Slim · 3px arms</button>
              </div>
            </div>
            <div class="gen-card-spacer" aria-hidden="true"></div>
            <div class="gen-card-footer">
              <button type="submit" class="btn btn-generate">Generate skin</button>
              <p class="upload-hint">Choose an image to continue. PNG, JPEG or WebP, up to 8 MB.</p>
            </div>
          </form>
        </div>
        <div class="bench-right">
          <div class="stage-frame is-empty">
            <div class="stage-space">
              <div class="stage-empty">
                <div class="stage-empty-title">Your skin appears here</div>
                <div class="stage-empty-copy">Generate or import one to preview it in 3D.</div>
              </div>
            </div>
            <div class="stage-bar">
              <span class="stage-name">No skin yet · 64×64</span>
              <span class="stage-actions">
                <button type="button" class="btn btn-stage" disabled>Front</button>
                <button type="button" class="btn btn-stage" disabled>Back</button>
                <button type="button" class="btn btn-stage" disabled>Spin</button>
                <button type="button" class="btn btn-primary btn-stage-download" disabled>Download PNG</button>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </main>
</div>
<h2>From photo to Minecraft skin in three steps</h2>
<p class="keyword-lead">Upload a photo or describe a character, check the 3D preview and edit details, then download a 64×64 PNG. No account is required.</p>
<p class="keyword-lead">See the <a href="/image-to-minecraft-skin">image to Minecraft skin guide</a>, learn <a href="/how-to-apply">how to apply a Minecraft skin</a> in Java or Bedrock, or browse the <a href="/faq">generator FAQ</a>.</p>
`.trim();

const pages = [
  {
    path: "/",
    file: "index.html",
    title: "SkinGen — Minecraft AI Skin Generator from Image",
    description:
      "A minecraft ai skin generator from image: upload a photo, get a 64×64 wearable skin, preview and edit in the same tool, and download a clean PNG.",
    indexableLater: true,
    body: homeBody,
  },
  {
    path: "/how-to-apply",
    file: "how-to-apply/index.html",
    title: "How to Use SkinGen and Apply a Minecraft Skin | SkinGen",
    description:
      "Generate a 64×64 skin in SkinGen, preview and edit it, download the PNG, then apply it in Java Edition or on Bedrock devices that support import.",
    indexableLater: true,
    body: loadBody("how-to-apply.html"),
  },
  {
    path: "/image-to-minecraft-skin",
    file: "image-to-minecraft-skin/index.html",
    title: "Image to Minecraft Skin Converter: How Conversion Really Works | SkinGen",
    description:
      "Converting an image to a Minecraft skin means redrawing a reference onto the 64×64 template. See the steps, PNG rules, Classic vs Slim arms, and real limits.",
    indexableLater: true,
    body: loadBody("image-to-minecraft-skin.html"),
  },
  {
    path: "/minecraft-ai-skin-generator-from-image",
    file: "minecraft-ai-skin-generator-from-image/index.html",
    title: "Minecraft AI Skin Generator from Image — Turn a Photo into a Skin | SkinGen",
    description:
      "A minecraft ai skin generator from image: upload a photo or drawing and the generator redraws it onto a wearable 64×64 skin you can preview, edit and download.",
    indexableLater: true,
    body: loadBody("minecraft-ai-skin-generator-from-image.html"),
  },
  {
    path: "/faq",
    file: "faq/index.html",
    title: "Frequently Asked Questions | SkinGen",
    description:
      "Short answers about the file you get, Emerald packs, refunds, models, console limits, and how to apply a skin.",
    indexableLater: true,
    body: loadBody("faq.html"),
  },
  {
    path: "/about",
    file: "about/index.html",
    title: "About SkinGen | SkinGen",
    description: "SkinGen generates a wearable 64×64 skin from an image, then lets you preview and edit the result in the same tool.",
    indexableLater: true,
    body: loadBody("about.html"),
  },
  {
    path: "/contact",
    file: "contact/index.html",
    title: "Contact | SkinGen",
    description:
      "Contact SkinGen at hello@skingenerator.site for support, a complaint, or questions about Emerald packs.",
    indexableLater: true,
    body: loadBody("contact.html"),
  },
  {
    path: "/privacy",
    file: "privacy/index.html",
    title: "Privacy Policy | SkinGen",
    description: "How SkinGen handles uploads, cookies, and generated skin files. Public contact: hello@skingenerator.site.",
    indexableLater: true,
    body: loadBody("privacy.html"),
  },
  {
    path: "/terms",
    file: "terms/index.html",
    title: "Terms of Use | SkinGen",
    description: "Terms for using SkinGen, including Emerald packs, Waffo Pancake checkout when purchases open, and refunds.",
    indexableLater: true,
    body: loadBody("terms.html"),
  },
  {
    path: "/cookies",
    file: "cookies/index.html",
    title: "Cookie Policy | SkinGen",
    description: "Cookie and local-storage practices for SkinGen, including guest and signed-in session cookies.",
    indexableLater: true,
    body: loadBody("cookies.html"),
  },
  {
    path: "/acceptable-use",
    file: "acceptable-use/index.html",
    title: "Acceptable Use Policy | SkinGen",
    description: "What you may and may not do on SkinGen, and how to report a problem.",
    indexableLater: true,
    body: loadBody("acceptable-use.html"),
  },
  {
    path: "/pricing",
    file: "pricing/index.html",
    title: "Pricing — Emerald Packs | SkinGen",
    description:
      "Prepaid Emeralds for SkinGen AI generations. Two one-time packs: 20 Emeralds for $5, 100 Emeralds for $15, with no subscription or auto-renewal.",
    indexableLater: true,
    body: loadBody("pricing.html"),
  },
  {
    path: "/refund",
    file: "refund/index.html",
    title: "Refund Policy | SkinGen",
    description:
      "Emerald returns for failed generations and purchase refund rules for prepaid Emerald packs.",
    indexableLater: false,
    // Even though /refund stays noindex, its canonical / og:url must still
    // point at the confirmed official origin so the URL signal is consistent.
    canonicalEvenNoindex: true,
    body: loadBody("refund.html"),
  },
  {
    path: "/login",
    file: "login/index.html",
    title: "Log in | SkinGen",
    description: "Logging in is optional. You can generate and download a clean PNG without an account.",
    indexableLater: false,
    body: loadBody("login.html"),
  },
  {
    path: "/account",
    file: "account/index.html",
    title: "My skins | SkinGen",
    description: "Sign out is in the username menu. You can generate and download a clean PNG without an account.",
    indexableLater: false,
    body: loadBody("account.html"),
  },
  {
    path: "/editor",
    file: "editor/index.html",
    title: "Edit and preview your skin | SkinGen",
    description: "Import a 64×64 skin PNG, preview it in 3D, edit pixels, and download a clean file.",
    indexableLater: false, // [待确认] — conservative noindex, no canonical
    body: loadBody("editor-empty.html"),
  },
  {
    path: "/404",
    file: "404/index.html",
    title: "Page not found | SkinGen",
    description: "This page is not available.",
    indexableLater: false,
    body: loadBody("not-found.html"),
  },
];


const FOOTER = `
<footer class="footer">
  <div class="wrap">
    <p>Public contact: hello@skingenerator.site.</p>
    <div class="footer-links">
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="/cookies">Cookies</a>
      <a href="/acceptable-use">Acceptable use</a>
      <a href="/refund">Refund</a>
      <a href="/pricing">Pricing</a>
      <a href="/how-to-apply">How to apply</a>
      <a href="/faq">FAQ</a>
      <a href="/contact">Contact</a>
      <a href="/about">About</a>
    </div>
    <p class="footer-disclaimer">SkinGen is not an official Minecraft product and is not affiliated with Mojang or Microsoft.</p>
    <p>© 2026 SkinGen</p>
  </div>
</footer>
`.trim();

const shell = readFileSync(indexPath, "utf8");

function upsertMeta(html, attr, key, content) {
  const re = new RegExp(`<meta[^>]*${attr}=["']${key}["'][^>]*>`, "i");
  const tag = `<meta ${attr}="${key}" content="${content.replace(/"/g, "&quot;")}" />`;
  if (re.test(html)) return html.replace(re, tag);
  return html.replace("</head>", `  ${tag}\n  </head>`);
}

function upsertTitle(html, title) {
  if (/<title>.*<\/title>/i.test(html)) return html.replace(/<title>.*<\/title>/i, `<title>${title}</title>`);
  return html.replace("</head>", `  <title>${title}</title>\n  </head>`);
}

for (const page of pages) {
  let html = shell;
  html = upsertTitle(html, page.title);
  html = upsertMeta(html, "name", "description", page.description);
  const robots = confirmed && page.indexableLater ? "index, follow" : "noindex, nofollow";
  html = upsertMeta(html, "name", "robots", robots);
  // Emit canonical / og:url only with a confirmed official SITE_URL.
  html = html.replace(/<link[^>]*rel=["']canonical["'][^>]*>/gi, "");
  html = html.replace(/<meta[^>]*property=["']og:url["'][^>]*>/gi, "");
  if (confirmed && (page.indexableLater || page.canonicalEvenNoindex)) {
    const canon = page.path === "/" ? `${siteUrl}/` : `${siteUrl}${page.path}`;
    html = html.replace("</head>", `  <link rel="canonical" href="${canon}" />\n  <meta property="og:url" content="${canon}" />\n  </head>`);
  }

  const prerender = `\n    <div id="prerender">${page.body}\n${FOOTER}</div>\n`;
  if (html.includes('<div id="root"></div>')) {
    html = html.replace('<div id="root"></div>', `<div id="root"></div>${prerender}`);
  } else if (html.includes('<div id="root">')) {
    html = html.replace(/<div id="root"><\/div>/, `<div id="root"></div>${prerender}`);
  } else {
    html = html.replace("</body>", `${prerender}</body>`);
  }

  const out = join(dist, page.file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log("prerendered", page.path, "->", page.file, robots);
}

// Emit sitemap.xml for indexable pages once the official origin is confirmed.
if (confirmed) {
  const urls = pages
    .filter((p) => p.indexableLater)
    .map((p) => `  <url><loc>${p.path === "/" ? `${siteUrl}/` : `${siteUrl}${p.path}`}</loc></url>`)
    .join("\n");
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  writeFileSync(join(dist, "sitemap.xml"), sitemap);
  console.log("wrote sitemap.xml with", pages.filter((p) => p.indexableLater).length, "urls");
}

console.log("prerender done. confirmed domain:", confirmed);
