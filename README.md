# Proof at the Counter

My 2026, challenged by Gemini. Put a claim about my year on the counter and
the archive checks what the evidence can carry: **Supported**, **Overstated**,
or **Unproven**, with evidence cards cited and validated on the server.

Built for the DEV New Year Challenge, Build Your 2026 Archive, Google AI
category. No login, no wallet, no API key from the judge.

## Ready now

- 16 curated evidence cards: 6 lost, 7 submitted, 2 unfinished, 1 learned.
  Confirmed wins claimed: zero, stated on the shelf, not hidden.
- Five preset claims plus free claims up to 240 characters.
- Server side Gemini endpoint with structured JSON output.
- Citation validation on the server. Invented card ids, citations outside
  the retrieved set, and URLs from the model are rejected whole.
- Counter mode fallback, labelled on every receipt, when Gemini is
  unavailable, rate limited, or cooling down after errors.
- Rate limit per hashed IP, daily cap, circuit breaker, short claim cache.
- Saveable verdict card as PNG and copyable Markdown. Claims are cached
  briefly to answer repeats. No account data is kept.
- Calendar wall that shows proof concentrating in Nov and Dec 2026. Empty
  months stay empty.

## Proof

- `npm test` runs 32 tests: data boundaries, preset verdicts, hostile
  input, citation validation, the Gemini request contract with an injected
  fetch, rate limiter, circuit breaker, and HTTP endpoints.
- `qa/playwright_qa.py` drives Chromium at 1440 and 390 widths: cold open,
  preset and free claim paths, hostile input, empty claim, citation jump,
  filters, search, empty state, verdict download, reduced motion, console
  errors, and horizontal overflow. Screenshots land in `screenshots/`.

## Run locally

```bash
npm start
# open http://localhost:4173
```

Without a key the app runs in Counter mode and says so. To connect Gemini,
set the key in the server environment only, never in frontend code:

```bash
GEMINI_API_KEY=your-server-secret GEMINI_MODEL=gemini-3.5-flash-lite npm start
```

Verify the model id and free tier limits against current Google AI
documentation before deploying, and keep billing off on the project if you
want quota exhaustion to stop calls instead of creating charges.

## How a verdict is built

1. Retrieve: keyword retrieval picks the evidence cards nearest the claim.
2. Judge: Gemini receives only those cards and must answer in structured
   JSON, citing card ids.
3. Validate: the server checks the verdict enum, citation count, citation
   membership, text lengths, and rejects any URL in model text.
4. Fall back honestly: any failure returns a deterministic Counter mode
   verdict from the same cards, labelled on the receipt.

URLs shown to the judge come only from the archive data, never from the
model. Claims are treated as untrusted data and rendered as text.

## Honest limits

- Statuses are a 31 Dec 2026 snapshot. Several results were still unknown.
- Accepted, submitted, and verified never mean won.
- Live Gemini depends on a server secret and a host that keeps it server
  side. Counter mode is the floor, not the headline.
