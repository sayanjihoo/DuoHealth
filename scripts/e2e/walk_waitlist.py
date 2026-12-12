# Smoke walk of the web build (Playwright). Usage:
#   python3 scripts/e2e/<name>.py <screenshots-dir> [base-url, default http://localhost:8081]
# CHROME_PATH=/path/to/chrome uses an installed Chrome instead of Playwright's Chromium.
# Selectors are text/aria based; RN-web keeps hidden screens in the DOM, so prefer .last
# or aria-label prefixes. See docs/HANDOFF.md → «Проверка в браузере».
import os
LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
import sys
from playwright.sync_api import sync_playwright

OUT = sys.argv[1]
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081"
n = [0]


def shot(page, name):
    page.wait_for_timeout(800)
    path = f"{OUT}/{n[0]:02d}-{name}.png"
    n[0] += 1
    page.screenshot(path=path)
    print("shot", path, flush=True)


def text(page, t):
    page.get_by_text(t, exact=True).last.click()


def run(page):
    page.goto(BASE)
    page.wait_for_timeout(2500)
    text(page, "Войти как пациент")
    page.wait_for_timeout(800)
    text(page, "Серикова Динара")
    page.get_by_text("Войти", exact=True).first.click()
    page.wait_for_timeout(5000)
    if page.get_by_text("Принимаю", exact=True).count():
        text(page, "Принимаю")
        page.wait_for_timeout(2500)
    text(page, "Новый талон")
    page.wait_for_timeout(2500)
    if page.get_by_text("Выберите филиал", exact=True).count():
        page.locator("[aria-label='Центр']").last.click()
        page.wait_for_timeout(2500)
    page.locator("[aria-label^='Консультация кардиолога']").last.click()
    page.wait_for_timeout(2500)
    page.locator("[aria-label^='Нурланов']").last.click()
    page.wait_for_timeout(3500)
    shot(page, "time-with-waitlist")
    # second free day, LAST time — so an earlier one exists
    page.locator("[role=button][aria-label*=' дек']").nth(1).click()
    page.wait_for_timeout(3000)
    page.locator("text=/^\\d{2}:\\d{2}$/").last.click()
    page.wait_for_timeout(1500)
    page.get_by_role("button", name="Записаться").last.click()
    page.wait_for_timeout(4000)
    page.get_by_role("button", name="Мои записи").click()
    page.wait_for_timeout(3500)
    page.locator("[aria-label*='Нурланов']").filter(has_text=':').nth(-3 if False else 0)
    page.locator("[aria-label^='Завтра'], [aria-label^='Сегодня']").last.click()
    page.wait_for_timeout(3000)
    page.mouse.wheel(0, 600)
    shot(page, "appointment-want-earlier")
    page.get_by_role("button", name="Хочу раньше").click()
    page.wait_for_timeout(2500)
    shot(page, "in-waitlist")
    page.go_back()
    page.wait_for_timeout(1500)
    page.get_by_role("button", name="К талону").click()
    # With the real 2 s MyDoc limit the background availability check takes several seconds.
    offer = page.get_by_text("Предложение получено", exact=True).filter(visible=True).last
    offer.wait_for(timeout=60000)
    shot(page, "home-offer")
    offer.click()
    page.wait_for_timeout(3000)
    shot(page, "inbox")
    page.get_by_role("button", name="Перенести мою запись на это время").first.click()
    page.wait_for_timeout(3500)
    shot(page, "offer-accepted")


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2).new_page()
    try:
        run(page)
    except Exception as e:
        shot(page, "FAILED")
        print("FAILED", str(e).splitlines()[0])
    browser.close()
