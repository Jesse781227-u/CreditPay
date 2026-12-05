import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { SALARY_RANGES } from "@creditpay/shared";
import { ApiError, call, staffToken } from "../api";
import { Logo } from "../brand/Logo";
import { navigate, onLink, usePath } from "../router";
import "./admin.css";
import { Field, Spinner } from "../ui";

interface Row {
  members: number;
}
interface Summary {
  totals: {
    members: number;
    referred: number;
    emailOptOuts: number;
    outsideNigeria: number;
    pushSubscribers: number;
  };
  byState: (Row & { state: string })[];
  byCity: (Row & { state: string; city: string })[];
  byArea: (Row & { state: string; city: string; area: string })[];
  byDay: { day: string; members: number }[];
  bySalary: (Row & { salary: string })[];
  topReferrers: { name: string; code: string; userId: string; state: string; city: string; joined: number }[];
}
interface Campaign {
  id: string;
  template: "verify_reminder" | "launch_day";
  audience: "all";
  launchAt: string;
  sendAt: string;
  status: "SCHEDULED" | "SENDING" | "SENT" | "CANCELLED";
  deliveries: Record<string, Record<string, number>>;
}

const TEMPLATE_LABEL = { verify_reminder: "48 hours before launch", launch_day: "Launch day announcement" };
const AUDIENCE_LABEL = { all: "Everyone on the list" };

