# Doctor documents (ТЗ 5.10) — smoke walk of the web build (Playwright). Usage:
#   python3 scripts/e2e/<name>.py <screenshots-dir> [base-url, default http://localhost:8081]
# CHROME_PATH=/path/to/chrome uses an installed Chrome instead of Playwright's Chromium.
# Selectors are text/aria based; RN-web keeps hidden screens in the DOM, so prefer .last
# or aria-label prefixes. See docs/HANDOFF.md → «Проверка в браузере».
import os
import re
LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
"""Patient books with Нурланов; the doctor issues a signed certificate; the patient sees it."""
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
    # --- documents of the visit (ТЗ 5.10) ---
    text(page, "Справки и документы")
    page.wait_for_timeout(3000)
    shot(page, "documents-empty")
    text(page, "Новая справка")
    page.wait_for_timeout(3000)
    shot(page, "certificate-form")
    text(page, "Подписать и выдать пациенту")
    page.wait_for_timeout(1000)
    shot(page, "certificate-errors")
    text(page, "Для бассейна")
    page.get_by_label("Текст справки *").fill("Демо: противопоказаний к посещению бассейна нет.")
    with page.expect_response(
        lambda response: response.request.method == "POST" and response.url.endswith("/documents")
    ) as draft:
        text(page, "Сохранить черновик")
    assert draft.value.ok and draft.value.json()["document"]["status"] == "draft"
    page.wait_for_timeout(2500)
    shot(page, "certificate-draft")
    with page.expect_response(
        lambda response: response.request.method == "PUT" and "/documents/" in response.url
    ) as signed:
        text(page, "Подписать и выдать пациенту")
    assert signed.value.ok and signed.value.json()["document"]["status"] == "signed"
    page.wait_for_timeout(3000)
    page.mouse.wheel(0, 3000)
    shot(page, "certificate-signed")
    with page.context.expect_page() as popup:
        text(page, "Открыть документ")
    doc = popup.value
    doc.wait_for_load_state()
    doc.wait_for_timeout(1500)
    doc.screenshot(path=f"{OUT}/{n[0]:02d}-certificate-file.png", full_page=True)
    n[0] += 1
    inks = doc.locator('img[src$=".png"]')
    expect(inks).to_have_count(2)
    assert inks.evaluate_all("(images) => images.every((image) => image.complete && image.naturalWidth > 0)")
    print("Published document opened with both demo PNGs.")
    doc.close()
    text(page, "К документам приёма")
    page.wait_for_timeout(2500)
    shot(page, "documents-list")

    # --- the patient sees the signed certificate ---
    page.go_back()
    page.wait_for_timeout(1500)
    page.go_back()
    page.wait_for_timeout(1500)
    text(page, "Профиль")
    page.wait_for_timeout(1500)
    text(page, "Выйти")
    page.wait_for_timeout(2500)
    text(page, "Войти как пациент")
    page.wait_for_timeout(800)
    text(page, "Серикова Динара")
    page.get_by_text("Войти", exact=True).first.click()
    page.wait_for_timeout(5000)
    text(page, "Медкарта")
    page.wait_for_timeout(3000)
    text(page, "Документы")
    page.wait_for_timeout(3000)
    shot(page, "patient-documents")
    assert page.get_by_text("Справка: для бассейна").filter(visible=True).count(), "patient does not see the issued certificate"


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        run(page)
    except Exception as e:
        shot(page, "FAILED")
        print("FAILED", str(e).splitlines()[0])
        raise
    print("ERRORS:", errors)
    browser.close()
