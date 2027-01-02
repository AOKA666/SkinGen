import { useState } from "react";
import imageExamples from "../../shared/image-examples.json";
import { GallerySkin } from "./GallerySkin";

const FRONT_POSE = { back: false };
const BACK_POSE = { back: true };

function ExampleCard({
  item,
  showBackToggle,
  singleColumn,
}: {
  item: (typeof imageExamples)[number];
  showBackToggle: boolean;
  singleColumn: boolean;
}) {
  const [pose, setPose] = useState<{ back: boolean } | undefined>(undefined);
  const isBack = Boolean(pose?.back);

  return (
    <article className={`ex-pair-card tint-${item.tint}`} role="listitem">
      <div className="ex-card-head">
        <span className="insp-tag">{item.label}</span>
        {showBackToggle ? (
          <div className="ex-pose-toggle" role="group" aria-label={`${item.name} view angle`}>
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
          </div>
        ) : null}
      </div>
      <div className={`ex-pair-media${singleColumn ? " is-single" : ""}`}>
        <figure className="ex-ref-fig">
          <img
            src={item.ref}
            width={item.refW}
            height={item.refH}
            alt={item.alt}
            loading="lazy"
          />
          <figcaption>Input</figcaption>
        </figure>
        <span className="ex-pair-arrow" aria-hidden="true">→</span>
        <figure className="is-skin is-3d">
          <div className="ex-skin-stage">
            <GallerySkin
              url={item.skin}
              label={`${item.name} 3D Minecraft skin`}
              model="classic"
              pose={pose}
            />
          </div>
          <figcaption>3D · Drag to rotate</figcaption>
        </figure>
      </div>
      <div className="ex-pair-foot">
        <h3>{item.name}</h3>
        <a className="btn btn-mini" href={item.skin} download={`${item.id}.png`}>
          Download PNG
        </a>
      </div>
    </article>
  );
}

export function ImageExamplesStrip({
  showBackToggle = false,
  singleColumn = false,
}: {
  showBackToggle?: boolean;
  singleColumn?: boolean;
}) {
  return (
    <div className={`ex-pair-grid${singleColumn ? " guide-ex-grid" : ""}`} role="list">
      {imageExamples.map((item) => (
        <ExampleCard
          key={item.id}
          item={item}
          showBackToggle={showBackToggle}
          singleColumn={singleColumn}
        />
      ))}
    </div>
  );
}

export function GuideAnglePair3D() {
  return (
    <div className="guide-angle-pair">
      <figure className="is-3d">
        <div className="guide-angle-stage">
          <GallerySkin
            url="/assets/examples/purple-coat-skin.png"
            label="Front view of the magenta-haired military coat skin"
            model="classic"
            pose={FRONT_POSE}
          />
        </div>
        <figcaption>Front view · Drag to rotate</figcaption>
      </figure>
      <figure className="is-3d">
        <div className="guide-angle-stage">
          <GallerySkin
            url="/assets/examples/purple-coat-skin.png"
            label="Back view of the magenta-haired military coat skin"
            model="classic"
            pose={BACK_POSE}
          />
        </div>
        <figcaption>Back view · Drag to rotate</figcaption>
      </figure>
    </div>
  );
}
