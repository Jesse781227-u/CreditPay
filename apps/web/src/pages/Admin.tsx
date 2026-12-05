import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { SALARY_RANGES } from "@creditpay/shared";
import { ApiError, call, staffToken } from "../api";
import { Logo } from "../brand/Logo";
import { onLink } from "../router";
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
      const result = await call<{ token: string; staff: { role: string } }>("POST", "/staff/login", { email, password });
      staffToken.set(result.token);
      sessionStorage.setItem(ROLES_KEY, JSON.stringify([result.staff.role]));
      onDone();
    } catch (caught) {
      setError((caught as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="form-page admin-login">
      <Logo height={27} motion="draw" />
      <h1>Staff sign-in</h1>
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
    </main>
  );
}

/* ---------------- Charts ---------------- */

/** Ranked bars of members. */
function BarList({ rows, label }: { rows: (Row & { label: string; sub?: string })[]; label: string }) {
  const max = Math.max(1, ...rows.map((row) => row.members));
  if (rows.length === 0) return <p className="empty">No sign-ups yet.</p>;
  return (
    <ol className="bars" aria-label={label}>
      {rows.map((row) => (
        <li key={`${row.label}|${row.sub ?? ""}`} tabIndex={0} data-tip={`${row.label}: ${number.format(row.members)} members`}>
          <span className="bar-label">
            {row.label}
            {row.sub && <small>{row.sub}</small>}
          </span>
          <span className="bar-track">
            {/* Nothing drawn for zero, so an empty row can't be read as a small amount. */}
            {row.members > 0 && <span className="bar bar-members" style={{ width: `${(row.members / max) * 100}%` }} />}
          </span>
          <span className="bar-value">
            {number.format(row.members)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Daily({ days }: { days: Summary["byDay"] }) {
  if (days.length === 0) return <p className="empty">No sign-ups yet.</p>;
  const recent = days.slice(-30);
  const max = Math.max(1, ...recent.map((day) => day.members));
  const label = (day: string) => new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  return (
    <figure className="daily">
      <div className="daily-plot" role="img" aria-label={`Sign-ups per day, last ${recent.length} days. Peak ${number.format(max)}.`}>
        <span className="daily-max">{number.format(max)}</span>
        {recent.map((day) => (
          <span key={day.day} className="daily-col" tabIndex={0} data-tip={`${label(day.day)}: ${number.format(day.members)} sign-ups`}>
            <i style={{ height: `${Math.max(2, (day.members / max) * 100)}%` }} />
          </span>
        ))}
      </div>
      <figcaption className="daily-axis">
        <span>{label(recent[0]!.day)}</span>
        <span>{label(recent.at(-1)!.day)}</span>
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
    <section className="panel">
      <h2>Notifications</h2>
      <p className="panel-lede">
        Sent by email (when an email service is set up) and by push to members who turned on notifications. Sending runs every
        minute in batches. All times are Lagos time (WAT).
      </p>
      {canNotify ? (
        <form className="campaign-form" onSubmit={(event) => event.preventDefault()}>
          <label>
            Message
            <select value={template} onChange={(event) => setTemplate(event.target.value as Campaign["template"])}>
              <option value="verify_reminder">{TEMPLATE_LABEL.verify_reminder}</option>
              <option value="launch_day">{TEMPLATE_LABEL.launch_day}</option>
            </select>
          </label>
          <p className="panel-lede">Goes to {AUDIENCE_LABEL.all.toLowerCase()}.</p>
          <label>
            Launch date and time, Lagos time (WAT)
            <input type="datetime-local" lang="en-GB" value={launch} onChange={(event) => setLaunch(event.target.value)} required />
          </label>
          <p className="campaign-when">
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
              <button className="btn" type="button" disabled={busy || !validLaunch} onClick={() => void review(false)}>
                {busy && !pending ? <Spinner /> : "Schedule…"}
              </button>
            )}
            <button className="btn btn-outline" type="button" disabled={busy || !validLaunch} onClick={() => void review(true)}>
              Send now…
            </button>
          </div>
        </form>
      ) : (
        <p className="panel-lede">Your role can view notifications but not send them.</p>
      )}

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
            <button className="btn btn-outline" type="button" onClick={() => setPending(null)}>
              Back
            </button>
            <button
              className={`btn${pending.now ? " btn-danger" : ""}`}
              type="button"
              disabled={busy || (pending.now && typed.trim().toUpperCase() !== "SEND")}
              onClick={() => void commit()}
            >
              {busy ? <Spinner /> : pending.now ? `Send to ${number.format(reach)} now` : "Schedule"}
            </button>
          </div>
        </Dialog>
      )}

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
    </section>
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
    setToken(null);
    setSummary(null);
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setSummary(await call<Summary>("GET", "/admin/waitlist/summary", undefined, token));
      setError("");
    } catch (caught) {
      const apiError = caught as ApiError;
      if (apiError.status === 401) signOut();
      else setError(apiError.status === 403 ? "Your account can't see the waitlist report." : apiError.message);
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

  return (
    <div className="admin">
      <header className="admin-bar">
        <a href="/" onClick={onLink}>
          <Logo height={24} />
        </a>
        <span className="admin-title">Waitlist</span>
        <div className="admin-actions">
          <button className="btn btn-small btn-outline" type="button" onClick={() => void load()}>
            Refresh
          </button>
          <button
            className="btn btn-small btn-outline"
            type="button"
            onClick={() => {
              setExportTyped("");
              setExporting(true);
            }}
            disabled={downloading || !summary}
          >
            {downloading ? <Spinner /> : (
              <>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />
                </svg>
                Export CSV
              </>
            )}
          </button>
          <button className="link" type="button" onClick={signOut}>
            Sign out
          </button>
        </div>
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
            <button className="btn btn-outline" type="button" onClick={() => setExporting(false)}>
              Cancel
            </button>
            <button className="btn" type="button" disabled={exportTyped.trim() !== String(summary.totals.members)} onClick={() => void download()}>
              Export
            </button>
          </div>
        </Dialog>
      )}

      {error && (
        <p className="form-error admin-error" role="alert">
          {error}
        </p>
      )}
      {!summary && !error && (
        <div className="page-loading" aria-busy="true">
          <Spinner />
        </div>
      )}

      {summary && (
        <main className="admin-main">
          <section className="tiles">
            {[
              { label: "Members", value: summary.totals.members },
              { label: "Joined through a referral", value: summary.totals.referred, note: pct(summary.totals.referred, summary.totals.members) },
              { label: "Launch alerts on", value: summary.totals.pushSubscribers },
              { label: "Signed up from outside Nigeria", value: summary.totals.outsideNigeria, note: "by IP address" },
              { label: "Unsubscribed from email", value: summary.totals.emailOptOuts },
            ].map((tile) => (
              <div className="tile" key={tile.label}>
                <p className="tile-label">{tile.label}</p>
                <p className="tile-value">{number.format(tile.value)}</p>
                {tile.note && <p className="tile-note">{tile.note}</p>}
              </div>
            ))}
          </section>

          <section className="panel">
            <h2>Sign-ups per day</h2>
            <Daily days={summary.byDay} />
          </section>

          <section className="panel">
            <h2>Monthly salary</h2>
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
          </section>

          <section className="panel">
            <h2>Where members live: states</h2>
            <BarList label="Members by state" rows={summary.byState.map((row) => ({ ...row, label: row.state }))} />
          </section>

          <div className="panel-pair">
            <section className="panel">
              <h2>Top cities and towns</h2>
                <BarList label="Members by city" rows={cities} />
            </section>
            <section className="panel">
              <h2>Top areas</h2>
                <BarList label="Members by area" rows={areas} />
            </section>
          </div>

          <section className="panel">
            <h2>Referral leaderboard</h2>
            <p className="panel-lede">
              Friends who joined with each member's link or code. Each one moves that
              member 100 places up the line. Ties go to whoever got there first. Top 50.
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Member</th>
                  <th>Location</th>
                  <th>Invites</th>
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
                {summary.topReferrers.map((row, index) => (
                  <tr key={row.code}>
                    <td>{index + 1}</td>
                    <td>
                      {row.name}
                      <small>
                        {row.userId} · code {row.code}
                      </small>
                    </td>
                    <td>
                      {row.city}, {row.state}
                    </td>
                    <td>{number.format(row.joined)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <Campaigns token={token} canNotify={canNotify} onSignOut={signOut} />

          <Members token={token} canRelease={canRelease} onSignOut={signOut} />

          <Activity token={token} />
        </main>
      )}
    </div>
  );
}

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
      <h2>Members and phones</h2>
      <p className="panel-lede">
        Each account works on one phone, and each phone holds one account. When someone loses or changes phones, check it's
        really them (they should message from the WhatsApp number on the account and tell you their User ID), release the old
        phone here, then send them the sign-in link on WhatsApp.
      </p>
      <form className="member-search" onSubmit={search}>
        <input
          type="search"
          placeholder="Email, phone, name or User ID"
          aria-label="Find a member"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button className="btn btn-small" type="submit" disabled={busy}>
          Find
        </button>
      </form>
      {error && <p className="field-error">{error}</p>}
      {rows && rows.length === 0 && <p className="panel-lede">No members match.</p>}
      {rows && rows.length > 0 && (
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
                      {row.device.label ?? "Registered"}
                      {row.device.since && <small>since {new Date(row.device.since).toLocaleDateString()}</small>}
                    </>
                  ) : (
                    <small>None. Next sign-in registers one</small>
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
            <button className="btn btn-outline" type="button" onClick={() => setReleasing(null)}>
              Cancel
            </button>
            <button
              className="btn btn-danger"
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
            <button className="btn btn-outline" type="button" onClick={() => void navigator.clipboard?.writeText(linkFor.link)}>
              Copy link
            </button>
            <a
              className="btn"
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
      <h2>Activity log</h2>
      <p className="panel-lede">Who exported data, sent or cancelled messages, released phones or made sign-in links. Latest 100.</p>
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
    </section>
  );
}
