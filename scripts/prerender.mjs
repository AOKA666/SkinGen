/**
 * After Vite build, write a foldered HTML file for each route with title,
 * description, robots, and a prerendered first-packet body (H1 + prose).
 *
 * Canonical / og:url are omitted unless a confirmed official SITE_URL is set.
 * This preview keeps SITE_URL empty and stays sitewide noindex, nofollow.
 *
 * Later, only after a confirmed official domain, marketing pages listed in
 * CANDIDATE_INDEXABLE_AFTER_DOMAIN may become index,follow. Not in this build.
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
  <main id="main" class="first-tool">
    <div class="hero">
      <div class="hero-stage">
        <img class="mascot mascot-left" src="/assets/illustrations/atmosphere-clay-pal.png" width="155" height="167" alt="Original player-skin figure: a pit miner with a charcoal suit and an amber headlamp." />
        <div class="hero-copy">
          <h1><span class="h1-brand">SkinGen</span> — Minecraft AI <span class="h1-accent">skin generator</span> from image</h1>
          <p class="subhead">Describe a character, or upload a photo or drawing you have the right to use.</p>
        </div>
        <img class="mascot mascot-right" src="/assets/illustrations/atmosphere-sage-pal.png" width="155" height="167" alt="Original player-skin figure: a snowfield scout in a cream parka with a sky-blue scarf." />
      </div>
    </div>
    <p>Text to skin: Generate skin. Image to skin: Choose a file. Slim or Classic.</p>
    <p class="keyword-lead">SkinGen is a minecraft ai skin generator from image. You upload a photo or drawing, get a starting 64×64 wearable skin, then preview and edit it in the same tool before you download a clean PNG. No account is required.</p>
  </main>
  <div class="first-screen-decor" aria-hidden="true">
    <img class="decor-ground decor-ground-desktop" src="/assets/decor/first-screen-ground.png" width="1280" height="260" alt="" />
    <img class="decor-ground decor-ground-mobile" src="/assets/decor/first-screen-ground-mobile.png" width="390" height="190" alt="" />
  </div>
</div>
`.trim();

const pages = [
  {
    path: "/",
    file: "index.html",
    title: "SkinGen — Minecraft AI Skin Generator from Image",
    description:
      "A minecraft ai skin generator from image: upload a photo, get a 64×64 wearable skin, preview and edit in the same unofficial tool, and download a clean PNG.",
    indexableLater: true,
    body: homeBody,
  },
  {
    path: "/how-to-apply",
    file: "how-to-apply/index.html",
    title: "How to Apply Your Custom Skin (Java, Bedrock, and Consoles) | SkinGen",
    description:
      "Apply a custom 64×64 skin in Java Edition and on supported Bedrock platforms. Xbox, PlayStation, and Switch cannot import custom skins.",
    indexableLater: true,
    body: loadBody("how-to-apply.html"),
  },
  {
    path: "/faq",
    file: "faq/index.html",
    title: "Frequently Asked Questions | SkinGen",
    description:
      "Short answers about the file you get, whether you need an account, console limits, and that SkinGen is an independent unofficial web tool.",
    indexableLater: true,
    body: loadBody("faq.html"),
  },
  {
    path: "/about",
    file: "about/index.html",
    title: "About SkinGen | SkinGen",
    description: "SkinGen is an independent unofficial web tool. It is not an official Minecraft product or service.",
    indexableLater: true,
    body: loadBody("about.html"),
  },
  {
    path: "/contact",
    file: "contact/index.html",
    title: "Contact | SkinGen",
    description:
      "Contact SkinGen for support, a complaint, or a waitlist note. Planned addresses are support@[DOMAIN] and privacy@[DOMAIN] 【PENDING CONFIRMATION】.",
    indexableLater: true,
    body: loadBody("contact.html"),
  },
  {
    path: "/privacy",
    file: "privacy/index.html",
    title: "Privacy Policy | SkinGen",
    description: "Privacy policy draft for SkinGen, an independent unofficial web tool.",
    indexableLater: true,
    body: loadBody("privacy.html"),
  },
  {
    path: "/terms",
    file: "terms/index.html",
    title: "Terms of Use | SkinGen",
    description: "Terms of use draft for SkinGen, an independent unofficial web tool.",
    indexableLater: true,
    body: loadBody("terms.html"),
  },
  {
    path: "/cookies",
    file: "cookies/index.html",
    title: "Cookie Policy | SkinGen",
    description: "Cookie policy draft for SkinGen.",
    indexableLater: true,
    body: loadBody("cookies.html"),
  },
  {
    path: "/acceptable-use",
    file: "acceptable-use/index.html",
    title: "Acceptable Use Policy | SkinGen",
    description: "Acceptable use policy and complaint path for SkinGen.",
    indexableLater: true,
    body: loadBody("acceptable-use.html"),
  },
  {
    path: "/pricing",
    file: "pricing/index.html",
    title: "Pricing Is Not Available | SkinGen",
    description: "Paid plans are not currently offered. You can still use the free guest generator on the homepage.",
    indexableLater: false,
    body: loadBody("pricing.html"),
  },
  {
    path: "/refund",
    file: "refund/index.html",
    title: "Refund Policy | SkinGen",
    description: "Refund policy draft. Paid plans and refunds are not currently offered.",
    indexableLater: false,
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
    title: "Account | SkinGen",
    description: "Optional account features are not offered as a live cloud history in this draft.",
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
    <p class="footer-disclaimer">NOT AN OFFICIAL MINECRAFT PRODUCT OR SERVICE. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.</p>
    <p>Operated by [LEGAL_ENTITY] 【PENDING CONFIRMATION】. Contact: support@[DOMAIN] / privacy@[DOMAIN] 【PENDING CONFIRMATION】.</p>
    <div class="footer-links">
      <a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="/cookies">Cookies</a>
      <a href="/acceptable-use">Acceptable use</a>
      <a href="/refund">Refund</a>
      <a href="/contact">Contact</a>
      <a href="/about">About</a>
    </div>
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
  const robots = "noindex, nofollow";
  html = upsertMeta(html, "name", "robots", robots);
  // Never emit canonical or og:url without a confirmed official domain.
  html = html.replace(/<link[^>]*rel=["']canonical["'][^>]*>/gi, "");
  html = html.replace(/<meta[^>]*property=["']og:url["'][^>]*>/gi, "");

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
  console.log("prerendered", page.path, "->", page.file, forceNoindex ? "noindex" : "");
}

console.log("prerender done. confirmed domain:", confirmed);
