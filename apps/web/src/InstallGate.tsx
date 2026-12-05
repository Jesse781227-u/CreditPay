import { useEffect, useState, type ReactNode } from "react";
import { Logo } from "./brand/Logo";
import { InstallSheet } from "./InstallSheet";
import { hasPrompt, isStandalone, onInstallReady, platform, promptInstall } from "./install";
import { onLink } from "./router";

/**
 * CreditPay's app pages (/app and everything under it) run only as the installed app. In a browser
 * tab, cancelled install or not, they show how to install and nothing else. The landing page and the
 * staff pages are the only things that open in a browser.
 */
export function InstallGate({ children }: { children: ReactNode }) {
  if (isStandalone()) return <>{children}</>;
  return <InstallRequired />;
}

function InstallRequired() {
  const kind = platform();
  const mobile = kind !== "desktop" && kind !== "installed";
  // On a phone the steps open straight away; closing them leaves this screen, never the app.
  const [sheetOpen, setSheetOpen] = useState(mobile);
  const [, setReady] = useState(0);
  useEffect(() => onInstallReady(() => setReady((count) => count + 1)), []);
  const [desktopState, setDesktopState] = useState<"idle" | "installed" | "declined">("idle");
  const hasLink = new URLSearchParams(location.search).has("link");

  return (
    <main className="form-page install-gate">
      <Logo height={28} />
      <h1>CreditPay works as an app</h1>
      <p className="form-lede">
        {hasLink
          ? "Open this link in the CreditPay app. Install it first if it isn't on this phone yet, then sign in from the app."
          : "Install CreditPay to join the waitlist or see your page. It doesn't run in the browser."}
      </p>

      {mobile && (
        <button className="btn btn-block" type="button" onClick={() => setSheetOpen(true)}>
          {kind === "in-app-ios" || kind === "in-app-android" ? "How to open it" : "Install CreditPay"}
        </button>
      )}

      {kind === "desktop" &&
        (desktopState === "installed" ? (
          <p className="form-lede">CreditPay is installed. Open it from your desktop, taskbar or Start menu.</p>
        ) : hasPrompt() ? (
          <>
            <button
              className="btn btn-block"
              type="button"
              onClick={async () => setDesktopState((await promptInstall()) ? "installed" : "declined")}
            >
              Install CreditPay
            </button>
            {desktopState === "declined" && <p className="install-note">You need the app to continue. Install it when you're ready.</p>}
          </>
        ) : (
          <p className="install-note">
            Open this page on your phone, or use Chrome or Edge on this computer and choose <strong>Install CreditPay</strong> in
            the address bar. If it's already installed, open it from your desktop or Start menu.
          </p>
        ))}

      <p className="form-foot">
        <a href="/" onClick={onLink}>
          Back to the home page
        </a>
      </p>

      {sheetOpen && mobile && <InstallSheet kind={kind} onClose={() => setSheetOpen(false)} />}
    </main>
  );
}
