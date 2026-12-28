import { useState, useRef, useEffect } from "react";

function SkinDemo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [mobile] = useState(() => window.matchMedia("(max-width: 640px)").matches);
  const path = "/assets/demo/" + (mobile ? "Mobile" : "Desktop");
  useEffect(() => {
    const video = ref.current!;
    let visible = false;
    let paused = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.intersectionRatio >= 0.45;
      if (!visible) video.pause();
      else if (!paused) void video.play().catch(() => {});
    }, {threshold: [0, 0.45]});
    video.onpause = () => { if (visible) paused = true; };
    video.onplay = () => { paused = false; };
    observer.observe(video);
    const frame = requestAnimationFrame(() => {
      if (location.hash === "#demo") video.scrollIntoView({block:"center",behavior:"instant"});
    });
    return () => { cancelAnimationFrame(frame); observer.disconnect(); video.onpause = video.onplay = null; };
  }, []);
  return (
    <section className="band" id="demo" style={{scrollMarginTop: 76}}>
      <div className="wrap" style={{maxWidth: 960}}>
        <h2>See SkinGen in action</h2>
        <div style={{position:"relative", maxWidth: mobile ? "min(100%, 42svh)" : "100%", margin:"20px auto"}}>
          <video ref={ref} controls playsInline loop muted={muted} preload="none"
            aria-label="Photo to Minecraft skin, free builder and 3D editing demo"
            onVolumeChange={e => setMuted(e.currentTarget.muted)}
            poster={path + ".webp"} src={path + ".mp4"}
            style={{display:"block",width:"100%",aspectRatio:mobile?"9/16":"16/9",borderRadius:16,border:"2px solid #201d17"}}>
            <track kind="captions" src="/assets/demo/en.vtt" srcLang="en" label="English" />
          </video>
          <button type="button" className="btn" style={{position:"absolute",right:10,bottom:64,fontSize:14,background:"#fffaf0",color:"#201d17"}}
            onClick={() => {
              const v = ref.current!;
              v.muted = !v.muted;
              if (!v.muted) void v.play().catch(() => {});
            }}>{muted ? "Sound on" : "Mute"}</button>
        </div>
      </div>
    </section>
  );
}
import { Link } from "react-router-dom";
import { GallerySkin } from "../components/GallerySkin";

const photo = "/assets/illustrations/teen.png";
const photoBad = "/assets/illustrations/teen-dark-crop.jpg";
const photoGood = "/assets/illustrations/teen-good-crop.jpg";
const skin = "/assets/skins/teen.png";

type InspirationItem = {
  id: string;
  title: string;
  tag: string;
  tint: "peach" | "sage" | "sky" | "lilac" | "gold";
  skin: string;
  prompt: string;
};

const INSPIRATION_SKINS: readonly InspirationItem[] = [
  {
    id: "crowned-knight",
    title: "Crowned knight",
    tag: "Fantasy",
    tint: "sky",
    skin: "/assets/skins/remix/remix-crowned-knight-64.png",
    prompt: "A knight wearing steel plate armor, dark gauntlets, and a golden crown with a red gem",
  },
  {
    id: "crimson-gold-mech",
    title: "Crimson gold mech",
    tag: "Sci-Fi",
    tint: "peach",
    skin: "/assets/skins/remix/remix-crimson-gold-mech-64.png",
    prompt: "A futuristic red and gold mech suit with glowing cyan eyes and a chest core",
  },
  {
    id: "sailor-uniform",
    title: "Sailor uniform",
    tag: "Anime",
    tint: "lilac",
    skin: "/assets/skins/remix/remix-sailor-uniform-64.png",
    prompt: "A brown-haired girl in a classic navy and white sailor uniform with a red cap and striped socks",
  },
  {
    id: "orange-hoodie",
    title: "Orange hoodie",
    tag: "Casual",
    tint: "gold",
    skin: "/assets/skins/remix/remix-orange-hoodie-64.png",
    prompt: "A casual character wearing an orange hoodie with white drawstrings, dark jeans, and sneakers",
  },
  {
    id: "scarf-sweater",
    title: "Scarf sweater",
    tag: "Cozy",
    tint: "sage",
    skin: "/assets/skins/remix/remix-scarf-sweater-64.png",
    prompt: "A cozy traveler wearing a cream knit sweater, red scarf, dark pants, and brown lace-up boots",
  },
  {
    id: "trail-backpacker",
    title: "Trail backpacker",
    tag: "Adventure",
    tint: "sage",
    skin: "/assets/skins/remix/remix-trail-backpacker-64.png",
    prompt: "An explorer in a brown leather jacket, olive backpack straps, jeans, and hiking boots",
  },
  {
    id: "heart-tee-scholar",
    title: "Heart tee scholar",
    tag: "Everyday",
    tint: "sky",
    skin: "/assets/skins/remix/remix-heart-tee-scholar-64.png",
    prompt: "A student wearing glasses, a white t-shirt with a red heart motif, and dark shorts",
  },
  {
    id: "crimson-tie-coat",
    title: "Crimson tie coat",
    tag: "Formal",
    tint: "lilac",
    skin: "/assets/skins/remix/remix-crimson-tie-coat-64.png",
    prompt: "A sharp dark suit coat with a deep crimson tie, cuff trim, and tall black boots",
  },
];

