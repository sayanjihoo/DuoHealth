# Past appointment → protocol and documents (ТЗ 4.4) — smoke walk of the web build (Playwright).
#   python3 scripts/e2e/walk_past_visit.py <screenshots-dir> [base-url, default http://localhost:8081]
# The patient opens «Мои записи» → «Прошедшие» → a visit; the screen shows «Результаты приёма»
# with the doctor's protocol (linked from /patientseeing) and documents of that visit.
import os
import sys
from playwright.sync_api import sync_playwright

LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
OUT = sys.argv[1]
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081"
n = [0]


def shot(page, name):
    page.wait_for_timeout(600)
    path = f"{OUT}/{n[0]:02d}-{name}.png"
    n[0] += 1
    page.screenshot(path=path)
    print("shot", path, flush=True)


def click(page, t):
    page.get_by_text(t, exact=True).filter(visible=True).last.click()


def tab(page, name):
    page.locator("[role=tablist] [role=button], [role=tablist] [role=tab], [role=tablist] a").filter(
        has_text=name
    ).filter(visible=True).first.click()


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ru-RU")
    page.goto(BASE)
    page.wait_for_timeout(2500)
    click(page, "Войти как пациент")
    page.wait_for_timeout(800)
    click(page, "Серикова Динара")
    page.get_by_text("Войти", exact=True).first.click()
    page.wait_for_timeout(5000)
    if page.get_by_text("Принимаю", exact=True).count():
        click(page, "Принимаю")
        page.wait_for_timeout(2500)

    tab(page, "Мои записи")
    page.wait_for_timeout(2500)
    page.get_by_role("tab", name="Прошедшие").filter(visible=True).first.click()
    page.wait_for_timeout(4000)
    shot(page, "past-list")

    # open past visits one by one until one has a protocol
    # RN-web keeps other tabs in the DOM as inert: mark only the cards of this screen
    count = page.evaluate(
        """() => {
          const re = /^\\d+ [а-я]+, [а-я]{2}, \\d{2}:\\d{2}$/;
          let i = 0;
          for (const el of document.querySelectorAll("div")) {
            if (el.closest("[inert]") || !re.test(el.textContent.trim()) || el.children.length) continue;
            el.setAttribute("data-past-card", String(i++));
          }
          return i;
        }"""
    )
    opened = False
    for i in range(min(count, 6)):
        page.locator(f"[data-past-card='{i}']").click()
        page.wait_for_timeout(4000)
        if page.get_by_text("Протокол приёма", exact=True).filter(visible=True).count():
            opened = True
            break
        page.go_back()
        page.wait_for_timeout(2000)
    assert opened, "no past visit with a linked protocol"
    assert page.get_by_text("Результаты приёма", exact=True).filter(visible=True).count()
    page.mouse.wheel(0, 2000)
    shot(page, "past-visit-results")
    files = page.locator("[role=link]").filter(visible=True)
    titles = [t for t in files.all_inner_texts() if t.strip()]
    print("files of this visit:", len(titles))
    assert titles, "documents of the visit are not shown"

    click(page, "Протокол приёма")
    page.wait_for_timeout(4000)
    shot(page, "protocol")
    body = page.evaluate("document.body.innerText").lower()  # section titles are upper-cased by CSS
    assert any(w in body for w in ("заключение", "жалобы", "описание")), "protocol text not shown"
    browser.close()
print("ok")
