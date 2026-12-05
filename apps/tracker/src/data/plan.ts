/**
 * The launch plan, seeded from the foundation build and the specification roadmap.
 * Statuses are the honest state as of 2 December 2026: what exists in the repo, what is
 * next, and what is genuinely blocked on a decision or a third party.
 */

export const PLAN_START = "2026-11-30"; // Monday
export const PLAN_END = "2027-02-21"; // Sunday of launch week, so launch day is on the axis
export const LAUNCH_TARGET = "2027-02-15";

export type Status = "done" | "active" | "blocked" | "todo";

export type WorkstreamId =
  | "foundation"
  | "identity"
  | "vendors"
  | "money"
  | "repayments"
  | "operations"
  | "design";

export interface Workstream {
  id: WorkstreamId;
  name: string;
  short: string;
  hue: string;
}

export interface Task {
  id: string;
  title: string;
  workstream: WorkstreamId;
  start: string;
  end: string;
  status: Status;
  /** 0–100. Used for multi-week work; terminal states are forced to 0 or 100. */
  progress: number;
  owner: string;
  spec?: string;
  gate?: boolean;
  blocker?: string;
  detail: string;
  /** Personal working note, filled in through the detail panel. */
  note?: string;
}

export const WORKSTREAMS: Workstream[] = [
  { id: "foundation", name: "Foundation & platform", short: "Foundation", hue: "#2b5f8a" },
  { id: "identity", name: "Identity & credit", short: "Credit", hue: "#0f6b4f" },
  { id: "vendors", name: "Vendors & stores", short: "Vendors", hue: "#b7791f" },
  { id: "money", name: "Purchasing & payouts", short: "Payouts", hue: "#7a4f9e" },
  { id: "repayments", name: "Repayments & refunds", short: "Repayments", hue: "#0e7490" },
  { id: "operations", name: "Ops, security & compliance", short: "Ops", hue: "#a33a2b" },
  { id: "design", name: "Design & client PWAs", short: "Clients", hue: "#4a5568" },
];

