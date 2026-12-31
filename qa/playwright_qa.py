"""Local QA for Proof at the Counter. Starts the Node server, drives
Chromium at desktop and mobile sizes, checks console, overflow, the full
judge path, hostile input, filters, search, citation jump, and download."""
import json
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
