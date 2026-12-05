import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { SALARY_RANGES } from "@creditpay/shared";
import { ApiError, call, staffToken } from "../api";
import { Logo } from "../brand/Logo";
import { onLink } from "../router";
import { Field, Spinner } from "../ui";

interface Row {
  members: number;
  verified: number;
}
interface Summary {
  totals: {
    members: number;
    emailVerified: number;
    phoneVerified: number;
    verified: number;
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
  topReferrers: { name: string; code: string; userId: string; state: string; city: string; joined: number; pending: number }[];
}
interface Campaign {
  id: string;
  template: "verify_reminder" | "launch_day";
  audience: "all" | "unverified";
  launchAt: string;
  sendAt: string;
  status: "SCHEDULED" | "SENDING" | "SENT" | "CANCELLED";
  deliveries: Record<string, Record<string, number>>;
}

const TEMPLATE_LABEL = { verify_reminder: "48 hours before launch", launch_day: "Launch day announcement" };
const AUDIENCE_LABEL = { all: "Everyone on the list", unverified: "Only members who haven't confirmed their email" };

const ROLES_KEY = "creditpay.staff.roles";
const storedRoles = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(ROLES_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

const number = new Intl.NumberFormat("en-NG");
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(iso));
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
            <span className="bar bar-members" style={{ width: `${(row.members / max) * 100}%` }} />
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

function toLocalInput(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function Campaigns({ token, canNotify, onSignOut }: { token: string; canNotify: boolean; onSignOut: () => void }) {
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [template, setTemplate] = useState<Campaign["template"]>("verify_reminder");
  const [audience, setAudience] = useState<Campaign["audience"]>("all");
  const [launch, setLaunch] = useState(() => {
    const date = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
    date.setHours(9, 0, 0, 0);
    return toLocalInput(date);
  });
  const [sendNow, setSendNow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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

  const launchAt = new Date(launch);
  const sendAt = sendNow || template === "launch_day" ? new Date() : new Date(launchAt.getTime() - 48 * 60 * 60 * 1000);
  const sendInPast = !sendNow && template === "verify_reminder" && sendAt.getTime() < Date.now();

  async function schedule(event: FormEvent) {
    event.preventDefault();
    if (Number.isNaN(launchAt.getTime())) {
      setError("Choose the launch date and time");
      return;
    }
    const sendsNow = sendNow || template === "launch_day" || sendInPast;
    const message = sendsNow
      ? `Send "${TEMPLATE_LABEL[template]}" to ${AUDIENCE_LABEL[audience].toLowerCase()} now?`
      : `Schedule "${TEMPLATE_LABEL[template]}" for ${when(sendAt.toISOString())}?`;
    if (!window.confirm(message)) return;
    setBusy(true);
    setError("");
    try {
      await call(
        "POST",
        "/admin/waitlist/campaigns",
        { template, audience, launchAt: launchAt.toISOString(), ...(sendsNow ? {} : { sendAt: sendAt.toISOString() }) },
        token,
      );
      await load();
    } catch (caught) {
      setError((caught as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>Notifications</h2>
      <p className="panel-lede">Sent by email and, where members turned on alerts, push. Sending runs every minute in batches.</p>
      {canNotify ? (
        <form className="campaign-form" onSubmit={schedule}>
          <label>
            Message
            <select value={template} onChange={(event) => setTemplate(event.target.value as Campaign["template"])}>
              <option value="verify_reminder">{TEMPLATE_LABEL.verify_reminder}</option>
              <option value="launch_day">{TEMPLATE_LABEL.launch_day}</option>
            </select>
          </label>
          <label>
            Send to
            <select value={audience} onChange={(event) => setAudience(event.target.value as Campaign["audience"])}>
              <option value="all">{AUDIENCE_LABEL.all}</option>
              <option value="unverified">{AUDIENCE_LABEL.unverified}</option>
            </select>
          </label>
          <label>
            Launch date and time (your time zone)
            <input type="datetime-local" value={launch} onChange={(event) => setLaunch(event.target.value)} required />
          </label>
          {template === "verify_reminder" && (
            <label className="inline">
              <input type="checkbox" checked={sendNow} onChange={(event) => setSendNow(event.target.checked)} />
              Send now instead of 48 hours before launch
            </label>
          )}
          <p className="campaign-when">
            {template === "launch_day" || sendNow || sendInPast
              ? "Sends as soon as you confirm."
              : `Sends ${when(sendAt.toISOString())} (Lagos time).`}
            {sendInPast && " The 48-hour point has already passed."}
          </p>
          {error && <p className="field-error">{error}</p>}
          <button className="btn" type="submit" disabled={busy}>
            {busy ? <Spinner /> : template === "launch_day" || sendNow || sendInPast ? "Send" : "Schedule"}
          </button>
        </form>
      ) : (
        <p className="panel-lede">Your role can view notifications but not send them.</p>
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
                      if (!window.confirm("Cancel this message?")) return;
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
          <button className="btn btn-small btn-dark" type="button" onClick={download} disabled={downloading}>
            {downloading ? <Spinner /> : "Download CSV"}
          </button>
          <button className="link" type="button" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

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
              { label: "Email confirmed", value: summary.totals.verified, note: pct(summary.totals.verified, summary.totals.members) },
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
                  ...(summary.bySalary.find((row) => row.salary === range.value) ?? { members: 0, verified: 0 }),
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
              Friends who joined with each member's link or code and confirmed their email. Each one moves that
              member 100 places up the line. Ties go to whoever got there first. Top 50.
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Member</th>
                  <th>Location</th>
                  <th>Confirmed invites</th>
                  <th>Waiting to confirm</th>
                </tr>
              </thead>
              <tbody>
                {summary.topReferrers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty">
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
                    <td>{number.format(row.pending)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <Campaigns token={token} canNotify={canNotify} onSignOut={signOut} />

          <Members token={token} canRelease={canRelease} onSignOut={signOut} />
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

  async function release(member: FoundMember) {
    if (
      !window.confirm(
        `Release ${member.fullName}'s phone? They'll be signed out there. The next phone that opens their emailed sign-in link becomes their device.`,
      )
    )
      return;
    try {
      await call("POST", `/admin/waitlist/members/${member.id}/release-device`, undefined, token);
      await search();
    } catch (caught) {
      setError((caught as ApiError).message);
    }
  }

  return (
    <section className="panel">
      <h2>Members and phones</h2>
      <p className="panel-lede">
        Each account works on one phone, and each phone holds one account. When someone loses or changes phones, release
        their old one here, then ask them to sign in on the new phone.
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
                    <button className="link" type="button" onClick={() => void release(row)}>
                      Release phone
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