export type RemixInspirationItem = {
  id: string;
  title: string;
  skin: string;
  slim?: boolean;
};

export function HomeLower({
  isGenerating = false,
  onRemixSkin,
}: {
  isGenerating?: boolean;
  onRemixSkin?: (item: RemixInspirationItem) => void;
}) {
  const [importTab, setImportTab] = useState<"java" | "bedrock" | "mobile">("java");

  const importGuides: Record<
    "java" | "bedrock" | "mobile",
    { label: string; badge: string; steps: readonly string[] }
  > = {
    java: {
      label: "Java Edition",
      badge: "PC · Mac · Linux",
      steps: [
        "Download your 64×64 PNG file at full original resolution.",
        "Open Minecraft Launcher → Java Edition → Skins → New Skin.",
        "Pick Classic (4px) or Slim (3px) to match, browse for the PNG, and click Save & Use.",
      ],
    },
    bedrock: {
      label: "Bedrock (PC)",
      badge: "Windows 10 / 11",
      steps: [
        "Download the PNG (or optional .mcpack skin pack) from the preview bar.",
        "Launch Minecraft → Dressing Room → Edit Character → Owned Skins.",
        "Choose Classic Skins → Choose New Skin, select your PNG, and pick the matching arm model.",
      ],
    },
    mobile: {
      label: "Mobile",
      badge: "iOS · Android",
      steps: [
        "Save the 64×64 PNG directly to your Photos or Files app.",
        "Open Minecraft → Dressing Room → Owned Skins → Choose New Skin.",
        "Allow photo access if prompted, select the PNG file, and confirm Classic or Slim.",
      ],
    },
  };
  const currentImport = importGuides[importTab];

  const handleRemix = (item: InspirationItem) => {
    onRemixSkin?.({
      id: item.id,
      title: item.title,
      skin: item.skin,
      slim: item.id === "sailor-uniform",
    });
  };

  return (
    <div className="home-lower">
      <SkinDemo />
      <section className="band" id="inspiration">
        <div className="wrap">
          <div className="inspiration-head">
            <div>
              <p className="kicker">Inspiration gallery</p>
              <h2>What you can make next</h2>
              <p className="inspiration-lead">
                Drag any skin to inspect it in 3D. Click Remix on any look to open it directly in the 3D editor and make it yours for free.
              </p>
            </div>
            <span className="inspiration-note">
              Remix &amp; 3D editing are always free.
            </span>
          </div>
          <div className="inspiration-grid" role="list">
            {INSPIRATION_SKINS.map((item) => {
              return (
                <article key={item.id} className={`insp-card tint-${item.tint}`} role="listitem">
                  <div className="insp-art">
                    <span className="insp-tag">{item.tag}</span>
                    <GallerySkin
                      url={item.skin}
                      label={`${item.title} 3D skin example`}
                    />
                  </div>
                  <div className="insp-body">
                    <h3>{item.title}</h3>
                    <button
                      type="button"
                      className="btn insp-btn"
                      disabled={isGenerating}
                      onClick={() => handleRemix(item)}
                    >
                      Remix
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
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
            <p style={{marginTop: 12}}>
              <Link to="/minecraft-ai-skin-generator-from-image">Try the Minecraft AI skin generator from image →</Link>
            </p>
          </div>
          <div className="photo-pair">
            <figure>
              <img loading="lazy" src={photoBad} alt="Underexposed tight crop showing only the face with no shoulders or clothing" width={420} height={560} />
              <figcaption>✕ Too dark and tight</figcaption>
            </figure>
            <figure>
              <img loading="lazy" src={photoGood} alt="Evenly lit upper-body portrait showing hair, face, shoulders, and full red plaid shirt" width={420} height={560} />
              <figcaption>✓ Clear face and outfit</figcaption>
            </figure>
          </div>
        </div>
      </section>
      <section className="band" id="related-pages">
        <div className="wrap">
          <div className="import-head">
            <div>
              <p className="kicker">In game</p>
              <h2>How to apply a Minecraft skin</h2>
              <p className="inspiration-lead">Pick your platform for quick import steps. Your download keeps both the base and outer 3D layers intact.</p>
            </div>
            <Link className="btn" to="/how-to-apply">Full import guide →</Link>
          </div>
          <div className="import-grid">
            <div className="import-card">
              <div className="import-tabs" role="tablist" aria-label="Minecraft platform">
                {(["java", "bedrock", "mobile"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={importTab === key}
                    className={`import-tab${importTab === key ? " is-on" : ""}`}
                    onClick={() => setImportTab(key)}
                  >
                    {importGuides[key].label}
                  </button>
                ))}
              </div>
              <p className="import-badge">{currentImport.badge}</p>
              <ol className="import-steps">
                {currentImport.steps.map((text, idx) => (
                  <li key={idx}>
                    <span className="import-step-num" aria-hidden="true">{idx + 1}</span>
                    <span>{text}</span>
                  </li>
                ))}
              </ol>
              <p className="import-note">Note: Xbox, PlayStation, and Switch do not support custom PNG skin imports.</p>
            </div>
            <div className="layer-mini-card" aria-label="Base and overlay skin layers">
              <p className="layer-mini-title">Why our PNG looks 3D in game</p>
              <div className="layer-mini-row">
                <figure>
                  <img loading="lazy" src="/assets/skins/layers/layer-base.png" alt="Base skin layer" />
                  <figcaption>Base</figcaption>
                </figure>
                <span className="layer-mini-op" aria-hidden="true">+</span>
                <figure>
                  <img loading="lazy" src="/assets/skins/layers/layer-overlay.png" alt="Outer 3D overlay layer" />
                  <figcaption>Overlay</figcaption>
                </figure>
                <span className="layer-mini-op" aria-hidden="true">=</span>
                <figure>
                  <img loading="lazy" src="/assets/skins/layers/layer-together.png" alt="Combined wearable Minecraft skin" />
                  <figcaption>In game</figcaption>
                </figure>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="band" id="why-skingen">
        <div className="wrap">
          <div className="import-head">
            <div>
              <p className="kicker">Simple pricing</p>
              <h2>Pay per skin — never a monthly subscription</h2>
              <p className="inspiration-lead">Prepaid Emeralds stay in your account forever. Only pay when you actually want more skins.</p>
            </div>
            <Link className="btn btn-primary" to="/pricing">View pricing</Link>
          </div>
          <div className="compare-grid">
            <article className="compare-card is-highlight">
              <div className="compare-head">
                <span className="compare-pill">SkinGen</span>
                <span className="compare-price">$0.15–$0.25 <small>/ skin</small></span>
              </div>
              <ul className="compare-list">
                <li><strong>One-time packs</strong> — $5 for 20 or $15 for 100</li>
                <li><strong>No subscription</strong>, no auto-renewal, ever</li>
                <li><strong>Credits never expire</strong></li>
                <li><strong>Failed generations refunded</strong> automatically</li>
                <li><strong>Free</strong> 3D preview &amp; pixel editor</li>
              </ul>
            </article>
            <article className="compare-card">
              <div className="compare-head">
                <span className="compare-pill is-muted">Typical subscription sites</span>
                <span className="compare-price is-muted">$0.53–$1.08 <small>/ skin</small></span>
              </div>
              <ul className="compare-list is-muted">
                <li>Monthly or annual billing ($12.99/mo – $39.99/yr)</li>
                <li>Auto-renews until manually canceled</li>
                <li>Unused monthly credits expire each cycle</li>
                <li>Fewer retries or support tickets for failed jobs</li>
                <li>Editing or re-exporting often gated behind plans</li>
              </ul>
            </article>
          </div>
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
              Browse the Minecraft skin FAQ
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
