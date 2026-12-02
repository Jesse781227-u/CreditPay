# CreditPay — closed-loop purchasing credit platform

A purchasing-credit platform for Nigerian salary earners. Approved customers buy **in person**
at approved physical stores; the platform pays the vendor's **verified settlement account** and
records the customer's obligation. There is no marketplace, no catalogue, no cart and no cash
withdrawal path.

This repository is the foundation slice described in the project specification: the financial
core, the administrative vendor lifecycle and the customer purchase flow, with the critical
controls covered by tests.

---

## The decision that shaped the state machine

[ADR-0001](docs/architecture/ADR-0001-vendor-payout-timing.md) resolves the open question about
payout timing:

> **The vendor is paid when the customer authorises. Handover is tracked separately.**

```
CREATED -> AWAITING_CUSTOMER -> CUSTOMER_AUTHORISED -> CREDIT_RESERVED
        -> TRANSFER_PENDING -> TRANSFER_CONFIRMED -> AWAITING_HANDOVER -> COMPLETED
```

`TRANSFER_CONFIRMED` (money moved) and `COMPLETED` (goods handed over) are deliberately
different states. Paying only after a vendor "confirms the sale" would let the customer leave
with goods while the vendor simply never confirms — the platform would owe an unpaid vendor with
no money trail to reverse. Paying at authorisation keeps one consent event, one transfer and one
audit trail; the residual delivery risk is handled by the handover window, dispute state and
refunds as **new, linked journals** (never by editing the original).

---

## What is implemented

| Area | Status |
| --- | --- |
| pnpm monorepo, shared domain package, Drizzle schema (36 tables), SQL migration | Done |
| Double-entry ledger, balanced journals, per-customer receivables, derived balances | Done |
| Admin-only vendor creation, business verification, settlement-account verification & approval (four eyes) | Done |
| Append-only settlement-account changes with supersede + history | Done |
| Vendor purchase requests with hashed QR token and short expiry | Done |
| Customer authorisation: amount match, self-only, idempotent, credit reservation under row lock | Done |
| Vendor payout pinned to the approved settlement account, revalidated before transfer | Done |
| Signed, deduplicated provider webhooks; pending ≠ failed; late confirmation | Done |
| Ledger posting on confirmation, reservation consumption, failure release | Done |
| Customer/vendor/admin/API routes, RBAC, audit log, session auth | Done |
| Customer PWA: onboarding (details, BVN/NIN, OTP, password, PIN) | Done on mock providers |
| Customer PWA beyond onboarding, vendor and admin PWAs (no native apps) | Not started |
| Identity/employment/credit-application workflows | Schema only |
| Repayments, refunds, reconciliation runs | Schema only (services next) |

### Modules

```
apps/api/src/
  middleware/   auth, RBAC, error shape, request ids
  services/     auth, credit, ledger, vendors, purchases, transfers, audit
  integrations/ payments + identity provider seams and deterministic mocks
  routes/       auth, customer, vendor, admin, directory, internal, webhooks
packages/shared/   money (kobo only), states, RBAC, zod schemas, masking
packages/database/ Drizzle schema, generated SQL migration
```

---

## Financial invariants enforced in code and tests

1. **Money is integer kobo.** No floats anywhere; naira parsing is string-based.
2. **Every journal balances.** `postJournal` refuses anything else; every transaction reads
   `debit_total = credit_total = 0` difference in tests.
3. **Balances are derived, never stored mutable.** `available = limit − outstanding − reserved`,
   where outstanding comes from ledger entries and reserved from live reservations.
4. **One authorisation, one transaction.** `transactions.idempotency_key` is unique; a replay
   returns the original row.
5. **One transaction, one transfer.** `vendor_transfers.transaction_id` is unique; a second
   initiation returns the existing transfer and never calls the provider again.
6. **Pending is not failure.** A provider timeout leaves the transfer `PENDING`; only a signed
   provider verdict or reconciliation moves it.
7. **Destination is never client-supplied.** The transfer body names a transaction id only; the
   bank account is loaded from the pinned, approved settlement record and revalidated.
8. **Webhooks are at-least-once.** `(provider, provider_event_id)` is unique; duplicates are
   acknowledged and ignored.
