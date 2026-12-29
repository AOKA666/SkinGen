import { useEffect, useState } from "react";
import { createShareLink, type SharedSkinDto } from "../lib/share-client";
import { safeVisitorErrorMessage } from "../lib/api";
import type { SkinModel } from "@contracts/types";

export function ShareSkinModal({
  open,
  onClose,
  jobId,
  model,
  defaultTitle,
  skinSource,
  includePngBytes = false,
  analyticsSource = "home",
}: {
  open: boolean;
  onClose: () => void;
  jobId?: string | null;
  model: SkinModel;
  defaultTitle?: string | null;
  skinSource?: HTMLCanvasElement | string | null;
  includePngBytes?: boolean;
  analyticsSource?: string;
}) {
  const [title, setTitle] = useState(defaultTitle || "");
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<SharedSkinDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(defaultTitle || "");
    setShare(null);
    setError(null);
    setCopied(false);
  }, [open, defaultTitle, jobId, includePngBytes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const generate = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createShareLink({
        jobId,
        model,
        title: title.trim() || null,
        skinSource,
        includePngBytes,
        analyticsSource,
      });
      setShare(created);
    } catch (err) {
      setError(safeVisitorErrorMessage(err, "Could not create a share link. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const input = document.getElementById("share-link-input") as HTMLInputElement | null;
      input?.select();
      document.execCommand?.("copy");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const shareText = share?.title
    ? `Check out my Minecraft skin "${share.title}" — preview in 3D & download free:`
    : "Check out this custom Minecraft skin — preview in 3D & download free:";
  const xUrl = share
    ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(share.url)}`
    : "";
  const redditUrl = share
    ? `https://www.reddit.com/submit?url=${encodeURIComponent(share.url)}&title=${encodeURIComponent(
        share.title ? `${share.title} — Custom Minecraft Skin` : "Custom Minecraft Skin (3D Preview + Download)",
      )}`
    : "";

  return (
    <div
      className="gem-short-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="gem-short-modal share-modal">
        <div className="share-modal-head">
          <p id="share-modal-title" className="gem-short-title">
            Share this skin
          </p>
          <button type="button" className="btn btn-mini" onClick={onClose} aria-label="Close share dialog">
            Close
          </button>
        </div>
        {!share ? (
          <>
            <p className="share-modal-desc">
              Create a permanent link with an interactive 3D preview and free PNG / .mcpack download. Your original photo
              is never shared.
            </p>
            <label className="share-modal-label" htmlFor="share-title-input">
              Skin name (optional)
            </label>
            <input
              id="share-title-input"
              className="share-modal-input"
              type="text"
              maxLength={60}
              placeholder="e.g. Cozy Plaid Adventurer"
              value={title}
              disabled={busy}
              onChange={(e) => setTitle(e.target.value)}
            />
            {error && (
              <p className="drop-zone-error" role="alert">
                {error}
              </p>
            )}
            <div className="btn-row">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void generate()}>
                {busy ? "Creating link…" : "Create share link"}
              </button>
              <button type="button" className="btn" disabled={busy} onClick={onClose}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <img className="share-card-thumb" src={share.card_url} alt="Share preview card" />
            <div className="share-link-row">
              <input
                id="share-link-input"
                className="share-modal-input"
                type="text"
                readOnly
                value={share.url}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button type="button" className="btn btn-primary" onClick={() => void copyLink()}>
                {copied ? "Copied ✓" : "Copy link"}
              </button>
            </div>
            <div className="btn-row share-modal-actions">
              <a className="btn" href={share.path} target="_blank" rel="noopener noreferrer">
                Open page ↗
              </a>
              <a className="btn" href={xUrl} target="_blank" rel="noopener noreferrer">
                Post on X
              </a>
              <a className="btn" href={redditUrl} target="_blank" rel="noopener noreferrer">
                Post on Reddit
              </a>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
