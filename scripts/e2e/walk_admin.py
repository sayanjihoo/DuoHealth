# Clinic onboarding at /admin (ТЗ 1.2: a new clinic without an app release) — Playwright walk.
#   ADMIN_KEY=... python3 scripts/e2e/walk_admin.py <screenshots-dir> [gateway-url, default http://localhost:8080]
# Needs the demo server started with ADMIN_API_KEY set to the same value. The new clinic points
# at the in-process demo MIS (http://mock.internal/api) with the demo subscriber token
# (MOCK_TOKEN, default demo-subscriber-token-alpha), so no real MyDoc token is used.
import json
import os
import sys
import urllib.request
from playwright.sync_api import sync_playwright

LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
OUT = sys.argv[1]
BASE = (sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8080").rstrip("/")
KEY = os.environ["ADMIN_KEY"]
TOKEN = os.environ.get("MOCK_TOKEN", "demo-subscriber-token-alpha")
n = [0]
problems = []


def shot(page, name):
    page.wait_for_timeout(400)
    path = f"{OUT}/{n[0]:02d}-{name}.png"
    n[0] += 1
    page.screenshot(path=path, full_page=True)
    print("shot", path, flush=True)


def message(page, el_id):
    page.wait_for_function(
        f"() => {{ const m = document.getElementById('{el_id}'); return m.className.includes('ok') || m.className.includes('bad'); }}"
    )
    return page.locator(f"#{el_id}").inner_text()


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    page = browser.new_page(viewport={"width": 1280, "height": 900}, locale="ru-RU")
    page.on("console", lambda m: m.type == "error" and problems.append("console: " + m.text))
    page.on("pageerror", lambda e: problems.append("pageerror: " + str(e)))
    page.goto(BASE + "/admin")
    page.wait_for_selector("h1")

    # wrong key
    page.fill("#key", "not-the-admin-key-0000000000")
    page.click("#list")
    page.wait_for_selector("#listMsg.bad")
    text = page.locator("#listMsg").inner_text()
    assert "Неверный ключ" in text, text
    shot(page, "wrong-key")
    problems[:] = [x for x in problems if "403" not in x]  # the expected 403 is logged by Chrome

    # right key: the clinics already connected
    page.fill("#key", KEY)
    page.click("#list")
    page.wait_for_selector("#clinics:not([hidden]) tbody tr")
    before = page.locator("#clinics tbody tr").count()
    shot(page, "clinic-list")

    # a token MyDoc does not accept
    page.fill("#name", "Клиника Гамма")
    page.fill("#city", "Петропавловск")
    page.fill("#id", "gamma")
    page.fill("#token", "wrong-subscriber-token")
    page.fill("#baseUrl", "http://mock.internal/api")
    page.click("#submit")
    page.wait_for_selector("#addMsg.bad")
    text = page.locator("#addMsg").inner_text()
    assert "MyDoc не принял" in text, text
    shot(page, "token-rejected")
    problems[:] = [x for x in problems if "400" not in x]

    # a valid token but an unavailable source
    page.fill("#token", TOKEN)
    page.fill("#sourceId", "999")
    page.click("#submit")
    page.wait_for_selector("#addMsg.bad >> text=/patientsources")
    shot(page, "source-rejected")
    problems[:] = [x for x in problems if "400" not in x]

    # the right token and a source from this subscriber's catalog
    page.fill("#sourceId", "1")
    page.click("#submit")
    page.wait_for_selector("#addMsg.ok >> text=подключена")
    text = page.locator("#addMsg").inner_text()
    assert "Клиника Гамма" in text and "филиалов в MyDoc: 2" in text, text
    assert "ID источника записи: 1" in text, text
    assert page.input_value("#token") == "", "token must be cleared after connecting"
    page.wait_for_function(f"() => document.querySelectorAll('#clinics tbody tr').length === {before + 1}")
    row = page.locator("#clinics tbody tr", has_text="gamma").inner_text()
    assert "работает" in row, row
    shot(page, "connected")

    html = page.content()
    assert TOKEN not in html, "the token must not stay on the page"
    browser.close()

# The clinic is in the app right away: capabilities are public
with urllib.request.urlopen(BASE + "/v1/meta/capabilities") as res:
    clinics = json.load(res)["clinics"]
assert "gamma" in clinics, list(clinics)
print("app sees clinics:", sorted(clinics))

if problems:
    print("PROBLEMS:", *problems, sep="\n  ")
    sys.exit(1)
print("ok")
