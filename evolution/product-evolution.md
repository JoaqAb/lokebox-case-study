# Product evolution

Lokebox was first committed on 19 May 2026, and documented production usage begins in June 2026.
This is the timeline since.

Technical status snapshot: September 7, 2026.

The timeline includes retired and replaced capabilities to document how the product and
architecture changed over time.

---

## Stage 1: May 2026, first modules and a bot three days in

Income records, expense records, clients and suppliers, receivables and payables with a due-date
indicator, and a dashboard. Within the same week, a working Telegram bot capturing movements end
to end from a chat, and a visual identity.

The bot arrived on day three. Messaging was the first capture surface because that is where the
operational data already was.

## Stage 2: June 2026, production use and hardening

Production usage began with operating businesses. Multi-business support, invitations, a
permission model, RLS corrections, and the first round of cost control on the model calls.
WhatsApp arrived through the Meta Cloud API in the second week of June, alongside
phone-number-based identity and the constraints to keep it canonical.

Production usage introduced operational failures and data constraints that had not appeared during
development, and drove a focused hardening phase.

## Stage 3: June to July 2026, messaging-first self-service SaaS

The commercial direction was self-service. Built for it: conversational signup through the bot,
plan selection during onboarding, subscription infrastructure with a lifecycle, recurring payment
through Mercado Pago with a currency conversion job, read-only mode after a failed payment, and
entitlements derived from the selected plan.

The end-to-end subscription flow was technically verified and the lifecycle reached production.

## Stage 4: June to August 2026, bot architecture redesign

The original bot was an intent router that had grown by accretion. It was replaced, in a phased
migration, by the architecture that runs today: a pure core that makes decisions without accessing
external state, an effects shell that executes plans described as data, a single turn arbiter that
owns the question of whether this message answers the open question, and a deterministic policy
gate with a closed set of outcomes.

The migration closed with a permanent gate of twenty mandatory end-to-end cases and the purity
test that keeps the boundary from eroding.

## Stage 5: August 2026, the account, contract and capability model

The word "business" had been doing three jobs at once: the operational unit where movements are
booked, the isolation boundary, and the payer. For a single shop those coincide. For a company
with fifteen sites they do not.

Introduced: the account as the client company, the isolation boundary and the contract holder; the
unit as the operational level, with a per-account configurable label; and the movement hanging off
a unit. Every existing business was wrapped one-to-one in its own account, so nothing changed for
anyone already using the system.

In the same period, contracts became the commercial unit and capabilities became the entitlement
mechanism, replacing plan-derived entitlement.

## Stage 6: August 2026, the commercial pivot

On 6 and 7 August 2026 the commercial model changed: self-service subscriptions were replaced by
implementations. The unit sold became an implemented solution (assessment, configuration,
development of what is missing, opening balances, training, and an acceptance milestone) plus a
monthly maintenance fee, priced after a diagnosis rather than off a public list.

The change originated commercially, and its effect on the code was substantial: the self-service
acquisition path was retired rather than frozen, entitlement moved to contracts, and the panel
gained the surfaces needed to set up an account, its contract and its capabilities by hand.

## Stage 7: August to September 2026, the first implementation drives reusable capabilities

A fuel distribution business in Argentina became the first implementation. Its requirements drove a
set of operational capabilities that did not exist: current accounts with calculated balances,
payment allocation, cheque lifecycle, composed operations, cash boxes, counterparty aliases and
roles, attachments, account statement PDFs, group chat routing, and a reconciliation screen.

All of it was built into the shared platform. The implementation introduced no client-specific
runtime branches or production modules.

In the same window, the client-facing panel was consolidated: five separate screens that each
listed movements in a different cut were replaced by one ledger screen that is the only place a
movement is read and the only place one is entered.

## Stage 8: current snapshot, September 7, 2026

An operational platform in production, with internal tooling, and an active client implementation.
The account exists in production. Many of the new operational capabilities are built and deployed.
Opening-balance import and reconciliation against the client's previous source are in progress.

Three states are kept apart on purpose: deployed to production is not the same as activated by the
client, and neither is the same as an accepted implementation. At this snapshot the implementation
has not been accepted, because acceptance is the reconciliation, not a date.

---

## Legacy and replaced capabilities

| Capability | State | What replaced it |
| --- | --- | --- |
| Conversational signup through the bot | LEGACY | Account creation through the internal admin panel, and invitation links per person |
| Pre-account sandbox and demo mode | CURRENT CODE, PUBLIC SURFACE REPLACED | The code path still exists in the runtime; it is no longer a public acquisition surface |
| Automatic Mercado Pago signup and payment | LEGACY | Contracts priced per client and charged manually. The subscription lifecycle by date survives; the automatic acquisition path does not |
| Plan-derived capabilities | REPLACED | Contract-derived capabilities. Plans survive only as contract templates |
| First-generation intent router in the bot | REPLACED | Pure core, turn arbiter, deterministic policy, effects shell |
| Public self-service onboarding screens | REPLACED | Removed from the application, with a written record of what replaced each route. Old routes survive as redirects |
| Stored-balance account model | REPLACED | Balances calculated from committed rows, never stored, with an executable invariant check |
| Five separate movement screens | REPLACED | One ledger screen, the single place a movement is read or entered. Old routes redirect to it with their filter |
| Early group-chat design | DEFERRED, THEN REBUILT | Deferred in the plan-based era as a premium feature. Rebuilt from the current implementation's requirements as group routing on Telegram, enabled by capability |
| Proactive notifications | CURRENT | Daily summaries, due-date alerts, negative-close alerts, monthly summaries and inactivity alerts, driven by a declarative catalog that ties each notification to its template, required capability, opt-in preference and schedule |
| Business data export | CURRENT | An Edge Function that exports an account's data, part of the data portability commitment |

---

## Planned

Designed or decided, not built.

- **PLANNED:** client self-service for adding, removing and replacing their own users within a
  contracted seat limit. Today every user addition requires intervention, which is a known ceiling
  on how many clients one operator can carry.
- **PLANNED:** per-account bot channel configuration, with the shared bot as the default. Today
  there is one bot token and one WhatsApp number for everyone.
- **PLANNED:** consumption instrumentation per account. Today the system cannot say what a given
  account consumed, which is the missing input for usage-based pricing.
- **PLANNED:** client reports and dashboards over the new operational model: debt ageing, margin
  per operation, consolidated position, portfolio status.
- **PLANNED:** data import as a product capability. Today every new client starts at zero and the
  opening load is done with a structured template and an internal script.
