import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import hero from "../assets/hero.jpg";
import { memberToken, referral, waitlist } from "../api";
import { InstallSheet } from "../InstallSheet";
import { carryReferralIntoInstall, hasPrompt, onInstallReady, platform, promptInstall, takeReopenRequest, type Platform } from "../install";
import { onLink } from "../router";
import { Logo, LogoMark } from "../brand/Logo";
import { Icon as Glyph, LaurelArt, Medal } from "../icons";
import { reducedMotion, useReveal } from "../motion";
import { COMPANY, ID_DATA_PROMISE, LAUNCH, REWARD, SPENDING } from "../content";
import "./landing.css";

const STEPS = [
  {
    title: "Get your spending limit",
    body: `Sign up with your BVN, NIN and income details. We review them and give you a spending limit from ${SPENDING.range}.`,
  },
  {
    title: "Shop at a CreditPay approved store",
    body: "The cashier enters the amount. You check it in the app and approve with your 4-digit PIN.",
  },
  {
    title: "Pay back when you're paid",
    body: "Repay what you spent from your salary or other income. What you owe is always in the app.",
  },
];

const REASONS = [
  {
    icon: "store",
    title: "Real stores near you",
    body: "CreditPay works at physical shops. Each store's business and bank account are checked before it can take a payment.",
  },
  {
    icon: "pin",
    title: "Every payment needs your PIN",
    body: "Nothing is charged until you confirm the exact amount on your own phone.",
  },
  {
    icon: "shield",
    title: "Your ID data is protected",
    body: ID_DATA_PROMISE,
  },
  {
    icon: "naira",
    title: "Clear costs",
    body: "Joining is free. Before you accept a limit, you'll see the full cost in naira.",
  },
] as const;

const FAQ = [
  {
    q: "Who can use CreditPay?",
    a: `Anyone living in ${LAUNCH.region} with a steady income. That includes salaried workers, and people paid at irregular times, like traders, artisans and freelancers. We're starting in ${LAUNCH.region} and will open in other states later.`,
  },
  { q: "How much can I spend?", a: `Spending limits run from ${SPENDING.range}. We set yours when you sign up fully.` },
  {
    q: "When does it launch?",
    a: `${LAUNCH.date}, in ${LAUNCH.region} first. We'll let you know on launch day.`,
  },
  { q: "Does joining check my credit?", a: "No. Checks only happen at full sign-up, with your consent." },
  { q: "Why do you need my address?", a: "We open partner stores where most members live." },
  { q: "What do I get for inviting friends?", a: `${REWARD.short} ${REWARD.why}` },
  { q: "Is my data safe?", a: ID_DATA_PROMISE },
  { q: "Can I shop online with it?", a: "No. It works in approved stores only." },
  { q: "What does it cost?", a: "Joining is free. You'll see the full interest details before you accept a limit." },
];

