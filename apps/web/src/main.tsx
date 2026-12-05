import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Base styles first, so each page's own stylesheet can refine them.
import "./styles.css";
import "./motion.css";
import App from "./App";
import { referral } from "./api";
// Listens for Chrome's install prompt from the first moment, before React renders.
import "./install";
import { installPressRipples } from "./motion";

// Keep the referral code from a shared link, then tidy the address bar.
{
  const params = new URLSearchParams(location.search);
  const ref = params.get("ref")?.trim().toUpperCase();
  if (ref && /^[0-9A-Z]{7}$/.test(ref)) {
    referral.set(ref);
    params.delete("ref");
    const query = params.toString();
    history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
  }
}

installPressRipples();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js"));
}
