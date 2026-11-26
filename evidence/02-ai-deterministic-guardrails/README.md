# Evidence 02: AI interpretation with deterministic guardrails

The model interprets. The application decides.

This page describes the sequence a message goes through, and what is kept outside the model.

![How the operations assistant works: inputs, context, validation, record and query](../../assets/assistant-workflow.png)

---

## The problem

Someone sends the equivalent of *"paid 250 thousand to the supplier on Tuesday"*, in colloquial
Spanish, with no punctuation. Someone else sends *"hey how much does the workshop owe"*. A third
sends a voice note recorded next to a running truck engine.

Natural language is the right interface for capture: messaging reduces the need for a separate
data-entry step. But probabilistic extraction is the wrong authority for money, permissions and
system state. Whatever its error rate, it has one, and it is not observable per message. A
current-account balance is a running total: an error in it does not stay local, it carries forward
through every position that depends on it.

So the split is drawn deliberately: the model is asked what the sentence means, and never what
should happen.

## The pipeline

```mermaid
flowchart TD
    A[Normalized message] --> B[Deterministic prefilter]
    B -->|obvious capture: verb + parseable amount| E[Structured interpretation object]
    B -->|not obvious| C[Structured LLM interpretation]
    C --> D[Post-interpretation checks and deterministic overrides]
    D --> E
    E --> F[Turn arbiter]
    F -->|answers the open question| G[Pure field completer]
    F -->|abandons the open flow| H[Deterministic policy gate]
    E --> H
    G --> I[Plan: effects as data]
    H --> I
    I --> J[Effects shell executes]
```

### 1. Deterministic prefilter

Before any model call, a pure function checks for a clear financial verb plus a parseable amount.
If both are present, the message is classified as a capture with high confidence and the
classifier call is skipped entirely. It touches no database, is not async, knows nothing about the
channel, and decides nothing about permissions.

This is not only a cost optimization. A common capture case is handled by code that produces a
deterministic result for that input.

### 2. Structured interpretation

When the prefilter does not settle it, one model call returns a fixed shape: a class from a closed
set of five (capture, query, correction or control, meta-conversation, not-financial), a
confidence level from a closed set of three, an extraction object, an optional query descriptor,
and an optional missing-field marker.

What the model receives is a bounded context built for this turn. What it returns is parsed into
that shape and nothing else. It has no tool use, no database access, and no ability to trigger an
action. It cannot decide capability or plan, and the code that calls it says so as an invariant in
its own contract.

### 3. Post-interpretation checks and deterministic overrides

The output is not trusted as-is. One concrete example, from group capture: a message posted in a
group whose configured semantics are "expenses" gets that direction applied deterministically, but
only when the message carried no explicit financial verb of its own. An explicit verb always wins,
even when it contradicts the group's label, and the contradiction is flagged separately.

This ordering matters. An uncertain classifier would otherwise fall back to an arbitrary default
direction; replacing that with a configured fact is a strictly better guess, and refusing to
override an explicit verb is what keeps the person in control.

Both guardrails are published together as a sanitized production excerpt:
[`snippets/deterministic-prefilter-and-override.excerpt.js`](snippets/deterministic-prefilter-and-override.excerpt.js).
It shows two functions from the same module: the obvious-capture bypass of section 1, which
settles the message without a model call only when a verb and an amount are both present, and the
group-direction override described just above, which returns nothing the moment it finds an
explicit verb, so a configured label can only fill in a direction the message itself left open.

The pattern definitions both functions consult are intentionally omitted. What the excerpt shows
is the control flow around them — which check runs first, and what each one refuses to do — not
the language rules, their coverage or how often they are right. It is an excerpt for inspection,
not a runnable mirror.

### 4. The turn arbiter

Before anything is executed, a single pure module answers one question: is this turn the answer to
the question the system currently has open, or has the person moved on?

There is exactly one place in the codebase that decides this, and the set of states that count as
an open question is a single exported constant. If the turn answers the open question, it is
routed to a pure field completer for that specific field. If it does not, the open flow is
abandoned cleanly rather than half-applied. A global interrupt is checked even earlier and can cut
any flow.

Centralizing this prevents the conversational failure where a user starts a new topic and their
words are absorbed as the answer to a stale question.

### 5. Deterministic policy

A pure gate produces exactly one of seven outcomes: execute, confirm, ask for a missing field,
gate gracefully, propose, converse, or fail to understand.

Its gates run in a fixed order and the first that applies wins: sandbox state, subscription state,
the person's write capability, the unit's enabled capabilities, and finally confidence weighed
against how much is at stake. It does not call the model. It does not read the database. The
subscription gate in particular does not read an enum off a row: it receives, as explicit data, a
gate value that the shell derived live by calling database functions for write permission and
account subscription state.

The component that decides whether money can be recorded receives a fact computed by the database,
at that instant, as an argument. It does not look anything up, so it cannot read the wrong source.

### 6. Effects as data

The core does not write. It returns a plan: a list of effects, each with a declared type, validated
against a contract. A separate registry of executors in the effects shell runs them. An effect type
that is declared in the contract but has no executor throws rather than silently succeeding, so a
plan the shell cannot execute surfaces at execution time instead of being dropped.

## Constraints on the model

- It has no tools and no function calling.
- It never writes to the database.
- It never decides whether an action is permitted.
- It never decides whether a subscription is active or a capability is enabled.
- It never chooses what gets executed.
- It does not compute balances. Balances are calculated by the database from committed rows, not
  assembled from anything the model returned.

What it does: turn a sentence into a candidate structure, and read a receipt.

## Why this financial workflow is deliberately bounded

This flow is not an AI agent, and describing it as one would be inaccurate. There is no autonomous
loop, no tool use and no self-directed planning. There is a single interpretation call inside a
fixed, auditable pipeline, and a deterministic core that owns every consequential decision.

That is a choice made for this workflow specifically. What it records is financial account state,
so the properties it has to hold are reproducibility, explicit authorization and deterministic
execution: the same message, against the same state, produces the same effect, and every effect is
traceable to a rule rather than to a run.

Agentic architectures may be appropriate where exploration has higher value than deterministic
execution.

---

## Status

Built, deployed, in production. The pipeline described here is the result of a redesign carried out
between June and August 2026 that replaced an earlier intent-router architecture.
