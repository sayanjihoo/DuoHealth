# Offline and text size — smoke walk of the web build (Playwright). Usage:
#   python3 scripts/e2e/walk_offline.py <screenshots-dir> [base-url, default http://localhost:8081]
# 1. The patient opens «Медкарта» with no network: the screen says it waits for the network,
#    the banner says «Нет интернета»; when the network is back the data loads by itself and the
#    banner says «Связь восстановлена».
# 2. «Ещё» → «Размер текста» → «Очень крупный»: text grows at once and the choice survives reload.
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
    page.get_by_text(t, exact=True).last.click()


def tab(page, name):
    back = page.get_by_role("button", name="К талону", exact=True).filter(visible=True)
    if back.count():
        # Expo web keeps inactive tab headers mounted beneath the current screen.
        for candidate in back.all():
            if candidate.evaluate("""el => {
                const r = el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
            }"""):
                candidate.click()
                break
        else:
            raise AssertionError("No active back button above the current tab")
    page.get_by_role("button", name=name, exact=True).filter(visible=True).first.click()


def visible_text(page, t):
    return page.get_by_text(t).filter(visible=True).count() > 0


def run(ctx):
    page = ctx.new_page()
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

    # --- offline: a screen that was never loaded waits for the network ---
    ctx.set_offline(True)
    page.wait_for_timeout(800)
    tab(page, "Медкарта")
    page.wait_for_timeout(1500)
    shot(page, "offline-records")
    assert visible_text(page, "Нет интернета. Загрузим, как только связь появится."), "no offline state"
    assert visible_text(page, "Нет интернета. Показаны последние"), "no offline banner"

    ctx.set_offline(False)
    page.wait_for_timeout(700)
    assert visible_text(page, "Связь восстановлена"), "no reconnect banner"
    page.wait_for_timeout(3500)
    shot(page, "back-online-records")
    assert not visible_text(page, "Нет интернета. Загрузим"), "still waiting after reconnect"
    assert not visible_text(page, "Связь восстановлена"), "reconnect banner did not go away"
    assert page.locator("text=/\\d+ (ноября|декабря|октября)/").filter(visible=True).count(), "records did not load"

    tab(page, "Мои записи")
    page.wait_for_timeout(2500)
    # --- text size ---
    tab(page, "Ещё")
    page.wait_for_timeout(1500)
    probe = page.get_by_text("Мои данные", exact=True).filter(visible=True).first
    before = probe.evaluate("e => parseFloat(getComputedStyle(e).fontSize)")
    page.get_by_role("tab", name="Очень крупный").filter(visible=True).first.click()
    page.wait_for_timeout(800)
    after = probe.evaluate("e => parseFloat(getComputedStyle(e).fontSize)")
    shot(page, "text-xlarge")
    print("font size", before, "->", after)
    assert after >= before * 1.25, f"text did not grow: {before} -> {after}"

    page.reload()
    page.wait_for_timeout(3000)
    label = page.get_by_role("button", name="Размер текста:", exact=False).first.get_attribute("aria-label")
    print("after reload:", label)
    assert "Очень крупный" in label, label
    shot(page, "welcome-after-reload")


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ru-RU")
    run(ctx)
    browser.close()
print("ok")
