"use strict";

const $ = (id) => document.getElementById(id);
const state = { cards: [], filter: "All", search: "", verdict: null, loading: false, retry: null };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const OUTCOMES = ["All", "Lost", "Submitted", "Unfinished", "Learned"];
const CHALLENGE_TIMEOUT_MS = 35000;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function scrollBehavior() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

function announce(message) {
  const node = $("verdictAnnouncer");
  node.textContent = "";
  window.setTimeout(() => { node.textContent = message; }, 60);
}

function showError(message, retryFn) {
  $("formErrorText").textContent = message;
  state.retry = retryFn || null;
  $("retryBtn").hidden = !retryFn;
  $("formError").hidden = false;
}

function hideError() {
  $("formError").hidden = true;
  $("formErrorText").textContent = "";
  $("retryBtn").hidden = true;
  state.retry = null;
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
    pill.classList.remove("live");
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
      if (state.loading) return;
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
  if (!wrap.children.length) {
    for (const outcome of OUTCOMES) {
      const btn = el("button", "filter-btn", outcome);
      btn.type = "button";
      btn.dataset.outcome = outcome;
      btn.addEventListener("click", () => {
        state.filter = outcome;
        renderFilters();
        renderCards();
      });
      wrap.append(btn);
    }
  }
  for (const btn of wrap.children) {
    btn.setAttribute("aria-pressed", String(state.filter === btn.dataset.outcome));
  }
}

function visibleCards() {
  const q = state.search.trim().toLowerCase();
  return state.cards.filter((c) => {
    if (state.filter !== "All" && c.outcome !== state.filter) return false;
    if (!q) return true;
    return `${c.id} ${c.title} ${c.claim} ${c.summary} ${c.lesson} ${c.outcome} ${c.proofLevel} ${c.dateLabel}`.toLowerCase().includes(q);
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
      a.setAttribute("aria-label", `Open proof for ${card.title} (opens in a new tab)`);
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
  state.loading = on;
  $("receiptEmpty").hidden = true;
  if (on) $("receiptBody").hidden = true;
  $("receiptLoading").hidden = !on;
  $("receipt").setAttribute("aria-busy", String(on));
  $("claimForm").setAttribute("aria-busy", String(on));
  const btn = $("challengeBtn");
  btn.setAttribute("aria-disabled", String(on));
  btn.textContent = on ? "Checking the evidence" : "Challenge this claim";
  for (const preset of $("presets").children) {
    preset.setAttribute("aria-disabled", String(on));
  }
  if (on) {
    announce("Checking the evidence.");
    if (window.innerWidth < 860) {
      $("receipt").scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    }
  }
}

async function submitClaim(rawClaim) {
  if (state.loading) return;
  const claim = rawClaim.trim();
  hideError();
  if (!claim) {
    showError("Write a claim first, or pick a preset above.");
    $("claimInput").focus();
    return;
  }
  if (claim.length > 240) {
    showError("Claims are capped at 240 characters. Shorten it and challenge again.");
    $("claimInput").focus();
    return;
  }
  setLoading(true);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), CHALLENGE_TIMEOUT_MS);
  try {
    const res = await fetch("/api/challenge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claim }),
      signal: controller.signal,
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok || !data) {
      throw new Error((data && data.error) || "the counter returned an unreadable answer");
    }
    state.verdict = data;
    renderVerdict(data);
    renderCards();
  } catch (err) {
    const timedOut = err && err.name === "AbortError";
    const detail = timedOut
      ? "the check took too long and was stopped"
      : err instanceof TypeError
        ? "the connection dropped before an answer came back"
        : (err && err.message) || "something went wrong";
    showError(
      `The counter could not answer: ${detail}. ${state.verdict ? "Your last verdict is still on the receipt." : "The evidence shelf below still works."}`,
      () => submitClaim(claim)
    );
    announce("The counter could not answer. You can try again.");
    $("receiptLoading").hidden = true;
    $("receiptBody").hidden = !state.verdict;
    $("receiptEmpty").hidden = Boolean(state.verdict);
  } finally {
    window.clearTimeout(timer);
    setLoading(false);
    if (!state.verdict && $("receiptBody").hidden) $("receiptEmpty").hidden = false;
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
        target.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
        target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
      }
    });
    li.append(btn);
    list.append(li);
  }
  announce(`Verdict: ${data.verdict}. Honest version: ${data.correctedClaim}`);
  if (window.innerWidth < 860) {
    $("receipt").scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }
  stamp.focus({ preventScroll: true });
}

function verdictUrl() {
  return window.location.href.split("#")[0];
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
    `Challenge a claim yourself: ${verdictUrl()}`,
  ];
  return lines.join("\n");
}

