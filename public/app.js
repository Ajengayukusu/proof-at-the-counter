"use strict";

const $ = (id) => document.getElementById(id);
const state = { cards: [], filter: "All", search: "", verdict: null };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const OUTCOMES = ["All", "Lost", "Submitted", "Unfinished", "Learned"];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function loadArchive() {
  const res = await fetch("/api/archive");
  if (!res.ok) throw new Error("archive failed");
  const data = await res.json();
  state.cards = data.cards;
  const pill = $("modePill");
  if (data.geminiConnected) {
    pill.textContent = "Gemini connected";
    pill.classList.add("live");
  } else {
    pill.textContent = "Counter mode";
  }
  renderPresets(data.presets);
  renderMonths();
  renderFilters();
  renderCards();
}

function renderPresets(presets) {
  const wrap = $("presets");
  wrap.replaceChildren();
  for (const claim of presets) {
    const btn = el("button", "preset-btn", claim);
    btn.type = "button";
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("click", () => {
      $("claimInput").value = claim;
      updateCount();
      for (const b of wrap.children) b.setAttribute("aria-pressed", String(b === btn));
      submitClaim(claim);
    });
    wrap.append(btn);
  }
}

function renderMonths() {
  const list = $("months");
  list.replaceChildren();
  MONTHS.forEach((name, i) => {
    const count = state.cards.filter((c) => c.month === i + 1).length;
    const li = el("li", count ? "month filled" : "month");
    li.append(el("span", "m-name", `${name} 2026`));
    li.append(el("div", "m-count", String(count)));
    li.append(el("span", "m-note", count ? (count === 1 ? "evidence card" : "evidence cards") : "no curated proof"));
    list.append(li);
  });
}

function renderFilters() {
  const wrap = $("filters");
  wrap.replaceChildren();
  for (const outcome of OUTCOMES) {
    const btn = el("button", "filter-btn", outcome);
    btn.type = "button";
    btn.setAttribute("aria-pressed", String(state.filter === outcome));
    btn.addEventListener("click", () => {
      state.filter = outcome;
      renderFilters();
      renderCards();
    });
    wrap.append(btn);
  }
}

function visibleCards() {
  const q = state.search.trim().toLowerCase();
  return state.cards.filter((c) => {
    if (state.filter !== "All" && c.outcome !== state.filter) return false;
    if (!q) return true;
    return `${c.title} ${c.claim} ${c.summary} ${c.lesson}`.toLowerCase().includes(q);
  });
}

function renderCards() {
  const wrap = $("cards");
  const citedIds = new Set(state.verdict ? state.verdict.citations.map((c) => c.id) : []);
  const cards = visibleCards();
  wrap.replaceChildren();
  for (const card of cards) {
    const article = el("article", citedIds.has(card.id) ? "card cited" : "card");
    article.id = `card-${card.id}`;
    const top = el("div", "card-top");
    top.append(el("span", "card-date", card.dateLabel));
    top.append(el("span", `outcome ${card.outcome.toLowerCase()}`, card.outcome));
    article.append(top);
    article.append(el("h3", "", card.title));
    article.append(el("p", "card-claim", `Claim: ${card.claim}`));
    article.append(el("p", "", card.summary));
    article.append(el("p", "lesson", card.lesson));
    const meta = el("div", "card-meta");
    meta.append(el("span", "proof-level", card.proofLevel));
    if (card.link) {
      const a = el("a", "", "Open proof");
      a.href = card.link;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      meta.append(a);
    } else {
      meta.append(el("span", "proof-level", "No public link"));
    }
    article.append(meta);
    wrap.append(article);
  }
  $("shelfCount").textContent = `Showing ${cards.length} of ${state.cards.length} cards`;
  $("shelfEmpty").hidden = cards.length > 0;
}

function updateCount() {
  $("charCount").textContent = `${$("claimInput").value.length} / 240`;
}

function setLoading(on) {
  $("receiptEmpty").hidden = true;
  $("receiptBody").hidden = true;
  $("receiptLoading").hidden = !on;
  $("challengeBtn").disabled = on;
  $("challengeBtn").textContent = on ? "Checking the evidence" : "Challenge this claim";
}

