import { useEffect } from "react";
import AccountPage from "./pages/AccountPage";
import { Route, Routes, useLocation } from "react-router-dom";
import AnalyticsTags from "./components/AnalyticsTags";
import { trackPageView } from "./lib/site-events";
import Home from "./pages/Home";
import StaticPage from "./pages/StaticPage";
import PricingPage from "./pages/PricingPage";
import ContactPage from "./pages/ContactPage";
import LoginPage from "./pages/LoginPage";
import EditorPage from "./pages/EditorPage";
import privacy from "./content/privacy.html?raw";
import terms from "./content/terms.html?raw";
import cookies from "./content/cookies.html?raw";
import acceptableUse from "./content/acceptable-use.html?raw";
import refund from "./content/refund.html?raw";
import faq from "./content/faq.html?raw";
import howToApply from "./content/how-to-apply.html?raw";
import imageToMinecraftSkin from "./content/image-to-minecraft-skin.html?raw";
import minecraftAiSkinGeneratorFromImage from "./content/minecraft-ai-skin-generator-from-image.html?raw";
import about from "./content/about.html?raw";
import notFound from "./content/not-found.html?raw";

export default function App() {
  const location = useLocation();

  useEffect(() => {
    document.documentElement.lang = "en";
    document.documentElement.setAttribute("translate", "no");
    document.title = "SkinGen — Minecraft AI Skin Generator from Image";
    trackPageView(location.pathname);
  }, [location.pathname]);

  return (
    <>
      <AnalyticsTags />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/how-to-apply" element={<StaticPage body={howToApply} />} />
        <Route path="/image-to-minecraft-skin" element={<StaticPage body={imageToMinecraftSkin} />} />
        <Route path="/minecraft-ai-skin-generator-from-image" element={<StaticPage body={minecraftAiSkinGeneratorFromImage} />} />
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
        <Route path="*" element={<StaticPage body={notFound} />} />
      </Routes>
    </>
  );
}
