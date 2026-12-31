import { createHash } from "node:crypto";
import {
  normalizeClaim,
  counterModeVerdict,
  geminiVerdict,
  shapeResponse,
  RateLimiter,
  CircuitBreaker,
} from "../lib/verdict.mjs";

// Vercel serverless endpoint. The Gemini key lives only in the deployment
// environment variable GEMINI_API_KEY. It is never sent to the browser.
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const limiter = new RateLimiter({ perMinute: 10, dailyCap: 200 });
const breaker = new CircuitBreaker({});
const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  let parsed = req.body;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); } catch { return send(res, 400, { error: "Invalid JSON" }); }
  }
  const claim = normalizeClaim(parsed?.claim);
  if (!claim) return send(res, 400, { error: "Claim must be 1 to 240 characters" });

  const ip = String(req.headers["x-forwarded-for"] || "local").split(",")[0].trim();
  const ipHash = createHash("sha256").update(ip).digest("hex");
  if (!limiter.allow(ipHash)) {
    const fallback = shapeResponse(counterModeVerdict(claim), claim);
    fallback.notice = "Rate limit reached. This verdict uses Counter mode.";
    return send(res, 200, fallback);
  }

  const cacheKey = claim.toLowerCase();
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return send(res, 200, { ...hit.body, cached: true });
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
  return send(res, 200, body);
}
