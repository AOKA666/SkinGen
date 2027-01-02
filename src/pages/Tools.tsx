import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import tools from "../../shared/tools.json";
import examples from "../../shared/roblox-examples.json";
import gallerySkins from "../../shared/skins.json";
import { InnerChrome } from "../components/Layout";
import { GallerySkin } from "../components/GallerySkin";
import { ImageExamplesStrip } from "../components/ImageExamples";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";

const skins = gallerySkins;

export function selectedSkin() {
  const id = new URLSearchParams(location.search).get("sample");
  return skins.find(s => s.id === id);
}

function RobloxExamples() {
  const [selected, select] = useState(examples[0]);
  const base = "/assets/roblox/" + selected.id;
  return <section className="seo-block rb-examples" id="examples">
    <p className="kicker">Real conversions</p>
    <h2>From Roblox avatar to Minecraft skin</h2>
    <p>Choose an avatar, then drag the Minecraft skin to see it from every angle.</p>
    <div className="rb-options" role="group" aria-label="Choose an example">
      {examples.map(item => <button type="button" key={item.id} aria-label={item.name}
        aria-pressed={selected === item} onClick={() => select(item)}>
        <img src={"/assets/roblox/" + item.id + ".jpg"} alt="" loading="lazy" />
      </button>)}
    </div>
    <div className="rb-pair">
      <figure><img src={base + ".jpg"} alt={selected.alt} loading="lazy" /><figcaption>Roblox avatar</figcaption></figure>
      <figure><GallerySkin key={selected.id} url={base + ".png"} label={selected.name + " Minecraft skin"} />
        <figcaption>Minecraft · 3D</figcaption></figure>
    </div>
    <div className="rb-caption">
      <strong aria-live="polite">{selected.name}</strong>
      <a className="btn btn-mini" href={base + ".png"} download={selected.id + ".png"}>Download PNG</a>
    </div>
  </section>;
}

const ANIME_SHOWCASE_IDS = ["sailor-uniform", "sunset-heart", "royal-blue"] as const;