function Icon({ name }: { name: "store" | "pin" | "shield" | "naira" }) {
  const paths = {
    naira: (
      <>
        <path d="M7 19V5l10 14V5" />
        <path d="M4.5 10h15M4.5 14h15" />
      </>
    ),
    store: (
      <>
        <path d="M4 9.5 5.5 4h13L20 9.5" />
        <path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0" />
        <path d="M5.5 12v8h13v-8M10 20v-4.5h4V20" />
      </>
    ),
    pin: (
      <>
        <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
        <path d="M9.5 9h.01M12 9h.01M14.5 9h.01M9.5 12h.01M12 12h.01M14.5 12h.01M9.5 15h.01M12 15h.01M14.5 15h.01" strokeWidth="2.4" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 5 6v5.5c0 4.3 2.9 7.8 7 9.5 4.1-1.7 7-5.2 7-9.5V6l-7-3Z" />
        <path d="m9 12 2.2 2.2L15.5 10" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

/** Sample rows for the phone preview. Made-up IDs, clearly marked as an example. */
const PREVIEW_ROWS = [
  { rank: 1, id: "CP-7Q4K-2M", email: "ch****ma@gmail.com", invites: 24 },
  { rank: 2, id: "CP-H3XR-9T", email: "to****ke@yahoo.com", invites: 19 },
  { rank: 3, id: "CP-2MBW-6E", email: "ib****ye@gmail.com", invites: 15 },
  { rank: 4, id: "CP-Z8NA-4K", email: "ng****zi@outlook.com", invites: 11, you: true },
  { rank: 5, id: "CP-5RJD-7P", email: "fa****ah@gmail.com", invites: 9 },
  { rank: 6, id: "CP-W2TC-8H", email: "ad****la@gmail.com", invites: 7 },
  { rank: 7, id: "CP-9KEF-3V", email: "em****ka@yahoo.com", invites: 6 },
];

const INVITE_STEPS = [
  { title: "Share your code", body: "You get it the moment you join." },
  { title: "Friends join", body: "They sign up with your link or code." },
  { title: "Move up the line", body: `${REWARD.short} ${REWARD.why}` },
] as const;

/**
 * An iPhone 16 drawn at its real proportions, then scaled: the body is 71.6 x 147.6 mm, which at the
 * screen's 393 x 852 pt works out to 432 x 891 pt, with a 126 x 37 pt Dynamic Island 11 pt from the top.
 */
function IPhone16() {
  return (
    <div className="ip16" data-reveal role="img" aria-label="Example of the leaderboard in the CreditPay app">
      <div className="ip16-body">
        <i className="ip16-btn is-action" />
        <i className="ip16-btn is-vol-up" />
        <i className="ip16-btn is-vol-down" />
        <i className="ip16-btn is-power" />
        <i className="ip16-btn is-camera" />
        <div className="ip16-screen">
          <div className="ip16-island" />
          <div className="ip16-status" aria-hidden="true">
            <span>9:41</span>
            <svg viewBox="0 0 74 14" width="74" height="14">
              <rect x="0" y="9" width="3.4" height="4.5" rx="1" />
              <rect x="5" y="6.5" width="3.4" height="7" rx="1" />
              <rect x="10" y="4" width="3.4" height="9.5" rx="1" />
              <rect x="15" y="1.5" width="3.4" height="12" rx="1" />
              <path d="M31 4.2a10 10 0 0 1 13 0l-1.6 1.7a7.6 7.6 0 0 0-9.8 0Zm2.6 2.8a6.2 6.2 0 0 1 7.8 0l-1.6 1.7a3.8 3.8 0 0 0-4.6 0Zm2.6 2.8a2.4 2.4 0 0 1 2.6 0L37.5 11.6Z" />
              <rect x="49.5" y="1.5" width="21" height="11" rx="3.4" fill="none" stroke="currentColor" strokeOpacity="0.4" />
              <rect x="51.5" y="3.5" width="15" height="7" rx="1.8" />
              <path d="M72 5.5v3.5a1.9 1.9 0 0 0 0-3.5Z" opacity="0.45" />
            </svg>
          </div>
          <div className="ip16-head">
            <LaurelArt />
            <strong>Leaderboard</strong>
            <p>
              You're ranked <b>#4</b> on the board. Keep inviting to climb.
            </p>
            <span>Example</span>
          </div>
          <ol className="ip16-rows">
            {PREVIEW_ROWS.map((row, index) => (
              <li key={row.id} className={row.you ? "is-you" : ""} style={{ "--i": index } as CSSProperties}>
                <span className="ip16-rank">
                  {row.you && <em>Me!</em>}#{row.rank}
                </span>
                <span className="ip16-who">
                  <strong>{row.id}</strong>
                  <small>{row.email}</small>
                </span>
                {row.rank <= 3 ? <Medal place={row.rank as 1 | 2 | 3} /> : <Glyph name="crown" size={26} className="ip16-crown" />}
                <span className="ip16-count">
                  {row.invites}
                  <small>invites</small>
                </span>
              </li>
            ))}
          </ol>
          <div className="ip16-home" />
        </div>
      </div>
    </div>
  );
}

/** The closing mark redraws itself every time it scrolls into view, and keeps replaying while visible. */
function ClosingMark() {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (reducedMotion() || !("IntersectionObserver" in window)) {
      setRun(1);
      return;
    }
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        window.clearInterval(timer);
        if (!entry?.isIntersecting) return;
        setRun((count) => count + 1);
        timer = window.setInterval(() => setRun((count) => count + 1), 4500);
      },
      { threshold: 0.5 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, []);
  return (
    <div ref={ref} className={`l-closing-mark${run ? " is-on" : ""}`}>
      <LogoMark key={run} size={76} motion="draw" tone="brand" />
    </div>
  );
}

const STEP_ICONS = ["user", "pin", "check"] as const;

export default function Landing() {
  const [referrer, setReferrer] = useState<string | null>(null);
  const signedIn = Boolean(memberToken.get());
  const [scrolled, setScrolled] = useState(false);
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    void waitlist.count().then((result) => setWaiting(result.count)).catch(() => undefined);
  }, []);
  useReveal();

  useEffect(() => {
    const code = referral.get();
    if (code) void waitlist.referrer(code).then((result) => setReferrer(result.firstName)).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Joining starts with installing the app: Chrome's prompt on Android, Home Screen steps on iPhone.
  const [sheet, setSheet] = useState<Exclude<Platform, "installed" | "desktop"> | null>(null);
  const [, setReady] = useState(0);
  useEffect(() => onInstallReady(() => setReady((count) => count + 1)), []);
  const closeSheet = useCallback(() => setSheet(null), []);
  // Back from a reload that fetched a fresh install prompt: show the sheet again.
  useEffect(() => {
    if (!takeReopenRequest() || signedIn) return;
    const kind = platform();
    if (kind === "android-prompt" || kind === "android-manual") setSheet("android-prompt");
  }, [signedIn]);
  const join = (event: MouseEvent<HTMLAnchorElement>) => {
    const kind = platform();
    if (kind === "desktop" && hasPrompt()) {
      // The app can also be installed on a PC (Chrome or Edge), where it opens in its own window.
      // Cancelled or not, the browser tab never runs the app: /app only shows how to install.
      event.preventDefault();
      void promptInstall();
      return;
    }
    if (signedIn || kind === "installed" || kind === "desktop") {
      onLink(event);
      return;
    }
    event.preventDefault();
    if (kind === "ios-safari" || kind === "ios-other") carryReferralIntoInstall(referral.get());
    // Android: the install button, which waits for Chrome's prompt if it hasn't arrived yet.
    setSheet(kind === "android-manual" ? "android-prompt" : kind);
  };

  const cta = signedIn ? { href: "/app", label: "Open my waitlist page" } : { href: "/app", label: referrer ? `Join ${referrer} on the waitlist` : "Join the waitlist" };

  return (
    <div className="l">
      <header className={`l-top${scrolled ? " is-scrolled" : ""}`}>
        <div className="l-top-inner">
          <a href="/" onClick={onLink} aria-label="CreditPay home">
            <Logo height={26} motion="draw" />
          </a>
          <nav className="l-nav" aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#invite">Invite friends</a>
            <a href="#faq">Questions</a>
          </nav>
          <a className="btn btn-small l-top-cta" href="/app" onClick={join}>
            {signedIn ? "My page" : "Join"}
          </a>
        </div>
      </header>

      <main>
        <section className="l-hero">
          <span className="l-blob b1" aria-hidden="true" />
          <div className="l-hero-inner">
            <div className="l-hero-copy">
              {referrer && (
                <p className="l-chip is-invite">
                  <span aria-hidden="true">👋</span> {referrer} invited you
                </p>
              )}
              <h1>
                Your everyday purchases, covered{" "}
                <span className="l-mark">
                  beyond payday.
                  <svg viewBox="0 0 300 20" preserveAspectRatio="none" aria-hidden="true">
                    <path d="M4 14C60 6 130 4 200 8s80 4 96 2" pathLength={1} />
                  </svg>
                </span>
              </h1>
              <p className="l-lede">
                Buy what you need at approved stores near you, with limits from {SPENDING.range}. Approve with your PIN at
                the till, then pay it back when you get paid. Now in {LAUNCH.region}.
              </p>
              <div className="l-actions">
                <a className="btn l-btn-light" href={cta.href} onClick={join}>
                  {cta.label}
                  <Glyph name="chevron" size={20} className="l-nudge" />
                </a>
              </div>
              {(waiting !== null || LAUNCH.firstAreas.length > 0) && (
                <p className="l-proof">
                  {waiting !== null && <>{new Intl.NumberFormat("en-NG").format(waiting)} people already waiting. </>}
                  {LAUNCH.firstAreas.length > 0 && <>Opening first in {LAUNCH.firstAreas.join(", ")}.</>}
                </p>
              )}
            </div>

            <figure className="l-art">
              <div className="l-photo">
                <img src={hero} alt="A shopper holding a basket and her phone in a supermarket aisle" width={626} height={416} />
              </div>
              <div className="l-float l-approve" aria-hidden="true">
                <div className="l-approve-head">
                  <LogoMark size={22} />
                  <span>Approve payment</span>
                </div>
                <p className="l-approve-store">Palms Mall, Ibadan</p>
                <p className="l-approve-amount">₦18,500</p>
                <div className="l-pin">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            </figure>
          </div>
        </section>

        <section className="l-section" id="how">
          <p className="l-kicker" data-reveal>
            How it works
          </p>
          <h2 data-reveal>Three steps from shelf to payday</h2>
          <ol className="l-steps">
            {STEPS.map((step, index) => (
              <li key={step.title} className="l-step press" data-reveal style={{ "--i": index } as CSSProperties}>
                <span className="l-step-no">{index + 1}</span>
                <span className="l-step-icon" aria-hidden="true">
                  <Glyph name={STEP_ICONS[index]!} size={24} />
                </span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="l-invite" id="invite">
          <div className="l-invite-inner">
            <div className="l-invite-copy">
              <p className="l-kicker" data-reveal>
                Invite friends
              </p>
              <h2 data-reveal>Move up the line</h2>
              <ol className="l-invite-steps">
                {INVITE_STEPS.map((step, index) => (
                  <li key={step.title} data-reveal style={{ "--i": index + 1 } as CSSProperties}>
                    <span className="l-invite-no" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div>
                      <h3>{step.title}</h3>
                      <p>{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <a className="btn" href={cta.href} onClick={join} data-reveal style={{ "--i": 4 } as CSSProperties}>
                {signedIn ? "See my code" : "Join and get my code"}
              </a>
            </div>
            <IPhone16 />
          </div>
        </section>

        <section className="l-section">
          <p className="l-kicker" data-reveal>
            Built for trust
          </p>
          <h2 data-reveal>You stay in control of every naira</h2>
          <div className="l-reasons">
            {REASONS.map((reason, index) => (
              <article className="l-reason press" key={reason.title} data-reveal style={{ "--i": index } as CSSProperties}>
                <span className="l-reason-icon">
                  <Icon name={reason.icon} />
                </span>
                <h3>{reason.title}</h3>
                <p>{reason.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="l-section" id="faq">
          <p className="l-kicker" data-reveal>
            Questions
          </p>
          <h2 data-reveal>Before you join</h2>
          <div className="l-faq">
            {FAQ.map((item, index) => (
              <details
                key={item.q}
                data-reveal
                style={{ "--i": index } as CSSProperties}
                onToggle={(event) => {
                  // One answer open at a time: opening one closes the rest.
                  const opened = event.currentTarget;
                  if (!opened.open) return;
                  opened.parentElement?.querySelectorAll("details[open]").forEach((other) => {
                    if (other !== opened) (other as HTMLDetailsElement).open = false;
                  });
                }}
              >
                <summary className="press">
                  {item.q}
                  <span className="l-faq-plus" aria-hidden="true" />
                </summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="l-closing" data-reveal>
          <ClosingMark />
          <h2>Be first in line when we launch</h2>
          <p>Takes a minute. No BVN needed to join.</p>
          <a className="btn l-closing-btn" href={cta.href} onClick={join}>
            {cta.label}
          </a>
          {!signedIn && (
            <p className="l-closing-signin">
              Already joined?{" "}
              <a href="/app/signin" onClick={onLink}>
                Open your page
              </a>
            </p>
          )}
        </section>
      </main>

      {sheet && <InstallSheet kind={sheet} onClose={closeSheet} />}

      <footer className="l-footer">
        <div className="l-footer-top">
          <Logo height={22} />
          <nav aria-label="Footer">
            <a href="#how">How it works</a>
            <a href="#invite">Invite friends</a>
            <a href="#faq">Questions</a>
            {COMPANY.termsUrl && <a href={COMPANY.termsUrl}>Terms</a>}
            {COMPANY.privacyUrl && <a href={COMPANY.privacyUrl}>Privacy</a>}
            {COMPANY.supportEmail && <a href={`mailto:${COMPANY.supportEmail}`}>{COMPANY.supportEmail}</a>}
            {COMPANY.supportWhatsApp && (
              <a href={`https://wa.me/${COMPANY.supportWhatsApp}`} target="_blank" rel="noreferrer">
                WhatsApp support
              </a>
            )}
          </nav>
        </div>
        {(COMPANY.legalName || COMPANY.fccpcRegistered) && (
          <p className="l-legal">
            {[COMPANY.legalName, COMPANY.rcNumber, COMPANY.registeredAddress].filter(Boolean).join(" · ")}
            {COMPANY.fccpcRegistered && COMPANY.fccpcStatement && <> {COMPANY.fccpcStatement}</>}
          </p>
        )}
        <p className="l-copy">© {new Date().getFullYear()} {COMPANY.legalName || "CreditPay"}.</p>
      </footer>
    </div>
  );
}
