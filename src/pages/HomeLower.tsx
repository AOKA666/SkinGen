import { Link } from "react-router-dom";
import { SkinPreview3D } from "../components/SkinPreview3D";
import { PRESETS, type PresetLook } from "../lib/presets";

const featuredLook = PRESETS[0];

export function HomeLower({ onRemix }: { onRemix: (look: PresetLook) => void }) {
  return (
    <div className="home-lower">
      <section className="band band-alt" id="how-it-works">
        <div className="wrap">
          <p className="kicker">How it works</p>
          <h2>From one image to a wearable 64×64 skin</h2>
          <p className="keyword-lead">
            SkinGen is a Minecraft AI skin generator from image. Upload a photo or drawing you have the right to use,
            generate a starting 64×64 skin, preview and edit it in the same tool, then download a clean PNG — no account
            required.
          </p>
          <ol className="steps">
            <li className="step-card">
              <strong>Upload an image.</strong> Pick a photo or drawing you have the right to use, and choose Classic
              (4px arms) or Slim (3px arms) to match your Minecraft profile.
            </li>
            <li className="step-card">
              <strong>Generate a starting skin.</strong> One generation produces a standard 64×64 skin — a starting
              point to correct, not a look-alike guarantee.
            </li>
            <li className="step-card">
              <strong>Preview and edit in 3D.</strong> Rotate the result to check front, back, and arms, then fix pixels
              and layers in the same tool.
            </li>
            <li className="step-card">
              <strong>Download and import.</strong> Save a clean 64×64 PNG, then import it in Java Edition or on Bedrock
              platforms that support custom skins. Consoles cannot import custom skins.
            </li>
          </ol>
          <p>
            Want to plan the mapping yourself? Read the{" "}
            <Link to="/image-to-minecraft-skin">image to Minecraft skin</Link> guide, or see{" "}
            <Link to="/how-to-apply">how to apply</Link> the finished file.
          </p>
        </div>
      </section>
      <section className="band" id="remix">
        <div className="wrap">
          <p className="kicker">Starting looks</p>
          <h2>Remix a featured look</h2>
          <p className="lead-inline">
            Load an original workshop look straight into the editor above, then preview, edit, and export it as your own
            64×64 skin. It is a starting point, not a look-alike gallery.
          </p>
          {featuredLook && (
            <div className="remix-grid" style={{ gridTemplateColumns: "minmax(0, 420px)" }}>
              <article className={`remix-card ${featuredLook.tint}`}>
                <div className="remix-art">
                  <SkinPreview3D
                    skinUrl={featuredLook.skin}
                    model="classic"
                    variant="remix"
                    autoRotate={false}
                    walking
                    ariaLabel={`${featuredLook.alt} Drag to rotate, scroll or pinch to zoom.`}
                  />
                </div>
                <div className="remix-body">
                  <h3>{featuredLook.name}</h3>
                  <button type="button" className="btn" onClick={() => onRemix(featuredLook)}>
                    Remix this look
                  </button>
                </div>
              </article>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