function wrapLines(ctx, text, maxWidth) {
  const words = [];
  for (const raw of String(text).split(/\s+/).filter(Boolean)) {
    let word = raw;
    while (ctx.measureText(word).width > maxWidth && word.length > 1) {
      let cut = word.length - 1;
      while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxWidth) cut -= 1;
      words.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    words.push(word);
  }
  const lines = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function saveVerdictCard() {
  const data = state.verdict;
  if (!data) return;
  const measure = document.createElement("canvas").getContext("2d");
  const blocks = [
    { text: `Claim: ${data.claim}`, font: "italic 30px monospace", lineHeight: 40, gapAfter: 30 },
    { stamp: true, gapAfter: 56 },
    { text: data.correctedClaim, font: "700 32px monospace", lineHeight: 42, gapAfter: 16 },
    { text: data.ruleLearned, font: "26px monospace", lineHeight: 36, gapAfter: 20 },
    { text: `Evidence: ${data.citations.map((c) => c.title).join("; ")}`, font: "22px monospace", lineHeight: 32, gapAfter: 28 },
  ];
  let contentHeight = 0;
  for (const block of blocks) {
    if (block.stamp) {
      block.height = 78;
    } else {
      measure.font = block.font;
      block.lines = wrapLines(measure, block.text, 900);
      block.height = block.lines.length * block.lineHeight;
    }
    contentHeight += block.height + block.gapAfter;
  }
  const receiptHeight = 150 + contentHeight + 70;
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = Math.max(860, receiptHeight + 120);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fffaf0";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const shelfColors = ["#d92b2b", "#0e9f6e", "#ffd23f", "#1d4ed8", "#0e7490", "#ea580c"];
  shelfColors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(i * 200, 0, 200, 26);
  });
  ctx.fillStyle = "#1d4ed8";
  ctx.fillRect(0, canvas.height - 34, canvas.width, 34);
  ctx.fillStyle = "#fffdf4";
  ctx.fillRect(90, 60, 1020, canvas.height - 120);
  ctx.fillStyle = "#17233b";
  ctx.font = "700 30px monospace";
  ctx.textAlign = "center";
  ctx.fillText("COUNTER No. 2026", 600, 130);
  ctx.textAlign = "left";
  let y = 200;
  const colors = { Supported: "#0a7a54", Overstated: "#d92b2b", Unproven: "#b45309" };
  for (const block of blocks) {
    if (block.stamp) {
      ctx.save();
      ctx.translate(150, y + 52);
      ctx.rotate(-0.05);
      ctx.strokeStyle = colors[data.verdict] || "#17233b";
      ctx.lineWidth = 6;
      ctx.font = "800 56px sans-serif";
      ctx.strokeRect(0, -52, ctx.measureText(data.verdict.toUpperCase()).width + 48, 78);
      ctx.fillStyle = colors[data.verdict] || "#17233b";
      ctx.fillText(data.verdict.toUpperCase(), 24, 4);
      ctx.restore();
    } else {
      ctx.font = block.font;
      ctx.fillStyle = block.font.startsWith("22px") ? "#3d4a63" : "#17233b";
      for (const line of block.lines) {
        ctx.fillText(line, 150, y + block.lineHeight - 10);
        y += block.lineHeight;
      }
      y -= block.height;
    }
    y += block.height + block.gapAfter;
  }
  ctx.font = "22px monospace";
  ctx.fillStyle = "#3d4a63";
  ctx.fillText("Proof at the Counter, Ajeng's 2026 archive", 150, canvas.height - 90);
  canvas.toBlob((blob) => {
    if (!blob) {
      $("copyStatus").textContent = "The verdict card could not be saved. Use Copy verdict instead.";
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "proof-at-the-counter-verdict.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    $("copyStatus").textContent = "Verdict card saved as PNG.";
  }, "image/png");
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("copy blocked");
}

async function copyVerdict() {
  if (!state.verdict) return;
  try {
    await copyText(verdictMarkdown(state.verdict));
    $("copyStatus").textContent = "Verdict copied as Markdown.";
  } catch {
    $("copyStatus").textContent = "Copy was blocked by the browser. Use Save verdict card instead.";
  }
}

async function shareVerdict() {
  const data = state.verdict;
  if (!data) return;
  const text = `Claim: ${data.claim}\nVerdict: ${data.verdict}. ${data.correctedClaim}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Proof at the Counter verdict", text, url: verdictUrl() });
      $("copyStatus").textContent = "Verdict shared.";
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  try {
    await copyText(`${text}\n${verdictUrl()}`);
    $("copyStatus").textContent = "Share text copied. Paste it anywhere.";
  } catch {
    $("copyStatus").textContent = "Sharing was blocked by the browser. Use Save verdict card instead.";
  }
}

$("claimForm").addEventListener("submit", (event) => {
  event.preventDefault();
  submitClaim($("claimInput").value);
});
$("claimInput").addEventListener("input", () => {
  updateCount();
  for (const b of $("presets").children) b.setAttribute("aria-pressed", "false");
});
$("searchInput").addEventListener("input", (event) => {
  state.search = event.target.value;
  renderCards();
});
$("retryBtn").addEventListener("click", () => {
  if (state.retry) state.retry();
});
$("saveBtn").addEventListener("click", saveVerdictCard);
$("copyBtn").addEventListener("click", copyVerdict);
$("shareBtn").addEventListener("click", shareVerdict);

function boot() {
  loadArchive().then(hideError).catch(() => {
    $("modePill").textContent = "Archive unavailable";
    $("shelfCount").textContent = "The evidence shelf could not load.";
    showError("The archive could not load. The counter cannot check claims until it does.", boot);
  });
}
boot();
updateCount();