const ROLES_KEY = "creditpay.staff.roles";
const WHO_KEY = "creditpay.staff.who";
const storedRoles = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(ROLES_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

const number = new Intl.NumberFormat("en-NG");
/** "Wed 9 Dec 2026, 09:00 WAT": day before month, 24-hour, always Lagos time whatever the laptop's zone. */
const when = (iso: string) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "Africa/Lagos",
    })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute} WAT`;
};

/** Lagos is UTC+1 all year, with no daylight saving. */
const WAT_MS = 60 * 60 * 1000;
/** A date/time typed as Lagos time ("2026-12-09T09:00") to the real moment. */
const fromWat = (value: string) => new Date(`${value}:00+01:00`);
/** The real moment as a Lagos date/time for an input. */
const toWatInput = (date: Date) => new Date(date.getTime() + WAT_MS).toISOString().slice(0, 16);

/** A centred dialog for decisions that can't be undone. Escape or the backdrop closes it. */
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="admin-dialog-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="admin-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "0%");

/* ---------------- Sign in ---------------- */

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await call<{ token: string; staff: { role: string; email: string; name: string | null } }>("POST", "/staff/login", { email, password });
      staffToken.set(result.token);
      sessionStorage.setItem(ROLES_KEY, JSON.stringify([result.staff.role]));
      sessionStorage.setItem(WHO_KEY, JSON.stringify({ email: result.staff.email, name: result.staff.name, role: result.staff.role }));
      onDone();
    } catch (caught) {
      setError((caught as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="adm-login">
      <div className="adm-login-card">
      <Logo height={27} motion="draw" />
      <h1>Staff sign-in</h1>
      <p className="adm-muted">The CreditPay waitlist dashboard. For CreditPay staff only.</p>
      <form className="form" onSubmit={submit}>
        <Field id="email" label="Work email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={error || undefined}
        />
        <button className="btn btn-block" type="submit" disabled={busy || !email || !password}>
          {busy ? <Spinner /> : "Sign in"}
        </button>
      </form>
      </div>
    </main>
  );
}

/* ---------------- Charts ---------------- */

/** Ranked bars of members: name and count on one line, a thin bar under them, share of the total on the right. */
function BarList({ rows, label, of }: { rows: (Row & { label: string; sub?: string })[]; label: string; of?: number }) {
  const max = Math.max(1, ...rows.map((row) => row.members));
  // Shares are of all members, not of the rows shown, so a top-10 list still reads right.
  const total = of ?? rows.reduce((sum, row) => sum + row.members, 0);
  if (rows.length === 0) return <p className="empty">No sign-ups yet.</p>;
  return (
    <ol className="bars" aria-label={label}>
      {rows.map((row) => (
        <li key={`${row.label}|${row.sub ?? ""}`}>
          <span className="bar-label">
            {row.label}
            {row.sub && <small>{row.sub}</small>}
          </span>
          <span className="bar-value">
            {number.format(row.members)}
            <small>{pct(row.members, total)}</small>
          </span>
          <span className="bar-track">
            {/* Nothing drawn for zero, so an empty row can't be read as a small amount. */}
            {row.members > 0 && <span className="bar" style={{ width: `${(row.members / max) * 100}%` }} />}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Daily({ days }: { days: Summary["byDay"] }) {
  if (days.length === 0) return <p className="empty">No sign-ups yet.</p>;
  const recent = days.slice(-30);
  const top = Math.max(1, ...recent.map((day) => day.members));
  // A round ceiling for the scale, so the gridlines read as plain numbers.
  const step = 10 ** Math.floor(Math.log10(top));
  const max = Math.ceil(top / step) * step;
  const label = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  const every = Math.ceil(recent.length / 6);
  return (
    <figure className="daily">
      <div className="daily-grid" aria-hidden="true">
        {[max, max / 2, 0].map((value) => (
          <span key={value}>{number.format(value)}</span>
        ))}
      </div>
      <div className="daily-plot" role="img" aria-label={`Sign-ups per day, last ${recent.length} days. Peak ${number.format(top)}.`}>
        {recent.map((day) => (
          <span key={day.day} className="daily-col" tabIndex={0} data-tip={`${label(day.day)}: ${number.format(day.members)} sign-ups`}>
            <i style={{ height: `${day.members === 0 ? 0 : Math.max(2, (day.members / max) * 100)}%` }} />
          </span>
        ))}
      </div>
      <figcaption className="daily-axis">
        {recent.map((day, index) => (
          <span key={day.day}>{(recent.length - 1 - index) % every === 0 ? label(day.day) : ""}</span>
        ))}
      </figcaption>
    </figure>
  );
}

/* ---------------- Campaigns ---------------- */

interface Preview {
  members: number;
  email: { recipients: number; subject: string; text: string } | null;
  push: { recipients: number; title: string; body: string };
}

function Campaigns({ token, canNotify, onSignOut }: { token: string; canNotify: boolean; onSignOut: () => void }) {
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [template, setTemplate] = useState<Campaign["template"]>("verify_reminder");
  const audience: Campaign["audience"] = "all";
  const [launch, setLaunch] = useState(() => {
    // Four days out, 09:00 Lagos time.
    const date = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    return `${toWatInput(date).slice(0, 10)}T09:00`;
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The decision being confirmed: what goes out, to how many, and when.
  const [pending, setPending] = useState<{ now: boolean; preview: Preview } | null>(null);
  const [typed, setTyped] = useState("");

  const load = useCallback(async () => {
    try {
      setCampaigns(await call<Campaign[]>("GET", "/admin/waitlist/campaigns", undefined, token));
    } catch (caught) {
      if ((caught as ApiError).status === 401) onSignOut();
    }
  }, [token, onSignOut]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  const launchAt = fromWat(launch);
  const validLaunch = !Number.isNaN(launchAt.getTime());
  // The 48-hour message goes out 48 hours before launch; the launch message goes out at launch.
  const sendAt = validLaunch ? new Date(launchAt.getTime() - (template === "verify_reminder" ? 48 * 60 * 60 * 1000 : 0)) : null;
  const sendAtPassed = sendAt !== null && sendAt.getTime() <= Date.now();

  async function review(now: boolean) {
    if (!validLaunch) {
      setError("Choose the launch date and time");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const preview = await call<Preview>(
        "GET",
        `/admin/waitlist/campaigns/preview?template=${template}&launchAt=${encodeURIComponent(launchAt.toISOString())}`,
        undefined,
        token,
      );
      setTyped("");
      setPending({ now: now || sendAtPassed, preview });
    } catch (caught) {
      setError((caught as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!pending || !sendAt) return;
    setBusy(true);
    setError("");
    try {
      await call(
        "POST",
        "/admin/waitlist/campaigns",
        { template, audience, launchAt: launchAt.toISOString(), ...(pending.now ? {} : { sendAt: sendAt.toISOString() }) },
        token,
      );
      setPending(null);
      await load();
    } catch (caught) {
      setError((caught as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const reach = pending ? Math.max(pending.preview.email?.recipients ?? 0, pending.preview.push.recipients) : 0;

  return (
    <>
    <section className="panel">
      <header className="panel-head">
        <h2>New message</h2>
        <p className="adm-muted">Goes by push to members with notifications on, and by email once an email service is set up.</p>
      </header>
      {canNotify ? (
        <form className="campaign-form" onSubmit={(event) => event.preventDefault()}>
          <label>
            Message
            <select value={template} onChange={(event) => setTemplate(event.target.value as Campaign["template"])}>
              <option value="verify_reminder">{TEMPLATE_LABEL.verify_reminder}</option>
              <option value="launch_day">{TEMPLATE_LABEL.launch_day}</option>
            </select>
          </label>
          <label>
            Launch date and time, Lagos time (WAT)
            <input type="datetime-local" lang="en-GB" value={launch} onChange={(event) => setLaunch(event.target.value)} required />
          </label>
          <p className="campaign-when">
            <span className="campaign-who">To {AUDIENCE_LABEL.all.toLowerCase()}</span>
            {validLaunch && sendAt ? (
              <>
                Launch: <strong>{when(launchAt.toISOString())}</strong>
                <br />
                {sendAtPassed ? (
                  <>That send time has passed, so this would go out as soon as you confirm.</>
                ) : (
                  <>
                    Sends: <strong>{when(sendAt.toISOString())}</strong>
                    {template === "verify_reminder" && " (48 hours before launch)"}
                  </>
                )}
              </>
            ) : (
              "Choose the launch date and time."
            )}
          </p>
          {error && <p className="field-error">{error}</p>}
          <div className="campaign-buttons">
            {!sendAtPassed && (
              <button className="adm-btn adm-btn-primary" type="button" disabled={busy || !validLaunch} onClick={() => void review(false)}>
                {busy && !pending ? <Spinner /> : "Schedule…"}
              </button>
            )}
            <button className="adm-btn" type="button" disabled={busy || !validLaunch} onClick={() => void review(true)}>
              Send now…
            </button>
          </div>
        </form>
      ) : (
        <p className="adm-muted">Your role can view notifications but not send them.</p>
      )}
    </section>

      {pending && sendAt && (
        <Dialog title={pending.now ? "Send this now?" : "Schedule this message?"} onClose={() => setPending(null)}>
          <p className="dialog-lede">
            <strong>{TEMPLATE_LABEL[template]}</strong> to {AUDIENCE_LABEL[audience].toLowerCase()} ({number.format(pending.preview.members)}{" "}
            {pending.preview.members === 1 ? "member" : "members"}).{" "}
            {pending.now ? "It starts going out within a minute and can't be stopped once sending starts." : `Sends ${when(sendAt.toISOString())}. You can cancel it until then.`}
          </p>
          <div className="preview-grid">
            <div className="preview-card">
              <h3>Push · {number.format(pending.preview.push.recipients)} {pending.preview.push.recipients === 1 ? "member" : "members"}</h3>
              <p className="preview-push">
                <strong>{pending.preview.push.title}</strong>
                <span>{pending.preview.push.body}</span>
              </p>
            </div>
            <div className="preview-card">
              {pending.preview.email ? (
                <>
                  <h3>Email · {number.format(pending.preview.email.recipients)} {pending.preview.email.recipients === 1 ? "member" : "members"}</h3>
                  <p>
                    <strong>{pending.preview.email.subject}</strong>
                  </p>
                  <pre className="preview-email">{pending.preview.email.text}</pre>
                </>
              ) : (
                <>
                  <h3>Email · off</h3>
                  <p className="dialog-lede">No email service is set up, so this goes by push only.</p>
                </>
              )}
            </div>
          </div>
          {reach === 0 && <p className="field-error">Nobody would receive this yet: no members have notifications on{pending.preview.email ? " or email" : ""}.</p>}
          {pending.now && (
            <label className="dialog-confirm">
              Type <strong>SEND</strong> to confirm
              <input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" autoFocus />
            </label>
          )}
          <div className="dialog-actions">
            <button className="adm-btn" type="button" onClick={() => setPending(null)}>
              Back
            </button>
            <button
              className={`adm-btn ${pending.now ? "adm-btn-danger" : "adm-btn-primary"}`}
              type="button"
              disabled={busy || (pending.now && typed.trim().toUpperCase() !== "SEND")}
              onClick={() => void commit()}
            >
              {busy ? <Spinner /> : pending.now ? `Send to ${number.format(reach)} now` : "Schedule"}
            </button>
          </div>
        </Dialog>
      )}

      <section className="panel">
      <header className="panel-head">
        <h2>Scheduled and sent</h2>
        <p className="adm-muted">Sending runs every minute, in batches.</p>
      </header>
      <div className="adm-table-wrap">
      <table className="table campaigns">
        <thead>
          <tr>
            <th>Message</th>
            <th>Sends</th>
            <th>Status</th>
            <th>Email</th>
            <th>Push</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {campaigns?.length === 0 && (
            <tr>
              <td colSpan={6} className="empty">
                Nothing scheduled yet.
              </td>
            </tr>
          )}
          {campaigns?.map((campaign) => (
            <tr key={campaign.id}>
              <td>
                {TEMPLATE_LABEL[campaign.template]}
                <small>
                  {AUDIENCE_LABEL[campaign.audience]} · launch {when(campaign.launchAt)}
                </small>
              </td>
              <td>{when(campaign.sendAt)}</td>
              <td>
                <span className={`status status-${campaign.status.toLowerCase()}`}>{campaign.status.toLowerCase()}</span>
              </td>
              {(["EMAIL", "PUSH"] as const).map((channel) => {
                const counts = campaign.deliveries[channel] ?? {};
                return (
                  <td key={channel}>
                    {number.format(counts.SENT ?? 0)} sent
                    {(counts.PENDING ?? 0) > 0 && <small>{number.format(counts.PENDING ?? 0)} waiting</small>}
                    {(counts.FAILED ?? 0) > 0 && <small className="field-error">{number.format(counts.FAILED ?? 0)} failed</small>}
                  </td>
                );
              })}
              <td>
                {campaign.status === "SCHEDULED" && canNotify && (
                  <button
                    className="link"
                    type="button"
                    onClick={async () => {
                      if (!window.confirm(`Cancel "${TEMPLATE_LABEL[campaign.template]}", due ${when(campaign.sendAt)}?`)) return;
                      await call("POST", `/admin/waitlist/campaigns/${campaign.id}/cancel`, undefined, token).catch(() => undefined);
                      await load();
                    }}
                  >
                    Cancel
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
    </>
  );
}

/* ---------------- Page ---------------- */

export default function Admin() {
  const [token, setToken] = useState(staffToken.get());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportTyped, setExportTyped] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [showAllReferrers, setShowAllReferrers] = useState(false);
  const rawPath = usePath();
  const path = rawPath.replace(/\/+$/, "") || "/admin";

  // Staff pages stay out of search engines (the server also sends a noindex header).
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  const signOut = useCallback(() => {
    void call("POST", "/staff/logout", undefined, staffToken.get()).catch(() => undefined);
    staffToken.clear();
    sessionStorage.removeItem(ROLES_KEY);
    sessionStorage.removeItem(WHO_KEY);
    navigate("/admin", { replace: true });
    setToken(null);
    setSummary(null);
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      setSummary(await call<Summary>("GET", "/admin/waitlist/summary", undefined, token));
      setUpdatedAt(new Date());
      setError("");
    } catch (caught) {
      const apiError = caught as ApiError;
      if (apiError.status === 401) signOut();
      else setError(apiError.status === 403 ? "Your account can't see the waitlist report." : apiError.message);
    } finally {
      setLoading(false);
    }
  }, [token, signOut]);

  useEffect(() => {
    void load();
  }, [load]);

  // The server is the authority; this only hides a form the role cannot use.
  const roles = storedRoles();
  const canNotify = roles.includes("super_admin") || roles.includes("operations_admin");
  const canRelease = canNotify || roles.includes("customer_support");

  const cities = useMemo(
    () => (summary?.byCity ?? []).slice(0, 15).map((row) => ({ ...row, label: row.city, sub: row.state })),
    [summary],
  );
  const areas = useMemo(
    () => (summary?.byArea ?? []).slice(0, 20).map((row) => ({ ...row, label: row.area, sub: `${row.city}, ${row.state}` })),
    [summary],
  );

  async function download() {
    if (!token) return;
    setExporting(false);
    setDownloading(true);
    try {
      const response = await fetch("/api/v1/admin/waitlist/export.csv", { headers: { authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("Download failed");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `creditpay-waitlist-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setDownloading(false);
    }
  }

  if (!token) return <Login onDone={() => setToken(staffToken.get())} />;

  const view = VIEWS.find((item) => item.path === path) ?? VIEWS[0]!;
  const who = storedWho();
  const today = todayInLagos();
  const joinedToday = summary?.byDay.find((day) => day.day === today)?.members ?? 0;
  const lastWeek = (summary?.byDay ?? []).filter((day) => day.day > daysAgo(7)).reduce((sum, day) => sum + day.members, 0);

  return (
    <div className="adm">
      <aside className="adm-side">
        <a className="adm-brand" href="/" onClick={onLink} aria-label="CreditPay home">
          <Logo height={22} />
          <span>Staff</span>
        </a>
        <nav className="adm-nav" aria-label="Sections">
          {VIEWS.map((item) => (
            <a
              key={item.path}
              href={item.path}
              className={item === view ? "is-active" : undefined}
              aria-current={item === view ? "page" : undefined}
              onClick={onLink}
            >
              {item.icon}
              <span>{item.label}</span>
            </a>
          ))}
        </nav>
        <div className="adm-who">
          <span className="adm-avatar" aria-hidden="true">
            {(who?.name ?? who?.email ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="adm-who-text">
            <strong>{who?.name ?? who?.email ?? "Signed in"}</strong>
            <small>{ROLE_LABEL[roles[0] ?? ""] ?? "Staff"}</small>
          </span>
          <button className="adm-icon-btn" type="button" onClick={signOut} title="Sign out" aria-label="Sign out">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" />
            </svg>
          </button>
        </div>
      </aside>

      <div className="adm-body">
        <header className="adm-top">
          <div>
            <h1>{view.title}</h1>
            <p className="adm-muted">
              {view.path === "/admin" && updatedAt ? `Updated ${clock(updatedAt)} WAT` : view.lede}
            </p>
          </div>
          {view.path === "/admin" && (
            <div className="adm-top-actions">
              <button className="adm-btn" type="button" onClick={() => void load()} disabled={loading}>
                <svg className={loading ? "spin" : undefined} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
                </svg>
                Refresh
              </button>
              <button
                className="adm-btn adm-btn-primary"
                type="button"
                onClick={() => {
                  setExportTyped("");
                  setExporting(true);
                }}
                disabled={downloading || !summary}
              >
                {downloading ? <Spinner /> : (
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />
                  </svg>
                )}
                Export CSV
              </button>
            </div>
          )}
        </header>

        {exporting && summary && (
          <Dialog title="Export the member list?" onClose={() => setExporting(false)}>
            <p className="dialog-lede">
              The file holds personal data for <strong>{number.format(summary.totals.members)}</strong>{" "}
              {summary.totals.members === 1 ? "member" : "members"}: names, phone numbers, emails, areas and salary ranges. Keep it
              on a work device, share it only with people who need it, and delete it when you're done. This export is logged
              with your name.
            </p>
            <label className="dialog-confirm">
              Type <strong>{summary.totals.members}</strong> to confirm
              <input value={exportTyped} onChange={(event) => setExportTyped(event.target.value)} inputMode="numeric" autoComplete="off" autoFocus />
            </label>
            <div className="dialog-actions">
              <button className="adm-btn" type="button" onClick={() => setExporting(false)}>
                Cancel
              </button>
              <button className="adm-btn adm-btn-primary" type="button" disabled={exportTyped.trim() !== String(summary.totals.members)} onClick={() => void download()}>
                Export
              </button>
            </div>
          </Dialog>
        )}

        <main className="adm-main">
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          {view.path === "/admin" &&
            (!summary ? (
              !error && (
                <div className="page-loading" aria-busy="true">
                  <Spinner />
                </div>
              )
            ) : (
              <>
                <section className="kpis">
                  <Kpi label="Members" value={summary.totals.members} note={`+${number.format(joinedToday)} today · +${number.format(lastWeek)} this week`} accent />
                  <Kpi label="Joined through a referral" value={summary.totals.referred} note={`${pct(summary.totals.referred, summary.totals.members)} of members`} />
                  <Kpi label="Notifications on" value={summary.totals.pushSubscribers} note={`${pct(summary.totals.pushSubscribers, summary.totals.members)} of members get push`} />
                  <Kpi label="Outside Nigeria" value={summary.totals.outsideNigeria} note="Signed up from abroad, by IP address" />
                </section>

                <Card title="Sign-ups per day" aside={`Last ${Math.min(30, summary.byDay.length)} days`}>
                  <Daily days={summary.byDay} />
                </Card>

                <div className="adm-grid">
                  <Card title="Monthly salary">
                    <BarList
                      label="Members by salary range"
                      rows={[...SALARY_RANGES, { value: "unknown", label: "Not asked (joined before the question)" }]
                        .map((range) => ({
                          label: range.label,
                          ...(summary.bySalary.find((row) => row.salary === range.value) ?? { members: 0 }),
                        }))
                        // Bands stay in pay order; the "not asked" row only appears if there are such members.
                        .filter((row, index) => index < SALARY_RANGES.length || row.members > 0)}
                    />
                  </Card>
                  <Card title="States">
                    <BarList label="Members by state" of={summary.totals.members} rows={summary.byState.slice(0, 10).map((row) => ({ ...row, label: row.state }))} />
                  </Card>
                  <Card title="Top cities and towns">
                    <BarList label="Members by city" of={summary.totals.members} rows={cities} />
                  </Card>
                  <Card title="Top areas">
                    <BarList label="Members by area" of={summary.totals.members} rows={areas} />
                  </Card>
                </div>

                <Card title="Referral leaderboard" aside="Each friend who joins moves a member 100 places up. Ties go to whoever got there first.">
                  <div className="adm-table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th className="num">#</th>
                          <th>Member</th>
                          <th>Location</th>
                          <th className="num">Friends joined</th>
                        </tr>
                      </thead>
                      <tbody>
                        {summary.topReferrers.length === 0 && (
                          <tr>
                            <td colSpan={4} className="empty">
                              No referrals yet.
                            </td>
                          </tr>
                        )}
                        {summary.topReferrers.slice(0, showAllReferrers ? 50 : 10).map((row, index) => (
                          <tr key={row.code}>
                            <td className="num">
                              <span className={`rank${index < 3 ? ` rank-${index + 1}` : ""}`}>{index + 1}</span>
                            </td>
                            <td>
                              {row.name}
                              <small>
                                {row.userId} · code {row.code}
                              </small>
                            </td>
                            <td>
                              {row.city}, {row.state}
                            </td>
                            <td className="num strong">{number.format(row.joined)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {summary.topReferrers.length > 10 && (
                    <button className="adm-more" type="button" onClick={() => setShowAllReferrers((value) => !value)}>
                      {showAllReferrers ? "Show top 10" : `Show top ${Math.min(50, summary.topReferrers.length)}`}
                    </button>
                  )}
                </Card>
              </>
            ))}

          {view.path === "/admin/members" && <Members token={token} canRelease={canRelease} onSignOut={signOut} />}
          {view.path === "/admin/notifications" && <Campaigns token={token} canNotify={canNotify} onSignOut={signOut} />}
          {view.path === "/admin/activity" && <Activity token={token} />}
        </main>
      </div>
    </div>
  );
}

function Kpi({ label, value, note, accent = false }: { label: string; value: number; note: string; accent?: boolean }) {
  return (
    <div className={`kpi${accent ? " kpi-accent" : ""}`}>
      <p className="kpi-label">{label}</p>
      <p className="kpi-value">{number.format(value)}</p>
      <p className="kpi-note">{note}</p>
    </div>
  );
}

function Card({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>{title}</h2>
        {aside && <p className="adm-muted">{aside}</p>}
      </header>
      {children}
    </section>
  );
}

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const VIEWS = [
  { path: "/admin", label: "Overview", title: "Overview", lede: "", icon: icon("M4 13h6V4H4v9Zm10 7h6v-9h-6v9ZM4 20h6v-4H4v4Zm10-16v4h6V4h-6Z") },
  {
    path: "/admin/members",
    label: "Members",
    title: "Members and phones",
    lede: "Find a member, release a lost phone, or make a sign-in link.",
    icon: icon("M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm13 9v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8"),
  },
  {
    path: "/admin/notifications",
    label: "Notifications",
    title: "Notifications",
    lede: "Schedule the 48-hour reminder and the launch-day message. All times are Lagos time (WAT).",
    icon: icon("M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"),
  },
  {
    path: "/admin/activity",
    label: "Activity",
    title: "Activity log",
    lede: "Who exported data, sent or cancelled messages, released phones or made sign-in links.",
    icon: icon("M12 8v4l3 2M3.05 11a9 9 0 1 1 .5 4M3 4v5h5"),
  },
];

const ROLE_LABEL: Record<string, string> = {
  super_admin: "Super admin",
  operations_admin: "Operations",
  customer_support: "Customer support",
};

function storedWho(): { email: string; name: string | null } | null {
  try {
    return JSON.parse(sessionStorage.getItem(WHO_KEY) ?? "null") as { email: string; name: string | null } | null;
  } catch {
    return null;
  }
}

/** Today's date in Lagos as YYYY-MM-DD, the form the summary's days use. */
const todayInLagos = () => new Date(Date.now() + WAT_MS).toISOString().slice(0, 10);
const daysAgo = (days: number) => new Date(Date.now() + WAT_MS - days * 86_400_000).toISOString().slice(0, 10);
const clock = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Africa/Lagos" }).format(date);

interface FoundMember {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  joinedAt: string;
  device: { label: string | null; since: string | null } | null;
}

/** Support: find a member and free their phone slot when they lose or change phones. */
function Members({ token, canRelease, onSignOut }: { token: string; canRelease: boolean; onSignOut: () => void }) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<FoundMember[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function search(event?: FormEvent) {
    event?.preventDefault();
    if (query.trim().length < 3) {
      setError("Type at least 3 characters of an email, phone number or name");
      return;
    }
    setBusy(true);
    setError("");
    try {
      setRows(await call<FoundMember[]>("GET", `/admin/waitlist/members?q=${encodeURIComponent(query.trim())}`, undefined, token));
    } catch (caught) {
      if ((caught as ApiError).status === 401) onSignOut();
      else setError((caught as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  // Releasing: the member whose phone is being freed, then the sign-in link to send them.
  const [releasing, setReleasing] = useState<FoundMember | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [linkFor, setLinkFor] = useState<{ member: FoundMember; link: string; phone: string; firstName: string } | null>(null);
  const [working, setWorking] = useState(false);

  async function release() {
    if (!releasing || !reason) return;
    setWorking(true);
    setError("");
    try {
      await call("POST", `/admin/waitlist/members/${releasing.id}/release-device`, { reason, note }, token);
      const member = releasing;
      setReleasing(null);
      await search();
      await createLink(member);
    } catch (caught) {
      setError((caught as ApiError).message);
    } finally {
      setWorking(false);
    }
  }

  async function createLink(member: FoundMember) {
    setError("");
    try {
      const result = await call<{ link: string; phone: string; firstName: string }>(
        "POST",
        `/admin/waitlist/members/${member.id}/sign-in-link`,
        undefined,
        token,
      );
      setLinkFor({ member, ...result });
    } catch (caught) {
      setError((caught as ApiError).message);
    }
  }

  return (
    <section className="panel">
      <form className="member-search" onSubmit={search}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          placeholder="Email, phone, name or User ID"
          aria-label="Find a member"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button className="adm-btn adm-btn-primary" type="submit" disabled={busy}>
          Find
        </button>
      </form>
      {error && <p className="field-error">{error}</p>}
      {!rows && (
        <div className="adm-callout">
          <strong>Lost or changed phone?</strong> Each account works on one phone, and each phone holds one account. Check it's
          really them: they should message from the WhatsApp number on the account and tell you their User ID. Then release the
          old phone and send them a sign-in link on WhatsApp.
        </div>
      )}
      {rows && rows.length === 0 && <p className="empty">No members match.</p>}
      {rows && rows.length > 0 && (
        <div className="adm-table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Phone</th>
              <th>Device</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  {row.fullName}
                  <small>
                    {row.userId} · {row.email}
                  </small>
                </td>
                <td>{row.phone}</td>
                <td>
                  {row.device ? (
                    <>
                      <span className="pill pill-ok">{row.device.label ?? "Registered"}</span>
                      {row.device.since && <small>since {when(row.device.since).split(",")[0]}</small>}
                    </>
                  ) : (
                    <span className="pill">No phone</span>
                  )}
                </td>
                <td>
                  {row.device && canRelease && (
                    <button
                      className="link"
                      type="button"
                      onClick={() => {
                        setReason("");
                        setNote("");
                        setReleasing(row);
                      }}
                    >
                      Release phone
                    </button>
                  )}
                  {!row.device && canRelease && (
                    <button className="link" type="button" onClick={() => void createLink(row)}>
                      Sign-in link
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {releasing && (
        <Dialog title={`Release ${releasing.fullName}'s phone?`} onClose={() => setReleasing(null)}>
          <p className="dialog-lede">
            They'll be signed out on {releasing.device?.label ?? "their current phone"}, and that phone's notifications stop. Only
            do this once you're sure it's really them: the request should come from the WhatsApp number on the
            account, <strong>{releasing.phone}</strong>, and they should know their User ID, <strong>{releasing.userId}</strong>. This is logged with your name.
          </p>
          <label className="dialog-confirm">
            Reason
            <select value={reason} onChange={(event) => setReason(event.target.value)}>
              <option value="">Choose…</option>
              <option value="lost_or_stolen">Phone lost or stolen</option>
              <option value="new_phone">Changed to a new phone</option>
              <option value="reset_phone">Phone was reset or the app removed</option>
              <option value="other">Other (explain below)</option>
            </select>
          </label>
          <label className="dialog-confirm">
            Note {reason === "other" ? "(required)" : "(optional)"}
            <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} placeholder="e.g. Called from the account number, confirmed User ID" />
          </label>
          <div className="dialog-actions">
            <button className="adm-btn" type="button" onClick={() => setReleasing(null)}>
              Cancel
            </button>
            <button
              className="adm-btn adm-btn-danger"
              type="button"
              disabled={working || !reason || (reason === "other" && !note.trim())}
              onClick={() => void release()}
            >
              {working ? <Spinner /> : "Release phone"}
            </button>
          </div>
        </Dialog>
      )}

      {linkFor && (
        <Dialog title={`Sign-in link for ${linkFor.member.fullName}`} onClose={() => setLinkFor(null)}>
          <p className="dialog-lede">
            Send this only to the WhatsApp number on the account, {linkFor.phone}. It works for 7 days and opens their account on
            the first phone that uses it. On iPhone they install CreditPay first, then paste the link under{" "}
            <strong>Sign in</strong> in the app.
          </p>
          <input className="dialog-link" readOnly value={linkFor.link} onFocus={(event) => event.target.select()} aria-label="Sign-in link" />
          <div className="dialog-actions">
            <button className="adm-btn" type="button" onClick={() => void navigator.clipboard?.writeText(linkFor.link)}>
              Copy link
            </button>
            <a
              className="adm-btn adm-btn-whatsapp"
              href={`https://wa.me/${linkFor.phone.replace(/\D/g, "")}?text=${encodeURIComponent(
                `Hi ${linkFor.firstName}, here's your CreditPay sign-in link. Open CreditPay on your new phone, tap Sign in, and paste it there (on Android you can just tap it): ${linkFor.link}`,
              )}`}
              target="_blank"
              rel="noreferrer"
            >
              Send on WhatsApp
            </a>
          </div>
        </Dialog>
      )}
    </section>
  );
}

interface ActivityRow {
  id: string;
  staffEmail: string;
  action: string;
  target: string | null;
  details: Record<string, unknown> | null;
  at: string;
}

const ACTION_LABEL: Record<string, string> = {
  export: "Exported the member list",
  "campaign.create": "Scheduled a message",
  "campaign.cancel": "Cancelled a message",
  "device.release": "Released a member's phone",
  "signin_link.create": "Made a sign-in link",
};

const REASON_LABEL: Record<string, string> = {
  lost_or_stolen: "phone lost or stolen",
  new_phone: "new phone",
  reset_phone: "phone reset",
  other: "other",
};

function describe(row: ActivityRow): string {
  const d = row.details ?? {};
  if (row.action === "export" && typeof d.rows === "number") return `${number.format(d.rows)} rows`;
  if (row.action === "campaign.create" && typeof d.template === "string") {
    return `${TEMPLATE_LABEL[d.template as Campaign["template"]] ?? d.template}${typeof d.sendAt === "string" ? `, sends ${when(d.sendAt)}` : ""}`;
  }
  if (row.action === "device.release") return [REASON_LABEL[String(d.reason)] ?? "", String(d.note ?? "")].filter(Boolean).join(": ");
  return "";
}

/** Every export, send, cancel, phone release and sign-in link, newest first. Read-only. */
function Activity({ token }: { token: string }) {
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  useEffect(() => {
    void call<ActivityRow[]>("GET", "/admin/waitlist/activity", undefined, token)
      .then(setRows)
      .catch(() => setRows([]));
  }, [token]);
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Latest 100 actions</h2>
        <p className="adm-muted">Read-only. Entries can't be edited or removed.</p>
      </header>
      <div className="adm-table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What</th>
          </tr>
        </thead>
        <tbody>
          {rows?.length === 0 && (
            <tr>
              <td colSpan={3} className="empty">
                Nothing yet.
              </td>
            </tr>
          )}
          {rows?.map((row) => (
            <tr key={row.id}>
              <td>{when(row.at)}</td>
              <td>{row.staffEmail}</td>
              <td>
                {ACTION_LABEL[row.action] ?? row.action}
                {describe(row) && <small>{describe(row)}</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
}
