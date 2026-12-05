/**
 * Installing the app before joining.
 * Android Chrome gives us a real install prompt (beforeinstallprompt). iPhone has none, so we show
 * how to add CreditPay to the Home Screen. In-app browsers (Instagram, WhatsApp, Facebook...) can't
 * install at all, so people are sent to their real browser first.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

// Chrome fires this once, early, and only for an installable page: keep it for the Join tap.
if (typeof window !== "undefined") {
  if (!window.isSecureContext) {
    console.warn("CreditPay: install needs HTTPS (or localhost). Chrome will not offer to install this page.");
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    listeners.forEach((listener) => listener());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
  });
}

export type Platform =
  | "installed" // already running as the app
  | "android-prompt" // Chrome on Android with a ready install prompt
  | "android-manual" // Android browser without the prompt (Firefox, Samsung Internet, or already installed)
  | "ios-safari"
  | "ios-other" // Chrome, Edge or Firefox on iPhone (Share is in the address bar)
  | "in-app-ios"
  | "in-app-android"
  | "desktop";

export function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function platform(): Platform {
  if (isStandalone()) return "installed";
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch points give it away.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|Line\/|WhatsApp|Twitter|TikTok|musical_ly|Snapchat|; wv\)/.test(ua);
  if (ios) {
    if (inApp) return "in-app-ios";
    return /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? "ios-other" : "ios-safari";
  }
  if (android) {
    if (inApp) return "in-app-android";
    return deferred ? "android-prompt" : "android-manual";
  }
  return "desktop";
}

/** Opens Chrome's install dialog. True if the person chose Install. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null; // a prompt can only be shown once
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === "accepted";
}

/** True when Chrome has an install prompt ready to show. */
export function hasPrompt(): boolean {
  return deferred !== null;
}

/**
 * Chrome lets each prompt event be used once. After a dismissal it usually fires a fresh event
 * moments later. If it doesn't, a reload gets one: this flag reopens the install sheet afterwards.
 */
const REOPEN_KEY = "creditpay.install.reopen";

const RELOADED_KEY = "creditpay.install.reloaded";

/** Reloads once per visit. Returns false if that was already tried, so callers show the menu steps. */
export function reloadForInstall(): boolean {
  try {
    if (sessionStorage.getItem(RELOADED_KEY) === "1") return false;
    sessionStorage.setItem(RELOADED_KEY, "1");
    sessionStorage.setItem(REOPEN_KEY, "1");
  } catch {
    return false;
  }
  location.reload();
  return true;
}

export function takeReopenRequest(): boolean {
  try {
    const wanted = sessionStorage.getItem(REOPEN_KEY) === "1";
    sessionStorage.removeItem(REOPEN_KEY);
    return wanted;
  } catch {
    return false;
  }
}

/** Re-render when Chrome makes the prompt available after the page has loaded. */
export function onInstallReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * On iPhone the Home Screen app keeps its own storage, apart from Safari. Point the manifest at
 * one that opens /app with the referral code, so the invite survives the install.
 */
export function carryReferralIntoInstall(code: string | null): void {
  if (!code) return;
  const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (link) link.href = `/api/v1/manifest.webmanifest?ref=${encodeURIComponent(code)}`;
}
