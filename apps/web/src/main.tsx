import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Base styles first, so each page's own stylesheet can refine them.
import "./styles.css";
import "./motion.css";
import App from "./App";
import { referral } from "./api";
// Listens for Chrome's install prompt from the first moment, before React renders.
import { carryReferralIntoInstall } from "./install";
import { installPressRipples } from "./motion";

// Keep the referral code from a shared link. It also stays in the address bar: people who open the
// link inside WhatsApp or Instagram are told to reopen it in Chrome or Safari, and the code has to
// travel with it. (Those in-app browsers have their own storage.)
{
  const ref = new URLSearchParams(location.search).get("ref")?.trim().toUpperCase();
  if (ref && /^[0-9A-Z]{7}$/.test(ref)) {
    referral.set(ref);
    carryReferralIntoInstall(ref);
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
