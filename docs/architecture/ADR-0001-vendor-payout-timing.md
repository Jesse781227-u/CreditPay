# ADR-0001 — Vendor payout timing: pay at customer authorisation, complete at handover

- **Status:** Accepted (pending confirmation of the vendor agreement wording)
- **Date:** 2026-12-02
- **Deciders:** Product, Engineering, Finance
- **Supersedes:** the open question in §17 of the foundation specification
  ("whether the vendor receives the transfer immediately after the customer approves
  the purchase, or whether the transfer happens after an additional confirmation at the
  store")

## Context

The purchase flow has exactly one moment where the customer is known to be present, has
seen the amount and has expressed intent: the in-store authorisation. Any state after
that point is either (a) money movement or (b) physical handover of goods.

The specification asks us to choose between:

1. **Pay on authorisation** — the platform transfers to the verified vendor account as
   soon as the customer authorises, before or while goods are handed over.
2. **Pay on store confirmation** — the vendor marks the sale as handed over, and only
   then is the transfer initiated.

Both are implementable, but they fail in opposite directions.

## Decision

**Pay on customer authorisation. Model handover separately from payment.**

1. `CUSTOMER_AUTHORISED` immediately reserves credit, and the transfer is initiated in
   the same orchestration step. There is no second approval gate before money moves.
2. The transaction is **not** considered complete when the transfer confirms. It enters
   `AWAITING_HANDOVER` and becomes `COMPLETED` when:
   - the vendor confirms handover in the dashboard, or
   - the handover window (default 24h) elapses without a customer dispute.
3. A customer-raised dispute during the handover window freezes completion and opens the
   refund path; it does not reverse a confirmed transfer.
4. Refunds, reversals and chargebacks are **separate financial operations** linked to the
   original transaction. The original journal is never mutated or deleted.

### Resulting state machine

```
CREATED -> AWAITING_CUSTOMER -> CUSTOMER_AUTHORISED -> CREDIT_RESERVED
        -> TRANSFER_PENDING -> TRANSFER_CONFIRMED -> AWAITING_HANDOVER -> COMPLETED
```

Terminal side branches: `EXPIRED`, `CANCELLED`, `TRANSFER_FAILED`, `DISPUTED`,
`REFUNDED`, `PARTIALLY_REFUNDED`.

`TRANSFER_CONFIRMED` and `AWAITING_HANDOVER` are distinct states on purpose: the money
has moved, but the customer has not yet received the goods. Treating those as the same
state is what makes refund handling ambiguous.

## Why not "pay after store confirmation"

- **The confirmation is controlled by the party that benefits from not confirming.** The
  customer can leave with goods; the vendor then never presses confirm, and the platform
  owes a vendor it cannot verify was paid for anything. The unpaid-vendor dispute is
  worse than a paid-but-undelivered dispute because there is no money trail to reverse.
- **It creates a second authorisation ceremony with no new information.** The customer
  approved a specific amount with a specific vendor seconds earlier, in person. A second
  click adds a failure mode (vendor forgets, phone dies, staff handover) without adding
  a control.
- **It leaves the credit reserved for an unbounded period.** The purchase is economically
  complete at authorisation; the customer's available credit must reflect that.

## Why not "treat TRANSFER_CONFIRMED as COMPLETED"

- The vendor's transfer can confirm before goods change hands (bank rails are faster than
  a queue at the counter). If the customer never receives the goods, the platform needs a
  named state to hold the case, a deadline, and a refund path. `COMPLETED` must mean
  "goods and money both settled".

## Consequences

**Positive**

- One customer consent event, one transfer, one audit trail.
- Refund/dispute logic has a well-defined anchor (`AWAITING_HANDOVER`) and a deadline.
- Credit availability updates in the same second the customer approves, so a customer
  cannot double-spend at two stores by racing the handover.

**Negative / mitigations**

- The platform carries delivery risk between transfer confirmation and handover.
  Mitigation: vendor agreement defines handover obligation; the 24h window is short; a
  confirmed non-delivery leads to vendor suspension and a refund debit against the
  vendor's next settlement.
- Vendor payout is irreversible on most Nigerian rails. Mitigation: refunds are posted as
  a receivable against the vendor (`VENDOR_RECEIVABLE`) and netted from future
  settlements, not silently absorbed.
- Requires a handover-confirmation UI and a dispute intake path in both apps.

## Refund handling under this decision

| Scenario | Financial treatment |
| --- | --- |
| Customer disputes before handover | Transaction -> `DISPUTED`; no ledger change yet; refund decision by ops |
| Refund approved, transfer confirmed | New refund journal: Dr `VENDOR_RECEIVABLE`, Cr `CUSTOMER_RECEIVABLE`; credit limit restored only when the refund is confirmed |
| Transfer failed before money moved | Reservation released, transaction -> `TRANSFER_FAILED`; no ledger entry ever existed |
| Transfer confirmed, then provider reverses | Refund of the reversal + `VENDOR_RECEIVABLE`; transaction remains `TRANSFER_CONFIRMED` and is flagged |

The ledger therefore never needs to "undo" anything. Every correction is a new, linked,
balanced journal.

## Open follow-ups

- Exact handover window length (24h proposed) must be written into the vendor agreement.
- Whether a customer can dispute after `COMPLETED` (proposed: yes, within 7 days, as a
  support-led refund, not a state transition).
- Whether partial refunds are allowed in v1 (schema supports them; product policy TBD).
