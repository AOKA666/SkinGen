import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { GallerySkin } from "../components/GallerySkin";
import { handleSpaAnchorClick } from "../lib/spa-navigate";
import rawHtml from "../content/chatgpt-image-to-minecraft-skin-png.html?raw";

const SLOT_RE = /<!-- SLOT_CHATGPT_DEMO_START -->[\s\S]*?<!-- SLOT_CHATGPT_DEMO_END -->/;

function splitHtml(html: string): [string, string] {
  const m = html.match(SLOT_RE);
  if (!m || m.index === undefined) return [html, ""];
  return [html.slice(0, m.index), html.slice(m.index + m[0].length)];
}

const [BEFORE, AFTER] = splitHtml(rawHtml);

export default function ChatgptGuidePage() {
  const navigate = useNavigate();
  const [pose, setPose] = useState<{ back: boolean } | undefined>(undefined);
  const isBack = Boolean(pose?.back);

  return (
    <InnerChrome>
      <main
        id="main"
        className="wrap-narrow"
        onClick={(event) => handleSpaAnchorClick(event.nativeEvent, navigate)}
      >
        <div dangerouslySetInnerHTML={{ __html: BEFORE }} />
        <div className="prose">
          <ol className="skin-steps guide-skin-steps">
            <li>
              <div className="guide-art-cell">
                <img
                  src="/assets/examples/purple-coat.webp"
                  width={520}
                  height={735}
                  alt="Concept illustration of an original character with magenta hair and a navy military coat"
                  loading="lazy"
                />
              </div>
              <h3>1. Concept art</h3>
              <p>Clear front-facing character reference on a simple background.</p>
            </li>
            <li>
              <div>
                <img
                  src="/assets/examples/purple-coat-skin.png"
                  width={64}
                  height={64}
                  alt="Unfolded 64 by 64 playable Minecraft skin PNG generated from the concept art"
                  loading="lazy"
                />
              </div>
              <h3>2. Real 64×64 PNG</h3>
              <p>
                Pixel-aligned UV layout ·{" "}
                <a href="/assets/examples/purple-coat-skin.png" download="purple-coat.png">
                  Download PNG
                </a>
              </p>
            </li>
            <li>
              <div className="ex-skin-stage" style={{ height: 240 }}>
                <GallerySkin
                  url="/assets/examples/purple-coat-skin.png"
                  label="Magenta hair military coat 3D Minecraft skin"
                  model="classic"
                  pose={pose}
                />
              </div>
              <h3>3. Playable in 3D</h3>
              <p>
                Drag to inspect ·{" "}
                <span className="ex-pose-toggle" role="group" aria-label="Skin view angle">
                  <button
                    type="button"
                    className={`ex-pose-btn${!isBack ? " is-on" : ""}`}
                    aria-pressed={!isBack}
                    onClick={() => setPose({ back: false })}
                  >
                    Front
                  </button>
                  <button
                    type="button"
                    className={`ex-pose-btn${isBack ? " is-on" : ""}`}
                    aria-pressed={isBack}
                    onClick={() => setPose({ back: true })}
                  >
                    Back
                  </button>
                </span>
              </p>
            </li>
          </ol>
        </div>
        <div dangerouslySetInnerHTML={{ __html: AFTER }} />
      </main>
    </InnerChrome>
  );
}
