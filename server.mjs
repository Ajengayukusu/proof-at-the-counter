import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { CARDS, PRESETS } from "./lib/evidence.mjs";
import {
  normalizeClaim,
  counterModeVerdict,
  geminiVerdict,
  shapeResponse,
  publicCard,
  RateLimiter,
  CircuitBreaker,
} from "./lib/verdict.mjs";

const ROOT = fileURLToPath(new URL("./public/", import.meta.url));
const PORT = Number(process.env.PORT || 4173);
// The Gemini key lives only in the server environment. It is never sent to
// the browser, never logged, and the demo works without it in Counter mode.
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

const limiter = new RateLimiter({
  perMinute: Number(process.env.RATE_PER_MINUTE || 10),
  dailyCap: Number(process.env.DAILY_CAP || 200),
});
const breaker = new CircuitBreaker({});
const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
    "content-security-policy":
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  });
  res.end(body);
}

async function handleChallenge(req, res) {
  if (req.method !== "POST") return send(res, 405, JSON.stringify({ error: "POST only" }));
  if (!String(req.headers["content-type"] || "").includes("application/json")) {
    return send(res, 415, JSON.stringify({ error: "JSON only" }));
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) return send(res, 413, JSON.stringify({ error: "Body too large" }));
    chunks.push(chunk);
  }
  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return send(res, 400, JSON.stringify({ error: "Invalid JSON" }));
  }
  const claim = normalizeClaim(parsed?.claim);
  if (!claim) return send(res, 400, JSON.stringify({ error: "Claim must be 1 to 240 characters" }));

  const ipHash = createHash("sha256").update(String(req.socket.remoteAddress || "local")).digest("hex");
  if (!limiter.allow(ipHash)) {
    const fallback = shapeResponse(counterModeVerdict(claim), claim);
    fallback.notice = "Rate limit reached. This verdict uses Counter mode.";
    return send(res, 200, JSON.stringify(fallback));
  }

  const cacheKey = claim.toLowerCase();
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return send(res, 200, JSON.stringify({ ...hit.body, source: hit.body.source, cached: true }));
  }

  let body;
  if (GEMINI_API_KEY && !breaker.isOpen()) {
    try {
      const verdict = await geminiVerdict(claim, { apiKey: GEMINI_API_KEY, model: GEMINI_MODEL });
      breaker.recordSuccess();
      body = shapeResponse(verdict, claim);
    } catch {
      breaker.recordFailure();
      body = shapeResponse(counterModeVerdict(claim), claim);
      body.notice = "Gemini is unavailable, so this verdict uses the evidence rules built into the archive.";
    }
  } else {
    body = shapeResponse(counterModeVerdict(claim), claim);
    body.notice = GEMINI_API_KEY
      ? "Gemini is cooling down after errors, so this verdict uses the evidence rules built into the archive."
      : "Counter mode. Gemini is not connected on this deployment, so this verdict uses the evidence rules built into the archive.";
  }
  cache.set(cacheKey, { at: Date.now(), body });
  return send(res, 200, JSON.stringify(body));
}

export function createAppServer() {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/api/challenge") return await handleChallenge(req, res);
      if (url.pathname === "/api/archive") {
        return send(
          res,
          200,
          JSON.stringify({
            cards: CARDS.map(publicCard),
            presets: PRESETS.map((p) => p.claim),
            geminiConnected: Boolean(GEMINI_API_KEY),
          })
        );
      }
      const rel = url.pathname === "/" ? "index.html" : normalize(url.pathname).replace(/^\/+/, "");
      if (rel.includes("..")) return send(res, 400, "Bad path", "text/plain");
      const file = join(ROOT, rel);
      const data = await readFile(file);
      return send(res, 200, data, TYPES[extname(file)] || "application/octet-stream");
    } catch {
      return send(res, 404, "Not found", "text/plain");
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createAppServer().listen(PORT, () => {
    console.log(`Proof at the Counter on http://localhost:${PORT}`);
    console.log(GEMINI_API_KEY ? `Gemini connected, model ${GEMINI_MODEL}` : "Counter mode, no GEMINI_API_KEY in server environment");
  });
}
