import { CARDS, PRESETS } from "../lib/evidence.mjs";
import { publicCard } from "../lib/verdict.mjs";

export default function handler(req, res) {
  res.statusCode = 200;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify({
    cards: CARDS.map(publicCard),
    presets: PRESETS.map((p) => p.claim),
    geminiConnected: Boolean(process.env.GEMINI_API_KEY),
  }));
}
