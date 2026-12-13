"""Isolate browser render time after the response is ready on the synthetic server."""
import asyncio
import json
import os
import sys
from urllib.parse import urlparse

from playwright.async_api import async_playwright

base, variant, revision = sys.argv[1:]
assert urlparse(base).hostname == "127.0.0.1"
view = {"before": "summary", "after": "timeline"}[variant]
monitor = """
(label) => {
  const start = performance.now();
  const capture = () => {
    const card = Array.from(document.querySelectorAll('[aria-label]')).find(
      (e) => e.getAttribute('aria-label').includes(label) && e.getBoundingClientRect().width > 0
    );
    if (card) {
      observer.disconnect();
      window.appointmentRenderMs = performance.now() - start;
    }
  };
  const observer = new MutationObserver(capture);
  observer.observe(document.body, { attributes: true, childList: true, subtree: true });
}
"""


async def sample(browser, index):
    page = await browser.new_page(viewport={"width": 360, "height": 800})
    release = asyncio.Event()
    captured = asyncio.Event()
    try:
        async def hold_response(route):
            response = await route.fetch()
            body = await response.json()
            rows = body["appointments"]
            assert response.ok and rows
            label = rows[0]["doctor"]["name"]
            captured.set()
            await release.wait()
            await page.evaluate(monitor, label)
            if not page.is_closed():
                await route.fulfill(status=200, json=body)

        await page.route(f"**/v1/patient/appointments?scope=upcoming&view={view}", hold_response)
        await page.goto(base, wait_until="domcontentloaded")
        await page.get_by_role("button", name="Войти как пациент", exact=True).click()
        await page.get_by_text("Серикова Динара", exact=True).click()
        await page.get_by_role("button", name="Войти", exact=True).first.click()
        consent = page.get_by_role("button", name="Принимаю", exact=True)
        more = page.get_by_text("Ещё", exact=True).filter(visible=True).last
        await consent.or_(more).first.wait_for()
        if await consent.is_visible():
            await consent.click()
        await more.wait_for()
        await page.get_by_text("Мои записи", exact=True).filter(visible=True).first.click()
        await page.get_by_role("heading", name="Мои записи", exact=True).first.wait_for()
        await asyncio.wait_for(captured.wait(), timeout=15)
        release.set()
        await page.wait_for_function("Number.isFinite(window.appointmentRenderMs)")
        elapsed = await page.evaluate("window.appointmentRenderMs")
        print(json.dumps({"revision": revision, "variant": variant, "sample": index, "readyResponseToCardMs": elapsed}), flush=True)
    finally:
        release.set()
        await page.close()


async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            executable_path=os.environ.get("CHROME_PATH", "/usr/bin/chromium"),
            args=["--no-sandbox"],
        )
        try:
            await sample(browser, 1)
            for offset in range(1, 30, 2):
                await asyncio.gather(*(sample(browser, index + 1) for index in range(offset, min(offset + 2, 30))))
        finally:
            await browser.close()


asyncio.run(main())
