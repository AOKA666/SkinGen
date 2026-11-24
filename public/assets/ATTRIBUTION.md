# Asset sources and licenses

- Project: **SkinGen** (working name `minecraft-skin-maker`, internal only)
- Date: 2026-11-22, Asia/Shanghai (UTC+8), restyle
- All marks, skins, stills, and OG art below were created for this project in this design stage (v1 assets reused where still original; logo and OG redrawn for the light ground). None are official Minecraft / Mojang / Microsoft assets. None were copied from Writey, Pixelsmith, or another site project. The Lock style reference (`design/references/lock-style-ref-pixelsmith-2026-11-22.png`) was used for visual language only and was not traced.

## Fonts (self-hosted)

| Family | Files | License | Source |
|---|---|---|---|
| Outfit (variable `wght`) | `assets/fonts/outfit/Outfit-Variable.ttf`, `OFL.txt` | SIL Open Font License 1.1 | [google/fonts ofl/outfit](https://github.com/google/fonts/tree/main/ofl/outfit) (files vendored from that repository; not loaded via the Google Fonts CDN) |
| Red Hat Mono (variable `wght`) | `assets/fonts/redhatmono/RedHatMono-Variable.ttf`, `OFL.txt` | SIL Open Font License 1.1 | [google/fonts ofl/redhatmono](https://github.com/google/fonts/tree/main/ofl/redhatmono) |

v1 fonts **Sora** and **Azeret Mono** are archived with the rejected dark system under `design/_archive/2026-11-22-precise-pixel-workshop/assets/fonts/` and are not used in production CSS.

Do not load production fonts from the Google Fonts CDN. `tokens.css` already points at the vendored files. Stitch HTML may still have used a Tailwind or fonts CDN as a mock renderer; postprocessed exploration HTML injects the same self-hosted faces.

## Original marks

| File | Notes |
|---|---|
| `assets/logo/mark.svg` | Original 16×16-legible lockup for the light ground: a rounded charcoal tile with a 4×4 pixel grid (clay orange, cream, soft sky, sage, amber) and a lens aperture in the top-right. Not a Creeper face, not a Steve/Alex head, not an official Minecraft logo, not a Pixelsmith mark. |
| `assets/logo/mark-16.png` … `mark-512.png` | Rasterizations of the same mark. The 16px PNG is a pixel-aligned version used to confirm recognizability on cream. |
| `assets/logo/favicon-16.png`, `favicon-32.png`, `assets/favicon.png` | Favicons from the same mark. |
| `assets/logo/mark-16-preview.html` | Side-by-side 16px / 32px / 48px inspection page on cream. |

## Skins and demo stills

| File | Notes |
|---|---|
| `assets/skins/blank-classic-64.png` | Original blank Classic 64×64 template (not an official texture, not Steve). Reused from v1; still original to this project. |
| `assets/skins/blank-slim-64.png` | Original blank Slim 64×64 template, same independent palette. Reused from v1. |
| `assets/skins/demo-workshop-figure-64.png` | File name kept so HTML paths stay stable. Content is the 2026-11-22 17:39 Pit miner Classic 64×64 skin (same bytes as `assets/skins/remix/remix-pit-miner-64.png`). Not Steve/Alex, not an official texture, not a Pixelsmith portrait. |
| `assets/skins/preview-front.png`, `preview-front-tight.png`, `preview-back.png`, `preview-arms.png` | Orthographic front / back / arms composites **rendered from** the Pit miner 64×64 skin (nearest-neighbor). Not separately drawn illustrations. Implementation must add rotate/zoom; these stills are not a finished WebGL product. |
| `assets/skins/editor-grid.png` | The same Pit miner 64×64 UV layout, scaled with 8px grid guides for the pixel editor mock, on a cream well. |
| `assets/demo/source-still-abstract.jpg` | Original abstract still life (clay vessel, teal cloth, gold cube). Not a celebrity, not a franchise, not official art. Generated as a raster illustration in v1 (PIL), not a stock photo. Reused. |
| `assets/og/og-concept.png` | Original 1200×630 Open Graph concept for the light restyle: SkinGen wordmark + mark + demo preview still on cream, with the unofficial disclaimer on an amber bar. No official branding. Regenerated in this restyle. |

## Method

Python / Pillow scripts in this stage assembled or updated the raster assets. The SVG mark was drawn in this repository for the light ground. No third-party illustration pack was used. Official Minecraft textures, packaging, marketing art, and Creeper / default-character assets were not used. Pixelsmith illustrations were not copied or redrawn.

## Keys

No secrets are stored in this folder. If engineering later stores images, use variable names only: `IMAGE_GEN_API_KEY`, `R2_BUCKET`.

## Original remix looks and atmosphere (2026-11-22 17:39 quality redraw)

Lock reviewed the 17:24 blocky presets at 17:39 Asia/Shanghai and said they had no appeal. Mid-ctrl confirmed those files were 64×64 canvases with only about 12–16 opaque colors, flat fills, almost no shade, accessories, or overlay. Those versions were fully redrawn in-repo (not just a few shade pixels added).

The source of truth for every look is a downloadable Classic 64×64 player skin painted with Python / Pillow in `design/_build/paint_preset_skins.py`, on the standard UV (head / body / arms / legs plus hat, jacket, sleeve, and pant overlay layers). Remix cards and preview stills remain earlier front renders from the matching 64×64 skin. Atmosphere figures on the first screen are posed 3/4 nearest-neighbor renders of the same Pit miner (mid-stride) and Snowfield scout (side-wave) skins, on a transparent background with only a light foot contact shadow. They are not separately drawn sticker illustrations, and they do not sit on rounded sticker tiles or a black card edge.

These are original occupation/scene looks with distinct silhouettes, shading, patterns, and readable accessories. They are not official Minecraft / Mojang / Microsoft characters or textures, not Creeper / skeleton / zombie / Enderman / spider / villager / piglin, not default Steve (no teal shirt + brown pants + flesh-arms combo) or Alex, and not copies or redraws of Pixelsmith portraits or names (no Forest ranger, Space engineer, Cat-ear streamer, Golden knight, Pixel wizard, Pirate captain, Tin robot, Fox kit, or similar). No official or third-party skin was downloaded (including Planet Minecraft, NameMC, or official assets). No unverifiable stock source is claimed.

Unique fully-opaque color counts below were measured on the shipped 64×64 files (target 40+).

| File | Unique opaque colors | Notes |
|---|---|---|
| `assets/skins/remix/remix-pit-miner-64.png` + `card-pit-miner.png` | 122 | Original “Pit miner” — riveted charcoal cap, amber headlamp, tool belt and pouches, reflective tape, leather gloves, knee pads. Also the result-state demo skin. |
| `assets/skins/remix/remix-reed-archer-64.png` + `card-reed-archer.png` | 119 | Original “Reed archer” — sage hood, cream tunic with rust chevrons, chest strap, forearm bracer, quiver and fletchings on the back. |
| `assets/skins/remix/remix-snowfield-scout-64.png` + `card-snowfield-scout.png` | 104 | Original “Snowfield scout” — fur-lined cream parka, quilt stitching, sky-blue scarf, forehead goggles, mittens and gaiters. Also the right-hand atmosphere figure. |
| `assets/skins/remix/remix-ash-road-walker-64.png` + `card-ash-road-walker.png` | 126 | Original “Ash road walker” — burgundy wrap cap and open coat, amber cloth sash and pouches, soot hem, bedroll on the back (cloth sash, not gold piglin armor). |
| `assets/skins/remix/remix-dock-rigger-64.png` + `card-dock-rigger.png` | 113 | Original “Dock rigger” — ribbed knit cap, navy shirt with sand stripes, leather X harness, rope coil and hook, work gloves. |
| `assets/skins/remix/remix-mesa-kiln-hand-64.png` + `card-mesa-kiln-hand.png` | 118 | Original “Mesa kiln hand” — terracotta headscarf, cream apron with clay smears and a geometric stamp, tool pocket, heat flush. |
| `assets/skins/remix/remix-lantern-clerk-64.png` + `card-lantern-clerk.png` | 132 | Original “Lantern clerk” — plum-black bob and glasses, open plum coat over an ivory waistcoat, belt lantern and keys (not a villager robe or unibrow). |
| `assets/skins/remix/remix-greenhouse-tinker-64.png` + `card-greenhouse-tinker.png` | 109 | Original “Greenhouse tinker” — copper shirt, leaf-green apron with vine stitch and seed pockets, forehead goggles, hair sprig, shears. |
| `assets/illustrations/atmosphere-clay-pal.png` | — | Overwritten in place on 2026-11-24 from the reviewed design source. Posed 3/4 mid-stride render of the Pit miner 64×64 skin, transparent background, light foot contact shadow only; no sticker tile or black edge. Path unchanged. |
| `assets/illustrations/atmosphere-sage-pal.png` | — | Overwritten in place on 2026-11-24 from the reviewed design source. Posed 3/4 side-wave render of the Snowfield scout 64×64 skin, transparent background, light foot contact shadow only; no sticker tile or black edge. Path unchanged. |
| `assets/decor/first-screen-ground.png` | — | Copied from the reviewed design source. Desktop first-screen ground, 1280×260: mixed block ground, left stone/dirt stack with chest, right wood/ore stack with workbench, torches, pick, shards. Transparent background; the page cream shows through. |
| `assets/decor/first-screen-ground-mobile.png` | — | Copied from the reviewed design source. Mobile first-screen ground, 390×190, same language, tighter crop. |

Action on every Remix card remains `Remix this look`. Labels are short, project-written, and honest to the looks.