function AnimeExamples() {
  const [pose, setPose] = useState<{ back: boolean } | undefined>(undefined);
  const isBack = Boolean(pose?.back);
  const showcase = ANIME_SHOWCASE_IDS
    .map(id => gallerySkins.find(s => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  return (
    <section className="seo-block" id="anime-examples">
      <p className="kicker">Before &amp; after</p>
      <h2>From anime-style OC art to playable 3D skin</h2>
      <p className="seo-lead">Drag any 3D model to inspect hair layers, coat trim, and back details. Every PNG downloads clean at native 64×64 resolution.</p>
      <article className="ex-pair-card tint-lilac anime-featured-pair">
        <div className="ex-card-head">
          <span className="insp-tag">Anime / OC art</span>
          <div className="ex-pose-toggle" role="group" aria-label="Magenta hair coat view angle">
            <button type="button" className={`ex-pose-btn${!isBack ? " is-on" : ""}`} aria-pressed={!isBack} onClick={() => setPose({ back: false })}>Front</button>
            <button type="button" className={`ex-pose-btn${isBack ? " is-on" : ""}`} aria-pressed={isBack} onClick={() => setPose({ back: true })}>Back</button>
          </div>
        </div>
        <div className="ex-pair-media is-single">
          <figure className="ex-ref-fig">
            <img src="/assets/examples/purple-coat.webp" width={520} height={735} alt="Original anime character illustration with magenta hair and a navy military coat with gold trim" loading="lazy" />
            <figcaption>Concept art</figcaption>
          </figure>
          <span className="ex-pair-arrow" aria-hidden="true">→</span>
          <figure className="is-skin is-3d">
            <div className="ex-skin-stage">
              <GallerySkin url="/assets/examples/purple-coat-skin.png" label="Magenta hair coat 3D Minecraft skin" model="classic" pose={pose} />
            </div>
            <figcaption>3D · Drag to rotate</figcaption>
          </figure>
        </div>
        <div className="ex-pair-foot">
          <h3>Magenta hair coat</h3>
          <div className="tool-links">
            <a className="btn btn-mini" href="/assets/examples/purple-coat-skin.png" download="purple-coat.png">Download PNG</a>
          </div>
        </div>
      </article>

      <h3 style={{ marginTop: 28, marginBottom: 12 }}>More anime-style skins to remix in 3D</h3>
      <div className="inspiration-grid tool-gallery">
        {showcase.map(s => (
          <article key={s.id} className={"insp-card tint-" + s.tint}>
            <div className="insp-art">
              <span className="insp-tag">{s.tag}</span>
              <GallerySkin url={s.skin} label={`${s.title} 3D anime Minecraft skin`} />
            </div>
            <h3>{s.title}</h3>
            <div className="tool-links">
              <Link to={"/minecraft-skin-viewer?sample=" + s.id}>View</Link>
              <Link to={"/minecraft-skin-editor?sample=" + s.id}>Edit</Link>
              <a className="btn btn-mini" href={s.skin} download={s.id + ".png"}>Download PNG</a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function Tips({tool}: {tool: typeof tools[number]}) {
  return <section className="wrap tool-tips">
    {tool.path === "/minecraft-skin-maker" && (
      <div className="seo-block">
        <p className="kicker">Starter inspiration</p>
        <h2>Examples you can customize for free</h2>
        <div className="seo-card-grid seo-card-grid-3">
          {["orange-hoodie", "crowned-knight", "scarf-sweater"]
            .map(id => gallerySkins.find(s => s.id === id))
            .filter((s): s is NonNullable<typeof s> => Boolean(s))
            .map(s => (
              <article key={s.id} className="seo-card">
                <img className="prerender-insp-img" src={`/assets/skins/remix/card-${s.id}.png`} width={112} height={208} alt={`${s.title} Minecraft skin front preview`} loading="lazy" />
                <span className="kicker">{s.tag}</span>
                <h3>{s.title}</h3>
                <div className="tool-links">
                  <Link to={`/minecraft-skin-editor?sample=${s.id}`}>Edit in 3D</Link>
                  <a href={s.skin} download={`${s.id}.png`}>Download PNG</a>
                </div>
              </article>
            ))}
        </div>
      </div>
    )}
    {tool.path === "/minecraft-skin-editor" && (
      <div className="seo-block">
        <p className="kicker">Layer guide</p>
        <h2>How base and outer 3D overlay layers combine</h2>
        <div className="layer-mini-card" aria-label="Base and overlay skin layers">
          <p className="layer-mini-title">Dual-layer 64×64 skin structure</p>
          <div className="layer-mini-row">
            <figure><img src="/assets/skins/layers/layer-base.png" width={128} height={256} alt="Inner base Minecraft skin layer" loading="lazy" /><figcaption>Base</figcaption></figure>
            <span className="layer-mini-op" aria-hidden="true">+</span>
            <figure><img src="/assets/skins/layers/layer-overlay.png" width={128} height={256} alt="Raised outer 3D overlay Minecraft skin layer" loading="lazy" /><figcaption>Overlay</figcaption></figure>
            <span className="layer-mini-op" aria-hidden="true">=</span>
            <figure><img src="/assets/skins/layers/layer-together.png" width={128} height={256} alt="Combined dual-layer Minecraft skin in game" loading="lazy" /><figcaption>In game</figcaption></figure>
          </div>
        </div>
      </div>
    )}
    {tool.path === "/roblox-to-minecraft-skin" && <RobloxExamples />}
    {tool.path === "/anime-to-minecraft-skin" && <AnimeExamples />}
    {tool.path === "/minecraft-ai-skin-generator-from-image" && (
      <>
        <div className="seo-block">
          <p className="kicker">Before &amp; after</p>
          <h2>Real photo, anime &amp; illustration conversions</h2>
          <p className="seo-lead">Three unedited SkinGen conversions across portrait photography, anime/OC art, and armored mech illustration. Drag any 3D model or tap Front / Back to inspect every angle.</p>
          <ImageExamplesStrip showBackToggle />
        </div>
        <div className="seo-block">
          <p className="kicker">Step-by-step breakdown</p>
          <h2>Example: a plaid shirt photo turned into a 64×64 skin</h2>
        <ol className="skin-steps">
          <li><div><img src="/assets/illustrations/teen.png" width={413} height={740} alt="Reference portrait of a student in a red and navy plaid shirt" loading="lazy" /></div><h3>1. Reference photo</h3><p>Front-facing portrait with clear hair, shoulders, and plaid pattern.</p></li>
          <li><div><GallerySkin url="/assets/skins/teen.png" label="Rotate the sample to check the plaid sleeves" /></div><h3>2. Drag to rotate</h3><p>Check the front, back, sides, and sleeves in 3D before saving.</p></li>
          <li><div><img src="/assets/skins/teen.png" width={64} height={64} alt="Unfolded 64 by 64 Minecraft skin texture with plaid sleeves" loading="lazy" /></div><h3>3. 64×64 PNG texture</h3><p><a href="/assets/skins/teen.png" download="plaid.png">Download sample PNG</a></p></li>
        </ol>
        <div className="tool-photo-extras">
          <div>
            <h3>Good vs weak reference photos</h3>
            <div className="photo-pair">
              <figure><img src="/assets/illustrations/teen-dark-crop.jpg" width={420} height={560} alt="Underexposed tight crop showing only the face with no shoulders or clothing" loading="lazy" /><figcaption>✕ Too dark and tight</figcaption></figure>
              <figure><img src="/assets/illustrations/teen-good-crop.jpg" width={420} height={560} alt="Evenly lit upper-body portrait showing hair, face, shoulders, and full red plaid shirt" loading="lazy" /><figcaption>✓ Clear face and outfit</figcaption></figure>
            </div>
          </div>
          <div className="layer-mini-card" aria-label="Base and overlay skin layers">
            <p className="layer-mini-title">Dual-layer 64×64 PNG output</p>
            <div className="layer-mini-row">
              <figure><img src="/assets/skins/layers/layer-base.png" width={128} height={256} alt="Base skin layer" loading="lazy" /><figcaption>Base</figcaption></figure>
              <span className="layer-mini-op" aria-hidden="true">+</span>
              <figure><img src="/assets/skins/layers/layer-overlay.png" width={128} height={256} alt="Outer 3D overlay layer" loading="lazy" /><figcaption>Overlay</figcaption></figure>
              <span className="layer-mini-op" aria-hidden="true">=</span>
              <figure><img src="/assets/skins/layers/layer-together.png" width={128} height={256} alt="Combined wearable Minecraft skin" loading="lazy" /><figcaption>In game</figcaption></figure>
            </div>
          </div>
        </div>
        <p style={{ marginTop: 18 }}><Link to="/image-to-minecraft-skin">See photo tips and troubleshooting →</Link></p>
      </div>
      </>
    )}
    <div className="seo-block">
      <p className="kicker">Key features</p>
      <h2>Why use the {tool.h}</h2>
      <div className="seo-card-grid">
        {tool.highlights.map(item => (
          <article key={item.title} className="seo-card">
            <h3>{item.title}</h3>
            <p>{item.body}</p>
          </article>
        ))}
      </div>
    </div>

    <div className="seo-block">
      <p className="kicker">Step by step</p>
      <h2>{tool.question}</h2>
      <p className="seo-lead">{tool.tip}</p>
      <ol className="seo-steps">
        {tool.steps.map((step, i) => (
          <li key={step.name}>
            <span className="import-step-num" aria-hidden="true">{i + 1}</span>
            <div>
              <h3>{step.name}</h3>
              <p>{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>

    {tool.sections.map(sec => (
      <div key={sec.heading} className="seo-block seo-prose">
        <h2>{sec.heading}</h2>
        {sec.paragraphs.map((para, idx) => <p key={idx}>{para}</p>)}
      </div>
    ))}

    {tool.path === "/minecraft-skin-maker" ? (
      <div className="seo-block seo-prose">
        <p className="kicker">Answers</p>
        <h2>Common questions about the Free Minecraft Skin Maker</h2>
        <p>
          The free minecraft skin maker answers the questions visitors ask most — cost,
          accounts, Classic vs Slim arms, Java and Bedrock support, and how to make a
          minecraft skin you can import — directly on the <Link to="/faq">full FAQ page</Link>,
          so this page stays focused on building your custom minecraft skin. Pick a preset,
          watch the live 3D preview, switch between Classic (4px) and Slim (3px), and
          download a clean 64×64 PNG.
        </p>
      </div>
    ) : (
      <div className="seo-block">
        <p className="kicker">Answers</p>
        <h2>{tool.h} FAQ</h2>
        <div className="faq">
          {tool.faqs.map((item, idx) => (
            <details key={item.q} open={idx === 0}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    )}

    <div className="seo-block">
      <p className="kicker">Explore more</p>
      <h2>More Minecraft skin tools &amp; guides</h2>
      {tool.path === "/text-to-minecraft-skin" && (
        <p>Have a reference instead of a prompt? Start with a <Link to="/minecraft-ai-skin-generator-from-image">photo or drawing</Link> or a <Link to="/roblox-to-minecraft-skin">Roblox avatar screenshot</Link>.</p>
      )}
      {tool.path === "/minecraft-skin-maker" && (
        <p>Paint individual pixels in the <Link to="/minecraft-skin-editor">3D skin editor</Link> or describe a new outfit with <Link to="/text-to-minecraft-skin">text to skin</Link>.</p>
      )}
      {tool.path === "/minecraft-skin-editor" && (
        <p>Import an existing skin PNG here. For a regular photo, <Link to="/minecraft-ai-skin-generator-from-image">convert it to a skin</Link> before painting.</p>
      )}
      {tool.path === "/minecraft-skins" && (
        <p>Converting an anime-style OC instead? Try the <Link to="/anime-to-minecraft-skin">anime to Minecraft skin converter</Link> to turn illustrations into playable 64×64 skins.</p>
      )}
      {tool.path === "/minecraft-skins" && (
        <p>Have a picture instead? The <Link to="/minecraft-ai-skin-generator-from-image">ai minecraft skin generator from image</Link> turns it into a wearable 64×64 skin.</p>
      )}
      {tool.path === "/text-to-minecraft-skin" && (
        <p>Prefer starting from a photo? The <Link to="/minecraft-ai-skin-generator-from-image">ai minecraft skin generator from image</Link> converts pictures directly.</p>
      )}
      {tool.path === "/minecraft-skins" ? (
        <p>
          Downloaded a skin? See <Link to="/how-to-apply">how to apply a minecraft skin</Link> to
          import it in Java Edition or Bedrock without losing the overlay layers.
        </p>
      ) : null}
      {tool.path === "/minecraft-skin-editor" ? (
        <p>
          Prefer assembling a skin instead of painting? The <Link to="/minecraft-skin-maker">free minecraft skin maker</Link> builds
          a 64×64 skin from presets with a live 3D preview, no AI credits needed.
        </p>
      ) : null}
      {tool.path !== "/minecraft-skin-editor" && (
        <p>Want to paint every pixel yourself? Open the <Link to="/minecraft-skin-editor">minecraft skin editor</Link> and refine any skin in 3D for free.</p>
      )}
      <nav className="tool-links" aria-label="Related skin tools">
        <Link to="/">AI skin generator</Link>
        {tools.filter(t => t.path !== tool.path).map(t => <Link key={t.path} to={t.path}>{t.h}</Link>)}
        <Link to="/image-to-minecraft-skin">Image conversion guide</Link>
        <Link to="/how-to-apply">How to apply a skin</Link>
        <Link to="/faq">Full FAQ</Link>
        <Link to="/pricing">Pricing</Link>
      </nav>
    </div>
  </section>;
}

function Library() {
  const [tag,setTag] = useState("All");
  return <>
    <div className="tool-links">{["All",...new Set(skins.map(s=>s.tag))].map(t =>
      <button className="chip" key={t} aria-pressed={tag===t} onClick={()=>setTag(t)}>{t}</button>)}</div>
    <div className="inspiration-grid tool-gallery">{skins.filter(s=>tag==="All"||s.tag===tag).map(s =>
      <article key={s.id} className={"insp-card tint-"+s.tint}>
        <div className="insp-art"><span className="insp-tag">{s.tag}</span><GallerySkin url={s.skin} label={s.title}/></div>
        <h3>{s.title}</h3>
        <div className="tool-links">
          <Link to={"/minecraft-skin-viewer?sample="+s.id}>View</Link>
          <Link to={"/minecraft-skin-editor?sample="+s.id}>Edit</Link>
          <a className="btn btn-mini" href={s.skin} download={s.id+".png"}>Download PNG</a>
        </div>
      </article>)}</div>
  </>;
}

function Viewer() {
  const sample = selectedSkin() ?? skins[0];
  const [src,setSrc] = useState(sample.skin);
  const [error,setError] = useState("");
  const [angle,setAngle] = useState<PreviewAngle>("front");
  const [spin,setSpin] = useState(false);
  const [walk,setWalk] = useState(false);
  const [slim,setSlim] = useState(false);
  async function load(file:File) {
    try {
      if (file.type!=="image/png" || file.size>2000000) throw Error();
      const img = await createImageBitmap(file);
      const valid = img.width===64 && img.height===64;
      img.close();
      if (!valid) throw Error();
      const reader = new FileReader();
      reader.onload = () => {setSrc(String(reader.result));setError("");};
      reader.readAsDataURL(file);
    } catch {setError("Choose a 64×64 PNG under 2 MB.");}
  }
  return <div className="skin-inspector">
    <div className="inspect-model stage-space"><SkinPreview3D variant="stage" skinUrl={src} model={slim?"slim":"classic"} angle={angle} autoRotate={spin} walking={walk} onUserPause={()=>setSpin(false)} /></div>
    <div><p className="kicker">{src===sample.skin ? sample.title : "Your skin"}</p>
      <label>Open a 64×64 skin PNG<input type="file" accept="image/png" onChange={e=>{const f=e.target.files?.[0];if(f) void load(f);}}/></label>
      {error && <p role="alert">{error}</p>}
      <div className="tool-links">{(["front","back","arms"] as const).map(a=><button className="chip" key={a} aria-pressed={!spin&&angle===a} onClick={()=>{setAngle(a);setSpin(false);}}>{a}</button>)}</div>
      <div className="tool-links">
        <button className="btn" onClick={()=>setSpin(!spin)}>{spin?"Stop spin":"Spin"}</button>
        <button className="btn" onClick={()=>setWalk(!walk)}>{walk?"Stand still":"Walk"}</button>
      </div>
      <div className="tool-links">{[false,true].map(s=><button className="chip" key={String(s)} aria-pressed={slim===s} onClick={()=>setSlim(s)}>{s?"Slim (3px)":"Classic (4px)"}</button>)}</div>
      <Link to="/minecraft-skins">Browse more skins →</Link>
    </div></div>;
}

export function Showcase({gallery=false}:{gallery?:boolean}) {
  const {pathname,search}=useLocation();
  const tool=tools.find(t=>t.path===pathname.replace(/\/$/,""))!;
  return <InnerChrome><main id="main" className="wrap">
    <div className="page-head"><p className="kicker">SkinGen / {tool.label}</p><h1>{tool.h}</h1><p>{tool.description}</p></div>
    {gallery?<Library/>:<Viewer key={search}/>}
    <Tips tool={tool}/>
  </main></InnerChrome>;
}
