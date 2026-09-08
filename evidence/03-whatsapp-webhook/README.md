# Evidence 03: production WhatsApp webhook

The WhatsApp Cloud API webhook is a public HTTP endpoint that anyone on the internet can reach,
carries live capture traffic, and has to answer fast enough that Meta does not consider the
delivery failed. This page covers how that edge is handled.

---

## 1. Verification challenge

Meta verifies webhook ownership with a GET carrying a mode, a token and a challenge. The endpoint
compares the token against the configured verify token and echoes the challenge back as plain
text. A mismatch is rejected. This runs once at setup and again whenever the subscription is
re-verified.

## 2. Signature verification over the raw body

Every POST carries an HMAC-SHA256 signature of the request body, computed by Meta with the app
secret.

Two implementation details are required for signature verification:

**The signature is computed over the raw bytes, not over the re-serialized JSON.** The route is
mounted so that the unparsed body is available. Verifying against `JSON.stringify(parsedBody)`
would pass in testing and fail in production the first time key ordering, unicode escaping or
whitespace differed from what Meta signed.

**The comparison is timing-safe.** A timing-safe primitive avoids comparison behavior whose
execution time depends on how much of the supplied signature matches. The comparison uses a
constant-time primitive, with a length check first because the constant-time function throws on
unequal-length buffers.

Both rejection paths are observable: a missing signature and an invalid signature each write an
event with their own reason, so a spike in either is visible rather than appearing as an
unexplained absence of traffic.

## 3. Acknowledge, then process

The webhook responds 200 before doing any work. Meta retries on a non-2xx or a slow response, so a
slow handler accumulates duplicate deliveries of the same message rather than recovering the
original one.

Processing then happens after the response, and it is serialized per chat by a FIFO queue keyed on
the external chat id, so two messages from the same person cannot race each other over the same
pending operation. Internal re-entry, such as a business-unit selection resolving inside the same
turn, deliberately bypasses that queue so it cannot deadlock against itself.

Messages older than sixty seconds are discarded. A message delivered late by a retry, after the
person has moved on, would otherwise be acted on as if it were current.

Rate limiting is applied at the route, keyed to the webhook itself rather than to a client
address, because every request legitimately arrives from Meta's infrastructure.

## 4. Message types

The adapter normalizes text, interactive replies (button and list taps), images, audio and
documents into a single normalized message shape. Anything else is answered with an
unsupported-type message rather than dropped in silence.

- **Text** goes straight through.
- **Interactive** carries a payload identifier that the runtime treats as a tap, not as free text.
- **Image** is downloaded and passed to the vision path as base64 with its MIME type.
- **Audio** is downloaded and transcribed at the edge, so the core always receives text. The core
  has no idea audio exists, which is what keeps it channel-agnostic.
- **Document** is accepted only for a closed allowlist of MIME types matching what the private
  bucket accepts, with the bucket's size ceiling enforced before download. Images sent as documents
  keep falling through to the image path by their MIME type.

## 5. Media download through the Graph API

Downloading media is two hops: fetch the media metadata by id, then fetch the file from the URL it
returns, both with the access token.

The metadata response is checked for an HTTP error before being parsed. Without that check, a 400
or 401 returns an error object, the URL and MIME type come out undefined, and the second fetch is
called with undefined. The error that surfaced at the call site referred to an invalid URL and
never mentioned Meta or the HTTP status.

## 6. Timeouts, chosen against a measured budget

Every outbound call on the WhatsApp capture path (media download, transcription, model
interpretation and image reading, and the outbound send) has an explicit timeout and no retries.
The numbers are not defaults and they are not guesses; each was derived from an end-to-end budget
for the worst path.

| Hop | Ceiling | Reason |
| --- | --- | --- |
| Media metadata | 10 s | Two JSON fields, so transfer time is negligible; exceeding the threshold indicates the API is unavailable rather than slow |
| Media file download | 25 s | Transfer of up to the bucket's size ceiling |
| Speech-to-text | 30 s | Per attempt, no retry |
| Model interpretation | 20 s | The hard ceiling of the worst path, per attempt |
| Model image reading | 30 s | The only override, and only on the image path, which has more remaining budget |
| Outbound message send | 5 s | Reserved from the same budget, and never uploading a binary |

The reasoning is stated in the code rather than left implicit. The SDK defaults were the actual
problem: one client defaulted to ten minutes per attempt with three retries, which is a
thirty-minute worst case inside a turn budgeted at ninety seconds. Chaining the two download hops
gives thirty-five seconds of worst case, which fits under that ceiling with room for
interpretation and reply.

The ninety seconds and the sixty seconds in section 3 measure different quantities. Ninety seconds
the end-to-end budget for producing a reply, taken from the tighter of the two channels' expiry
ceilings so one number covers both. Sixty seconds is an inbound rule applied before that work
starts: how stale a delivered message can be and still be worth acting on. One bounds how long the
turn may take, the other decides whether the turn happens at all.

No retries on any of those calls, and that is deliberate: a retry doubles the worst case, and to
fit the budget it would force every per-attempt ceiling down to a value too small to upload a
large image. That is a statement about this path, not about every integration in the product.

One residual is open: the send ceiling covers one message, and the renderer iterates the turn's
responses, so a two-message turn is two sequential sends. It is tracked as an open item with its
measurement.

## 7. Every outbound call goes through one helper

All sends to Meta go through a single function that checks the response, and on failure records an
event with the API error code and message plus the calling context, then returns a failure result
instead of throwing into the turn. Outbound sends can fail for routine operational reasons (an
expired token, a template outside its approved language, a session window closed), and the code
and message are what make them diagnosable.

One case from production. A batch of accumulated send failures on a scheduled notification turned
out not to be a missing template: templates are addressed by name and language code together, and
the code declared one language variant while the templates were approved under another. The error
code identified it precisely, and the fix was in the code rather than in a re-submission of five
already-approved templates.

## 8. Excluded from this page

No secrets, tokens, phone numbers, identifiers or internal URLs. The app secret, the access token,
the verify token and the phone number id are environment configuration and appear nowhere in this
repository.

---

## Status

In production, carrying production traffic.

Sanitized production code excerpts will be added in a follow-up pass.
