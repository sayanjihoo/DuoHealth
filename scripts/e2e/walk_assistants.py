"""Run both assistants against the synthetic demo gateway in a mobile-sized browser."""
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

OUT = Path(sys.argv[1])
BASE = sys.argv[2]
LAUNCH = {"args": ["--no-sandbox"]}
if os.getenv("CHROME_PATH"):
    LAUNCH["executable_path"] = os.environ["CHROME_PATH"]


def button(page, label):
    return page.get_by_role("button", name=label, exact=True).locator("visible=true").last


def shown(page, label):
    return page.get_by_text(label, exact=True).locator("visible=true").last


def login(page, kazakh=False):
    page.goto(BASE)
    if kazakh:
        page.get_by_role("tab", name="Қазақша").click()
    button(page, "Пациент ретінде кіру" if kazakh else "Войти как пациент").click()
    page.get_by_text("Серикова Динара", exact=True).locator("visible=true").last.click()
    button(page, "Кіру" if kazakh else "Войти").click()
    consent = button(page, "Қабылдаймын" if kazakh else "Принимаю")
    home = button(page, "Уақыт таңдау" if kazakh else "Подобрать время")
    expect(consent.or_(home).first).to_be_visible(timeout=12000)
    if consent.is_visible():
        consent.click()
    expect(home).to_be_visible(timeout=12000)


def pick_doctor(page, label="К какому врачу вы хотите попасть?"):
    if shown(page, label).is_visible():
        page.get_by_role("button", name=re.compile(r"(Нурланов|Ахметова|Ким)")).locator("visible=true").first.click()


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ru-RU")
    login(page)
    button(page, "Подобрать время").click()
    search = page.get_by_role("textbox", name="К кому и когда хотите записаться?")
    search.fill("Нужен кардиолог после 09:00, филиал Центр")
    requests = []
    page.on("request", lambda request: requests.append(request)
            if "/assistant/booking-example" in request.url else None)
    button(page, "Найти свободное время").click()
    slot = page.get_by_role("button", name=re.compile(r"· \d\d:\d\d$")).locator("visible=true").first
    expect(slot.or_(shown(page, "К какому врачу вы хотите попасть?")).first).to_be_visible(timeout=12000)
    pick_doctor(page)
    expect(slot).to_be_visible(timeout=12000)
    page.screenshot(path=OUT / "booking-options.png")
    slot.click()
    expect(shown(page, "Проверьте запись")).to_be_visible()
    assert not requests, "free text must not use the model endpoint"
    posts = []
    page.on("request", lambda request: posts.append(request)
            if request.method == "POST" and request.url.endswith("/appointments") else None)
    confirm = button(page, "Записаться")
    confirm.evaluate("(el) => { el.click(); el.click(); }")
    expect(shown(page, "Вы записаны")).to_be_visible(timeout=12000)
    assert len(posts) == 1, f"Expected one confirmation request, got {len(posts)}"
    page.screenshot(path=OUT / "booking-confirmed.png")
    button(page, "Вернуться к подбору").click()
    search.fill("")
    button(page, "Терапевт после 23:00").click()
    no_slots = shown(page, "Среди проверенных дат нет подходящего времени")
    expect(no_slots.or_(shown(page, "К какому врачу вы хотите попасть?")).first).to_be_visible(timeout=12000)
    pick_doctor(page)
    expect(no_slots).to_be_visible(timeout=12000)
    expect(shown(page, "Предложение не резервирует время. Его нужно подтвердить.")).to_be_visible()
    button(page, "Встать в лист ожидания").click()
    expect(shown(page, "Вы в листе ожидания")).to_be_visible(timeout=12000)
    page.screenshot(path=OUT / "waitlist.png")

    search.fill("Кардиолог после 09:00, филиал Центр")
    button(page, "Найти свободное время").click()
    expect(slot.or_(shown(page, "К какому врачу вы хотите попасть?")).first).to_be_visible(timeout=12000)
    pick_doctor(page)
    rejected_label = slot.inner_text()
    slot.click()
    expect(shown(page, "Проверьте запись")).to_be_visible()
    page.route(
        "**/appointments",
        lambda route: route.fulfill(status=409, json={
            "error": {"code": "SLOT_TAKEN", "message": "Это время уже заняли.", "retryable": False}
        }) if route.request.method == "POST" else route.continue_(),
    )
    button(page, "Записаться").click()
    expect(shown(page, "Это время уже заняли.")).to_be_visible()
    expect(shown(page, "Поиск повторяется по вашим условиям.")).to_be_visible()
    expect(button(page, rejected_label)).to_have_count(0)
    page.unroute("**/appointments")

    search.fill("Кардиолог завтра после 09:00, филиал Центр")
    page.route("**/availability?*", lambda route: route.abort("internetdisconnected"))
    button(page, "Найти свободное время").click()
    expect(shown(page, "Нет связи с сервером. Проверьте интернет и повторите.")).to_be_visible(timeout=12000)
    page.unroute("**/availability?*")
    button(page, "Назад").click()
    shown(page, "Медкарта").click()
    page.get_by_role("tab", name="Анализы", exact=True).click()
    expect(shown(page, "Общий анализ крови (демо)")).to_be_visible(timeout=12000)
    page.screenshot(path=OUT / "record-labs.png")
    button(page, "Пояснить анализ").click()
    button(page, "Общий анализ крови").click()
    expect(shown(page, "Ниже интервала бланка")).to_be_visible()
    expect(shown(page, "Что спросить у врача")).to_be_visible()
    page.screenshot(path=OUT / "lab-explanation.png")
    button(page, "Пример с разными единицами").click()
    expect(shown(page, "Единицы результата и интервала различаются.")).to_be_visible()
    expect(shown(page, "В бланке нет референсного интервала.")).to_be_visible()
    page.screenshot(path=OUT / "lab-reference-unavailable.png")
    page.close()

    kk = browser.new_page(viewport={"width": 390, "height": 844}, locale="kk-KZ")
    login(kk, kazakh=True)
    button(kk, "Уақыт таңдау").click()
    kk.get_by_role("textbox", name="Кімге және қашан жазылғыңыз келеді?").fill(
        "Орталық филиалында сағат 09:00-ден кейін жүрек дәрігері керек"
    )
    button(kk, "Бос уақытты табу").click()
    next_slot = kk.get_by_role("button", name=re.compile(r"· \d\d:\d\d$")).locator("visible=true").first
    expect(next_slot.or_(shown(kk, "Қай дәрігерге барғыңыз келеді?")).first).to_be_visible(timeout=12000)
    pick_doctor(kk, "Қай дәрігерге барғыңыз келеді?")
    expect(next_slot).to_be_visible(timeout=12000)
    kk.screenshot(path=OUT / "booking-kazakh.png")
    browser.close()
print("Assistant scenarios passed")
