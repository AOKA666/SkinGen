/**
 * After Vite build, write a foldered HTML file for each route with title,
 * description, OpenGraph/Twitter tags, robots, structured data (JSON-LD),
 * and a prerendered first-packet body matching the hydrated React UI.
 *
 * Canonical / og:url / JSON-LD are emitted only when SITE_URL / VITE_SITE_URL
 * is a confirmed production origin. Preview / empty SITE_URL stays sitewide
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

const siteUrl = (process.env.VITE_SITE_URL || process.env.SITE_URL || "").trim().replace(/\/+$/, "");
const confirmed = siteUrl === "https://skingenerator.site";
// Preview / unbound must stay noindex even if a page is a later index candidate.
const forceNoindex = !confirmed;

function loadBody(name) {
  return readFileSync(join(contentDir, name), "utf8");
}

function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const tools = JSON.parse(readFileSync(join(root, "shared/tools.json"), "utf8"));
const robloxExamples = JSON.parse(readFileSync(join(root, "shared/roblox-examples.json"), "utf8"));
const imageExamples = JSON.parse(readFileSync(join(root, "shared/image-examples.json"), "utf8"));
const sitemapDates = JSON.parse(readFileSync(join(root, "shared/sitemap-dates.json"), "utf8"));
const homeSeo = JSON.parse(readFileSync(join(root, "shared/home-seo.json"), "utf8"));
const gallerySkins = JSON.parse(readFileSync(join(root, "shared/skins.json"), "utf8"));
const featuredSkins = gallerySkins.filter((s) => s.featured);

function renderFaqHtml(faqs) {
  return faqs
    .map(
      (item, idx) =>
        `<details${idx === 0 ? " open" : ""}><summary>${esc(item.q)}</summary><p>${esc(item.a)}</p></details>`,
    )
    .join("");
}

function renderToolPrerenderBody(t) {
  const gallerySection =
    t.path === "/minecraft-skins"
      ? `<section class="seo-block">
          <h2>Curated 3D Minecraft skins (${gallerySkins.length} skins)</h2>
          <div class="seo-card-grid seo-card-grid-3">
            ${gallerySkins
              .map(
                (s) => `<article class="seo-card">
                  <img class="prerender-insp-img" src="/assets/skins/remix/card-${esc(s.id)}.png" width="112" height="208" alt="${esc(s.title)} Minecraft skin front preview" loading="lazy" />
                  <span class="kicker">${esc(s.tag)}</span>
                  <h3>${esc(s.title)}</h3>
                  <p>${esc(s.prompt)}</p>
                  <div class="tool-links">
                    <a href="/minecraft-skin-viewer?sample=${esc(s.id)}">View 3D</a>
                    <a href="/minecraft-skin-editor?sample=${esc(s.id)}">Edit</a>
                    <a href="${esc(s.skin)}" download="${esc(s.id)}.png">Download PNG</a>
                  </div>
                </article>`,
              )
              .join("")}
          </div>
        </section>`
      : "";

  const makerPreviewSection =
    t.path === "/minecraft-skin-maker"
      ? `<section class="seo-block">
          <p class="kicker">Free browser workbench</p>
          <h2>Build custom 64×64 skins with zero AI credits</h2>
          <figure class="guide-fig">
            <img src="/assets/tools/free-skin-maker.webp" width="1120" height="882" alt="SkinGen Free Minecraft Skin Maker showing the Knight preset, Classic and Slim arm toggles, hair and outfit controls, and live 3D preview" loading="lazy" />
            <figcaption>Free Skin Maker: pick a preset, customize hair, clothes, and colors, inspect in 3D, then download a clean 64×64 PNG.</figcaption>
          </figure>
          <div class="seo-card-grid seo-card-grid-3">
            ${["orange-hoodie", "crowned-knight", "scarf-sweater"]
              .map((id) => gallerySkins.find((s) => s.id === id))
              .filter(Boolean)
              .map(
                (s) => `<article class="seo-card">
                  <img class="prerender-insp-img" src="/assets/skins/remix/card-${esc(s.id)}.png" width="112" height="208" alt="${esc(s.title)} Minecraft skin front preview" loading="lazy" />
                  <span class="kicker">${esc(s.tag)}</span>
                  <h3>${esc(s.title)}</h3>
                  <div class="tool-links">
                    <a href="/minecraft-skin-editor?sample=${esc(s.id)}">Edit in 3D</a>
                    <a href="${esc(s.skin)}" download="${esc(s.id)}.png">Download PNG</a>
                  </div>
                </article>`,
              )
              .join("")}
          </div>
        </section>`
      : "";

  const editorPreviewSection =
    t.path === "/minecraft-skin-editor"
      ? `<section class="seo-block">
          <p class="kicker">Direct 3D painting</p>
          <h2>Paint base and outer 3D layers directly on the model</h2>
          <figure class="guide-fig">
            <img src="/assets/tools/3d-skin-editor.webp" width="1120" height="808" alt="SkinGen 3D Minecraft Skin Editor showing the Crowned knight model, pencil, eraser, fill, mirror, undo, and base/overlay layer toggles" loading="lazy" />
            <figcaption>3D Skin Editor: paint, erase, pick colors, mirror strokes, toggle Base/Overlay layers, and export PNG or .mcpack for free.</figcaption>
          </figure>
          <div class="layer-mini-card" aria-label="Base and overlay skin layers">
            <p class="layer-mini-title">How base and outer 3D overlay layers combine</p>
            <div class="layer-mini-row">
              <figure><img src="/assets/skins/layers/layer-base.png" width="128" height="256" alt="Inner base Minecraft skin layer" loading="lazy" /><figcaption>Base</figcaption></figure>
              <span class="layer-mini-op" aria-hidden="true">+</span>
              <figure><img src="/assets/skins/layers/layer-overlay.png" width="128" height="256" alt="Raised outer 3D overlay Minecraft skin layer" loading="lazy" /><figcaption>Overlay</figcaption></figure>
              <span class="layer-mini-op" aria-hidden="true">=</span>
              <figure><img src="/assets/skins/layers/layer-together.png" width="128" height="256" alt="Combined dual-layer Minecraft skin in game" loading="lazy" /><figcaption>In game</figcaption></figure>
            </div>
          </div>
        </section>`
      : "";

  const highlightsHtml = t.highlights
    .map(
      (item) => `<article class="seo-card"><h3>${esc(item.title)}</h3><p>${esc(item.body)}</p></article>`,
    )
    .join("");

  const stepsHtml = t.steps
    .map(
      (step, i) =>
        `<li><span class="import-step-num" aria-hidden="true">${i + 1}</span><div><h3>${esc(step.name)}</h3><p>${esc(step.text)}</p></div></li>`,
    )
    .join("");

  const sectionsHtml = t.sections
    .map(
      (sec) =>
        `<div class="seo-block seo-prose"><h2>${esc(sec.heading)}</h2>${sec.paragraphs
          .map((p) => `<p>${esc(p)}</p>`)
          .join("")}</div>`,
    )
    .join("");

  const animePreviewSection =
    t.path === "/anime-to-minecraft-skin"
      ? `<section class="seo-block">
          <p class="kicker">Before &amp; after</p>
          <h2>From anime-style OC art to playable 3D skin</h2>
          <div class="ex-pair-grid guide-ex-grid">
            <article class="ex-pair-card tint-lilac">
              <span class="insp-tag">Anime / OC art</span>
              <div class="ex-pair-media">
                <figure><img src="/assets/examples/purple-coat.webp" width="520" height="735" alt="Original anime character illustration with magenta hair and a navy military coat with gold trim" loading="lazy" /><figcaption>Concept art</figcaption></figure>
                <span class="ex-pair-arrow" aria-hidden="true">→</span>
                <figure class="is-skin"><img src="/assets/examples/purple-coat-front.png" width="128" height="256" alt="Magenta hair coat Minecraft skin front preview" loading="lazy" /><figcaption>Front</figcaption></figure>
              </div>
              <div class="ex-pair-foot"><h3>Magenta hair coat</h3><a class="btn btn-mini" href="/assets/examples/purple-coat-skin.png" download="purple-coat.png">Download PNG</a></div>
            </article>
          </div>
          <div class="guide-angle-pair">
            <figure><img src="/assets/examples/purple-coat-front.png" width="128" height="256" alt="Front view of the magenta-haired military coat Minecraft skin" loading="lazy" /><figcaption>Front view</figcaption></figure>
            <figure><img src="/assets/examples/purple-coat-back.png" width="128" height="256" alt="Back view of the magenta-haired military coat Minecraft skin" loading="lazy" /><figcaption>Back view</figcaption></figure>
          </div>
          <h3>More anime-style skins to remix in 3D</h3>
          <div class="seo-card-grid seo-card-grid-3">
            ${["sailor-uniform", "sunset-heart", "royal-blue"]
              .map((id) => gallerySkins.find((s) => s.id === id))
              .filter(Boolean)
              .map(
                (s) => `<article class="seo-card">
                  <img class="prerender-insp-img" src="/assets/skins/remix/card-${esc(s.id)}.png" width="112" height="208" alt="${esc(s.title)} Minecraft skin front preview" loading="lazy" />
                  <span class="kicker">${esc(s.tag)}</span>
                  <h3>${esc(s.title)}</h3>
                  <div class="tool-links">
                    <a href="/minecraft-skin-editor?sample=${esc(s.id)}">Edit in 3D</a>
                    <a href="${esc(s.skin)}" download="${esc(s.id)}.png">Download PNG</a>
                  </div>
                </article>`,
              )
              .join("")}
          </div>
        </section>`
      : "";

  return `<main class="wrap page-head">
  <p class="kicker">SkinGen / ${esc(t.label)}</p>
  <h1>${esc(t.h)}</h1>
  <p>${esc(t.description)}</p>
  ${gallerySection}
  ${makerPreviewSection}
  ${editorPreviewSection}
  ${animePreviewSection}
  ${t.path === "/roblox-to-minecraft-skin" ? `<section>
    <h2>From Roblox avatar to Minecraft skin</h2>
    ${robloxExamples.map(({id, name, alt}) => `<figure><img loading="lazy" width="140" src="/assets/roblox/${id}.jpg" alt="${esc(alt)}">
      <figcaption><a download href="/assets/roblox/${id}.png">${esc(name)} · Download PNG</a></figcaption></figure>`).join("")}
  </section>` : ""}
  ${t.path === "/minecraft-ai-skin-generator-from-image" ? `<section class="seo-block">
    <p class="kicker">Before &amp; after</p>
    <h2>Real photo, anime &amp; illustration conversions</h2>
    <p class="seo-lead">Three unedited SkinGen conversions across portrait photography, anime/OC art, and armored mech illustration — showing both front and back faces generated onto 64×64 PNGs.</p>
    <div class="ex-pair-grid ex-pair-grid-trio">
      ${imageExamples.map((item) => `<article class="ex-pair-card tint-${esc(item.tint)}">
        <span class="insp-tag">${esc(item.label)}</span>
        <div class="ex-trio-media">
          <figure><img src="${esc(item.ref)}" width="${item.refW}" height="${item.refH}" alt="${esc(item.alt)}" loading="lazy" /><figcaption>Input</figcaption></figure>
          <figure class="is-skin"><img src="${esc(item.front)}" width="128" height="256" alt="${esc(item.name)} Minecraft skin front view" loading="lazy" /><figcaption>Front</figcaption></figure>
          <figure class="is-skin"><img src="${esc(item.back)}" width="128" height="256" alt="${esc(item.name)} Minecraft skin back view" loading="lazy" /><figcaption>Back</figcaption></figure>
        </div>
        <div class="ex-pair-foot"><h3>${esc(item.name)}</h3><a class="btn btn-mini" href="${esc(item.skin)}" download="${esc(item.id)}.png">Download PNG</a></div>
      </article>`).join("")}
    </div>
  </section>
  <section class="seo-block">
    <p class="kicker">Step-by-step breakdown</p>
    <h2>Example: a plaid shirt photo turned into a 64×64 skin</h2>
    <ol class="skin-steps">
      <li><div><img src="/assets/illustrations/teen.png" width="413" height="740" alt="Reference portrait of a student in a red and navy plaid shirt" loading="lazy" /></div><h3>1. Reference photo</h3><p>Front-facing portrait with clear hair, shoulders, and plaid pattern.</p></li>
      <li><div class="prerender-step-wide"><img src="/assets/demo/Desktop.webp" width="1600" height="900" alt="Side-by-side preview of the plaid shirt photo and resulting 3D Minecraft skin" loading="lazy" /></div><h3>2. 3D skin preview</h3><p>Rotate the model to verify sleeves, collar, and back details.</p></li>
      <li><div><img src="/assets/skins/teen.png" width="64" height="64" alt="Unfolded 64 by 64 Minecraft skin texture with plaid sleeves" loading="lazy" /></div><h3>3. 64×64 PNG texture</h3><p><a href="/assets/skins/teen.png" download="plaid.png">Download sample PNG</a></p></li>
    </ol>
    <div class="tool-photo-extras">
      <div>
        <h3>Good vs weak reference photos</h3>
        <div class="photo-pair">
          <figure><img src="/assets/illustrations/teen-dark-crop.jpg" width="420" height="560" alt="Underexposed tight crop showing only the face with no shoulders or clothing" loading="lazy" /><figcaption>✕ Too dark and tight</figcaption></figure>
          <figure><img src="/assets/illustrations/teen-good-crop.jpg" width="420" height="560" alt="Evenly lit upper-body portrait showing hair, face, shoulders, and full red plaid shirt" loading="lazy" /><figcaption>✓ Clear face and outfit</figcaption></figure>
        </div>
      </div>
      <div class="layer-mini-card" aria-label="Base and overlay skin layers">
        <p class="layer-mini-title">Dual-layer 64×64 PNG output</p>
        <div class="layer-mini-row">
          <figure><img src="/assets/skins/layers/layer-base.png" width="128" height="256" alt="Base skin layer" loading="lazy" /><figcaption>Base</figcaption></figure>
          <span class="layer-mini-op" aria-hidden="true">+</span>
          <figure><img src="/assets/skins/layers/layer-overlay.png" width="128" height="256" alt="Outer 3D overlay layer" loading="lazy" /><figcaption>Overlay</figcaption></figure>
          <span class="layer-mini-op" aria-hidden="true">=</span>
          <figure><img src="/assets/skins/layers/layer-together.png" width="128" height="256" alt="Combined wearable Minecraft skin" loading="lazy" /><figcaption>In game</figcaption></figure>
        </div>
      </div>
    </div>
    <p><a href="/image-to-minecraft-skin">See photo tips and troubleshooting →</a></p>
  </section>` : ""}
  <section class="tool-tips">
    <div class="seo-block">
      <p class="kicker">Key features</p>
      <h2>Why use the ${esc(t.h)}</h2>
      <div class="seo-card-grid">${highlightsHtml}</div>
    </div>
    <div class="seo-block">
      <p class="kicker">Step by step</p>
      <h2>${esc(t.question)}</h2>
      <p class="seo-lead">${esc(t.tip)}</p>
      <ol class="seo-steps">${stepsHtml}</ol>
    </div>
    ${sectionsHtml}
    ${["/minecraft-skins", "/text-to-minecraft-skin", "/minecraft-skin-editor"].includes(t.path) ? `<div class="seo-block seo-prose"><p>Related tool: <a href="/minecraft-ai-skin-generator-from-image">ai minecraft skin generator from image</a></p>${t.path === "/text-to-minecraft-skin" ? `<p>Prefer painting every pixel manually? Draw directly in the <a href="/minecraft-skin-editor">minecraft skin editor</a> — free, no generation needed.</p>` : ""}</div>` : ""}
    <div class="seo-block">
      <p class="kicker">Answers</p>
      <h2>${esc(t.h)} FAQ</h2>
      <div class="faq">${renderFaqHtml(t.faqs)}</div>
    </div>
  </section>
</main>`;
}

const homeBody = `
<div class="first-screen">
  <main id="prerender-main" class="first-tool">
    <div class="wrap workbench is-generate">
      <div class="bench-header">
        <div class="bench-header-main">
          <h1><span class="h1-brand">SkinGen</span> — Minecraft AI <span class="h1-accent">skin generator</span> from image and text</h1>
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
<div class="home-lower">
  <section class="band" id="demo">
    <div class="wrap" style="max-width: 960px">
      <h2>See SkinGen in action</h2>
      <img class="prerender-demo-img" src="/assets/demo/Desktop.webp" width="1600" height="900" alt="Side-by-side preview converting a student photo in a plaid shirt into a 3D Minecraft skin" loading="lazy" />
    </div>
  </section>
  <section class="band" id="real-results">
    <div class="wrap">
      <p class="kicker">Before &amp; after</p>
      <h2>Real photo, anime &amp; illustration conversions</h2>
      <p>Every pair below was generated directly in SkinGen — no hand-painted replacements. Download any 64×64 PNG to inspect or remix it in 3D.</p>
      <div class="ex-pair-grid">
        ${imageExamples.map((item) => `<article class="ex-pair-card tint-${esc(item.tint)}">
          <span class="insp-tag">${esc(item.label)}</span>
          <div class="ex-pair-media">
            <figure><img src="${esc(item.ref)}" width="${item.refW}" height="${item.refH}" alt="${esc(item.alt)}" loading="lazy" /><figcaption>Input</figcaption></figure>
            <span class="ex-pair-arrow" aria-hidden="true">→</span>
            <figure class="is-skin"><img src="${esc(item.front)}" width="128" height="256" alt="${esc(item.name)} Minecraft skin front preview" loading="lazy" /><figcaption>Skin</figcaption></figure>
          </div>
          <div class="ex-pair-foot"><h3>${esc(item.name)}</h3><a class="btn btn-mini" href="${esc(item.skin)}" download="${esc(item.id)}.png">Download PNG</a></div>
        </article>`).join("")}
      </div>
    </div>
  </section>
  <section class="band">
    <div class="wrap">
      <p class="kicker">Inspiration gallery</p>
      <h2>What you can make next</h2>
      <p>Drag any skin to inspect it in 3D. Click Remix on any look to open it directly in the 3D editor and make it yours for free.</p>
      <div class="seo-card-grid seo-card-grid-3">
        ${featuredSkins
          .map(
            (s) => `<article class="seo-card"><img class="prerender-insp-img" src="/assets/skins/remix/card-${esc(s.id)}.png" width="112" height="208" alt="${esc(s.title)} Minecraft skin front preview" loading="lazy" /><span class="kicker">${esc(s.tag)}</span><h3>${esc(s.title)}</h3><p>${esc(s.prompt)}</p><a href="/minecraft-skin-editor?sample=${esc(s.id)}">Remix in 3D editor</a></article>`,
          )
          .join("")}
      </div>
    </div>
  </section>
  <section class="band">
    <div class="wrap">
      <p class="kicker">How it works</p>
      <h2>From photo to Minecraft skin in three steps</h2>
      <ol class="skin-steps">
        <li><div><img src="/assets/illustrations/teen-good-crop.jpg" width="420" height="560" alt="Student in a red and navy plaid shirt facing forward" loading="lazy" /></div><h3>1. ${esc(homeSeo.steps[0].name)}</h3><p>${esc(homeSeo.steps[0].text)}</p></li>
        <li><div><img class="prerender-step-model" src="/assets/skins/preview-front.png" width="320" height="576" alt="Front 3D preview of a generated Minecraft skin" loading="lazy" /></div><h3>2. ${esc(homeSeo.steps[1].name)}</h3><p>${esc(homeSeo.steps[1].text)}</p></li>
        <li><div><img src="/assets/skins/teen.png" width="64" height="64" alt="Unfolded 64 by 64 Minecraft skin texture with plaid sleeves and dark pants" loading="lazy" /></div><h3>3. ${esc(homeSeo.steps[2].name)}</h3><p>${esc(homeSeo.steps[2].text)}</p></li>
      </ol>
    </div>
  </section>
  <section class="band">
    <div class="wrap photo-advice">
      <div>
        <p class="kicker">${esc(homeSeo.photoTips.kicker)}</p>
        <h2>${esc(homeSeo.photoTips.heading)}</h2>
        <p>${esc(homeSeo.photoTips.body)}</p>
        <p><a href="/image-to-minecraft-skin">Read the image to Minecraft skin guide</a></p>
        <p><a href="/minecraft-ai-skin-generator-from-image">Try the Minecraft AI skin generator from image</a></p>
      </div>
      <div class="photo-pair">
        <figure><img src="/assets/illustrations/teen-dark-crop.jpg" width="420" height="560" alt="Underexposed tight crop showing only the face with no shoulders or clothing" loading="lazy" /><figcaption>✕ Too dark and tight</figcaption></figure>
        <figure><img src="/assets/illustrations/teen-good-crop.jpg" width="420" height="560" alt="Evenly lit upper-body portrait showing hair, face, shoulders, and full red plaid shirt" loading="lazy" /><figcaption>✓ Clear face and outfit</figcaption></figure>
      </div>
    </div>
  </section>
  <section class="band">
    <div class="wrap">
      <p class="kicker">${esc(homeSeo.whatIs.kicker)}</p>
      <h2>${esc(homeSeo.whatIs.heading)}</h2>
      <p>${esc(homeSeo.whatIs.lead)}</p>
      <div class="seo-card-grid seo-card-grid-3">
        ${homeSeo.whatIs.points
          .map((pt) => `<article class="seo-card"><h3>${esc(pt.title)}</h3><p>${esc(pt.body)}</p></article>`)
          .join("")}
      </div>
      <h3>Explore all SkinGen tools</h3>
      <div class="seo-card-grid seo-card-grid-3">
        ${tools
          .map(
            (t) => `<article class="seo-card"><h4><a href="${esc(t.path)}">${esc(t.h)}</a></h4><p>${esc(t.shortDescription)}</p></article>`,
          )
          .join("")}
        <article class="seo-card"><h4><a href="/image-to-minecraft-skin">Image to Minecraft Skin Guide</a></h4><p>Learn which photos convert best, how hidden sides are filled, and how to fix arm seams.</p></article>
      </div>
    </div>
  </section>
  <section class="band">
    <div class="wrap import-grid">
      <div>
        <p class="kicker">In game</p>
        <h2>How to apply a Minecraft skin</h2>
        <p>Your download keeps both the base and outer 3D overlay layers intact for Java Edition, Bedrock (Windows 10/11), and Mobile (iOS and Android). Xbox, PlayStation, and Switch do not support custom PNG skin imports.</p>
        <p><a href="/how-to-apply">Read the full Java &amp; Bedrock import guide</a></p>
      </div>
      <div class="layer-mini-card" aria-label="Base and overlay skin layers">
        <p class="layer-mini-title">Why our PNG looks 3D in game</p>
        <div class="layer-mini-row">
          <figure><img src="/assets/skins/layers/layer-base.png" width="128" height="256" alt="Base skin layer" loading="lazy" /><figcaption>Base</figcaption></figure>
          <span class="layer-mini-op" aria-hidden="true">+</span>
          <figure><img src="/assets/skins/layers/layer-overlay.png" width="128" height="256" alt="Outer 3D overlay layer" loading="lazy" /><figcaption>Overlay</figcaption></figure>
          <span class="layer-mini-op" aria-hidden="true">=</span>
          <figure><img src="/assets/skins/layers/layer-together.png" width="128" height="256" alt="Combined wearable Minecraft skin" loading="lazy" /><figcaption>In game</figcaption></figure>
        </div>
      </div>
    </div>
  </section>
  <section class="band">
    <div class="wrap">
      <p class="kicker">Simple pricing</p>
      <h2>Pay per skin — never a monthly subscription</h2>
      <p>Prepaid Emeralds stay in your account forever: 10 Emeralds for $0.99 on your first purchase, then one-time packs of 20 Emeralds for $5 or 100 Emeralds for $15, with no subscription or auto-renewal. Failed generations are refunded automatically, and 3D preview and pixel editing are always free.</p>
      <p><a href="/pricing">View Emerald pricing</a></p>
    </div>
  </section>
  <section class="band band-alt">
    <div class="wrap">
      <p class="kicker">Answers</p>
      <h2>Frequently asked questions</h2>
      <div class="faq">${renderFaqHtml(homeSeo.faqs)}</div>
      <p><a href="/faq">Browse the full Minecraft skin FAQ</a></p>
    </div>
  </section>
</div>
`.trim();

const links = '<nav class="wrap tool-links" aria-label="Skin tools"><a href="/">AI generator</a>' +
  tools.map((t) => `<a href="${t.path}">${esc(t.h)}</a>`).join("") +
  '<a href="/image-to-minecraft-skin">Image guide</a><a href="/blog/chatgpt-image-to-minecraft-skin-png">ChatGPT skin guide</a><a href="/how-to-apply">How to apply</a><a href="/faq">FAQ</a></nav>';

const pages = [
  ...tools.map((t) => ({
    ...t,
    file: t.path.slice(1) + "/index.html",
    indexableLater: true,
    isTool: true,
    body: renderToolPrerenderBody(t),
  })),
  {
    path: "/",
    file: "index.html",
    title: "AI Minecraft Skin Generator from Image and Text | SkinGen",
    description:
      "Create a Minecraft skin from a photo, drawing or text prompt. Preview it in 3D, edit pixels and download a 64×64 PNG. Try one free guest generation per month.",
    indexableLater: true,
    body: homeBody,
  },
  {
    path: "/how-to-apply",
    file: "how-to-apply/index.html",
    title: "How to Change Your Minecraft Skin on Java and Bedrock | SkinGen",
    description:
      "Generate a 64×64 skin in SkinGen, preview and edit it, download the PNG, then apply it in Java Edition or on Bedrock devices that support import.",
    indexableLater: true,
    breadcrumb: "How to apply a Minecraft skin",
    isArticle: true,
    body: loadBody("how-to-apply.html"),
  },
  {
    path: "/image-to-minecraft-skin",
    file: "image-to-minecraft-skin/index.html",
    title: "How to Convert a Photo to a Minecraft Skin | SkinGen",
    description:
      "Converting an image to a Minecraft skin means redrawing a reference onto the 64×64 template. See the steps, PNG rules, Classic vs Slim arms, and real limits.",
    indexableLater: true,
    breadcrumb: "Image to Minecraft skin guide",
    isArticle: true,
    body: loadBody("image-to-minecraft-skin.html"),
  },
  {
    path: "/blog/chatgpt-image-to-minecraft-skin-png",
    file: "blog/chatgpt-image-to-minecraft-skin-png/index.html",
    title: "Can ChatGPT Make a Minecraft Skin PNG? Fix & Convert Guide | SkinGen",
    description:
      "ChatGPT creates great character art, but rarely a valid 64×64 Minecraft skin PNG. Learn why imports fail, get a copy-ready prompt, and convert your art into a playable skin.",
    indexableLater: true,
    breadcrumb: "ChatGPT image to Minecraft skin PNG",
    isArticle: true,
    faqs: [
      {
        q: "Can ChatGPT directly export a playable 64×64 Minecraft skin PNG?",
        a: "Usually no. ChatGPT can draw character concepts well, but general image generation models rarely align pixels onto the exact 64×64 UV layout with clean overlay transparency. Converting the concept image with a dedicated tool like SkinGen gives you a valid, wearable texture.",
      },
      {
        q: "Why does Minecraft say my ChatGPT skin is invalid or the wrong size?",
        a: "Minecraft requires an exact 64×64 (or legacy 64×32) PNG file. Images exported at 1024×1024, screenshots, or WebP files renamed to .png will be rejected.",
      },
      {
        q: "Is it free to convert a ChatGPT character image in SkinGen?",
        a: "Yes to start: guests get 1 successful AI generation per calendar month without an account, and your first Google sign-in adds 1 extra free Emerald once. Editing pixels, 3D preview, and downloading PNGs are always free.",
      },
      {
        q: "Can I fix a single wrong arm or headband after converting?",
        a: "Yes. Click Edit skin after generating to repaint individual pixels directly on the 3D model's base or outer overlay layer for free, without spending another generation.",
      },
      {
        q: "Does this work if I already have a character made in another AI tool?",
        a: "Yes. Any clear, front-facing PNG, JPEG, or WebP concept from ChatGPT, Midjourney, or hand-drawn art can be uploaded into SkinGen's image-to-skin converter.",
      },
    ],
    body: loadBody("chatgpt-image-to-minecraft-skin-png.html"),
  },
  {
    path: "/faq",
    file: "faq/index.html",
    title: "Minecraft Skin FAQ: Free Generations, PNGs and Imports | SkinGen",
    description:
      "Short answers about the file you get, Emerald packs, refunds, models, console limits, and how to apply a skin.",
    indexableLater: true,
    breadcrumb: "FAQ",
    body: loadBody("faq.html"),
  },
  {
    path: "/about",
    file: "about/index.html",
    title: "About SkinGen and Its Minecraft Skin Tools",
    description: "SkinGen generates a wearable 64×64 skin from an image, then lets you preview and edit the result in the same tool.",
    indexableLater: true,
    breadcrumb: "About",
    body: loadBody("about.html"),
  },
  {
    path: "/contact",
    file: "contact/index.html",
    title: "Contact | SkinGen",
    description:
      "Contact SkinGen at hello@skingenerator.site for support, a complaint, or questions about Emerald packs.",
    indexableLater: true,
    breadcrumb: "Contact",
    body: loadBody("contact.html"),
  },
  {
    path: "/privacy",
    file: "privacy/index.html",
    title: "Privacy Policy | SkinGen",
    description: "How SkinGen handles uploads, cookies, and generated skin files. Public contact: hello@skingenerator.site.",
    indexableLater: true,
    breadcrumb: "Privacy Policy",
    body: loadBody("privacy.html"),
  },
  {
    path: "/terms",
    file: "terms/index.html",
    title: "Terms of Use | SkinGen",
    description: "Terms for using SkinGen, including Emerald packs, Waffo Pancake checkout, and refunds.",
    indexableLater: true,
    breadcrumb: "Terms of Use",
    body: loadBody("terms.html"),
  },
  {
    path: "/cookies",
    file: "cookies/index.html",
    title: "Cookie Policy | SkinGen",
    description: "Cookie and local-storage practices for SkinGen, including guest and signed-in session cookies.",
    indexableLater: true,
    breadcrumb: "Cookie Policy",
    body: loadBody("cookies.html"),
  },
  {
    path: "/acceptable-use",
    file: "acceptable-use/index.html",
    title: "Acceptable Use Policy | SkinGen",
    description: "What you may and may not do on SkinGen, and how to report a problem.",
    indexableLater: true,
    breadcrumb: "Acceptable Use Policy",
    body: loadBody("acceptable-use.html"),
  },
  {
    path: "/pricing",
    file: "pricing/index.html",
    title: "AI Minecraft Skin Pricing and Free Tools | SkinGen",
    description:
      "Prepaid Emeralds for SkinGen AI generations. First purchase: 10 Emeralds for $0.99. Regular packs: 20 Emeralds for $5, 100 Emeralds for $15, with no subscription or auto-renewal.",
    indexableLater: true,
    breadcrumb: "Pricing",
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

function buildJsonLd(page) {
  if (!confirmed || !page.indexableLater) return null;
  const pageUrl = page.path === "/" ? `${siteUrl}/` : `${siteUrl}${page.path}`;
  const orgId = `${siteUrl}/#org`;
  const websiteId = `${siteUrl}/#website`;
  const logoUrl = `${siteUrl}/assets/logo/mark-512.png`;

  const orgNode = {
    "@type": "Organization",
    "@id": orgId,
    name: "SkinGen",
    url: `${siteUrl}/`,
    logo: logoUrl,
    email: "hello@skingenerator.site",
  };

  const websiteNode = {
    "@type": "WebSite",
    "@id": websiteId,
    name: "SkinGen",
    url: `${siteUrl}/`,
    publisher: { "@id": orgId },
  };

  const faqNode = (faqs) => ({
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a,
      },
    })),
  });

  const breadcrumbNode = (name) => ({
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${siteUrl}/` },
      { "@type": "ListItem", position: 2, name, item: pageUrl },
    ],
  });

  if (page.path === "/") {
    return {
      "@context": "https://schema.org",
      "@graph": [
        orgNode,
        websiteNode,
        {
          "@type": "WebApplication",
          "@id": `${siteUrl}/#app`,
          name: "SkinGen — Minecraft AI Skin Generator",
          url: `${siteUrl}/`,
          applicationCategory: "DesignApplication",
          operatingSystem: "Any",
          browserRequirements: "Requires JavaScript and WebGL-capable browser",
          isAccessibleForFree: true,
          description: page.description,
          image: logoUrl,
          publisher: { "@id": orgId },
          featureList: [
            "AI photo and image to 64×64 Minecraft skin conversion",
            "AI text prompt to Minecraft skin generation",
            "Free Minecraft Skin Maker without AI credits",
            "Direct 3D Minecraft skin pixel editor with base and overlay layers",
            "Local 3D Minecraft skin viewer with walking animation",
            "Classic (4px) and Slim (3px) arm model support",
            "Clean 64×64 PNG and optional Bedrock .mcpack export",
          ],
          offers: [
            {
              "@type": "Offer",
              name: "Free Guest & Manual Tools",
              price: "0",
              priceCurrency: "USD",
              description: "Unlimited Free Skin Maker, 3D Skin Editor, 3D Viewer, Gallery downloads, plus 1 free AI generation per month.",
            },
            {
              "@type": "Offer",
              name: "10 Emeralds — first purchase only, once per account",
              price: "0.99",
              priceCurrency: "USD",
            },
            {
              "@type": "Offer",
              name: "20 Emeralds One-Time Pack",
              price: "5.00",
              priceCurrency: "USD",
            },
            {
              "@type": "Offer",
              name: "100 Emeralds One-Time Pack",
              price: "15.00",
              priceCurrency: "USD",
            },
          ],
        },
        {
          "@type": "HowTo",
          name: "How to turn a photo into a Minecraft skin",
          description: "Convert a photo or drawing into a wearable 64×64 Minecraft skin in three steps.",
          step: homeSeo.steps.map((s, idx) => ({
            "@type": "HowToStep",
            position: idx + 1,
            name: s.name,
            text: s.text,
          })),
        },
        faqNode(homeSeo.faqs),
      ],
    };
  }

  if (page.isTool) {
    const graph = [orgNode, breadcrumbNode(page.h)];
    if (page.path === "/minecraft-skins") {
      graph.push({
        "@type": "CollectionPage",
        name: page.h,
        url: pageUrl,
        description: page.description,
        isPartOf: { "@id": websiteId },
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: gallerySkins.length,
          itemListElement: gallerySkins.map((s, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: s.title,
            url: `${siteUrl}/minecraft-skin-viewer?sample=${encodeURIComponent(s.id)}`,
          })),
        },
      });
    } else {
      graph.push({
        "@type": "WebApplication",
        name: `SkinGen ${page.h}`,
        url: pageUrl,
        applicationCategory: "DesignApplication",
        operatingSystem: "Any",
        isAccessibleForFree: Boolean(page.free),
        description: page.description,
        publisher: { "@id": orgId },
        featureList: page.highlights.map((h) => h.title),
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
      });
      graph.push({
        "@type": "HowTo",
        name: page.question,
        description: page.description,
        step: page.steps.map((s, idx) => ({
          "@type": "HowToStep",
          position: idx + 1,
          name: s.name,
          text: s.text,
        })),
      });
    }
    graph.push(faqNode(page.faqs));
    return { "@context": "https://schema.org", "@graph": graph };
  }

  if (page.isArticle) {
    const graph = [
      orgNode,
      breadcrumbNode(page.breadcrumb || page.title),
      {
        "@type": "TechArticle",
        headline: page.body.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1] ?? page.title,
        dateModified: page.body.match(/<time datetime="([^"]+)"/)?.[1],
        description: page.description,
        url: pageUrl,
        author: { "@id": orgId },
        publisher: { "@id": orgId },
        mainEntityOfPage: pageUrl,
      },
    ];
    if (Array.isArray(page.faqs) && page.faqs.length) graph.push(faqNode(page.faqs));
    return {
      "@context": "https://schema.org",
      "@graph": graph,
    };
  }

  if (page.breadcrumb) {
    return {
      "@context": "https://schema.org",
      "@graph": [orgNode, breadcrumbNode(page.breadcrumb)],
    };
  }

  return null;
}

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

function schemaAsset(page) {
  return "/assets/schema/" + (page.path === "/" ? "home" : page.path.slice(1)) + ".json";
}

const routeMeta = JSON.stringify(Object.fromEntries(pages.map((p) => [p.path, {
  article: !!p.isArticle, schema: buildJsonLd(p) ? schemaAsset(p) : null,
  title: p.title, description: p.description, index: confirmed && p.indexableLater,
  canonical: confirmed && (p.indexableLater || p.canonicalEvenNoindex) ? (p.path === "/" ? `${siteUrl}/` : `${siteUrl}${p.path}`) : null,
}]))).replaceAll("<", "\\u003c");

for (const page of pages) {
  let html = shell.replace("</head>", `<script id="route-meta" type="application/json">${routeMeta}</script></head>`);
  html = upsertTitle(html, page.title);
  html = upsertMeta(html, "name", "description", page.description);
  html = upsertMeta(html, "property", "og:title", page.title);
  html = upsertMeta(html, "property", "og:description", page.description);
  html = upsertMeta(html, "property", "og:type", page.isArticle ? "article" : "website");
  html = upsertMeta(html, "property", "og:site_name", "SkinGen");
  html = upsertMeta(html, "name", "twitter:card", "summary");
  html = upsertMeta(html, "name", "twitter:title", page.title);
  html = upsertMeta(html, "name", "twitter:description", page.description);
  const robots = confirmed && page.indexableLater ? "index, follow" : "noindex, nofollow";
  html = upsertMeta(html, "name", "robots", robots);
  // Emit canonical / og:url / JSON-LD only with a confirmed official SITE_URL.
  html = html.replace(/<link[^>]*rel=["']canonical["'][^>]*>/gi, "");
  html = html.replace(/<meta[^>]*property=["']og:url["'][^>]*>/gi, "");
  if (confirmed && (page.indexableLater || page.canonicalEvenNoindex)) {
    const canon = page.path === "/" ? `${siteUrl}/` : `${siteUrl}${page.path}`;
    html = html.replace("</head>", `  <link rel="canonical" href="${canon}" />\n  <meta property="og:url" content="${canon}" />\n  </head>`);
  }
  const ld = buildJsonLd(page);
  if (ld) {
    const file = join(dist, schemaAsset(page));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(ld));
    const ldJson = JSON.stringify(ld).replaceAll("<", "\\u003c");
    html = html.replace("</head>", `  <script id="page-schema" data-src="${schemaAsset(page)}" type="application/ld+json">${ldJson}</script>\n  </head>`);
  }

  const prerender = `\n    <div id="prerender">${page.body}${links}\n${FOOTER}</div>\n`;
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
  console.log("prerendered", page.path, "->", page.file, robots, ld ? "+jsonld" : "");
}

// Emit sitemap.xml for indexable pages once the official origin is confirmed.
if (confirmed) {
  const urls = pages
    .filter((p) => p.indexableLater)
    .map((p) => {
      const loc = p.path === "/" ? `${siteUrl}/` : `${siteUrl}${p.path}`;
      const lastmod = sitemapDates[p.path];
      return `  <url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`;
    })
    .join("\n");
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  writeFileSync(join(dist, "sitemap.xml"), sitemap);
  console.log("wrote sitemap.xml with", pages.filter((p) => p.indexableLater).length, "urls");
}

console.log("prerender done. confirmed domain:", confirmed);
