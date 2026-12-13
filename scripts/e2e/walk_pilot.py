"""Exercise attendance, moving a visit, filling its slot, and viewing the published protocol."""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from time import monotonic
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[2].rstrip("/")
OUTPUT = Path(sys.argv[1])
assert urlparse(BASE).hostname in {"127.0.0.1", "localhost"}, "Use the isolated demo."
OUTPUT.mkdir(parents=True, exist_ok=True)
CARDIOLOGY = {
    "branchId": 101, "doctorId": 1103, "serviceIds": [1203],
}
BOOKINGS = "/v1/patient/clinics/alpha/appointments"
AVAILABILITY = "/v1/patient/clinics/alpha/availability?branchId=101&doctorId=1103&serviceIds=1203"
CONFIG = {"args": ["--no-sandbox"]}
if os.getenv("CHROME_PATH"):
    CONFIG["executable_path"] = os.environ["CHROME_PATH"]


def api(method, path, token=None, data=None, headers=None):
    request = Request(BASE + path, json.dumps(data).encode() if data is not None else None,
                      {"Accept": "application/json", **(headers or {})}, method=method)
    if data is not None:
        request.add_header("Content-Type", "application/json")
    if token:
        request.add_header("Authorization", "Bearer " + token)
    with urlopen(request, timeout=20) as response:
        return json.load(response) if response.status != 204 else None


def button(page, label):
    return page.get_by_role("button", name=label, exact=isinstance(label, str)).filter(visible=True).last


def text(page, label):
    return page.get_by_text(label, exact=isinstance(label, str)).filter(visible=True).last


def login_ui(browser, profile, doctor=False):
    page = browser.new_page(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True)
    page.set_default_timeout(16000)
    page.goto(BASE)
    if not doctor:
        size = button(page, re.compile("Размер текста"))
        size.click()
        size.click()
    button(page, "Войти как врач" if doctor else "Войти как пациент").click()
    text(page, profile).click()
    button(page, "Войти").click()
    target = text(page, "Расписание") if doctor else button(page, "Подобрать время")
    consent = button(page, "Принимаю")
    choose_role = button(page, "Как врач")
    expect(target.or_(consent).or_(choose_role).first).to_be_visible()
    if consent.is_visible():
        consent.click()
    if doctor:
        expect(target.or_(choose_role).first).to_be_visible()
        if choose_role.is_visible():
            choose_role.click()
    expect(target).to_be_visible()
    return page


def patient(phone):
    return api("POST", "/v1/auth/patient/login", data={
        "phone": phone, "password": "demo1234",
    })["tokens"]["accessToken"]


