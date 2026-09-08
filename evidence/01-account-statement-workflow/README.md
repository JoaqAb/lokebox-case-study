# Evidence 01: end-to-end account statement workflow

A request typed into a chat produces a numbered, stored, auditable PDF that a person can forward.

The workflow crosses the conversational surface, authorization, concurrency control, deterministic
rendering, private storage and audit.

---

## The operational problem

A distributor sends account statements to its counterparties. Before Lokebox, that meant opening a
spreadsheet with balances dependent on formulas that could be invalidated by row changes, and
copying the movements of the period into a document.

Two failure modes come with that: the number in the document can disagree with the number in the
system, and once the document is out there is no record of what it said, so a disagreement two
months later has no arbiter.

The requirement was therefore not "generate a PDF". It was: the number in the document must be the
same number the system derives, and the emission must be a recorded fact.

## The path

```mermaid
sequenceDiagram
    participant U as User (chat or web)
    participant B as Bot runtime / web app
    participant F as Edge Function
    participant DB as PostgreSQL
    participant S as Private storage

    U->>B: Request a statement for a counterparty and period
    B->>F: position id, period start, period end, origin
    F->>DB: Resolve unit and account from the position
    F->>DB: Check the capability for this unit
    Note over F: No capability, no emission
    F->>DB: Opening balance = balance as of (period start - 1 day)
    F->>DB: Closing balance = balance as of period end
    F->>DB: Movements of the period, with their sign
    F->>DB: Allocate correlative number (upsert and return)
    F->>S: Upload the rendered object
    F->>DB: Insert file record and emission record
    F-->>B: file id, number, signed URL, original name
    B-->>U: Document delivered in the channel
```

## Design decisions

### Authorization happens before a number is allocated

The order matters. The function resolves the unit and the account from the position, then checks
the effective capability for that unit, and only then touches the counter. An unauthorized or
rejected request does not consume a correlative number. Allocating first and validating second
would consume sequence numbers on requests that were never entitled to one.

The workflow is not end-to-end transactional, so the sequence is not a no-gaps guarantee. An
unauthorized request cannot create a gap; a failure after allocation can, because the number
remains consumed and is not recycled. That is deliberate: the gap records that a number was
consumed, while reusing that number later would break the meaning of the sequence.

### The correlative is allocated with one statement, not two

The number is per position, and it is taken with a single insert-on-conflict-do-update-returning
statement against a counter row. The row lock serializes two concurrent emissions without an
explicit lock block and without a per-counterparty sequence, which would be an unbounded number of
sequence objects. A unique constraint on (position, number) exists as a safety net, not as the
mechanism. A read-then-write with a maximum-plus-one is unsafe under concurrency.

Both decisions are published together as sanitized production excerpts:
[`snippets/authorization-and-sequence.excerpt.md`](snippets/authorization-and-sequence.excerpt.md).
The TypeScript region shows the write-capability, membership and feature-capability gates running
ahead of the correlative call, with every rejection returning before it is reached. The SQL region
shows the allocator itself: a per-position counter keyed by primary key, and the single
insert-on-conflict-do-update-returning statement, with no read-then-write anywhere.

The artifact stops deliberately at that boundary. Rendering, storage, the file and emission rows,
the history entry, the signed URL and delivery are not included. It is an artifact for inspection,
not a runnable mirror.

### The renderer does not calculate

The opening balance is a call to the balance function as of the day before the period. The closing
balance is the same function as of the last day. The running balance in the table starts from the
opening balance and accumulates the movements, so the last cell equals the closing balance without
the service ever summing anything on its own authority. Every sign comes from a database function
rather than from a sign written by hand in the rendering code.

The closing criterion was stated as a testable equality: for any position and period, the last
running-balance cell of the PDF equals the balance function evaluated at the end of that period,
and for the opening period it equals the balance on the reconciliation screen. The validation
prevents the rendered closing balance from diverging from the database-derived balance.

### Deterministic rendering, not a headless browser

The PDF is drawn with `pdf-lib` in a Deno Edge Function, with a standard embedded font and no
external font downloads at render time. There is no browser dependency and no HTML whose output
depends on a layout engine version: the rendering is deterministic and application-controlled,
with layout and business content decided by the code. The tradeoff is that layout is implemented
explicitly in application code, and that cost was budgeted during design.

What is not claimed is binary identity between two independent renders. No test measures that, so
the claim stops at the layer the evidence supports.

It runs as an Edge Function rather than inside the bot process for three measured reasons: the bot
container has documented version fragility and is a long-lived, latency-sensitive process; PDF
rendering is bursty CPU and a sixty-movement emission must not sit in the path of another user's
message; and Edge Functions were already the runtime used for short-lived privileged workloads.

### The emission is a recorded fact

Each emission writes a row with its correlative number, its period, both balances, its author, its
origin, and a reference to the stored file. Re-emitting does not overwrite anything: it takes the
next number and leaves both rows. The stored balances are what make the record useful. If a movement
with an earlier date is loaded later, the historical emission remains an immutable record of the
values at issuance time; a new emission shows the recalculated figures, and both rows remain.

### The file is private, and the link is short-lived

The object goes into a private bucket, in a path prefixed by account and unit, named by its record
id rather than by whatever the user called it. Storage policies reuse the same helper functions
that govern the tables: read for any member of the unit, write only for someone who can load data
into that unit, and no update or delete policy for end users at all. Downloads are always through
a signed URL of short lifetime, generated server-side, used and discarded. A signed URL is never
persisted in the database.

### Delivery goes to the requester, never to the third party

The service does not accept a recipient. It accepts a position and a period. None of the three
delivery branches (Telegram, WhatsApp, degraded text link) takes a destination, so there is no
technical path to sending the document anywhere else. The person who asked for the statement
receives it and forwards it themselves.

Delivering it in the chat required extending the bot's response protocol with a new response type
in both adapters and in the renderer, plus a degradation path for a surface that cannot carry a
document. That was the largest cost identified during design, and it was scoped before
implementation started.

### The document declares how its own numbers were built

Two sentences in the template carry contractual weight. The closing balance is always stated as a
full sentence naming who owes whom, never as a bare signed number, because a sign alone is
ambiguous to the reader. A footer declares that historical payments in the opening data were
allocated by age, and that the resulting set of pending items is a reconstruction rather than data
the client supplied.

---

## Status

Built and deployed, applied in both the development and production databases.
