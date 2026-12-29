import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { SkinPreview3D, type PreviewAngle } from "../components/SkinPreview3D";
import type { SharedSkinDto } from "../lib/share-client";
import { track } from "../lib/site-events";

export default function SharePage() {
  const { shareId } = useParams<{ shareId: string }>();
  const [status, setStatus] = useState<"loading" | "ready" | "missing">("loading");
  const [share, setShare] = useState<SharedSkinDto | null>(null);
  const [angle, setAngle] = useState<PreviewAngle>("front");
  const [spinning, setSpinning] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!shareId) {
      setStatus("missing");
      return;
    }
    let cancelled = false;
    setStatus("loading");
    fetch(`/api/share/${encodeURIComponent(shareId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("not_found");
        const data = (await res.json()) as { ok?: boolean; share?: SharedSkinDto };
        if (!data.ok || !data.share) throw new Error("not_found");
        if (!cancelled) {
          setShare(data.share);
          setStatus("ready");
          document.title = data.share.title
            ? `${data.share.title} — Minecraft Skin | SkinGen`
            : "Shared Minecraft Skin | SkinGen";
          track("share_view", { model: data.share.model });
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("missing");
      });
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  const copyUrl = async () => {
    if (!share) return;
    const url = share.url || window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      track("share_copy", { model: share.model });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (status === "loading") {
    return (
      <InnerChrome>
        <main id="main" className="wrap-narrow share-page">
          <p role="status">Loading shared skin…</p>
        </main>
      </InnerChrome>
    );
  }

  if (status === "missing" || !share) {
    return (
      <InnerChrome>
        <main id="main" className="wrap-narrow share-page">
          <div className="page-head">
            <h1>Skin not found</h1>
            <p>This shared skin link may be invalid or no longer available.</p>
          </div>
          <div className="btn-row">
            <Link className="btn btn-primary" to="/">
              Create your own skin
            </Link>
            <Link className="btn" to="/minecraft-skins">
              Browse gallery
            </Link>
          </div>
        </main>
      </InnerChrome>
    );
  }

  const modelLabel = share.model === "slim" ? "Slim (3px)" : "Classic (4px)";

  return (
    <InnerChrome>
      <main id="main" className="wrap share-page">
        <div className="share-layout">
          <section className="share-stage-card" aria-label="3D skin preview">
            <div className="stage-frame stage-space share-stage-frame">
              <SkinPreview3D
                variant="stage"
                model={share.model}
                skinUrl={share.skin_url}
                angle={angle}
                autoRotate={spinning}
                walking={spinning}
                onUserPause={() => setSpinning(false)}
                ariaLabel={share.title ? `3D preview of ${share.title}` : "3D preview of shared Minecraft skin"}
              />
            </div>
            <div className="share-viewer-controls">
              <button
                type="button"
                className="btn btn-mini"
                onClick={() => {
                  setAngle("front");
                  setSpinning(true);
                }}
              >
                Front
              </button>
              <button
                type="button"
                className="btn btn-mini"
                onClick={() => {
                  setAngle("back");
                  setSpinning(true);
                }}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-mini${spinning ? " is-on" : ""}`}
                onClick={() => setSpinning((v) => !v)}
              >
                {spinning ? "Pause spin" : "Spin"}
              </button>
            </div>
          </section>

          <section className="share-info-card">
            <p className="kicker">Shared Minecraft Skin</p>
            <h1>{share.title || "Custom Minecraft Skin"}</h1>
            <div className="share-meta-row">
              <span className="share-meta-pill">{modelLabel}</span>
              <span className="share-meta-pill">64×64 PNG</span>
              <span className="share-meta-stats">
                {share.view_count} views · {share.download_count} downloads
              </span>
            </div>

            <div className="share-actions-stack">
              <a
                className="btn btn-primary"
                href={`${share.skin_url}?download=1`}
                download={`skingen-${share.id}.png`}
                onClick={() => track("share_download", { format: "png", model: share.model })}
              >
                Download PNG (Java &amp; Bedrock)
              </a>
              <a
                className="btn"
                href={share.mcpack_url}
                download={`skingen-${share.id}.mcpack`}
                onClick={() => track("share_download", { format: "mcpack", model: share.model })}
              >
                Download .mcpack (Bedrock)
              </a>
              <div className="share-actions-pair">
                <Link
                  className="btn"
                  to={`/editor#share=${encodeURIComponent(share.id)}&model=${share.model}`}
                  onClick={() => track("share_edit", { model: share.model })}
                >
                  Edit on 3D
                </Link>
                <button type="button" className="btn" onClick={() => void copyUrl()}>
                  {copied ? "Link copied ✓" : "Copy link"}
                </button>
              </div>
            </div>

            <div className="share-cta-box">
              <p className="share-cta-title">Make your own Minecraft skin</p>
              <p>Turn a photo, drawing, or short description into a wearable 64×64 skin in seconds.</p>
              <Link
                className="btn btn-primary"
                to="/"
                onClick={() => track("share_to_generate", { model: share.model })}
              >
                Create your own skin →
              </Link>
            </div>
          </section>
        </div>
      </main>
    </InnerChrome>
  );
}
