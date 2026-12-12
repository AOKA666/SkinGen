import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { InnerChrome } from "../components/Layout";
import { handleSpaAnchorClick } from "../lib/spa-navigate";

export default function StaticPage({
  body,
  mainClass = "wrap-narrow",
}: {
  body: string;
  mainClass?: string;
}) {
  const navigate = useNavigate();

  useEffect(() => {
    document.title = "SkinGen — Minecraft AI Skin Generator from Image";
  }, [body]);

  return (
    <InnerChrome>
      <main
        id="main"
        className={mainClass}
        onClick={(event) => handleSpaAnchorClick(event.nativeEvent, navigate)}
        dangerouslySetInnerHTML={{ __html: body }}
      />
    </InnerChrome>
  );
}
