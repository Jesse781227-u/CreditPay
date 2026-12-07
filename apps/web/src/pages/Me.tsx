import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, memberToken, waitlist, type LeaderboardData, type Member } from "../api";
import { Logo, LogoLoader } from "../brand/Logo";
import { Icon, WhatsAppIcon } from "../icons";
import { COMPANY, LAUNCH, REWARD, SPENDING } from "../content";
import { burst, CountUp } from "../motion";
import { cancelled, passkeysAvailable, turnOnPasskey } from "../passkey";
import { enablePush, hasPushOnThisDevice, pushSupport } from "../push";
import { navigate, onLink } from "../router";
import { Shell, Spinner } from "../ui";
import { InboxButton, InboxSheet, NotifyPrompt, shouldAskForNotifications, useInbox } from "./Notifications";
import "./member.css";

/** Copies text, falling back to selecting a field for older browsers. Bursts from the element. */
function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  async function copy(text: string, from: Element, fieldId?: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      (fieldId ? (document.getElementById(fieldId) as HTMLInputElement | null) : null)?.select();
      document.execCommand("copy");
    }
    burst(from, { pieces: 14, spread: 70 });
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  }
  return [copied, copy] as const;
}

function shareMessage(member: Member) {
  return `I just joined the CreditPay waitlist. It lets you get everyday essentials now and pay when your money comes in, with limits from ${SPENDING.range}. Join with my link, or enter my code ${member.referralCode} when you sign up: ${member.referralLink}`;
}

const number = new Intl.NumberFormat("en-NG");

function Hero({ member, bell }: { member: Member; bell: React.ReactNode }) {
  return (
    <header className="m-hero">
      <div className="m-hero-top">
        <a href="/" onClick={onLink} aria-label="CreditPay home">
          <Logo height={22} tone="brand" />
        </a>
        <span className="m-hero-actions">
          <span className="m-id-chip">
            <Icon name="user" size={14} /> {member.userId}
          </span>
          {bell}
        </span>
      </div>
      <p className="m-hero-eyebrow">You're on the list, {member.firstName}</p>
      <p className="m-position" aria-label={`Number ${member.position} in line`}>
        <CountUp value={member.position} prefix="#" />
      </p>
      <p className="m-position-of">of {number.format(member.members)} {member.members === 1 ? "person" : "people"} waiting</p>
      <p className="m-hero-note">{REWARD.why} Invite friends to move up.</p>
    </header>
  );
}

function StatsCard({ member, board }: { member: Member; board: LeaderboardData | null }) {
  return (
    <section className="m-card m-stats" aria-label="Your invites">
      <div className="m-minis">
        <div>
          <strong>
            <CountUp value={member.referrals.joined} />
          </strong>
          <span>{member.referrals.joined === 1 ? "Friend joined" : "Friends joined"}</span>
        </div>
        <div>
          <strong>{board?.you.rank ? <CountUp value={board.you.rank} prefix="#" /> : <small>Not yet</small>}</strong>
          <span>Board rank</span>
        </div>
      </div>
      <a className="m-board-link press" href="/app/leaderboard" onClick={onLink}>
        <Icon name="trophy" size={18} /> See the leaderboard <Icon name="chevron" size={18} />
      </a>
    </section>
  );
}

