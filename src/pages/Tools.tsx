import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import tools from "../../shared/tools.json";
import { InnerChrome } from "../components/Layout";
import { GallerySkin } from "../components/GallerySkin";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import { INSPIRATION_SKINS } from "./HomeLower";

const skins = [
  ...INSPIRATION_SKINS,
  { id: "forest-scout", title: "Forest scout", tag: "Adventure", tint: "sage", skin: "/assets/skins/remix/remix-forest-scout-64.png" },
  { id: "royal-blue", title: "Royal blue", tag: "Fantasy", tint: "sky", skin: "/assets/skins/remix/remix-royal-blue-64.png" },
  { id: "sunset-heart", title: "Sunset heart", tag: "Anime", tint: "peach", skin: "/assets/skins/remix/remix-sunset-heart-64.png" },
];

export function selectedSkin() {
  const id = new URLSearchParams(location.search).get("sample");
  return skins.find(s => s.id === id);
}

export function Tips({tool}: {tool: typeof tools[number]}) {
  return <section className="wrap tool-tips">
    <h2>{tool.question}</h2><p>{tool.tip}</p>
    <nav className="tool-links" aria-label="Related skin tools">
      <Link to="/">From image</Link>
      {tools.filter(t => t.path !== tool.path).map(t => <Link key={t.path} to={t.path}>{t.label}</Link>)}
      <Link to="/how-to-apply">How to apply</Link>
    </nav>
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