9. **Settlement changes need two people.** The approver must differ from both the verifier and
   the creator; the previous account is superseded, never overwritten.

---

## Running it

Prerequisites: Node 22+ (this repo was verified on Node 24), pnpm 9, PostgreSQL for local dev
(Neon, Docker, or any Postgres 15+).

```bash
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # fill secrets
pnpm --filter @creditpay/database db:generate      # regenerate SQL after schema edits
pnpm --filter @creditpay/api test                  # vitest + PGlite (no server needed)
pnpm --filter @creditpay/api dev                   # wrangler dev
```

Tests create an in-process Postgres with [PGlite](https://pglite.dev), apply the generated
migration, and exercise the real Hono routes and services. No external services are contacted;
the payment and identity providers are scripted mocks.

### Environment

| Variable | Purpose |
| --- | --- |
| `HYPERDRIVE` | Cloudflare Hyperdrive binding (production/development) |
| `BANK_ENCRYPTION_KEY` | base64 32-byte AES-256-GCM key for account numbers |
| `INTERNAL_SERVICE_SECRET` | shared secret for `POST /internal/transfers/vendor` |
| `TRANSFER_WEBHOOK_SECRET` | HMAC secret for transfer webhooks |
| `PAYMENTS_PROVIDER` | `mock` until a transfer provider is contracted |

`PAYMENTS_PROVIDER` must be `mock` right now: the worker refuses to start otherwise rather than
shipping an uncontracted payout path.

---

## Customer PWA

```bash
pnpm --filter @creditpay/api dev:local       # API on :8787, in-memory, prints OTP codes
pnpm --filter @creditpay/customer dev        # http://127.0.0.1:4318
pnpm --filter @creditpay/customer build      # then `preview` to test install and offline
```

`apps/customer` is the designer's onboarding flow. The server enforces the step order and only
creates the user at the last step. BVN and NIN are never stored. The mock identity provider
rejects numbers starting `000`; mock identity and SMS are refused when `ENVIRONMENT` is
`production`. Colours, sizes and spacing are tokens in `apps/customer/src/styles.css`.

---

## Launch tracker

`apps/tracker` is a local planning surface for the December 2026 → 15 February 2027 build
window, seeded with the real state of this repository.

```bash
pnpm --filter @creditpay/tracker dev     # http://localhost:4317 (hot reload)
pnpm --filter @creditpay/tracker build   # static bundle in apps/tracker/dist
pnpm --filter @creditpay/tracker start   # serve the built bundle on :4317
```

- **Timeline** — workstreams across twelve weeks, with today and launch-day lines and gate dots.
- **Board** — not started / in progress / blocked / done.
- **Launch gates** — the eight conditions that must be closed before controlled onboarding, with
  a go / no-go verdict.
- **Schedule** (sidebar) — overdue, late-start, due-soon and past-launch items.
- Click any row or card to set status, progress, dates, owner, blocker and a working note, or use
  **Add item**. Setting progress to 100% marks an item done.
- Changes are saved to `apps/tracker/data/tracker-state.json`, shared by `dev` and `start`. If the
  server is unreachable, edits wait in the browser and are sent when it is back. **Export JSON**
  and **Import** move snapshots; **Reset** restores the seed and keeps a `.before-reset` copy.
- `pnpm --filter @creditpay/tracker test` runs its tests; `smoke` checks a running server.

Design handoff: every colour, radius and spacing decision is a CSS custom property at the top
of `apps/tracker/src/styles.css`. When the Figma file is shared, only that token block needs to
change — components reference tokens, not raw values.

---

## API (prefix `/api/v1`)

**Auth** — `POST /auth/login` (User ID or email), `/auth/logout`
**Onboarding** — `POST /onboarding`, `GET /onboarding`, `POST /onboarding/identity`,
`/onboarding/otp/resend`, `/onboarding/otp/verify`, `/onboarding/complete`
**Customer** — `GET /customers/me`, `/customers/me/dashboard`, `/customers/me/transactions`,
`/customers/me/repayments`; `POST /purchases/authorise`; `GET /purchases/:id`, `/purchases`
**Vendor** — `GET /vendor/profile`, `/vendor/transactions`, `/vendor/transfers`;
`POST /vendor/purchase-requests`; `GET /vendor/purchase-requests/:id`;
`POST /vendor/purchase-requests/:id/cancel`; `POST /vendor/transactions/:id/handover`
**Admin** — `/admin/vendors` (create is super-admin only), approve / activate / suspend /
terminate, `/admin/vendors/:id/verify-business`, `/verify-bank-account`,
`/approve-bank-account`, `/bank-accounts` (proposal), `/verification-history`,
`/admin/transfers`
**Directory** — `GET /vendors`, `/vendors/nearby`, `/vendors/:id`, `/vendors/:id/directions`
**Service** — `POST /internal/transfers/vendor` (secret header), `POST /webhooks/transfers/:provider`

Errors are uniform: `{"error":{"code":"INSUFFICIENT_CREDIT","message":"...","details":{...}}}`.

---

## Test coverage map (specification §14)

| # | Scenario | Where |
| --- | --- | --- |
| 1 | Expired purchase request | `purchases.test.ts` |
| 2 | Insufficient credit | `purchases.test.ts` |
| 3 | Suspended vendor | `purchases.test.ts`, `transfers.test.ts` |
| 4 | Unverified settlement account | `purchases.test.ts`, `security.test.ts` |
| 5 | Vendor tries to change bank account | `security.test.ts` (no route, four-eyes) |
| 6 | Two purchases against one balance | `purchases.test.ts` (sequential double-spend) |
| 8 | Request expires | `purchases.test.ts` |
| 9 | Provider rejects transfer | `transfers.test.ts` |
| 10 | Transfer stays pending | `transfers.test.ts` |
| 11 | Late webhook confirms | `transfers.test.ts` |
| 12 | Duplicate webhook | `transfers.test.ts` |
| 13 | Duplicate authorisation | `purchases.test.ts` |
| 14 | Vendor suspended mid-transaction | `transfers.test.ts` |

Not yet covered: customer decline UI, repayment success, refund initiation, reconciliation
discrepancy, backup restore (§14.7, 15–18). The schema and state machine already carry those
states.

> **Concurrency note:** PGlite is a single-connection database, so the "two purchases at once"
> case is asserted sequentially here. The guard itself is `SELECT … FOR UPDATE` on
> `credit_accounts`; the parallel version should run in CI against a real Postgres service
> container.

---

## Deliberate boundaries

- **No public vendor registration.** The only vendor-creation route is
  `POST /admin/vendors`, guarded by `super_admin` **and** the `vendor.create` permission.
- **No vendor write path to settlement details.** The dashboard can request a profile change;
  settlement rows are only created by `proposeBankAccountChange` and activated by
  `approveBankAccount`.
- **No arbitrary beneficiary endpoint.** `POST /internal/transfers/vendor` takes a transaction id,
  not an account number.
- **No stored "wallet balance".** Everything the customer app shows is derived on read.
- **No editing financial history.** Reversals and refunds are new journals linked to the
  original (`reversal_of_journal_id`, `refund_id`).

---

## Known gaps / next steps

1. **Transfer provider selection** remains an open business decision; the `PaymentProvider`
   seam is ready for a Monnify/Paystack/Flutterwave-class adapter once contracted.
2. **Repayments** need a provider, a schedule model and a webhook flow (schema is in place).
3. **Refunds and disputes** need the handover window job and a finance approval flow.
4. **Reconciliation** needs a scheduled runner comparing provider statements to
   `vendor_transfers`, writing `reconciliation_items`.
5. **Identity and credit** modules need Monnify BVN/NIN calls, consent capture and the
   credit-officer decision workflow.
6. **Frontends** (customer, vendor, admin) are not built yet.
7. **Operational hardening**: rate limiting (Cloudflare binding), MFA for staff, secret rotation,
   backup/restore drill, CORS allowlist for production.

### A note on the specification text

Sections 2.4–2.5 of the merged document still describe a product catalogue, basket and online
checkout. Those contradict §1.1, §2.2 and §18 of the same document (physical stores, no
catalogue). This implementation follows the physical-store model; the catalogue sections should
be deleted so the spec has one reading.