function ShareSection({ member }: { member: Member }) {
  const [codeCopied, copyCode] = useCopy();
  const [linkCopied, copyLink] = useCopy();
  const message = shareMessage(member);
  const canShare = typeof navigator.share === "function";

  return (
    <section className="m-card m-share">
      <h2 className="m-share-title">Invite friends, move up</h2>
      <p className="m-note">{REWARD.short}</p>
      <a
        className="btn btn-block m-wa press"
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noreferrer"
        onClick={(event) => burst(event.currentTarget, { pieces: 10, spread: 50 })}
      >
        <WhatsAppIcon /> Share on WhatsApp
      </a>

      <div className="m-link-field">
        <input id="ref-link" readOnly value={member.referralLink} aria-label="Your referral link" onFocus={(event) => event.target.select()} />
        <button
          className={`m-copy press${linkCopied ? " is-copied" : ""}`}
          type="button"
          aria-label="Copy link"
          onClick={(event) => void copyLink(member.referralLink, event.currentTarget, "ref-link")}
        >
          <Icon name={linkCopied ? "check" : "copy"} size={20} />
        </button>
      </div>
      <button
        className={`m-code-line press${codeCopied ? " is-copied" : ""}`}
        type="button"
        onClick={(event) => void copyCode(member.referralCode, event.currentTarget)}
        aria-label={`Referral code ${member.referralCode}. Tap to copy`}
      >
        Code <strong>{member.referralCode}</strong> <span>{codeCopied ? "Copied" : "Tap to copy"}</span>
      </button>

      <div className="m-round-row">
        <a className="m-round press" href={`sms:?&body=${encodeURIComponent(message)}`}>
          <span>
            <Icon name="sms" />
          </span>
          Text
        </a>
        {canShare ? (
          <button
            className="m-round press"
            type="button"
            onClick={() =>
              void navigator
                .share({ title: "CreditPay", text: message.replace(member.referralLink, "").trim(), url: member.referralLink })
                .catch(() => undefined)
            }
          >
            <span>
              <Icon name="share" />
            </span>
            More
          </button>
        ) : (
          <button className="m-round press" type="button" onClick={(event) => void copyLink(message, event.currentTarget)}>
            <span>
              <Icon name={linkCopied ? "check" : "copy"} />
            </span>
            Copy message
          </button>
        )}
      </div>
    </section>
  );
}

