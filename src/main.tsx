import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./styles/site.css";

const el = document.getElementById("root");
if (!el) throw new Error("root missing");
// Hide the prerendered first-packet body once React is ready.
document.getElementById("prerender")?.setAttribute("hidden", "hidden");

createRoot(el).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
