import { useEffect, useRef, useState, type ReactNode } from "react";
import { hasPrompt, onInstallReady, promptInstall, reloadForInstall, type Platform } from "./install";

/** The iOS Share icon: a box with an arrow out of the top. */
function ShareIcon() {
  return (
    <svg className="share-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 15V3M8 7l4-4 4 4" />
      <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
    </svg>
  );
}

function AddIcon() {
  return (
    <svg className="share-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  );
}

function MenuDots() {
  return (
    <svg className="share-glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  );
}

const TIME = "9:41";

function StatusBar({ dark }: { dark?: boolean }) {
  return (
    <div className={`ip-status${dark ? " is-light" : ""}`}>
      <span>{TIME}</span>
      <i className="ip-island" />
      <span className="ip-glyphs">
        <b />
        <b />
        <b />
      </span>
    </div>
  );
}

function SafariPage({ shareAtTop }: { shareAtTop: boolean }) {
  const address = (
    <div className="ip-address">
      <span>creditpay.ng</span>
      {shareAtTop && (
        <b className="ip-tap ip-share-top">
          <ShareIcon />
        </b>
      )}
    </div>
  );
  return (
    <>
      <StatusBar />
      {shareAtTop && <div className="ip-chrome-top">{address}</div>}
      <div className="ip-page">
        <img src="/wordmark.png" alt="" />
        <p>Your everyday purchases, covered beyond payday.</p>
        <i />
        <i />
        <i className="short" />
        <span className="ip-cta">Join the waitlist</span>
      </div>
      {!shareAtTop && (
        <div className="ip-chrome-bottom">
          {address}
          <div className="ip-toolbar">
            <span>‹</span>
            <span>›</span>
            <b className="ip-tap">
              <ShareIcon />
            </b>
            <span>▢</span>
            <span>⧉</span>
          </div>
        </div>
      )}
      <i className="ip-home-bar" />
    </>
  );
}

/**
 * A looping iPhone 16 (393 x 852 pt) drawn at true size, then scaled to fit:
 * tap Share, tap "Add to Home Screen", tap Add, the icon lands. Four 2.5s scenes.
 * With reduced motion it shows the numbered steps only.
 */
function IosDemo({ shareAtTop }: { shareAtTop: boolean }) {
  return (
    <div className="ip" aria-hidden="true">
      <div className="ip-frame">
        <div className="ip-screen">
          <div className="ip-scene ip-s1">
            <SafariPage shareAtTop={shareAtTop} />
          </div>
          <div className="ip-scene ip-s2">
            <SafariPage shareAtTop={shareAtTop} />
            <div className="ip-dim" />
            <div className="ip-sheet">
              <div className="ip-sheet-head">
                <img src="/icons/icon-192.png" alt="" />
                <div>
                  <strong>CreditPay</strong>
                  <span>creditpay.ng</span>
                </div>
                <em>✕</em>
              </div>
              <div className="ip-people">
                {["AirDrop", "Messages", "Mail", "WhatsApp"].map((name) => (
                  <span key={name}>
                    <i />
                    {name}
                  </span>
                ))}
              </div>
              <div className="ip-group">
                <div>Copy</div>
                <div>Add to Reading List</div>
                <div className="ip-hit">
                  Add to Home Screen <AddIcon />
                </div>
                <div>Find on Page</div>
              </div>
            </div>
          </div>
          <div className="ip-scene ip-s3">
            <StatusBar />
            <div className="ip-nav">
              <span>Cancel</span>
              <strong>Add to Home Screen</strong>
              <b className="ip-tap">Add</b>
            </div>
            <div className="ip-add">
              <img src="/icons/icon-192.png" alt="" />
              <div>
                <span className="ip-field">CreditPay</span>
                <span className="ip-url">creditpay.ng</span>
              </div>
            </div>
            <p className="ip-add-note">An icon will be added to your Home Screen so you can quickly access this website.</p>
            <i className="ip-home-bar" />
          </div>
          <div className="ip-scene ip-s4">
            <div className="ip-wallpaper" />
            <StatusBar dark />
            <div className="ip-grid">
              {Array.from({ length: 15 }, (_, index) => (
                <span key={index}>
                  <i />
                  <em />
                </span>
              ))}
              <span className="ip-new">
                <img src="/icons/icon-192.png" alt="" />
                CreditPay
              </span>
            </div>
            <div className="ip-dock">
              <i />
              <i />
              <i />
              <i />
            </div>
            <i className="ip-home-bar is-light" />
          </div>
        </div>
      </div>
    </div>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="install-steps">{children}</ol>;
}

export function InstallSheet({ kind, onClose }: { kind: Exclude<Platform, "installed" | "desktop">; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const [androidState, setAndroidState] = useState<"idle" | "installing" | "declined">("idle");
  // Whether Chrome has a prompt ready right now. It is used up by each tap and comes back after a dismissal.
  const [ready, setReady] = useState(hasPrompt());
  useEffect(() => onInstallReady(() => setReady(true)), []);
  // Chrome offers install a moment after the page loads. If Join was tapped first, wait for it
  // rather than jumping to instructions.
  const [waited, setWaited] = useState(ready);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setWaited(true), 5000);
    return () => clearTimeout(timer);
  }, [ready]);

  async function install() {
    if (!hasPrompt()) {
      // No fresh prompt arrived after the last dismissal: a reload brings one, and reopens this sheet.
      // If a reload already failed to, Chrome won't offer it (often: already installed). The menu steps stay shown.
      if (!reloadForInstall()) setAndroidState("declined");
      return;
    }
    setReady(false);
    setAndroidState((await promptInstall()) ? "installing" : "declined");
    setReady(hasPrompt());
  }

  useEffect(() => {
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  let title: string;
  let body: ReactNode;
  if (kind === "android-prompt") {
    title = androidState === "installing" ? "CreditPay is installing" : "Install CreditPay";
    body =
      androidState === "installing" ? (
        <p className="install-lede">
          In a moment you'll find CreditPay on your home screen. Open it there to join the waitlist.
        </p>
      ) : (
        <>
          <p className="install-lede">
            {androidState === "declined"
              ? "You need the app to join the waitlist. Tap below when you're ready."
              : "Add CreditPay to your phone, then join from the app. It takes a second and uses almost no space."}
          </p>
          <button className="btn btn-block" type="button" disabled={!ready && !waited} onClick={() => void install()}>
            {!ready && !waited ? "Getting the app ready…" : "Install the app"}
          </button>
          {!ready && waited && (
            <p className="install-note">
              Or tap the menu <MenuDots /> in Chrome, then <strong>Install app</strong>. If CreditPay is already on
              your home screen, open it from there.
            </p>
          )}
        </>
      );
  } else if (kind === "android-manual") {
    title = "Add CreditPay to your phone";
    body = (
      <>
        <Steps>
          <li>
            Tap the menu <MenuDots /> in your browser.
          </li>
          <li>
            Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
          </li>
          <li>Open CreditPay from your home screen and join there.</li>
        </Steps>
        <p className="install-note">If CreditPay is already on your home screen, just open it.</p>
      </>
    );
  } else if (kind === "ios-safari" || kind === "ios-other") {
    title = "Add CreditPay to your Home Screen";
    body = (
      <>
        <IosDemo shareAtTop={kind === "ios-other"} />
        <Steps>
          <li>
            Tap Share <ShareIcon /> {kind === "ios-other" ? "in the address bar" : "at the bottom of Safari"}.
            {kind === "ios-safari" && <span className="install-aside"> On newer iPhones, tap ••• first.</span>}
          </li>
          <li>
            Scroll down and tap <strong>Add to Home Screen</strong> <AddIcon />.
          </li>
          <li>
            Tap <strong>Add</strong>, then open CreditPay from your Home Screen to join.
          </li>
        </Steps>
      </>
    );
  } else {
    title = "Open this page in your browser";
    body = (
      <>
        <p className="install-lede">
          {kind === "in-app-ios"
            ? "This app's built-in browser can't add CreditPay to your phone."
            : "This app's built-in browser can't install CreditPay."}
        </p>
        <Steps>
          {kind === "in-app-ios" ? (
            <li>
              Tap <MenuDots /> or <strong>•••</strong> at the top, then <strong>Open in external browser</strong> (or{" "}
              <strong>Open in Safari</strong>).
            </li>
          ) : (
            <li>
              Tap <MenuDots /> at the top, then <strong>Open in Chrome</strong> (or <strong>Open in browser</strong>).
            </li>
          )}
          <li>Tap Join the waitlist again there.</li>
        </Steps>
        <CopyLink />
      </>
    );
  }

  return (
    <div className="install-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="install-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title" tabIndex={-1} ref={panel}>
        <span className="install-grip" aria-hidden="true" />
        <button className="install-close" type="button" aria-label="Close" onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <h2 id="install-title">{title}</h2>
        {body}
      </div>
    </div>
  );
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-outline btn-block"
      type="button"
      onClick={async () => {
        await navigator.clipboard?.writeText(location.href).catch(() => undefined);
        setCopied(true);
      }}
    >
      {copied ? "Link copied. Paste it in your browser" : "Copy this page's link"}
    </button>
  );
}