setup_start = monotonic()
holder = patient("+7 700 000 00 02")
waiting = patient("+7 700 000 00 01")
now = datetime.now(timezone(timedelta(hours=5)))
days = api("GET", AVAILABILITY, holder)["availableDates"]
day = next(
    date for date in days
    if 3 * 3600 < (datetime.fromisoformat(date + "T18:20:00+05:00") - now).total_seconds() < 47 * 3600
    and "18:20" in {s["time"] for s in api("GET", f"{AVAILABILITY}&date={date}", holder)["times"]}
)
held = api("POST", BOOKINGS, holder, {**CARDIOLOGY, "day": day, "time": "18:20"},
           {"Idempotency-Key": f"pilot-journey-{os.getpid()}"})["appointment"]

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(**CONFIG)
    patient_page = login_ui(browser, "Серикова Динара")
    holder_page = login_ui(browser, "Петров Алексей")
    doctor = login_ui(browser, "Нурланов Ерлан", doctor=True)
    print(f"Prepared the demo and signed in three roles in {monotonic() - setup_start:.1f} s.", flush=True)
    patient_page.screenshot(path=OUTPUT / "00-home.png")
    doctor.screenshot(path=OUTPUT / "00-doctor.png")
    start = monotonic()

    button(patient_page, "Подобрать время").click()
    patient_page.get_by_role("textbox", name="К кому и когда хотите записаться?").fill(
        f"Кардиолог {day} после 18:00, филиал Центр"
    )
    button(patient_page, "Найти свободное время").click()
    expect(text(patient_page, "Среди проверенных дат нет подходящего времени")).to_be_visible()
    button(patient_page, "Встать в лист ожидания").click()
    expect(text(patient_page, "Вы в листе ожидания")).to_be_visible()
    button(patient_page, "Назад").click()
    button(patient_page, re.compile("^Уведомления")).click()

    button(holder_page, re.compile("^Уведомления")).click()
    expect(text(holder_page, "Напоминание о приёме")).to_be_visible()
    button(holder_page, "Открыть запись").click()
    expect(holder_page).to_have_url(re.compile(r"/appointment/alpha/\d+"))
    with holder_page.expect_response(lambda response: "/attendance" in response.url and response.ok):
        button(holder_page, "Приду").evaluate("(el) => {el.click(); el.click()}")
    expect(text(holder_page, "Вы подтвердили визит")).to_be_visible()
    if f"/appointment/alpha/{held['id']}" not in holder_page.url:
        button(holder_page, "Назад").click()
        text(holder_page, "Мои записи").click()
        button(holder_page, re.compile("18:20.*Нурланов")).click()
        expect(holder_page).to_have_url(re.compile(fr"/appointment/alpha/{held['id']}"))
    holder_page.screenshot(path=OUTPUT / "01-attendance.png")
    button(holder_page, "Перенести").click()
    button(holder_page, re.compile(r"^(?!18:20$)\d{2}:\d{2}$")).first.click()
    button(holder_page, re.compile("Перенести на")).click()
    expect(text(holder_page, "Запись перенесена")).to_be_visible()

    offer = button(patient_page, "Записаться на это время")
    expect(offer).to_be_visible(timeout=42000)
    expect(text(patient_page, re.compile("Предложение действует до"))).to_be_visible()
    patient_page.screenshot(path=OUTPUT / "02-offer.png")
    with patient_page.expect_response(
        lambda response: "/waitlist/offers/" in response.url and response.request.method == "POST"
    ) as accepted:
        offer.click()
    assert accepted.value.status == 200
    new = accepted.value.json()["appointment"]
    assert (new["day"], new["timeFrom"], new["doctor"]["id"], new["place"]["branchId"]) == (day, "18:20", 1103, 101)
    expect(text(patient_page, "Вы записаны")).to_be_visible()

    doctor.get_by_role("button", name=re.compile(fr", {int(day[-2:])} ")).first.click()
    doctor.get_by_role("button", name=re.compile("18:20.*Серикова")).last.click()
    expect(doctor).to_have_url(re.compile(fr"/d/visit/alpha/{new['id']}"))
    text(doctor, "Протокол приёма").click()
    button(doctor, "Консультативный приём").click()
    doctor.get_by_label("Жалобы со слов пациента *").fill("Демо-приём")
    doctor.get_by_label("Заключение врача *").fill("Учебное заключение готово")
    button(doctor, "Назад").click()
    expect(text(doctor, "Выйти без сохранения протокола?")).to_be_visible()
    button(doctor, "Продолжить редактирование").click()
    expect(doctor.get_by_label("Заключение врача *")).to_have_value("Учебное заключение готово")
    print("Unsaved protocol survives the blocked back action.")
    button(doctor, "Сохранить итоговый протокол").click()
    expect(text(doctor, "Протокол сохранён")).to_be_visible()

    result_notice = text(patient_page, "Готовы результаты приёма")
    expect(result_notice).to_be_visible(timeout=45000)
    result_notice.click()
    expect(text(patient_page, "Что дальше после приёма")).to_be_visible()
    expect(text(patient_page, "Протокол приёма")).to_be_visible()
    button(patient_page, "Открыть учебные анализы").click()
    button(patient_page, "Общий анализ крови").click()
    button(patient_page, "Обсудить анализ").click()
    patient_page.get_by_role("textbox", name="Ваш вопрос").fill("как повысить")
    button(patient_page, "Отправить").click()
    button(patient_page, "Собрать вопросы врачу").click()
    dialog = patient_page.get_by_role("dialog")
    dialog.get_by_role("textbox", name="Вопрос 1", exact=True).fill("Какие результаты принести на приём?")
    dialog.get_by_role("button", name="Сохранить список").click()
    expect(dialog.get_by_text("Список обновлён")).to_be_visible()
    dialog.get_by_role("button", name="Закрыть").click()
    button(patient_page, "К бланку").click()
    button(patient_page, "Назад").click()
    expect(text(patient_page, re.compile("Какие результаты принести на приём"))).to_be_visible()
    patient_page.screenshot(path=OUTPUT / "03-follow-up.png")
    button(patient_page, "Записаться на повторный приём").click()
    expect(patient_page).to_have_url(re.compile(r"/book(?:\?.*)?$"))
    print(f"Pilot journey passed in {monotonic() - start:.1f} s after sign-in.")
    patient_page.go_back()
    expect(text(patient_page, "Что дальше после приёма")).to_be_visible()
    patient_page.go_back()
    if patient_page.url.endswith("/notifications"):
        button(patient_page, "Назад").click()
    button(patient_page, "Медкарта").click()
    patient_page.get_by_role("tab", name="Анализы", exact=True).click()
    button(patient_page, re.compile(r"^Пояснить анализ")).click()
    button(patient_page, "Общий анализ крови").click()
    expect(text(patient_page, "Какие результаты принести на приём?")).to_have_count(0)
    unrelated_questions = button(patient_page, "Вопросы к приёму")
    if unrelated_questions.is_visible():
        unrelated_questions.click()
        expect(patient_page.get_by_role("dialog").get_by_text(
            "В списке пока нет вопросов. Их можно собрать в чате этого бланка."
        )).to_be_visible()
    print("The appointment questions did not appear in the unlinked report.")
    jury = browser.new_page(viewport={"width": 360, "height": 800}, is_mobile=True)
    jury.goto(BASE + "/jury/", wait_until="domcontentloaded")
    history = jury.locator("#window-history")
    history.locator("summary").click()
    expect(history.get_by_text(f"Запись №{new['id']}", exact=True)).to_be_visible()
    expect(history.get_by_text(re.compile("От предложения до подтверждения прошло"))).to_be_visible()
    history.screenshot(path=OUTPUT / "04-window-history.png")
    print("Clinic history and doctor schedule agree on the appointment ID.")
    browser.close()
