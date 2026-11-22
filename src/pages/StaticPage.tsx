import { useEffect } from "react";
import { InnerChrome } from "../components/Layout";

export default function StaticPage({
  body,
  mainClass = "wrap-narrow",
}: {
  body: string;
  mainClass?: string;
}) {
  useEffect(() => {
    // Keep in-page <details> usable; no extra JS required.
  }, []);
  return (
    <InnerChrome>
      <main id="main" className={mainClass} dangerouslySetInnerHTML={{ __html: body }} />
    </InnerChrome>
  );
}
