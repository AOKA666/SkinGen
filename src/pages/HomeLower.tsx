import { Link } from "react-router-dom";
import { SkinCardPreview3D } from "../components/SkinCardPreview3D";
import { REMIX_LOOKS, STARTING_LOOKS, type PresetLook } from "../lib/presets";

export function HomeLower({ onRemix }: { onRemix: (look: PresetLook) => void }) {
  return (
    <div className="home-lower">
      <section className="band" id="what-skingen-does">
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
      <section className="band" id="what-is-skingen">
        <div className="wrap">
          <p className="kicker">Definition</p>
          <h2>What is SkinGen?</h2>
          <p className="lead-inline">
            SkinGen (skingenerator.site) is a browser-based Minecraft skin generator: you give it a photo (PNG, JPEG,
            or WebP) or a short text description, and it produces a standard 64×64 PNG Minecraft skin. Everything
            happens in the browser — you preview the result in 3D, edit any pixel, and download a clean,
            watermark-free file. Guests can generate three skins per month free, and downloading a skin never
            requires an account or sign-in.
          </p>
          <div className="answer-compare">
            <div className="support-card tint-sky">
              <h3>The photo</h3>
              <p>
                A portrait of an elderly fisherman standing on a dock: a gray beard, deep smile lines, a
                mustard-yellow raincoat with a snapped collar, a dark navy beanie, and black rubber boots.
              </p>
            </div>
            <div className="support-card tint-sage">
              <h3>The 64×64 skin it generated</h3>
              <p>
                A Classic-model skin whose front face shows a warm skin tone with two dark-brown eye pixels under a
                gray beard band. The torso and arms read as mustard raincoat yellow with darker seam shading on the
                sleeve columns, the legs are charcoal boot black, and the hat layer carries the navy beanie across
                the crown so it survives every camera angle in the 3D preview.
              </p>
            </div>
          </div>
          <p>
            Like every SkinGen result, it is an interpretation of the source photo, not a guaranteed look-alike — the
            3D preview and pixel editor sit right next to the generate button so you can adjust the beanie shade or
            raincoat seams before downloading the file.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="how-to-use">
        <div className="wrap">
          <p className="kicker">Step by step</p>
          <h2>How to use it: upload → generate → download</h2>
          <p className="lead-inline">
            Four steps in the tool above take you from your image to a file you can wear:
          </p>
          <ol className="steps">
            <li className="step-card">
              <strong>Upload a photo or enter a description.</strong> Drop in a PNG, JPEG, or WebP image, or switch to
              text mode and describe the character you have the right to request.
            </li>
            <li className="step-card">
              <strong>Generate a 64×64 skin.</strong> Pick Classic (4px arms) or Slim (3px arms) first — the choice is
              yours, and either model produces a standard-size starting skin.
            </li>
            <li className="step-card">
              <strong>Preview and edit in 3D.</strong> Rotate the model to check front, back, and arms, then fix any
              pixels in the built-in editor.
            </li>
            <li className="step-card">
              <strong>Download the PNG.</strong> Guests get a clean, watermark-free 64×64 file with no account; an
              optional .mcpack skin pack is available too.
            </li>
          </ol>
        </div>
      </section>
      <section className="band" id="photo-to-skin-example">
        <div className="wrap">
          <p className="kicker">Before and after</p>
          <h2>A real example: photo to Minecraft skin</h2>
          <p className="lead-inline">
            Here is what one photo to Minecraft skin run looks like, from the uploaded source to the file you download:
          </p>
          <div className="answer-compare">
            <div className="support-card tint-sky">
              <h3>Before — the photo</h3>
              <p>
                A JPEG portrait of a girl with pink hair wearing a sailor uniform and striped socks, uploaded straight
                into the tool.
              </p>
            </div>
            <div className="support-card tint-sage">
              <h3>After — the 64×64 skin</h3>
              <p>
                A Classic-model 64×64 PNG with matching pink hair, a sailor collar, and striped socks, previewed in 3D
                and downloaded clean.
              </p>
            </div>
          </div>
          <p>
            A photo to Minecraft skin conversion is an interpretation of your image, not a guaranteed look-alike — that
            is exactly why the 3D preview and pixel editor sit right next to the generate button.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="output-spec">
        <div className="wrap">
          <p className="kicker">The file you get</p>
          <h2>What you get: 64×64, Classic or Slim</h2>
          <p className="lead-inline">
            Every SkinGen generation is a standard 64×64 PNG skin file — the size Minecraft expects — with Classic
            (4px) or Slim (3px) arms depending on the model you picked before generating. Downloads are clean and
            watermark-free, an optional .mcpack skin pack is available for Bedrock, and the file works in Java Edition
            and on Bedrock platforms that support skin import.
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
      <section className="band band-alt" id="back-to-tool">
        <div className="wrap">
          <p className="kicker">Your turn</p>
          <h2>Back to the tool above to start</h2>
          <p className="lead-inline">
            Everything on this page happens in the SkinGen tool at the top — upload, generate, preview, edit, download.
          </p>
          <div className="btn-row">
            <a className="btn btn-primary" href="#main">
              Back to the SkinGen tool
            </a>
          </div>
        </div>
      </section>
      <section className="band" id="how-it-works">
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
      <section className="band band-alt" id="starting-looks">
        <div className="wrap">
          <p className="kicker">Example skins</p>
          <h2>Starting looks</h2>
          <p className="lead-inline">
            Click a look to load it straight into the tool above, then preview, edit, and download it. Loading a look
            never uses a generation and never needs an account.
          </p>
          <div className="remix-grid">
            {STARTING_LOOKS.map((look) => (
              <LookCard key={look.id} look={look} cta="Load this look" onRemix={onRemix} />
            ))}
          </div>
        </div>
      </section>
      <section className="band" id="remix">
        <div className="wrap">
          <p className="kicker">More examples</p>
          <h2>Remix a look</h2>
          <p className="lead-inline">
            Four more workshop looks that load the same way — one click puts the skin into the editor above. These
            looks are not a look-alike gallery.
          </p>
          <div className="remix-grid">
            {REMIX_LOOKS.map((look) => (
              <LookCard key={look.id} look={look} cta="Remix this look" onRemix={onRemix} />
            ))}
          </div>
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
                No. Guests can upload, generate, preview, edit, and download a skin without signing in. Optional
                Google sign-in is only needed to buy Emeralds or hold an Emerald balance.
              </p>
            </details>
            <details>
              <summary>How many free generations do I get?</summary>
              <p>
                Guests get 3 successful generations per calendar month. After that, each successful generation uses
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
    </div>
  );
}

function LookCard({ look, cta, onRemix }: { look: PresetLook; cta: string; onRemix: (look: PresetLook) => void }) {
  return (
    <article className={`remix-card ${look.tint}`}>
      <div className="remix-art">
        <div className="remix-preview-figure">
          <SkinCardPreview3D skinUrl={look.skin} ariaLabel={look.alt} />
        </div>
      </div>
      <div className="remix-body">
        <h3>{look.name}</h3>
        <button type="button" className="btn" onClick={() => onRemix(look)}>
          {cta}
        </button>
      </div>
    </article>
  );
}
