import { Link } from "react-router-dom";
import { SkinPreview3D } from "../components/SkinPreview3D";
import { PRESETS, type PresetLook } from "../lib/presets";

export function HomeLower({ onRemix }: { onRemix: (look: PresetLook) => void }) {
  const featured = PRESETS[0];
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
            For exact upload steps, read the <Link to="/how-to-apply">how to apply</Link> guide, or plan the mapping
            yourself with the <Link to="/image-to-minecraft-skin">image to minecraft skin</Link> guide.
          </p>
        </div>
      </section>
      <section className="band band-alt" id="remix">
        <div className="wrap">
          <p className="kicker">Featured example</p>
          <h2>Remix a look</h2>
          <p className="lead-inline">
            Load one original workshop look into the tool above, then preview and edit it in the same editor. These
            looks are not a look-alike gallery.
          </p>
          <div className="remix-grid">
            {featured && (
              <article className={`remix-card ${featured.tint}`}>
                <div className="remix-art">
                  <SkinPreview3D
                    skinUrl={featured.skin}
                    model="classic"
                    variant="remix"
                    autoRotate={false}
                    walking
                    ariaLabel={`${featured.alt} Drag to rotate, scroll or pinch to zoom.`}
                  />
                </div>
                <div className="remix-body">
                  <h3>{featured.name}</h3>
                  <button type="button" className="btn" onClick={() => onRemix(featured)}>
                    Remix this look
                  </button>
                </div>
              </article>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