export const TASKS: Task[] = [
  /* ---------------------------- Foundation ---------------------------- */
  {
    id: "FN-01",
    title: "Monorepo, Hono API, Postgres schema",
    workstream: "foundation",
    start: "2026-11-30",
    end: "2026-12-06",
    status: "done",
    progress: 100,
    owner: "You",
    spec: "§16 Dec",
    detail:
      "pnpm workspace, Hono on Workers, Drizzle schema with 35 tables, generated SQL migration, provider seams and deterministic mocks.",
  },
  {
    id: "FN-02",
    title: "Auth, sessions, RBAC, audit log",
    workstream: "foundation",
    start: "2026-11-30",
    end: "2026-12-08",
    status: "done",
    progress: 100,
    owner: "You",
    spec: "§3.4, §12",
    detail:
      "PBKDF2 password hashing, hashed session tokens, eight roles with server-side permission checks, audit rows written inside the same transaction as each mutation.",
  },
  {
    id: "FN-03",
    title: "Admin-only vendor creation + four-eyes settlement approval",
    workstream: "foundation",
    start: "2026-12-01",
    end: "2026-12-09",
    status: "done",
    progress: 100,
    owner: "You",
    spec: "§2.3, §2.4",
    detail:
      "Super-admin creation, append-only settlement accounts, verification then independent approval, supersede-plus-history on change.",
  },
  {
    id: "FN-04",
    title: "Development deployment on Cloudflare",
    workstream: "foundation",
    start: "2026-12-07",
    end: "2026-12-18",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§13",
    detail:
      "Hyperdrive configuration, dev secrets, wrangler environments, first deploy, smoke test against Neon.",
  },
  {
    id: "FN-05",
    title: "MFA and privileged session policy",
    workstream: "foundation",
    start: "2026-12-14",
    end: "2027-01-08",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§12",
    gate: true,
    detail:
      "TOTP for staff accounts, shorter lifetimes for admin sessions, re-authentication before settlement approval and credit adjustment.",
  },
  {
    id: "FN-06",
    title: "Design tokens from Figma frames",
    workstream: "foundation",
    start: "2026-12-07",
    end: "2026-12-18",
    status: "todo",
    progress: 0,
    owner: "You + UI/UX",
    detail:
      "The Figma file opens now (onboarding page); token values still have to be read out. Map the UI/UX file into CSS custom properties so the tracker and the three PWAs share one visual vocabulary.",
  },

  /* ---------------------------- Identity & credit ---------------------------- */
  {
    id: "ID-01",
    title: "Monnify BVN and NIN adapters",
    workstream: "identity",
    start: "2027-01-04",
    end: "2027-01-15",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§9.1",
    detail:
      "Adapter behind the identity seam, consent capture, verification references retained, raw identity numbers never stored.",
  },
  {
    id: "ID-02",
    title: "Employment and affordability capture",
    workstream: "identity",
    start: "2027-01-11",
    end: "2027-01-22",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§2.2",
    detail:
      "Employment record, monthly income, obligations, affordability calculation service with server-side validation.",
  },
  {
    id: "ID-03",
    title: "Credit application and officer decision workflow",
    workstream: "identity",
    start: "2027-01-11",
    end: "2027-01-29",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§2.3",
    detail:
      "Application states, reviewer queue, decision record with reason and policy reference, separation from identity results.",
  },
  {
    id: "ID-04",
    title: "Credit limit issuance with audit",
    workstream: "identity",
    start: "2027-01-18",
    end: "2027-01-29",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§2.3",
    detail:
      "Limit rows with effective windows and decision reference; position service and reservation logic already exist.",
  },
  {
    id: "ID-05",
    title: "Credit bureau enquiry",
    workstream: "identity",
    start: "2027-01-25",
    end: "2027-02-05",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§17",
    detail: "Provider selection still pending; adapter and consent wording needed before enquiry.",
  },

  /* ---------------------------- Vendors & stores ---------------------------- */
  {
    id: "VD-01",
    title: "Vendor status machine and bank boundary",
    workstream: "vendors",
    start: "2026-12-01",
    end: "2026-12-11",
    status: "done",
    progress: 100,
    owner: "You",
    spec: "§2.3, §4.1",
    detail:
      "Prospect through terminated, suspension cancels open requests, payout destination pinned at authorisation and revalidated.",
  },
  {
    id: "VD-02",
    title: "Real account-enquiry integration",
    workstream: "vendors",
    start: "2027-01-04",
    end: "2027-01-15",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§9.1",
    detail:
      "Confirm Monnify vendor account-enquiry coverage and commercial terms, then swap the mock for the real adapter.",
  },
  {
    id: "VD-03",
    title: "Store locations, GPS verification, directory",
    workstream: "vendors",
    start: "2026-12-14",
    end: "2027-01-15",
    status: "active",
    progress: 45,
    owner: "You",
    spec: "§8",
    detail:
      "Schema, nearby, directory and directions endpoints exist; still needed: admin verification step, opening hours.",
  },
  {
    id: "VD-04",
    title: "Vendor profile change requests",
    workstream: "vendors",
    start: "2027-01-18",
    end: "2027-01-22",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§2.5",
    detail:
      "Vendors request profile edits; sensitive settlement fields excluded by construction and routed through admin approval.",
  },

  /* ---------------------------- Purchasing & payouts ---------------------------- */
  {
    id: "MO-01",
    title: "Purchase request, QR token, expiry",
    workstream: "money",
    start: "2026-12-01",
    end: "2026-12-10",
    status: "done",
    progress: 100,
    owner: "You",
    spec: "§5.1",
    detail: "Hashed QR token, short expiry, vendor-scoped lookup, cancellation, suspension cleanup.",
  },
  {
    id: "MO-02",
    title: "Customer authorisation and credit reservation",
    workstream: "money",
    start: "2026-12-02",
    end: "2026-12-11",
    status: "done",
    progress: 100,
    owner: "You",
    spec: "§5.1, §6.4",
    detail:
      "Self-only authorisation, amount match, idempotency key, row-locked reservation, vendor and bank revalidation inside one transaction.",
  },
  {
    id: "MO-03",
    title: "Payout service with idempotent transfers",
    workstream: "money",
    start: "2026-12-02",
    end: "2026-12-12",
    status: "done",
    progress: 100,
    owner: "You",
    spec: "§4.3, §5.3",
    detail:
      "One transfer per transaction, signed deduplicated webhooks, pending-is-not-failed, ledger posting only on confirmation, release on failure.",
  },
  {
    id: "MO-04",
    title: "Transfer provider selection and adapter",
    workstream: "money",
    start: "2026-12-07",
    end: "2027-01-15",
    status: "blocked",
    progress: 0,
    owner: "You + business",
    spec: "§9.2",
    gate: true,
    blocker: "Provider not chosen. The worker refuses to run a non-mock payout path.",
    detail:
      "Evaluate Nigerian transfers, beneficiary validation, status verification, webhooks, reconciliation reports, reversal support.",
  },
  {
    id: "MO-05",
    title: "Staging payout integration and webhook soak",
    workstream: "money",
    start: "2027-01-18",
    end: "2027-02-05",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§9.2",
    detail:
      "Sandbox credentials per environment, retry behaviour, late webhook recovery, provider statement reconciliation dry run.",
  },
  {
    id: "MO-06",
    title: "Handover confirmation and dispute intake",
    workstream: "money",
    start: "2027-02-01",
    end: "2027-02-10",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "ADR-0001",
    detail:
      "Vendor handover confirmation exists; still needed: AWAITING_HANDOVER completion job, dispute window, customer intake path, freeze rules while a dispute is open.",
  },

  /* ---------------------------- Repayments & refunds ---------------------------- */
  {
    id: "RP-01",
    title: "Repayment provider and schedule model",
    workstream: "repayments",
    start: "2027-01-11",
    end: "2027-01-29",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§2.6",
    detail:
      "Provider selection, due dates, partial repayment policy, schedule generation from credit product rules.",
  },
  {
    id: "RP-02",
    title: "Repayment webhook and ledger posting",
    workstream: "repayments",
    start: "2027-01-25",
    end: "2027-02-05",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§6.5",
    detail:
      "Server-verified confirmation before recognising payment, duplicate prevention, repayment clearing journal.",
  },
  {
    id: "RP-03",
    title: "Refund and reversal flows",
    workstream: "repayments",
    start: "2027-02-01",
    end: "2027-02-10",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§5.3",
    detail:
      "Refund approval with four eyes, vendor receivable, limit restoration only on confirmed refund, linked journals.",
  },
  {
    id: "RP-04",
    title: "Reconciliation runner and exception queue",
    workstream: "repayments",
    start: "2027-02-01",
    end: "2027-02-12",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§6.6",
    gate: true,
    detail:
      "Scheduled comparison of provider statements to transfers and repayments, discrepancy items, resolution workflow.",
  },

  /* ---------------------------- Ops, security & compliance ---------------------------- */
  {
    id: "OP-01",
    title: "Accountant review of the chart of accounts",
    workstream: "operations",
    start: "2026-12-14",
    end: "2027-01-15",
    status: "todo",
    progress: 0,
    owner: "You + accountant",
    spec: "§6.3",
    gate: true,
    detail:
      "Confirm the receivable/payable/clearing structure matches the legal characterisation of the vendor transfer.",
  },
  {
    id: "OP-02",
    title: "SMS and transactional email",
    workstream: "operations",
    start: "2027-01-18",
    end: "2027-02-05",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§9.3, §9.4",
    detail:
      "Termii adapter, template registry, dedupe keys, retries on a queue, delivery status recorded per notification.",
  },
  {
    id: "OP-03",
    title: "Rate limiting, secrets, logging",
    workstream: "operations",
    start: "2027-01-25",
    end: "2027-02-08",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§12",
    detail:
      "Cloudflare rate limiting on auth and money routes, secret rotation, structured logs without PII, CORS allowlist.",
  },
  {
    id: "OP-04",
    title: "Backup and restore drill",
    workstream: "operations",
    start: "2027-02-08",
    end: "2027-02-12",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§14.18",
    gate: true,
    detail: "Restore a production-shaped snapshot into staging, verify ledger totals and referential integrity.",
  },
  {
    id: "OP-05",
    title: "Security review and fixes",
    workstream: "operations",
    start: "2027-02-01",
    end: "2027-02-12",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§12",
    gate: true,
    detail:
      "Authorisation matrix review, IDOR checks, webhook replay, settlement boundary tests, dependency audit.",
  },
  {
    id: "OP-06",
    title: "Load test to 10,000 customers",
    workstream: "operations",
    start: "2027-02-08",
    end: "2027-02-12",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§1.1",
    detail: "Authorisation hot path, connection pool behaviour through Hyperdrive, queue backpressure.",
  },
  {
    id: "OP-07",
    title: "Legal classification and vendor agreement",
    workstream: "operations",
    start: "2026-12-07",
    end: "2027-01-30",
    status: "blocked",
    progress: 0,
    owner: "Counsel",
    spec: "§17",
    gate: true,
    blocker: "Requires legal assessment of the credit facility and vendor settlement arrangement.",
    detail:
      "Determines whether the payout is settlement, disbursement or another arrangement, and therefore the ledger and contracts.",
  },
  {
    id: "OP-08",
    title: "Incident runbook and on-call",
    workstream: "operations",
    start: "2027-02-08",
    end: "2027-02-12",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§13",
    detail:
      "Stuck transfer playbook, provider outage, reconciliation escalation, customer communication templates.",
  },
  {
    id: "OP-09",
    title: "Controlled pilot onboarding",
    workstream: "operations",
    start: "2027-02-12",
    end: "2027-02-15",
    status: "todo",
    progress: 0,
    owner: "You + ops",
    spec: "§16 Mar",
    gate: true,
    detail: "Small cohort, manual review of every transaction, daily reconciliation, then widen.",
  },

  /* ---------------------------- Design & client PWAs ---------------------------- */
  {
    id: "DS-01",
    title: "Figma frames for the three PWAs",
    workstream: "design",
    start: "2026-12-01",
    end: "2027-01-09",
    status: "active",
    progress: 20,
    owner: "UI/UX",
    detail:
      "Customer onboarding is ready (2 Dec, 30 exported screens): splash, intro, personal details, BVN/NIN, OTP, login details, payment PIN, with error states. Still to come: customer dashboard and purchase, vendor, admin.",
  },
  {
    id: "DS-02",
    title: "Customer PWA: shell and purchase flow",
    workstream: "design",
    start: "2027-01-11",
    end: "2027-02-05",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§2.7",
    detail:
      "Installable PWA (manifest, service worker); no native apps. Screens come from the UI/UX designer. The onboarding frames need API work first: payment PIN, a real OTP check and User ID login do not exist yet. Auth, dashboard, store directory and directions, QR scan and authorisation, receipts, repayment screens.",
  },
  {
    id: "DS-03",
    title: "Vendor PWA: dashboard shell",
    workstream: "design",
    start: "2027-01-11",
    end: "2027-02-05",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§2.5",
    detail:
      "Installable PWA (manifest, service worker); no native apps. Screens come from the UI/UX designer. Purchase request creation with QR display, authorisation status, transfers, settlement information read-only.",
  },
  {
    id: "DS-04",
    title: "Admin PWA: console shell",
    workstream: "design",
    start: "2027-01-18",
    end: "2027-02-10",
    status: "todo",
    progress: 0,
    owner: "You",
    spec: "§3.3",
    detail:
      "Installable PWA (manifest, service worker); no native apps. Screens come from the UI/UX designer. Vendor queue and verification, credit review, transfer monitoring, ledger inspection, audit search.",
  },
];

export const STATUS_LABEL: Record<Status, string> = {
  done: "Done",
  active: "In progress",
  blocked: "Blocked",
  todo: "Not started",
};
