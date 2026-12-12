import { Link } from "react-router-dom";
import { SkinPreview3D } from "../components/SkinPreview3D";
import { PRESETS, type PresetLook } from "../lib/presets";

export function HomeLower({ onRemix }: { onRemix: (look: PresetLook) => void }) {
  return (
    <div className="home-lower">
      <section className="band" id="upload-generate">
        <div className="wrap">
          <p className="kicker">Step 1</p>
          <h2>Upload an image to generate a 64×64 skin</h2>
          <p className="keyword-lead">
            SkinGen is a minecraft skin generator and minecraft ai skin generator from image. Upload a photo or drawing,
            choose the arm model, then generate a starting 64×64 wearable skin before previewing, editing, and exporting
            it in the same tool. No account is required.
          </p>
          <p className="fold-note">
            One generation is a starting skin, not a look-alike guarantee. Use a photo or drawing you have the right to
            use — not a celebrity photo or a copyrighted character used as a demo. Upload PNG, JPEG, or WebP up to 8 MB.
          </p>
          <p>
            Prefer to understand the layout before uploading? Read our{" "}
            <Link to="/image-to-minecraft-skin">image to minecraft skin</Link> guide.
          </p>
          <a className="btn btn-primary" href="#main">
            Upload an image
          </a>
        </div>
      </section>
      <section className="band band-alt" id="choose-model">
        <div className="wrap">
          <p className="kicker">Step 2</p>
          <h2>Choose the right model: Classic or Slim arms</h2>
          <p className="lead-inline">
            Choose Classic for four-pixel-wide arms or Slim for three-pixel-wide arms before generating. The model choice
            affects the wearable skin layout, so it should match the Minecraft profile where you plan to use it.
          </p>
          <div className="verify">
            <li>
              <strong>Classic</strong> uses 4px arms. Pick it when your Minecraft account uses the standard character
              model.
            </li>
            <li>
              <strong>Slim</strong> uses 3px arms. Pick it when your Minecraft account uses the slim character model.
            </li>
          </div>
        </div>
      </section>
      <section className="band" id="preview-edit">
        <div className="wrap">
          <p className="kicker">Step 3</p>
          <h2>Preview in 3D and edit your skin on the page</h2>
          <p className="lead-inline">
            Stay on this page after generation. Rotate the 3D preview to inspect the front, back, and arms, then use the
            pixel editor to fix colors and details before exporting. Your edited pixels update the live preview as you
            work.
          </p>
          <a className="btn" href="#studio-edit">
            Preview and edit your skin
          </a>
        </div>
      </section>
      <section className="band band-alt" id="real-example">
        <div className="wrap">
          <p className="kicker">Step 4</p>
          <h2>A practical example: from one photo to a usable skin</h2>
          <p className="lead-inline">
            Start with a clear portrait or drawing, select the correct Classic or Slim model, and generate a 64×64
            starting skin. Rotate the result, correct the face and clothing with the pixel editor, and continue until it
            works as your Minecraft character rather than as a perfect photorealistic copy. A flat photo cannot reveal
            every side, so manual correction is part of the process.
          </p>
        </div>
      </section>
      <section className="band" id="download-import">
        <div className="wrap">
          <p className="kicker">Step 5</p>
          <h2>Download the PNG and import it into Minecraft</h2>
          <p className="lead-inline">
            Download a clean, watermark-free 64×64 PNG from the workbench, then import it in Minecraft: Java Edition or on
            a Bedrock platform that officially supports custom skin imports. Console editions such as Xbox, PlayStation,
            and Switch do not support importing custom skins. For the exact upload steps, read our{" "}
            <Link to="/how-to-apply">how to apply</Link> guide.
          </p>
          <div className="btn-row">
            <Link className="btn btn-primary" to="/how-to-apply">
              How to import your skin
            </Link>
            <a className="btn" href="#main">
              Download PNG
            </a>
          </div>
        </div>
      </section>
      <section className="band band-alt" id="tool-limits">
        <div className="wrap">
          <p className="kicker">Step 6</p>
          <h2>What this tool cannot do</h2>
          <p className="lead-inline">
            skingen cannot reproduce every visible detail from a flat photo, recover hidden sides, or create native mobile
            apps. It produces standard 64×64 skin files rather than HD 128×128 or 256×256 skins, does not install skins on
            consoles, and cannot provide live in-account export history as a product feature.
          </p>
        </div>
      </section>
      <section className="band" id="faq">
        <div className="wrap">
          <p className="kicker">Step 7</p>
          <h2>Frequently asked questions</h2>
          <div className="faq">
            <details open>
              <summary>What file do I get?</summary>
              <p>
                You get a standard 64×64 PNG skin file. You can also download an optional .mcpack skin pack. These are
                skin files, not an installer, executable, or ad-unlock page.
              </p>
            </details>
            <details>
              <summary>Do I need an account?</summary>
              <p>
                No. Guests can upload, generate, preview, edit, and download a clean PNG without signing in. Login, if
                offered later, would only be optional and is not required for the core path.
              </p>
            </details>
            <details>
              <summary>Can I use this on consoles?</summary>
              <p>
                No. This tool does not let you import a custom skin on Xbox, PlayStation, or Switch. The official Character
                Creator FAQ states: “We do not have plans for importing custom skins on consoles.” Source:{" "}
                <a href="https://www.minecraft.net/en-us/article/character-creator-faq">
                  https://www.minecraft.net/en-us/article/character-creator-faq
                </a>
                . You can apply a custom skin in Java Edition and on some Bedrock platforms that officially support import.
              </p>
            </details>
            <details>
              <summary>What is a minecraft ai skin generator from image?</summary>
              <p>
                A minecraft ai skin generator from image takes a photo or drawing you upload and creates a starting 64×64
                wearable skin. On this site you can preview and edit that result in the same tool before you download it.
                One generation is not guaranteed to look just like your source image.
              </p>
            </details>
          </div>
          <p>
            <Link to="/faq">Read all questions</Link>
          </p>
        </div>
      </section>
      <section className="band" id="remix">
        <div className="wrap">
          <p className="kicker">Starting looks</p>
          <h2>Remix a look</h2>
          <p className="lead-inline">
            Use one of these original workshop looks as a starting skin, then preview and edit it in the same tool. They
            are not a look-alike gallery.
          </p>
          <div className="remix-grid">
            {PRESETS.map((look) => (
              <article className={`remix-card ${look.tint}`} key={look.id}>
                <div className="remix-art">
                  <SkinPreview3D
                    skinUrl={look.skin}
                    model="classic"
                    variant="remix"
                    autoRotate={false}
                    walking
                    ariaLabel={`${look.alt} Drag to rotate, scroll or pinch to zoom.`}
                  />
                </div>
                <div className="remix-body">
                  <h3>{look.name}</h3>
                  <button type="button" className="btn" onClick={() => onRemix(look)}>
                    Remix this look
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="band" id="verify">
        <div className="wrap">
          <p className="kicker">Product truth</p>
          <h2 className="h2">What you can verify in this tool</h2>
          <ul className="verify">
            <li>You get a standard 64×64 wearable skin PNG, not just a blocky illustration.</li>
            <li>You can 3D-preview and pixel-edit in the same tool, including Slim or Classic.</li>
            <li>Guests can download a clean, watermark-free PNG without signing in.</li>
            <li>This site tells you plainly that consoles cannot import custom skins.</li>
          </ul>
        </div>
      </section>
      <section className="band band-alt" id="how-it-works">
        <div className="wrap">
          <h2>How this minecraft ai skin generator from image works</h2>
          <p className="lead-inline">
            You can also start from a short description on the first screen, or remix an original workshop look above. The
            steps below stay focused on the image path described in the frozen homepage copy.
          </p>
          <ol className="steps">
            <li className="step-card">
              <strong>Upload your image.</strong> Choose a photo or drawing you have the right to use.
            </li>
            <li className="step-card">
              <strong>Generate a starting skin.</strong> The tool creates a standard 64×64 skin from that image. One
              generation is a starting point, not a guarantee that the result will look just like the photo.
            </li>
            <li className="step-card">
              <strong>Preview and edit in 3D.</strong> Check the front, back, and arms. Switch Slim or Classic. Fix pixels
              in the same tool.
            </li>
            <li className="step-card">
              <strong>Download a 64×64 PNG.</strong> Guests can download a clean file with no account. An optional .mcpack
              is available for the same result.
            </li>
          </ol>
          <p>
            Preview, pixel editing, and importing a skin you already have do not use a generation. If you would rather plan
            the mapping yourself, read{" "}
            <Link to="/image-to-minecraft-skin">how to convert an image to a Minecraft skin</Link> — it covers the 64×64
            template, the Classic and Slim arm layouts, and what a single flat photo cannot tell you.
          </p>
        </div>
      </section>
      <section className="band" id="layers">
        <div className="wrap">
          <h2>Base and overlay layers</h2>
          <p className="lead-inline">
            A standard 64×64 skin file can hold a base layer and an overlay layer. The overlay sits on top for details,
            and stays see-through where it is empty. After you generate or import a skin, you can edit both layers in this
            tool.
          </p>
          <div className="layer-diagram">
            <figure className="layer-card tint-sage">
              <div className="layer-figure-well">
                <img
                  src="/assets/skins/layers/layer-base.png"
                  width={88}
                  height={176}
                  alt="Base layer only: face, hair, plain shirt, and trousers with no outer armor or crown."
                />
              </div>
              <figcaption>
                <strong>Base</strong>
                <span>Face, skin &amp; inner clothes</span>
              </figcaption>
            </figure>
            <div className="layer-op" aria-hidden="true">+</div>
            <figure className="layer-card tint-sky">
              <div className="layer-figure-well">
                <img
                  src="/assets/skins/layers/layer-overlay.png"
                  width={88}
                  height={176}
                  alt="Overlay layer only: golden crown, silver chest armor, gauntlets, and buckled boots over a transparent checkerboard where empty."
                />
              </div>
              <figcaption>
                <strong>Overlay</strong>
                <span>Crown, armor &amp; details (clear where empty)</span>
              </figcaption>
            </figure>
            <div className="layer-op" aria-hidden="true">=</div>
            <figure className="layer-card tint-peach">
              <div className="layer-figure-well">
                <img
                  src="/assets/skins/layers/layer-together.png"
                  width={88}
                  height={176}
                  alt="Combined skin: base and overlay layers stacked together into the complete crowned knight character."
                />
              </div>
              <figcaption>
                <strong>Together</strong>
                <span>Finished wearable 64×64 skin</span>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>
      <section className="band" id="features">
        <div className="wrap feature-grid">
          <article className="support-card tint-sage">
            <h2>Upload your image</h2>
            <p>
              Upload a photo or drawing to start. SkinGen is a Minecraft AI skin generator from image, not a gallery and
              not a launcher. Do not upload images you do not have the right to use.
            </p>
          </article>
          <article className="support-card tint-sky">
            <h2>Preview and edit in 3D</h2>
            <p>
              Stay in the same tool after you generate. Rotate the 3D preview, edit pixels, and switch Slim or Classic
              before you download. You can also import an existing 64×64 skin PNG and keep editing.
            </p>
          </article>
          <article className="support-card tint-peach">
            <h2>Download a 64×64 PNG</h2>
            <p>
              Download a clean, watermark-free 64×64 PNG without signing in. You can also download an optional .mcpack
              skin pack. These are skin files only — not an installer, executable, or ad-unlock page.
            </p>
          </article>
          <article className="support-card tint-lilac">
            <h2>How to put it on</h2>
            <p>
              You can apply a custom skin in Minecraft: Java Edition and on some Bedrock platforms that officially support
              import. Follow <Link to="/how-to-apply">/how-to-apply</Link> and official help. Xbox, PlayStation, and Switch
              cannot import custom skins. This site does not list skins on the official Marketplace.
            </p>
          </article>
          <article className="support-card tint-gold">
            <h2>What this tool does not do</h2>
            <p>
              It does not promise that one generation will look just like your photo. It does not provide in-account
              export history as a live feature. It does not offer paid plans at this time. It is a web tool for desktop
              and mobile browsers; it is not a native iOS or Android app, and it does not promise HD 128×128 or 256 skins.
            </p>
          </article>
        </div>
      </section>
      <section className="band band-alt" id="free-path">
        <div className="wrap">
          <p>
            You can use the core path as a guest. Guests currently get 3 successful generations per calendar month.
            Preview, editing, import, and re-download of a skin you already made do not use a generation. Paid plans are
            not currently offered.
          </p>
        </div>
      </section>
      <section className="band band-alt">
        <div className="wrap">
          <div className="cta-close">
            <p>
              Upload an image and generate a wearable 64×64 skin. Preview and edit it here, then download a clean PNG — no
              account required.
            </p>
            <div className="btn-row">
              <a className="btn btn-primary" href="#main">
                Generate skin
              </a>
              <Link className="btn" to="/how-to-apply">
                How to apply
              </Link>
              <Link className="btn" to="/image-to-minecraft-skin">
                Image to Minecraft skin guide
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
