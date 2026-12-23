import { Link } from "react-router-dom";

export function HomeLower() {
  return (
    <div className="home-lower">
      <section className="band" id="what-skingen-does">
        <span id="what-is-skingen" aria-hidden="true"></span>
        <div className="wrap">
          <p className="kicker">The direct answer</p>
          <h2>What this tool does</h2>
          <p className="lead-inline">
            SkinGen is a browser-based minecraft ai skin generator from image: upload a photo or drawing you have the
            right to use, or type a description, and it generates a wearable 64×64 Minecraft skin in seconds. You stay
            in control — preview the skin in 3D, edit any pixel you want, and download a clean PNG without creating an
            account.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="worked-example">
        <div className="wrap">
          <p className="kicker">Worked example</p>
          <h2>Worked example: one photo to a wearable 64×64 skin (before/after)</h2>
          <p className="lead-inline">
            Take one portrait photo — say, a fisherman in a yellow raincoat. Upload it in the tool at the top of this
            page, and the generator returns a 64×64 skin within seconds: the raincoat yellow fills the torso and arm
            columns, the beard and beanie shade the head, and the boots go charcoal on the legs. Before, that is a
            full-color photograph; after, it is a wearable Minecraft texture. Rotate the 3D preview beside the
            generate button to compare every side, repaint any pixel that wrapped wrong, and download the finished
            PNG — all on this page, with no account.
          </p>
        </div>
      </section>
      <section className="band" id="how-the-tool-reads">
        <div className="wrap">
          <p className="kicker">Steps and limits</p>
          <h2>How the tool reads your photo: steps and limits</h2>
          <p className="lead-inline">
            This minecraft ai skin generator from image reads your photo in three passes: it finds the single main
            subject, maps the large color regions (outfit, hair, skin tone) onto the head, torso, arms, and legs of
            the 64×64 layout, then guesses what the camera never saw — the back of the head and the inner arm
            faces. The limits follow from that: one subject per photo works best, fine logos and gradients get
            simplified into blocks, and hidden faces are interpretations you may want to repaint in the editor.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="classic-vs-slim">
        <div className="wrap">
          <p className="kicker">Model type</p>
          <h2>Classic vs Slim: pick the right model</h2>
          <p className="lead-inline">
            Classic is the default Minecraft model with 4-pixel-wide arms; Slim is the narrower 3-pixel-arm variant
            used by many of the game's default characters. Pick the one your account or platform uses, and choose
            the same model again when you import the skin in Minecraft — mismatching shifts or erases arm pixels.
            The model picker sits in the tool above, right under the upload area.
          </p>
        </div>
      </section>
      <section className="band" id="photo-fixes">
        <div className="wrap">
          <p className="kicker">Better input, better draft</p>
          <h2>Fixes for common photos (lighting, angle, background)</h2>
          <p className="lead-inline">
            Three quick fixes turn a weak source photo into a strong draft. <strong>Lighting:</strong> even, front
            light beats dramatic shadows, which the generator can read as clothing boundaries.
            <strong> Angle:</strong> a straight-on, waist-up or full-body shot of one person converts far better
            than a cropped or three-quarter pose. <strong> Background:</strong> a plain background helps the tool
            separate the outfit from the surroundings — busy scenes can bleed into the texture. Fix those three and
            the first 64×64 draft usually needs only small pixel edits.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="after-generation">
        <div className="wrap">
          <p className="kicker">Same page, same session</p>
          <h2>After generation: 3D preview, edit, download PNG</h2>
          <p className="lead-inline">
            Once the 64×64 skin appears, everything finishes on this page. Rotate the 3D preview to check front,
            back, and arms; switch to the editor to repaint individual pixels on the unwrapped sheet; then hit
            Download PNG to save a clean, watermark-free file — or an optional .mcpack for Bedrock. Guests can do
            all of it without an account.
          </p>
        </div>
      </section>
      <section className="band" id="guides-and-faq-next">
        <div className="wrap">
          <p className="kicker">Keep going</p>
          <h2>Guides and FAQ next (how to apply, image-to-skin, FAQ)</h2>
          <p className="lead-inline">
            When your PNG is saved, three pages take you the rest of the way: learn{" "}
            <Link to="/how-to-apply">how to apply a minecraft skin</Link> in Java and Bedrock, plan a conversion
            yourself with the <Link to="/image-to-minecraft-skin">image to minecraft skin</Link> guide, or scan
            the <Link to="/faq">minecraft skin generator faq</Link> for short answers on accounts, free
            generations, and console limits.
          </p>
        </div>
      </section>
      <section className="band" id="cc-example">
        <div className="wrap">
          <p className="kicker">A real example</p>
          <h2>From a CC-licensed photo to a 64×64 skin</h2>
          <p className="lead-inline">
            Here is what one run of this minecraft skin generator from image looks like, from the uploaded source to
            the file you download:
          </p>
          <div className="answer-compare">
            <div className="support-card tint-sky">
              <h3>Before — the photo</h3>
              <p>
                A portrait of an elderly fisherman standing on a dock: a gray beard, deep smile lines, a
                mustard-yellow raincoat with a snapped collar, a dark navy beanie, and black rubber boots. The source
                photo is an original illustration created for SkinGen and released under CC BY 4.0, so it may be
                reused with attribution.
              </p>
            </div>
            <div className="support-card tint-sage">
              <h3>After — the 64×64 skin</h3>
              <figure className="example-skin-figure">
                <img src="/assets/skins/demo-workshop-figure-64.png" alt="The generated 64×64 Minecraft skin rendered from the fisherman photo" width="160" height="320" />
              </figure>
              <p>
                A Classic-model skin whose front face shows a warm skin tone with two dark-brown eye pixels under a
                gray beard band. The torso and arms read as mustard raincoat yellow with darker seam shading on the
                sleeve columns, the legs are charcoal boot black, and the hat layer carries the navy beanie across
                the crown so it survives every camera angle in the 3D preview.
              </p>
            </div>
          </div>
          <p>
            Every image to minecraft skin generator result — including this one — is an interpretation of the source
            photo, not a guaranteed look-alike. The 3D preview and pixel editor sit right next to the generate button
            so you can adjust the beanie shade or raincoat seams before downloading the file. SkinGen (skingenerator.site)
            is a browser-based ai minecraft skin generator: you give it a photo (PNG, JPEG, or WebP) or a short text
            description, and it produces a standard 64×64 PNG Minecraft skin entirely in the browser, with no account
            needed to download.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="how-to-use">
        <div className="wrap">
          <p className="kicker">Four steps</p>
          <h2>How to use it: upload → generate → preview & edit → download PNG</h2>
          <p className="lead-inline">
            Four steps in this ai minecraft skin generator from image take you from your image to a file you can
            wear:
          </p>
          <ol className="steps">
            <li className="step-card">
              <strong>Upload.</strong> Drop in a PNG, JPEG, or WebP photo or drawing you have the right to use.
            </li>
            <li className="step-card">
              <strong>Generate.</strong> Pick Classic (4px arms) or Slim (3px arms), then generate a starting 64×64
              skin.
            </li>
            <li className="step-card">
              <strong>Preview and edit.</strong> Rotate the 3D preview to check every side, then adjust any pixel in
              the built-in editor.
            </li>
            <li className="step-card">
              <strong>Download the PNG.</strong> Save the clean, watermark-free 64×64 PNG (or an optional .mcpack
              pack) without an account.
            </li>
          </ol>
        </div>
      </section>
      <section className="band" id="classic-or-slim">
        <div className="wrap">
          <p className="kicker">Classic or Slim</p>
          <h2>Classic or Slim — the one-line answer</h2>
          <p className="lead-inline">
            Classic uses 4-pixel-wide arms; Slim uses 3-pixel-wide arms with a slightly different texture layout.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="wear-your-skin">
        <div className="wrap">
          <p className="kicker">Wear it</p>
          <h2>How to wear the skin after you download it</h2>
          <p className="lead-inline">
            On <strong>Java Edition</strong>, sign in at minecraft.net or use the official Minecraft Launcher, open
            your profile's skin area, and upload the downloaded PNG. On <strong>Bedrock</strong>, open the dressing
            room on a platform that supports custom skin import and pick the file from your device. Choose the same
            Classic or Slim model the game asks for, and see the{" "}
            <Link to="/how-to-apply">how to apply a minecraft skin</Link> guide for the exact steps.
          </p>
        </div>
      </section>
      <section className="band" id="no-image-text-mode">
        <div className="wrap">
          <p className="kicker">No picture? No problem</p>
          <h2>Generate from a text description instead</h2>
          <p className="lead-inline">
            Don't have a photo? Switch the tool to <strong>From text</strong> and describe the character — for
            example, "a pink-haired girl in a sailor uniform with striped socks" — and this minecraft skin generator
            from image produces the same wearable 64×64 PNG you can preview, edit, and download.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="related-pages">
        <div className="wrap">
          <p className="kicker">Related pages</p>
          <h2>Keep reading</h2>
          <p className="lead-inline">
            Plan the conversion in the <Link to="/image-to-minecraft-skin">image to minecraft skin</Link> guide,
            follow the import steps in the{" "}
            <Link to="/how-to-apply">how to apply a minecraft skin</Link> guide, or find quick answers on the{" "}
            <Link to="/faq">FAQ page</Link>.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="boundaries">
        <div className="wrap">
          <p className="kicker">Boundaries</p>
          <h2>What this generator does — and what it cannot promise</h2>
          <p className="lead-inline">
            A photo you upload to this minecraft ai skin generator from image is used only as private input: it is
            processed to generate your skin, never published in a gallery, and deleted on the site's short-retention
            schedule.
          </p>
          <p>
            Generation infers details rather than copying them. Anything the photo does not show — the back of the
            head, side seams, tiny logos, gradients — is guessed from context and simplified into 64×64 blocks, so
            the result is an interpretation in roughly the right colors and outfit, not a pixel-level reproduction of
            your picture. Always rotate the 3D preview and fix the pixels you care about in the editor before you
            download. Details are in the{" "}
            <Link to="/image-to-minecraft-skin">image to minecraft skin</Link> guide.
          </p>
        </div>
      </section>
      <section className="band" id="output-spec">
        <div className="wrap">
          <p className="kicker">The file you get</p>
          <h2>What you get: 64×64, Classic or Slim, PNG</h2>
          <p className="lead-inline">
            Every SkinGen generation is a standard 64×64 PNG skin file — the size and format Minecraft expects — with
            Classic (4px arms) or Slim (3px arms) depending on the model you picked before generating. That is what
            makes this ai image to minecraft skin generator output directly wearable: downloads are clean and
            watermark-free, an optional .mcpack skin pack is available for Bedrock, and the file works in Java Edition
            and on Bedrock platforms that support skin import.
          </p>
        </div>
      </section>
      <section className="band" id="name-clarification">
        <div className="wrap">
          <p className="kicker">Same name, different things</p>
          <h2>SkinGen here is not a skin clinic — and not Mojang</h2>
          <p className="lead-inline">
            Searching "skin generator" can surface two unrelated things, so to be clear: this site is not a
            dermatology or skincare clinic, and it is not an official Minecraft product. SkinGen is an independent mc
            skin generator from image that makes cosmetic player skins as PNG files. It is not affiliated with,
            endorsed by, or connected to Mojang or Microsoft, and it cannot install skins into your game for you —
            you import the downloaded file yourself through Minecraft's own skin controls.
          </p>
        </div>
      </section>
      <section className="band" id="photo-or-hand-drawn">
        <div className="wrap">
          <p className="kicker">Which route fits you</p>
          <h2>When to convert a photo, and when to draw by hand</h2>
          <div className="answer-compare">
            <div className="support-card tint-sky">
              <h3>Use the image to minecraft skin generator when…</h3>
              <p>
                You have a front-facing reference with clear clothing boundaries — a character portrait, an outfit
                concept, a persona picture. The photo route gives you a recognizable starting draft in the right
                colors within seconds, and you refine details afterwards.
              </p>
            </div>
            <div className="support-card tint-sage">
              <h3>Draw and edit pixels directly when…</h3>
              <p>
                You already know exactly what you want, need precise logos or patterns, or are starting from an
                existing skin file. Skip the generation, import or pick a starting skin, and paint every pixel in the
                editor — the same skin generator workflow, just without the AI step.
              </p>
            </div>
          </div>
          <p>
            Most people mix both: generate from an image, then hand-fix the pixels the conversion guessed. Either
            way, the 3D preview and editor are the same tool on the same page.
          </p>
        </div>
      </section>
      <section className="band" id="faq-pointer">
        <div className="wrap">
          <p className="kicker">Short answers</p>
          <h2>More questions? See the FAQ page</h2>
          <p className="lead-inline">
            Accounts and free generations, how to put the skin on, Emeralds and refunds, and why consoles cannot import
            custom skins are all answered on the <Link to="/faq">FAQ page</Link> in one-sentence form with links to the
            detailed guides.
          </p>
          <div className="btn-row">
            <Link className="btn" to="/faq">
              Open the FAQ page
            </Link>
          </div>
        </div>
      </section>
      <section className="band band-alt" id="start-from-photo">
        <div className="wrap">
          <p className="kicker">Start now</p>
          <h2>Turn your photo into a Minecraft skin</h2>
          <p className="lead-inline">
            Ready to try it? Upload a photo you have the right to use in the tool at the top of this page, generate a
            64×64 skin, preview and edit it in 3D, and download the PNG — all as a guest, with no account.
          </p>
          <div className="btn-row">
            <a className="btn btn-primary" href="#main">
              Start from a photo
            </a>
            <Link className="btn" to="/image-to-minecraft-skin">
              Read the conversion guide
            </Link>
          </div>
        </div>
      </section>
      <section className="band band-alt" id="how-it-works">
        <div className="wrap">
          <h2>How this minecraft ai skin generator from image works</h2>
          <p className="lead-inline">
            SkinGen is a web minecraft skin generator: upload a photo or drawing you have the right to use, pick
            Classic (4px arms) or Slim (3px arms), and generate a starting 64×64 wearable skin you can preview, edit,
            and download in the same tool. No account is required.
          </p>
          <ol className="steps">
            <li className="step-card">
              <strong>Upload and generate.</strong> Choose a PNG, JPEG, or WebP image, pick the model type, and
              generate a starting 64×64 skin — an interpretation, not a guaranteed look-alike.
            </li>
            <li className="step-card">
              <strong>Preview and edit in 3D.</strong> Rotate the preview to check front, back, and arms, then fix
              pixels in the built-in editor.
            </li>
            <li className="step-card">
              <strong>Download a 64×64 PNG.</strong> Guests download a clean, watermark-free file without an account;
              an optional .mcpack is available.
            </li>
            <li className="step-card">
              <strong>Import it into Minecraft.</strong> Java Edition and Bedrock platforms that support import work;
              Xbox, PlayStation, and Switch cannot import custom skins.
            </li>
          </ol>
          <p>
            For exact upload steps, read the <Link to="/how-to-apply">how to apply</Link> guide, plan the mapping
            yourself with the <Link to="/image-to-minecraft-skin">image to minecraft skin</Link> guide, or see the{" "}
            <Link to="/faq">faq</Link> for short answers.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="faq">
        <div className="wrap">
          <p className="kicker">Answers</p>
          <h2>Frequently asked questions</h2>
          <p className="lead-inline">
            Short answers about the file you get, accounts, and Emeralds. The full list lives on the{" "}
            <Link to="/faq">FAQ page</Link>.
          </p>
          <div className="faq">
            <details open>
              <summary>What file do I get?</summary>
              <p>
                A standard 64×64 PNG skin file, plus an optional .mcpack skin pack. Downloads are clean and
                watermark-free — not an installer or executable.
              </p>
            </details>
            <details>
              <summary>Do I need an account?</summary>
              <p>
                No. Guests can upload, generate, preview, edit, and download a skin without signing in. Your first Google sign-in adds 1 free Emerald to your account, once only.
              </p>
            </details>
            <details>
              <summary>How many free generations do I get?</summary>
              <p>
                Guests get 1 successful generation per calendar month. While signed in, each successful generation uses
                one Emerald from your balance. Preview, pixel editing, and importing an existing skin never use a
                generation.
              </p>
            </details>
            <details>
              <summary>Can I buy Emeralds right now?</summary>
              <p>
                Yes. Checkout is live: two one-time packs — 20 Emeralds for $5 and 100 Emeralds for $15, no
                subscription. Waffo Pancake processes payment as Merchant of Record, and failed generations return
                the Emerald. See <Link to="/pricing">pricing</Link> and the <Link to="/refund">refund policy</Link>.
              </p>
            </details>
            <details>
              <summary>Will the skin look just like my photo?</summary>
              <p>
                Not guaranteed. A generation is an interpretation of your image — preview it in 3D, fix pixels in the
                editor, and download when you are happy.
              </p>
            </details>
            <details>
              <summary>Which platforms can use the file?</summary>
              <p>
                Java Edition and Bedrock platforms that support import work; Xbox, PlayStation, and Switch cannot
                import custom skins. The <Link to="/how-to-apply">how to apply</Link> guide covers the steps.
              </p>
            </details>
          </div>
          <div className="btn-row">
            <Link className="btn" to="/faq">
              See all FAQs
            </Link>
            <Link className="btn" to="/pricing">
              View pricing
            </Link>
          </div>
        </div>
      </section>
      <section className="band band-alt" id="back-to-tool">
        <div className="wrap">
          <p className="kicker">Your turn</p>
          <h2>Back to the tool above — generate right on this page</h2>
          <p className="lead-inline">
            Everything on this page happens in the SkinGen skin generator at the top — upload a photo or type a
            description, generate a 64×64 skin, preview and edit it in 3D, and download the PNG. No account needed.
          </p>
          <div className="btn-row">
            <a className="btn btn-primary" href="#main">
              Back to the SkinGen upload box
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}
