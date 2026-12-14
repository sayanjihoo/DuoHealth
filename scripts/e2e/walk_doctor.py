# Smoke walk of the web build (Playwright). Usage:
#   python3 scripts/e2e/<name>.py <screenshots-dir> [base-url, default http://localhost:8081]
# CHROME_PATH=/path/to/chrome uses an installed Chrome instead of Playwright's Chromium.
# Selectors are text/aria based; RN-web keeps hidden screens in the DOM, so prefer .last
# or aria-label prefixes. See docs/HANDOFF.md → «Проверка в браузере».
import os
import re
LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
"""Patient books with Нурланов, then the doctor sees it, opens the card and saves a protocol."""
import sys
from playwright.sync_api import expect, sync_playwright

OUT = sys.argv[1]
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081"
n = [0]
errors = []


def shot(page, name):
    page.wait_for_timeout(800)
    path = f"{OUT}/{n[0]:02d}-{name}.png"
    n[0] += 1
    page.screenshot(path=path)
    print("shot", path, flush=True)


def text(page, t, nth=-1):
    loc = page.get_by_text(t, exact=True)
    (loc.last if nth == -1 else loc.nth(nth)).click()


def run(page):
    # --- patient books with the cardiologist (D2) ---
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
    # pick the first day chip that is selected (first free day) and the first time
    page.get_by_role("button", name=re.compile(r"^\d{2}:\d{2}$")).filter(visible=True).first.click()
    page.wait_for_timeout(1500)
    page.get_by_role("button", name="Записаться").last.click()
    page.wait_for_timeout(4000)
    shot(page, "patient-booked")
    done = page.locator("text=/^[а-я]+, \\d+ [а-я]+, \\d{2}:\\d{2}$/").first.inner_text()
    day_num = done.split(",")[1].strip().split()[0]
    print("day:", done, day_num)

    # --- sign out (Ещё → Выйти) ---
    page.get_by_role("button", name="Мои записи", exact=True).filter(visible=True).last.click()
    page.wait_for_timeout(2500)
    page.get_by_role("button", name="К талону", exact=True).filter(visible=True).last.click()
    text(page, "Ещё")
    page.wait_for_timeout(1500)
    text(page, "Выйти")
    page.wait_for_timeout(2500)

    # --- doctor by WhatsApp code ---
    text(page, "Войти как врач")
    page.wait_for_timeout(1000)
    text(page, "Нурланов Ерлан")
    page.wait_for_timeout(500)
    text(page, "Код в WhatsApp")
    page.wait_for_timeout(500)
    if page.get_by_text("Получить код", exact=True).count():
        text(page, "Получить код")
        page.wait_for_timeout(2000)
    page.locator("input").last.fill("000000")
    page.get_by_text("Войти", exact=True).last.click()
    page.wait_for_timeout(4000)
    if page.get_by_text("Принимаю", exact=True).count():
        text(page, "Принимаю")
        page.wait_for_timeout(3000)
    if page.get_by_text("Как врач", exact=True).count():
        text(page, "Как врач")
        page.wait_for_timeout(4000)
    shot(page, "doctor-today")
    chips = page.locator(f"[role=button][aria-label*=', {day_num} ']")
    print("chips", chips.count())
    if chips.count():
        chips.first.click()
        page.wait_for_timeout(4000)
    shot(page, "doctor-schedule")
    page.locator("[aria-label*='Серикова']").last.click()
    page.wait_for_timeout(3000)
    shot(page, "doctor-visit")
    text(page, "Карточка и история пациента")
    page.wait_for_timeout(4000)
    shot(page, "doctor-patient")
    page.locator("text=/^\\d+ [а-я]+, [а-я]{2}$/").first.click()
    page.wait_for_timeout(800)
    shot(page, "doctor-patient-open")
    page.go_back()
    page.wait_for_timeout(2000)
    text(page, "Протокол приёма")
    page.wait_for_timeout(3000)
    shot(page, "protocol-templates")
    page.locator("[aria-label='Консультативный приём']").last.click()
    page.wait_for_timeout(3000)
    shot(page, "protocol-empty")
    # try final with nothing filled → errors
    text(page, "Сохранить итоговый протокол")
    page.wait_for_timeout(1000)
    page.mouse.wheel(0, 3000)
    shot(page, "protocol-errors")
    page.mouse.wheel(0, -6000)
    page.get_by_label("Жалобы со слов пациента *").fill("Демо: жалоб нет, плановый осмотр.")
    text(page, "Не отягощён")
    page.get_by_label("Температура, °C").fill("36.6")
    page.get_by_label("Заключение врача *").fill("Демо-заключение: здоров.")
    page.get_by_label("Рекомендации и назначения").fill("Демо: контроль через год.")
    shot(page, "protocol-filled")
    with page.expect_response(
        lambda response: response.request.method == "PUT" and response.url.endswith("/protocol")
    ) as saved:
        text(page, "Сохранить итоговый протокол")
    assert saved.value.ok, f"protocol save returned {saved.value.status}"
    expect(page.get_by_text("Протокол сохранён", exact=True).filter(visible=True)).to_be_visible()
    errs = page.locator("text=/^(Обязательное поле|Нужно число|Выберите из списка|Дата в формате ГГГГ-ММ-ДД)$/")
    print("field errors:", errs.count())
    notice = page.locator("text=/^Проверьте поля протокола$/")
    if notice.count():
        print("NOTICE:", notice.last.locator("xpath=../..").inner_text())
    for i in range(errs.count()):
        el = errs.nth(i)
        el.scroll_into_view_if_needed()
        print(" -", el.inner_text(), el.bounding_box())
    if errs.count():
        errs.first.scroll_into_view_if_needed()
        shot(page, "protocol-error-field")
    page.mouse.wheel(0, 4000)
    shot(page, "protocol-saved")


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        run(page)
    except Exception as e:
        shot(page, "FAILED")
        print("FAILED", str(e).splitlines()[0])
        raise
    browser.close()

print("ERRORS:", errors[:5])
