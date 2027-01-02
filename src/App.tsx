import tools from "../shared/tools.json";
import { Showcase } from "./pages/Tools";
import { useEffect } from "react";
import AccountPage from "./pages/AccountPage";
import { Route, Routes, useLocation } from "react-router-dom";
import AnalyticsTags from "./components/AnalyticsTags";
import { trackPageView } from "./lib/site-events";
import Home from "./pages/Home";
import StaticPage from "./pages/StaticPage";
import ImageGuidePage from "./pages/ImageGuidePage";
import ChatgptGuidePage from "./pages/ChatgptGuidePage";
import PricingPage from "./pages/PricingPage";
import ContactPage from "./pages/ContactPage";
import LoginPage from "./pages/LoginPage";
import EditorPage from "./pages/EditorPage";
import SharePage from "./pages/SharePage";
import privacy from "./content/privacy.html?raw";
import terms from "./content/terms.html?raw";
import cookies from "./content/cookies.html?raw";
import acceptableUse from "./content/acceptable-use.html?raw";
import refund from "./content/refund.html?raw";
import faq from "./content/faq.html?raw";
import howToApply from "./content/how-to-apply.html?raw";
import about from "./content/about.html?raw";
import notFound from "./content/not-found.html?raw";

export default function App() {
  const location = useLocation();

  useEffect(() => {
    document.documentElement.lang = "en";
    document.documentElement.setAttribute("translate", "no");
    const tool = tools.find(t => t.path === location.pathname);
    if (tool || location.pathname === '/' || location.pathname.startsWith('/s/')) window.scrollTo(0,0);
    if (location.pathname.startsWith('/s/')) {
      document.getElementById('page-schema')?.remove();
      trackPageView(location.pathname);
      return;
    }
    const routes = JSON.parse(document.getElementById("route-meta")?.textContent || "{}");
    const path = location.pathname.replace(/\/+$/, "") || "/";
    const meta = Object.prototype.hasOwnProperty.call(routes, path) ? routes[path] : routes["/404"];
    const controller = new AbortController();
    document.title = meta?.title ?? tool?.title ?? "AI Minecraft Skin Generator from Image and Text | SkinGen";
    if (meta) {
      for (const tag of document.querySelectorAll<HTMLMetaElement>(
        'meta[property="og:title"], meta[name="twitter:title"]'
      )) tag.content = meta.title;
      for (const tag of document.querySelectorAll<HTMLMetaElement>(
        'meta[name="description"], meta[property="og:description"], meta[name="twitter:description"]'
      )) tag.content = meta.description;
      document.querySelector('meta[property="og:type"]')?.setAttribute("content", meta.article ? "article" : "website");

      // Keep the inline graph on first load. Only fetch a graph after client navigation.
      const schema = document.getElementById("page-schema");
      if (schema?.dataset.src !== meta.schema) {
        schema?.remove();
        if (meta.schema) {
          void fetch(meta.schema, { signal: controller.signal })
            .then(response => response.ok ? response.json() : null)
            .then(graph => {
              if (!graph || controller.signal.aborted) return;
              const script = document.createElement("script");
              script.id = "page-schema";
              script.type = "application/ld+json";
              script.dataset.src = meta.schema;
              script.textContent = JSON.stringify(graph);
              document.head.append(script);
            })
            .catch(() => { /* Offline or superseded navigation. */ });
        }
      }
      document.querySelector('meta[name="robots"]')?.setAttribute("content", meta.index ? "index, follow" : "noindex, nofollow");
      document.querySelector('link[rel="canonical"]')?.remove();
      document.querySelector('meta[property="og:url"]')?.remove();
      if (meta.canonical) {
        document.head.append(Object.assign(document.createElement("link"), {rel:"canonical", href:meta.canonical}));
        const og = document.createElement("meta");
        og.setAttribute("property", "og:url");
        og.content = meta.canonical;
        document.head.append(og);
      }
    }
    trackPageView(location.pathname);
    return () => controller.abort();
  }, [location.pathname]);

  return (
    <>
      <AnalyticsTags />
      <Routes>
        <Route path="/" element={<Home key="image" />} />
        <Route path="/minecraft-skin-maker" element={<Home key="free" initial="free" />} />
        <Route path="/text-to-minecraft-skin" element={<Home key="text" initial="text" />} />
        <Route path="/minecraft-skin-editor" element={<EditorPage />} />
        <Route path="/minecraft-skins" element={<Showcase gallery />} />
        <Route path="/minecraft-skin-viewer" element={<Showcase />} />
        <Route path="/how-to-apply" element={<StaticPage body={howToApply} />} />
        <Route path="/image-to-minecraft-skin" element={<ImageGuidePage />} />
        <Route path="/blog/chatgpt-image-to-minecraft-skin-png" element={<ChatgptGuidePage />} />
        <Route path="/minecraft-ai-skin-generator-from-image" element={<Home key="photo" />} />
        <Route path="/roblox-to-minecraft-skin" element={<Home key="roblox" />} />
        <Route path="/anime-to-minecraft-skin" element={<Home key="anime" />} />
        <Route path="/faq" element={<StaticPage body={faq} />} />
        <Route path="/about" element={<StaticPage body={about} />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy" element={<StaticPage body={privacy} />} />
        <Route path="/terms" element={<StaticPage body={terms} />} />
        <Route path="/cookies" element={<StaticPage body={cookies} />} />
        <Route path="/acceptable-use" element={<StaticPage body={acceptableUse} />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/refund" element={<StaticPage body={refund} />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/editor" element={<EditorPage />} />
        <Route path="/s/:shareId" element={<SharePage />} />
        <Route path="*" element={<StaticPage body={notFound} />} />
      </Routes>
    </>
  );
}
