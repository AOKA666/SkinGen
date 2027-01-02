import { useNavigate } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { GuideAnglePair3D, ImageExamplesStrip } from "../components/ImageExamples";
import { handleSpaAnchorClick } from "../lib/spa-navigate";
import rawHtml from "../content/image-to-minecraft-skin.html?raw";

const ANGLES_RE = /<!-- SLOT_ANGLES_START -->[\s\S]*?<!-- SLOT_ANGLES_END -->/;
const EXAMPLES_RE = /<!-- SLOT_EXAMPLES_START -->[\s\S]*?<!-- SLOT_EXAMPLES_END -->/;

function splitGuideHtml(html: string): [string, string, string] {
  const m1 = html.match(ANGLES_RE);
  if (!m1 || m1.index === undefined) return [html, "", ""];
  const before = html.slice(0, m1.index);
  const rest = html.slice(m1.index + m1[0].length);
  const m2 = rest.match(EXAMPLES_RE);
  if (!m2 || m2.index === undefined) return [before, rest, ""];
  return [before, rest.slice(0, m2.index), rest.slice(m2.index + m2[0].length)];
}

const [PART_1, PART_2, PART_3] = splitGuideHtml(rawHtml);

export default function ImageGuidePage() {
  const navigate = useNavigate();

  return (
    <InnerChrome>
      <main
        id="main"
        className="wrap-narrow"
        onClick={(event) => handleSpaAnchorClick(event.nativeEvent, navigate)}
      >
        <div dangerouslySetInnerHTML={{ __html: PART_1 }} />
        <div className="prose">
          <GuideAnglePair3D />
        </div>
        <div dangerouslySetInnerHTML={{ __html: PART_2 }} />
        <div className="prose">
          <ImageExamplesStrip showBackToggle singleColumn />
        </div>
        <div dangerouslySetInnerHTML={{ __html: PART_3 }} />
      </main>
    </InnerChrome>
  );
}
