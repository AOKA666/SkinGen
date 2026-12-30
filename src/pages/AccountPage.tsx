import { useCallback, useRef, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { SkinPreview3D } from "../components/SkinPreview3D";
import { GallerySkin } from "../components/GallerySkin";
import { ShareSkinModal } from "../components/ShareSkinModal";

type Skin = {
  job_id: string;
  source: "image" | "text" | "remix";
  model: "classic" | "slim";
  created_at: string;
  expires_at: string;
};

function SkinCard({ skin, remove }: { skin: Skin; remove: () => void }) {
  const viewer = useRef<HTMLDialogElement>(null);
  const [viewing, setViewing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function deleteSkin() {
    if (busy || !window.confirm("Delete this skin and its source files? You cannot undo this. Copies already downloaded will stay on your device.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/history/" + encodeURIComponent(skin.job_id), { method: "DELETE" });
      if (!response.ok) throw new Error();
      remove();
    } catch {
      setError("Could not delete this skin. Please try again.");
      setBusy(false);
    }
  }
  const [missing, setMissing] = useState(false);
  const unavailable = useCallback(() => setMissing(true), []);
  const url = "/api/jobs/" + encodeURIComponent(skin.job_id) + "/asset";
  const label = { text: "Text", image: "Photo", remix: "Remix" }[skin.source] || "Skin";
  return (
    <article className="history-card">
      <dialog className="skin-viewer" ref={viewer} onClose={() => setViewing(false)} aria-label="3D skin preview">
        <div className="panel-head">
          <strong>Drag to rotate</strong>
          <button className="btn" onClick={() => viewer.current?.close()}>Close</button>
        </div>
        {viewing && <SkinPreview3D variant="stage" model={skin.model} skinUrl={url} autoRotate={false} ariaLabel="Rotatable skin" />}
      </dialog>
      <div className="history-preview">
        {missing ? "File unavailable" : (
          <>
            <GallerySkin url={url} model={skin.model} label={label + " skin"} onUnavailable={unavailable} />
            <button className="history-expand" disabled={busy} onClick={() => {
              viewer.current?.showModal();
              setViewing(true);
            }}>View larger</button>
          </>
        )}
      </div>
      <strong>{label}</strong>
      <time dateTime={skin.created_at}>{new Date(skin.created_at).toLocaleString()}</time>
      <small>Expires {new Date(skin.expires_at).toLocaleString()}</small>
      <div className="history-actions">
        {!missing && <a className="btn btn-primary" href={url} download={"skin-" + skin.job_id + ".png"}>Download PNG</a>}
        {!missing && (
          <button
            type="button"
            className="history-icon"
            aria-label="Share skin"
            title="Share skin"
            onClick={() => setSharing(true)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <path d="M8.6 13.5 15.4 17.5M15.4 6.5 8.6 10.5" />
            </svg>
          </button>
        )}
        {!missing && (
          <Link className="history-icon" aria-label="Edit skin" title="Edit skin"
            to={`/editor#skin=${encodeURIComponent(skin.job_id)}&model=${skin.model}`}>
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
            </svg>
          </Link>
        )}
        <button className="history-icon history-delete" disabled={busy} onClick={deleteSkin}
          aria-label={busy ? "Deleting skin" : "Delete skin"} title="Delete skin">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7" />
          </svg>
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <ShareSkinModal
        open={sharing}
        onClose={() => setSharing(false)}
        jobId={skin.job_id}
        model={skin.model}
        skinSource={url}
        analyticsSource="account"
      />
    </article>
  );
}

export default function AccountPage() {
  const [skins, setSkins] = useState<Skin[]>([]);
  const [state, setState] = useState("loading");
  const [limit, setLimit] = useState(12);

  useEffect(() => {
    if (state !== "loading") return;
    const controller = new AbortController();
    fetch("/api/history", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (response.status === 401) return setState("guest");
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.skins)) throw new Error();
        if (!controller.signal.aborted) {
          setSkins(data.skins);
          setState("ready");
        }
      })
      .catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => controller.abort();
  }, [state]);

  useEffect(() => {
    if (!skins.length) return;
    const timer = window.setTimeout(() => {
      setSkins(items => items.filter(item => Date.parse(item.expires_at) > Date.now()));
    }, Math.max(0, Math.min(...skins.map(item => Date.parse(item.expires_at))) - Date.now()));
    return () => clearTimeout(timer);
  }, [skins]);

  if (state === "guest") return <Navigate to="/login" replace />;
  return (
    <InnerChrome>
      <main id="main" className="wrap-narrow">
        <div className="page-head">
          <h1>My skins</h1>
          <p>Skins you generate while signed in are available for 7 days. Download the original PNG to keep it.</p>
          <Link className="btn" to="/">Create a skin</Link>
        </div>
        {state === "loading" && <p role="status">Loading your skins...</p>}
        {state === "error" && <p role="alert">Could not load your skins. <button className="btn" onClick={() => setState("loading")}>Retry</button></p>}
        {state === "ready" && !skins.length && <p>No skins generated in the last 7 days.</p>}
        <div className="history-grid">
          {skins.slice(0, limit).map(skin => <SkinCard key={skin.job_id} skin={skin} remove={() => setSkins(items => items.filter(item => item.job_id !== skin.job_id))} />)}
        </div>
        {skins.length > limit && <button className="btn" onClick={() => setLimit(limit + 12)}>Show more</button>}
      </main>
    </InnerChrome>
  );
}
