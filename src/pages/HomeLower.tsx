import { Link } from "react-router-dom";
import { GallerySkin } from "../components/GallerySkin";

const photo = "/assets/illustrations/teen.png";
const skin = "/assets/skins/teen.png";

export function HomeLower() {
  return (
    <div className="home-lower">
      <section className="band" id="how-it-works">
        <div className="wrap" id="how-to-use">
          <p className="kicker">How it works</p>
          <h2>From photo to Minecraft skin in three steps</h2>
          <ol className="skin-steps">
            <li>
              <div><img src={photo} alt="Student in a red and navy plaid shirt" loading="lazy" /></div>
              <h3>1. Choose a reference</h3>
              <p>Upload a photo or drawing you have permission to use. No image handy? Select From text and describe the character instead.</p>
            </li>
            <li>
              <div><GallerySkin url={skin} label="Drag to rotate the student skin and check the plaid sleeves" /></div>
              <h3>2. Check the 3D preview</h3>
              <p>Generate your skin, then drag to inspect the sides and back. Use the pixel editor to touch up details like the cuffs or hairline.</p>
            </li>
            <li>
              <div><img src={skin} alt="Unfolded 64 by 64 Minecraft skin texture with plaid sleeves and dark pants" loading="lazy" /></div>
              <h3>3. Download the PNG</h3>
              <p>The flat 64×64 image wraps around your character in Minecraft. Save it at its original size so the face, arms and legs line up.</p>
            </li>
          </ol>
        </div>
      </section>
      <section className="band" id="photo-fixes">
        <div className="wrap photo-advice">
          <div>
            <p className="kicker">Photo tips</p>
            <h2>Give your skin a recognizable look</h2>
            <p>Use soft daylight and a front view. Keep the hair, shoulders and outfit in frame. In this example, the red plaid shirt makes the character easier to recognize than a close-up of the face alone.</p>
            <Link to="/image-to-minecraft-skin">Read the image to Minecraft skin guide →</Link>
          </div>
          <div className="photo-pair">
            <figure><img loading="lazy" src={photo} alt="A dark crop showing only the face" /><figcaption>Too dark and tight</figcaption></figure>
            <figure><img loading="lazy" src={photo} alt="Evenly lit portrait showing hair and clothing" /><figcaption>Clear face and outfit</figcaption></figure>
          </div>
        </div>
      </section>
      <section className="band" id="related-pages">
        <div className="wrap">
          <p className="kicker">In game</p>
          <h2>How to apply a Minecraft skin</h2>
          <p>In Java Edition, open Skins in the Minecraft Launcher and choose New Skin. On supported Bedrock devices, open the Dressing Room and import the PNG under Classic Skins.</p>
          <Link to="/how-to-apply">See the Java and Bedrock import instructions →</Link>
        </div>
      </section>
      <section className="band band-alt" id="faq">
        <div className="wrap">
          <p className="kicker">Answers</p>
          <h2>Frequently asked questions</h2>

          <div className="faq">
            <details>
              <summary>What file do I get?</summary>
              <p>
                A standard 64×64 PNG skin file, plus an optional .mcpack skin pack. Downloads are clean and
                watermark-free — not an installer or executable.
              </p>
            </details>
            <details>
              <summary>Should I choose Classic or Slim?</summary>
              <p>Classic arms are four pixels wide. Slim arms are three. Choose the same model when importing your skin into Minecraft to avoid misplaced sleeve pixels.</p>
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
                The face has just eight pixels across. Hair shape and clothing colors usually carry over more clearly than tiny details like lettering or jewelry.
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
      <section className="band" id="back-to-tool">
        <div className="wrap">
          <a className="btn btn-primary" href="#main">Create your Minecraft skin ↑</a>
        </div>
      </section>
    </div>
  );
}
