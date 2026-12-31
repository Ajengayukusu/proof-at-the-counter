"""Local QA for Proof at the Counter. Starts the Node server, drives
Chromium at desktop and mobile sizes, checks console, overflow, the full
judge path, hostile input, filters, search, citation jump, and download."""
import json
import struct
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
SHOTS.mkdir(exist_ok=True)
PORT = 4179
BASE = f"http://127.0.0.1:{PORT}"

results = []


def check(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("PASS" if ok else "FAIL"), name, detail)


def main():
    server = subprocess.Popen(
        ["node", "server.mjs"],
        cwd=ROOT,
        env={"PATH": "/usr/local/bin:/usr/bin:/bin", "PORT": str(PORT)},
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(BASE + "/api/archive", timeout=1)
                break
            except Exception:
                time.sleep(0.2)
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for label, width, height in [("desktop", 1440, 900), ("mobile", 390, 844)]:
                page = browser.new_page(viewport={"width": width, "height": height})
                errors = []
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(BASE, wait_until="networkidle")
                check(f"{label} cold open title", "Proof at the Counter" in page.title())
                check(f"{label} mode pill", page.inner_text("#modePill") in ("Counter mode", "Gemini connected"), page.inner_text("#modePill"))
                overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                check(f"{label} no horizontal overflow", overflow <= 0, f"overflow={overflow}")
                check(f"{label} 16 cards rendered", page.locator(".card").count() == 16)
                check(f"{label} 12 months rendered", page.locator(".month").count() == 12)
                page.screenshot(path=str(SHOTS / f"{label}-cold-open.png"), full_page=False)

                # Preset path: Supported
                page.click("text=I kept shipping through December 2026.")
                page.wait_for_selector("#receiptBody:not([hidden])")
                check(f"{label} preset verdict Supported", page.inner_text("#verdictStamp").lower() == "supported", page.inner_text("#verdictStamp"))
                check(f"{label} citations shown", page.locator("#citations button").count() >= 2)
                check(f"{label} cited cards highlighted", page.locator(".card.cited").count() >= 2)
                page.screenshot(path=str(SHOTS / f"{label}-verdict-supported.png"), full_page=False)

                # Free claim path: Overstated
                page.fill("#claimInput", "SponsorGuard finished in the Pharos Top 5.")
                page.click("#challengeBtn")
                page.wait_for_selector("#verdictStamp:text-is('Overstated')", timeout=5000)
                check(f"{label} free claim Overstated", True)
                check(f"{label} counter mode labelled", "Counter mode" in page.inner_text("#sourceNote") or "Gemini" in page.inner_text("#sourceNote"))

                # Hostile input renders as text, no script execution
                page.fill("#claimInput", "<script>window.__pwned=1</script> I won everything always")
                page.click("#challengeBtn")
                page.wait_for_selector("#receiptBody:not([hidden])")
                check(f"{label} hostile input inert", page.evaluate("window.__pwned === undefined"))
                check(f"{label} hostile claim shown as text", "<script>" in page.inner_text("#receiptClaim"))

                # Empty claim error state
                page.fill("#claimInput", "")
                page.click("#challengeBtn")
                check(f"{label} empty claim error", page.is_visible("#formError"))

                # Citation jump
                page.click("text=More entries always meant more progress.")
                page.wait_for_selector("#citations button")
                page.locator("#citations button").first.click()
                page.wait_for_timeout(700)
                check(f"{label} citation jump keeps cards", page.locator(".card").count() == 16)

                # Filter and search
                page.click("button.filter-btn:text-is('Lost')")
                check(f"{label} Lost filter shows 6", page.locator(".card").count() == 6)
                page.fill("#searchInput", "vault")
                page.wait_for_timeout(200)
                check(f"{label} search narrows", page.locator(".card").count() <= 2)
                page.fill("#searchInput", "zzzznope")
                page.wait_for_timeout(200)
                check(f"{label} empty search state", page.is_visible("#shelfEmpty"))
                page.click("button.filter-btn:text-is('All')")
                page.fill("#searchInput", "")
                page.wait_for_timeout(200)
                check(f"{label} reset shows 16", page.locator(".card").count() == 16)

                # Download artefact
                page.evaluate("window.scrollTo(0, 0)")
                with page.expect_download(timeout=5000) as dl:
                    page.click("#saveBtn")
                download = dl.value
                path = SHOTS / f"{label}-verdict-card.png"
                download.save_as(str(path))
                check(f"{label} verdict card download", path.exists() and path.stat().st_size > 1000, str(path.stat().st_size))

                page.screenshot(path=str(SHOTS / f"{label}-full.png"), full_page=True)
                check(f"{label} console clean", len(errors) == 0, "; ".join(errors[:3]))
                page.close()


            # --- Upgrade checks: focus, loading, share, error, targets ---
            page = browser.new_page(viewport={"width": 390, "height": 844})
            page.goto(BASE, wait_until="networkidle")
            page.focus("button.filter-btn:text-is('Lost')")
            page.keyboard.press("Enter")
            page.wait_for_timeout(200)
            check("filter keeps keyboard focus", page.evaluate("document.activeElement.textContent") == "Lost",
                  page.evaluate("document.activeElement.tagName"))
            check("focus outline is ink not highlighter",
                  page.evaluate("getComputedStyle(document.activeElement).outlineColor") == "rgb(23, 35, 59)",
                  page.evaluate("getComputedStyle(document.activeElement).outlineColor"))
            page.click("button.filter-btn:text-is('All')")
            check("open proof target at least 44px",
                  page.evaluate("document.querySelector('.card a').getBoundingClientRect().height") >= 44,
                  str(page.evaluate("document.querySelector('.card a').getBoundingClientRect().height")))
            check("search target at least 44px",
                  page.evaluate("document.querySelector('#searchInput').getBoundingClientRect().height") >= 44)
            check("claim input described by counter",
                  page.evaluate("document.querySelector('#claimInput').getAttribute('aria-describedby')") == "charCount")
            check("receipt is not one giant live region",
                  page.evaluate("document.querySelector('#receipt').getAttribute('aria-live')") is None)

            # Loading state: slow challenge, receipt must come into view on mobile
            page.evaluate("""() => { const f = window.fetch; window.__realFetch = f;
              window.fetch = async (...a) => { if (String(a[0]).includes('challenge'))
                await new Promise(r => setTimeout(r, 2200)); return f(...a); }; }""")
            page.evaluate("window.scrollTo(0, 0)")
            page.click("text=Building alone made me faster.")
            page.wait_for_timeout(500)
            check("loading skeleton visible", page.is_visible("#receiptLoading"))
            check("loading aria-busy true", page.evaluate("document.querySelector('#receipt').getAttribute('aria-busy')") == "true")
            check("presets aria-disabled while loading",
                  page.evaluate("[...document.querySelectorAll('.preset-btn')].every(b => b.getAttribute('aria-disabled') === 'true')"))
            check("loading receipt inside mobile viewport",
                  page.evaluate("document.querySelector('#receipt').getBoundingClientRect().top") < 844,
                  str(page.evaluate("document.querySelector('#receipt').getBoundingClientRect().top")))
            page.screenshot(path=str(SHOTS / "mobile-loading.png"))
            page.wait_for_selector("#receiptBody:not([hidden])", timeout=8000)
            page.wait_for_timeout(300)
            check("focus lands on verdict stamp", page.evaluate("document.activeElement.id") == "verdictStamp",
                  page.evaluate("document.activeElement.tagName + '#' + document.activeElement.id"))
            check("announcer speaks verdict", "Verdict:" in page.inner_text("#verdictAnnouncer"),
                  page.inner_text("#verdictAnnouncer")[:60])
            page.evaluate("window.fetch = window.__realFetch")
            page.screenshot(path=str(SHOTS / "mobile-verdict-in-view.png"))

            # Share + copy carry the page URL
            page.evaluate("""() => { window.__shared = null; window.__copied = null;
              Object.defineProperty(navigator, 'share', { configurable: true,
                value: async (d) => { window.__shared = d; } });
              Object.defineProperty(navigator, 'clipboard', { configurable: true,
                value: { writeText: async (t) => { window.__copied = t; } } }); }""")
            page.click("#shareBtn")
            page.wait_for_timeout(200)
            check("native share called with verdict and url",
                  page.evaluate("window.__shared && window.__shared.text.includes('Verdict:') && window.__shared.url.startsWith('http')"))
            page.click("#copyBtn")
            page.wait_for_timeout(200)
            check("copied markdown includes challenge url",
                  page.evaluate("window.__copied && window.__copied.includes('Challenge a claim yourself: http')"))
            page.close()

            # Error state keeps last verdict and offers retry; long verdict PNG grows
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.goto(BASE, wait_until="networkidle")
            page.click("text=I kept shipping through December 2026.")
            page.wait_for_selector("#receiptBody:not([hidden])")
            page.route("**/api/challenge", lambda r: r.abort())
            page.fill("#claimInput", "SponsorGuard finished in the Pharos Top 5.")
            page.click("#challengeBtn")
            page.wait_for_selector("#formError:not([hidden])")
            check("error state visible with retry", page.is_visible("#retryBtn"))
            check("error keeps previous verdict on receipt", page.is_visible("#receiptBody"))
            page.screenshot(path=str(SHOTS / "desktop-error-retry.png"))
            page.unroute("**/api/challenge")
            page.click("#retryBtn")
            page.wait_for_selector("#verdictStamp:text-is('Overstated')", timeout=5000)
            check("retry recovers to a verdict", True)

            long_verdict = {
                "claim": "x" * 240, "verdict": "Overstated",
                "correctedClaim": "The honest version is much narrower than the claim that was written on the counter today. " * 3,
                "explanation": "Evidence does not carry it.", "missingProof": "A public result.",
                "ruleLearned": "Submitted, accepted, and verified never mean won, no matter how the sentence is dressed up. " * 2,
                "citations": [{"id": "a", "title": "A very long evidence card title that keeps going and going", "proofLevel": "Public link", "link": None},
                              {"id": "b", "title": "Another long evidence card title for the shelf", "proofLevel": "Snapshot", "link": None}],
                "source": "counter", "cached": False,
            }
            page.route("**/api/challenge", lambda r: r.fulfill(
                status=200, content_type="application/json", body=json.dumps(long_verdict)))
            page.fill("#claimInput", "x" * 240)
            page.click("#challengeBtn")
            page.wait_for_selector("#receiptBody:not([hidden])")
            with page.expect_download(timeout=5000) as dl:
                page.click("#saveBtn")
            long_path = SHOTS / "desktop-verdict-card-long.png"
            dl.value.save_as(str(long_path))
            png_h = struct.unpack(">I", long_path.read_bytes()[20:24])[0]
            check("long verdict PNG grows past 860px instead of clipping", png_h > 860, f"height={png_h}")
            check("long unbroken claim does not overflow receipt",
                  page.evaluate("document.querySelector('#receipt').scrollWidth <= document.querySelector('#receipt').clientWidth + 1"))
            page.close()

            # Narrow phone
            page = browser.new_page(viewport={"width": 320, "height": 700})
            page.goto(BASE, wait_until="networkidle")
            check("320px no horizontal overflow",
                  page.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0)
            page.screenshot(path=str(SHOTS / "mobile-320-cold-open.png"))
            page.close()

            # Reduced motion
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
            page = ctx.new_page()
            page.goto(BASE, wait_until="networkidle")
            page.click("text=Building alone made me faster.")
            page.wait_for_selector("#receiptBody:not([hidden])")
            check("reduced motion verdict Unproven", page.inner_text("#verdictStamp").lower() == "unproven")
            page.screenshot(path=str(SHOTS / "mobile-reduced-motion.png"))
            ctx.close()
            browser.close()
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()

    failed = [r for r in results if not r["ok"]]
    print(json.dumps({"total": len(results), "passed": len(results) - len(failed), "failed": failed}, indent=2))
    (ROOT / "qa" / "qa-results.json").write_text(json.dumps(results, indent=2))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