async function submitClaim(rawClaim) {
  const claim = rawClaim.trim();
  const error = $("formError");
  error.hidden = true;
  if (!claim) {
    error.textContent = "Write a claim first, or pick a preset above.";
    error.hidden = false;
    $("claimInput").focus();
    return;
  }
  if (claim.length > 240) {
    error.textContent = "Claims are capped at 240 characters. Shorten it and challenge again.";
    error.hidden = false;
    return;
  }
  setLoading(true);
  try {
    const res = await fetch("/api/challenge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claim }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Challenge failed");
    state.verdict = data;
    renderVerdict(data);
    renderCards();
    if (window.innerWidth < 860) {
      $("receipt").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } catch (err) {
    error.textContent = `The counter could not answer: ${err.message}. The evidence shelf below still works.`;
    error.hidden = false;
    $("receiptLoading").hidden = true;
    $("receiptEmpty").hidden = false;
  } finally {
    $("challengeBtn").disabled = false;
    $("challengeBtn").textContent = "Challenge this claim";
  }
}

function renderVerdict(data) {
  $("receiptLoading").hidden = true;
  $("receiptEmpty").hidden = true;
  $("receiptBody").hidden = false;
  $("receiptClaim").textContent = `Claim: ${data.claim}`;
  const stamp = $("verdictStamp");
  stamp.textContent = data.verdict;
  stamp.className = `stamp ${data.verdict.toLowerCase()}`;
  $("correctedClaim").textContent = data.correctedClaim;
  $("explanation").textContent = data.explanation;
  $("missingProof").textContent = data.missingProof;
  $("ruleLearned").textContent = data.ruleLearned;
  const sourceText =
    data.source === "gemini"
      ? "Verdict by Gemini, citations validated by the server."
      : data.notice || "Counter mode. This verdict uses the evidence rules built into the archive.";
  $("sourceNote").textContent = data.cached ? `${sourceText} Cached verdict.` : sourceText;
  $("copyStatus").textContent = "";
  const list = $("citations");
  list.replaceChildren();
  for (const card of data.citations) {
    const li = el("li");
    const btn = el("button", "", `${card.title} (${card.proofLevel})`);
    btn.type = "button";
    btn.addEventListener("click", () => {
      state.filter = "All";
      state.search = "";
      $("searchInput").value = "";
      renderFilters();
      renderCards();
      const target = $(`card-${card.id}`);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
      }
    });
    li.append(btn);
    list.append(li);
  }
}

function verdictMarkdown(data) {
  const lines = [
    "# Proof at the Counter, verdict card",
    "",
    `Claim: ${data.claim}`,
    `Verdict: ${data.verdict}`,
    "",
    `Honest version: ${data.correctedClaim}`,
    "",
    data.explanation,
    "",
    "Evidence cited:",
    ...data.citations.map((c) => `- ${c.title} (${c.proofLevel})${c.link ? ` ${c.link}` : ""}`),
    "",
    `Missing proof: ${data.missingProof}`,
    `Rule learned: ${data.ruleLearned}`,
    "",
    data.source === "gemini"
      ? "Verdict by Gemini, citations validated by the server."
      : "Counter mode verdict from the archive evidence rules.",
  ];
  return lines.join("\n");
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(" ");
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y);
      line = word;
      y += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  return y;
}

function saveVerdictCard() {
  const data = state.verdict;
  if (!data) return;
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 860;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#1d4ed8";
  ctx.fillRect(0, 0, 1200, 860);
  ctx.fillStyle = "#fffdf4";
  ctx.fillRect(90, 60, 1020, 740);
  ctx.fillStyle = "#17233b";
  ctx.font = "700 30px monospace";
  ctx.textAlign = "center";
  ctx.fillText("COUNTER No. 2026", 600, 130);
  ctx.textAlign = "left";
  ctx.font = "italic 30px monospace";
  let y = wrapText(ctx, `Claim: ${data.claim}`, 150, 200, 900, 40);
  const colors = { Supported: "#0a7a54", Overstated: "#d92b2b", Unproven: "#b45309" };
  ctx.save();
  ctx.translate(150, y + 30);
  ctx.rotate(-0.05);
  ctx.strokeStyle = colors[data.verdict];
  ctx.lineWidth = 6;
  ctx.font = "800 56px sans-serif";
  ctx.strokeRect(0, -52, ctx.measureText(data.verdict.toUpperCase()).width + 48, 78);
  ctx.fillStyle = colors[data.verdict];
  ctx.fillText(data.verdict.toUpperCase(), 24, 4);
  ctx.restore();
  y += 110;
  ctx.fillStyle = "#17233b";
  ctx.font = "700 32px monospace";
  y = wrapText(ctx, data.correctedClaim, 150, y, 900, 42);
  ctx.font = "26px monospace";
  y = wrapText(ctx, data.ruleLearned, 150, y + 16, 900, 36);
  ctx.font = "22px monospace";
  ctx.fillStyle = "#3d4a63";
  y = wrapText(ctx, `Evidence: ${data.citations.map((c) => c.title).join("; ")}`, 150, y + 20, 900, 32);
  ctx.fillText("Proof at the Counter, Ajeng's 2026 archive", 150, 770);
  canvas.toBlob((blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "proof-at-the-counter-verdict.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    $("copyStatus").textContent = "Verdict card saved as PNG.";
  }, "image/png");
}

async function copyVerdict() {
  if (!state.verdict) return;
  try {
    await navigator.clipboard.writeText(verdictMarkdown(state.verdict));
    $("copyStatus").textContent = "Verdict copied as Markdown.";
  } catch {
    $("copyStatus").textContent = "Copy was blocked by the browser. Use Save verdict card instead.";
  }
}

$("claimForm").addEventListener("submit", (event) => {
  event.preventDefault();
  submitClaim($("claimInput").value);
});
$("claimInput").addEventListener("input", updateCount);
$("searchInput").addEventListener("input", (event) => {
  state.search = event.target.value;
  renderCards();
});
$("saveBtn").addEventListener("click", saveVerdictCard);
$("copyBtn").addEventListener("click", copyVerdict);

loadArchive().catch(() => {
  $("modePill").textContent = "Archive unavailable";
  const error = $("formError");
  error.textContent = "The archive could not load. Reload the page to try again.";
  error.hidden = false;
});
updateCount();
