# Smoke walk of the web build (Playwright). Usage:
#   python3 scripts/e2e/<name>.py <screenshots-dir> [base-url, default http://localhost:8081]
# CHROME_PATH=/path/to/chrome uses an installed Chrome instead of Playwright's Chromium.
# Selectors are text/aria based; RN-web keeps hidden screens in the DOM, so prefer .last
# or aria-label prefixes. See docs/HANDOFF.md → «Проверка в браузере».
import os
import re
LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
"""Walks the patient scenario in the web build and saves a screenshot per step."""
import sys
from playwright.sync_api import expect, sync_playwright

OUT = sys.argv[1]
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081"
shots = []
errors = []


def shot(page, name):
    page.wait_for_timeout(700)
    path = f"{OUT}/{len(shots):02d}-{name}.png"
    page.screenshot(path=path)
    shots.append(path)
    print("shot", path, flush=True)


def tap(page, text, exact=True, nth=0):
    page.get_by_text(text, exact=exact).locator("visible=true").nth(nth).click()


def add_second_doctor(route):
    response = route.fetch()
    payload = response.json()
    original = payload["doctors"][0]
    payload["doctors"].append({**original, "id": 999999, "name": "Әлиева Дана", "position": "Кардиолог"})
    route.fulfill(response=response, json=payload)


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="ru-RU")
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE)
    page.wait_for_timeout(2500)
    tap(page, "Войти как пациент")
    page.wait_for_timeout(800)
    tap(page, "Серикова Динара")
    tap(page, "Войти", nth=0)
    page.wait_for_timeout(3000)
    if page.get_by_text("Принимаю", exact=True).count():
        tap(page, "Принимаю")
        page.wait_for_timeout(2500)
    page.wait_for_timeout(2500)
    shot(page, "home")

    tap(page, "Новый талон")
    page.wait_for_timeout(2500)
    shot(page, "book-step")
    if page.get_by_text("Выберите филиал", exact=True).count():
        tap(page, "Центр")
        page.wait_for_timeout(2500)
        shot(page, "book-service")
    service_search = page.get_by_role("textbox", name="Поиск услуг")
    therapist = page.get_by_role("button", name="Консультация терапевта", exact=False)
    cardiology = page.get_by_role("button", name="Консультация кардиолога", exact=False)
    expect(cardiology).to_be_visible()
    service_search.fill("  ТЕРАПЕВТА, консультация  ")
    expect(therapist).to_be_visible()
    expect(cardiology).to_have_count(0)
    tap(page, "Диагностика")
    expect(page.get_by_text("Услуги не найдены", exact=True)).to_be_visible()
    page.get_by_role("button", name="Очистить поиск").click()
    expect(page.get_by_role("button", name="УЗИ органов брюшной полости", exact=False)).to_be_visible()
    tap(page, "Все")
    expect(cardiology).to_be_visible()

    doctors_route = "**/v1/patient/clinics/*/doctors?*"
    page.route(doctors_route, add_second_doctor)
    therapist.click()
    doctor_search = page.get_by_role("textbox", name="Имя или специальность врача")
    original_doctor = page.get_by_role("button", name="Ахметова Айгерим", exact=False)
    second_doctor = page.get_by_role("button", name="Әлиева Дана", exact=False)
    expect(second_doctor).to_be_visible()
    doctor_search.fill("КАРДИОЛОГ әлиева")
    expect(second_doctor).to_be_visible()
    expect(original_doctor).to_have_count(0)
    doctor_search.fill("неизвестный специалист")
    expect(page.get_by_text("Врачи не найдены", exact=True)).to_be_visible()
    page.get_by_role("button", name="Очистить поиск").click()
    expect(original_doctor).to_be_visible()
    page.unroute(doctors_route, add_second_doctor)
    page.wait_for_timeout(2500)
    shot(page, "book-doctor")
    page.locator("[role=button]:visible").filter(has_text="Ахметова Айгерим").first.click()
    page.wait_for_timeout(3500)
    shot(page, "book-time")
    # second available day, first time
    page.locator("[role=button]:visible").filter(has_text="Утро").count()
    chips = page.locator("text=/^\\d{2}:\\d{2}$/")
    chips.nth(2).click()
    page.wait_for_timeout(1500)
    shot(page, "book-confirm")
    tap(page, "Записаться", nth=0)
    page.wait_for_timeout(4000)
    shot(page, "book-done")

    page.get_by_role("button", name="Мои записи", exact=True).filter(visible=True).last.click()
    page.wait_for_timeout(3500)
    shot(page, "appointments")
    page.get_by_role("button", name=re.compile("Ахметова")).filter(visible=True).last.click()
    page.wait_for_timeout(2000)
    shot(page, "appointment")
    tap(page, "Отменить запись")
    page.wait_for_timeout(800)
    page.mouse.wheel(0, 800)
    shot(page, "cancel-confirm")
    page.go_back()
    page.wait_for_timeout(1500)
    shot(page, "appointments-back")
    tap(page, "Прошедшие")
    page.wait_for_timeout(3000)
    shot(page, "past")

    page.get_by_role("button", name="К талону", exact=True).filter(visible=True).last.click()
    page.get_by_role("button", name="Медкарта", exact=True).filter(visible=True).last.click()
    page.wait_for_timeout(4000)
    shot(page, "records")
    page.locator("[aria-label^='Приём']").last.click()
    page.wait_for_timeout(3000)
    shot(page, "visit")

    page.go_back()
    page.get_by_role("button", name="К талону", exact=True).filter(visible=True).last.click()
    page.get_by_role("button", name="Ещё", exact=True).filter(visible=True).last.click()
    page.wait_for_timeout(1500)
    page.get_by_text("Платежи и чеки", exact=True).last.click()
    page.wait_for_timeout(4000)
    shot(page, "payments")
    browser.close()

print("ERRORS:", errors[:10])
