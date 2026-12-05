import { useCallback, useEffect, useState } from "react";
import { waitlist, type InboxItem, type Member } from "../api";
import { Icon } from "../icons";
import { burst } from "../motion";
import { enablePush, hasPushOnThisDevice, pushSupport } from "../push";
import { Spinner } from "../ui";

const SEEN_KEY = "cp-inbox-seen";
const ASKED_KEY = "cp-notify-asked";

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button className="install-close" type="button" aria-label="Close" onClick={onClose}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}

/* ---------------- Asked once, right after joining ---------------- */

/** Whether to ask now: push works here, it isn't on yet, and we haven't asked on this phone before. */
export async function shouldAskForNotifications(): Promise<boolean> {
  if (localStorage.getItem(ASKED_KEY)) return false;
  if (pushSupport() !== "available") return false;
  if (Notification.permission === "granted" && (await hasPushOnThisDevice().catch(() => false))) return false;
  // No push keys on the server yet: asking would only end in an error.
  const config = await waitlist.config().catch(() => null);
  return Boolean(config?.vapidPublicKey);
}

export function NotifyPrompt({ onDone }: { onDone: (member?: Member) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const close = (member?: Member) => {
    localStorage.setItem(ASKED_KEY, new Date().toISOString());
    onDone(member);
  };

  return (
    <div className="install-backdrop" onClick={(event) => event.target === event.currentTarget && close()}>
      <div className="install-sheet n-prompt" role="dialog" aria-modal="true" aria-labelledby="notify-title">
        <span className="install-grip" aria-hidden="true" />
        <CloseButton onClose={() => close()} />
        <span className="n-prompt-icon pop-in" aria-hidden="true">
          <Icon name="bell" size={30} />
        </span>
        <h2 id="notify-title">Turn on notifications</h2>
        <p className="install-lede">Get a notification on this phone when:</p>
        <ul className="n-prompt-list">
          <li>a friend joins with your invite</li>
          <li>you move up the line</li>
          <li>CreditPay launches, so you can start first</li>
        </ul>
        <button
          className="btn btn-block press"
          type="button"
          disabled={busy}
          onClick={async (event) => {
            const button = event.currentTarget;
            setBusy(true);
            setError("");
            try {
              const member = await enablePush();
              burst(button, { pieces: 16, spread: 80 });
              setTimeout(() => close(member), 450);
            } catch (caught) {
              setError((caught as Error).message);
              setBusy(false);
            }
          }}
        >
          {busy ? <Spinner /> : "Turn on notifications"}
        </button>
        {error && <p className="field-error">{error}</p>}
        <button className="btn btn-block btn-ghost n-prompt-later" type="button" onClick={() => close()}>
          Not now
        </button>
        <p className="install-note">You can change this any time under Launch alerts.</p>
      </div>
    </div>
  );
}

/* ---------------- In-app notifications ---------------- */

const when = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function ago(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return when.format(new Date(iso));
}

const ICONS: Record<InboxItem["kind"], "bell" | "check" | "user" | "trophy" | "mail"> = {
  welcome: "user",
  confirmed: "mail",
  friend_joined: "user",
  friend_confirmed: "trophy",
  announcement: "bell",
};

/** The member's notifications, kept fresh whenever the app comes back to the front. */
export function useInbox(enabled: boolean) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN_KEY) ?? "");

  const refresh = useCallback(() => {
    if (enabled) void waitlist.notifications().then(setItems).catch(() => undefined);
  }, [enabled]);

  useEffect(() => {
    refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => document.visibilityState === "visible" && refresh(), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [refresh]);

  const unread = items.filter((item) => item.at > seen).length;
  const markSeen = () => {
    const latest = items[0]?.at ?? new Date().toISOString();
    localStorage.setItem(SEEN_KEY, latest);
    setSeen(latest);
  };
  return { items, unread, seen, markSeen, refresh };
}

export function InboxButton({ unread, onOpen }: { unread: number; onOpen: () => void }) {
  return (
    <button className="n-bell press" type="button" onClick={onOpen} aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}>
      <Icon name="bell" size={20} />
      {unread > 0 && <span className="n-badge pop-in">{unread > 9 ? "9+" : unread}</span>}
    </button>
  );
}

export function InboxSheet({ items, seen, onClose }: { items: InboxItem[]; seen: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="install-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="install-sheet n-inbox" role="dialog" aria-modal="true" aria-labelledby="inbox-title">
        <span className="install-grip" aria-hidden="true" />
        <CloseButton onClose={onClose} />
        <h2 id="inbox-title">Notifications</h2>
        {items.length === 0 ? (
          <p className="install-lede">Nothing yet. We'll let you know here when friends join and when CreditPay launches.</p>
        ) : (
          <ul className="n-list">
            {items.map((item, index) => (
              <li key={item.id} className={`n-item${item.at > seen ? " is-new" : ""}`} style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }}>
                <span className={`n-item-icon n-${item.kind}`} aria-hidden="true">
                  <Icon name={ICONS[item.kind]} size={18} />
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <span>{item.body}</span>
                  <time dateTime={item.at}>{ago(item.at)}</time>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
