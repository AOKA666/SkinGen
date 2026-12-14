import { Link } from "react-router-dom";
import { SkinCardPreview3D } from "../components/SkinCardPreview3D";
import { REMIX_LOOKS, STARTING_LOOKS, type PresetLook } from "../lib/presets";

export function HomeLower({ onRemix }: { onRemix: (look: PresetLook) => void }) {
  return (
    <div className="home-lower">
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