function AlertsStep({ member, onChange }: { member: Member; onChange: (member: Member) => void }) {
  const [onDevice, setOnDevice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const support = pushSupport();

  useEffect(() => {
    void hasPushOnThisDevice().then(setOnDevice).catch(() => undefined);
  }, []);

  if (onDevice) return <p className="m-note is-ok">On for this phone.</p>;
  if (support === "ios-needs-install") {
    return (
      <p className="m-note">
        On iPhone, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Open CreditPay from your home
        screen and turn on alerts there.
      </p>
    );
  }
  if (support === "unsupported") return <p className="m-note">This browser can't show alerts. We'll email you instead.</p>;
  if (support === "denied") {
    return <p className="m-note">Notifications are blocked for this site. Allow them in your browser settings to get alerts.</p>;
  }
  return (
    <>
      <button
        className="btn btn-small btn-outline"
        type="button"
        disabled={busy}
        onClick={async (event) => {
          const button = event.currentTarget;
          setBusy(true);
          setError("");
          try {
            onChange(await enablePush());
            setOnDevice(true);
            burst(button, { pieces: 12, spread: 60 });
          } catch (caught) {
            setError((caught as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : "Turn on launch alerts"}
      </button>
      {member.pushDevices > 0 && <p className="m-note">Already on for {member.pushDevices === 1 ? "another device" : `${member.pushDevices} other devices`}.</p>}
      {error && <p className="field-error">{error}</p>}
    </>
  );
}

/** Fingerprint/face sign-in, so reinstalling the app doesn't lock the member out. */
function PasskeyCard({ member, onChange }: { member: Member; onChange: (member: Member) => void }) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    void passkeysAvailable().then(setAvailable);
  }, []);
  if (!available) return null;
  const on = member.passkeys > 0;

  return (
    <section className="m-card m-alerts">
      <span className="m-alerts-icon" aria-hidden="true">
        <Icon name="fingerprint" size={22} />
      </span>
      <div>
        <h2>Fingerprint sign-in</h2>
        {on ? (
          <p className="m-note is-ok">
            On. If you reinstall CreditPay or change phones, open it and tap <strong>Sign in with fingerprint</strong>.
          </p>
        ) : (
          <>
            <p className="m-note">
              If you ever reinstall CreditPay, sign back in with your fingerprint or face, and keep your place in line. Your
              fingerprint stays on your phone.
            </p>
            <button
              className="btn btn-small btn-outline"
              type="button"
              disabled={busy}
              onClick={async (event) => {
                const button = event.currentTarget;
                setBusy(true);
                setError("");
                try {
                  onChange(await turnOnPasskey());
                  burst(button, { pieces: 12, spread: 60 });
                } catch (caught) {
                  if (!cancelled(caught)) setError((caught as Error).message || "That didn't work. Try again.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? <Spinner /> : "Turn on fingerprint sign-in"}
            </button>
            {error && <p className="field-error">{error}</p>}
          </>
        )}
      </div>
    </section>
  );
}

/** "You're on the list" or "Welcome back": a banner and a burst, once. */
function Celebrate({ kind, member }: { kind: "welcome" | "back"; member: Member }) {
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => anchor.current && burst(anchor.current, { pieces: 28, spread: 140 }), 250);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="m-celebrate pop-in" ref={anchor} role="status">
      <span className="m-celebrate-check" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
      <div>
        <strong>{kind === "welcome" ? `You're on the list, ${member.firstName}!` : `Welcome back, ${member.firstName}`}</strong>
        <span>
          {kind === "welcome"
            ? `Your User ID is ${member.userId}. ${REWARD.short}`
            : `You're #${member.position} in line. ${REWARD.short}`}
        </span>
      </div>
    </div>
  );
}

export default function Me() {
  const [member, setMember] = useState<Member | null>(null);
  const [board, setBoard] = useState<LeaderboardData | null>(null);
  const [error, setError] = useState("");
  // Opened somewhere that isn't the account's phone (an emailed link on a laptop, a copied session).
  const [elsewhere, setElsewhere] = useState<"" | "opened_elsewhere" | "other_device" | "device_taken">("");
  const [celebrate, setCelebrate] = useState<"" | "welcome" | "back">(() =>
    new URLSearchParams(location.search).has("welcome") ? "welcome" : "",
  );

  const [asking, setAsking] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(() => new URLSearchParams(location.search).has("inbox"));
  const inbox = useInbox(Boolean(member));

  // Straight after joining, once the celebration has landed: ask to turn on notifications.
  const welcomed = celebrate === "welcome" && Boolean(member);
  useEffect(() => {
    if (!welcomed) return;
    let live = true;
    const timer = setTimeout(() => void shouldAskForNotifications().then((ask) => live && setAsking(ask)), 1400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [welcomed]);

  const load = useCallback(async () => {
    const params = new URLSearchParams(location.search);
    const link = params.get("link");
    try {
      if (link) {
        const result = await waitlist.redeem(link);
        if (!result.signedIn) {
          history.replaceState(null, "", "/app");
          setElsewhere(result.reason === "device_taken" ? "device_taken" : "opened_elsewhere");
          return;
        }
        history.replaceState(null, "", "/app");
        setCelebrate("back");
        setMember(result.member);
        return;
      }
      if (!memberToken.get()) {
        navigate("/app", { replace: true });
        return;
      }
      if (celebrate) history.replaceState(null, "", "/app");
      setMember(await waitlist.me());
    } catch (caught) {
      const apiError = caught as ApiError;
      if (apiError.reason === "other_device") {
        memberToken.clear();
        setElsewhere("other_device");
        return;
      }
      if (apiError.status === 401) {
        memberToken.clear();
        navigate(link ? "/app/signin?expired=1" : "/app", { replace: true });
        return;
      }
      setError(apiError.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshBoard = useCallback(() => void waitlist.leaderboard().then(setBoard).catch(() => undefined), []);
  useEffect(() => {
    if (member) refreshBoard();
  }, [member?.referrals.joined, Boolean(member), refreshBoard]);

  // Coming back to the app (say, after tapping the email link in the mail app): show the latest.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible" || !memberToken.get()) return;
      void waitlist
        .me()
        .then(setMember)
        .catch(() => undefined);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  if (elsewhere) {
    const copy = {
      opened_elsewhere: {
        title: "Open CreditPay on your phone",
        body: "Your page lives in the CreditPay app on the phone you joined with. Open it there.",
      },
      other_device: {
        title: "This account lives on another phone",
        body: "Each CreditPay account works on one phone only. Open CreditPay on the phone you joined with. If you've lost it or changed phones, contact support to move your account.",
      },
      device_taken: {
        title: "This phone has another account",
        body: "This phone already holds a different CreditPay account, so we can't open this one here. Each phone can hold one account.",
      },
    }[elsewhere];
    return (
      <Shell>
        <main className="form-page">
          <h1>{copy.title}</h1>
          <p className="form-lede">{copy.body}</p>
        </main>
      </Shell>
    );
  }

  if (error) {
    return (
      <Shell>
        <main className="form-page">
          <p className="form-error" role="alert">
            {error}
          </p>
          <button className="btn btn-block" type="button" onClick={() => void load()}>
            Try again
          </button>
        </main>
      </Shell>
    );
  }
  if (!member) return <LogoLoader label="Loading your page" />;

  return (
    <div className="m-page">
      <Hero
        member={member}
        bell={
          <InboxButton
            unread={inbox.unread}
            onOpen={() => {
              inbox.refresh();
              setInboxOpen(true);
            }}
          />
        }
      />
      {asking && (
        <NotifyPrompt
          onDone={(next) => {
            setAsking(false);
            if (next) setMember(next);
            inbox.refresh();
          }}
        />
      )}
      {inboxOpen && (
        <InboxSheet
          items={inbox.items}
          seen={inbox.seen}
          onClose={() => {
            setInboxOpen(false);
            inbox.markSeen();
            if (location.search.includes("inbox")) history.replaceState(null, "", "/app");
          }}
        />
      )}
      <main className="m-body">
        {celebrate && <Celebrate kind={celebrate} member={member} />}
        <ShareSection member={member} />
        <StatsCard member={member} board={board} />

        <section className="m-card m-account">
          <h2 className="m-label">Your account</h2>
          <dl>
            <div>
              <dt>
                <Icon name="user" size={18} /> User ID
              </dt>
              <dd>{member.userId}</dd>
            </div>
            <div>
              <dt>
                <Icon name="mail" size={18} /> Email
              </dt>
              <dd>
                {member.maskedEmail}
              </dd>
            </div>
            <div>
              <dt>
                <Icon name="pin" size={18} /> Area
              </dt>
              <dd>
                {member.area === member.city ? member.city : `${member.area}, ${member.city}`}
              </dd>
            </div>
          </dl>
          <label className="m-optin">
            <input
              type="checkbox"
              checked={member.marketingOptIn}
              onChange={(event) => void waitlist.setPreferences({ marketingOptIn: event.target.checked }).then(setMember).catch(() => undefined)}
            />
            <span>Send me other CreditPay news and offers. Launch messages come either way.</span>
          </label>
        </section>

        <section className="m-card m-alerts">
          <span className="m-alerts-icon" aria-hidden="true">
            <Icon name="bell" size={22} />
          </span>
          <div>
            <h2>Launch alerts</h2>
            <p className="m-note">CreditPay launches on {LAUNCH.date}. Turn on alerts and we'll let you know on this phone the day it opens.</p>
            <AlertsStep member={member} onChange={setMember} />
          </div>
        </section>

        <PasskeyCard member={member} onChange={setMember} />

        <p className="m-foot">
          Not you?{" "}
          <button
            className="link"
            type="button"
            onClick={async () => {
              await waitlist.signOut();
              navigate("/");
            }}
          >
            Sign out
          </button>
          {" · "}
          <a href="/" onClick={onLink}>
            CreditPay home
          </a>
          {COMPANY.termsUrl && (
            <>
              {" · "}
              <a href={COMPANY.termsUrl}>Terms</a>
            </>
          )}
          {COMPANY.privacyUrl && (
            <>
              {" · "}
              <a href={COMPANY.privacyUrl}>Privacy</a>
            </>
          )}
        </p>
      </main>
    </div>
  );
}
