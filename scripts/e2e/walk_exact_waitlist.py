"""Prove exact preferences, cancellation and booking in an isolated, seeded demo."""
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from playwright.sync_api import expect, sync_playwright

out = Path(sys.argv[1])
base = sys.argv[2].rstrip("/")
assert urlparse(base).hostname in {"127.0.0.1", "localhost"}, "Use a private local demo."
launch = {"args": ["--no-sandbox"]}
if os.getenv("CHROME_PATH"):
    launch["executable_path"] = os.environ["CHROME_PATH"]


def api(method, path, token=None, body=None, extra=None):
    headers = dict(extra or {})
    if body is not None:
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(base + path, json.dumps(body).encode() if body is not None else None,
                      headers, method=method)
    with urlopen(request, timeout=18) as response:
        return json.load(response)


def button(page, label):
    return page.get_by_role("button", name=label, exact=isinstance(label, str)).filter(visible=True).last


def text(page, label):
    return page.get_by_text(label, exact=isinstance(label, str)).filter(visible=True).last


def patient(phone):
    return api("POST", "/v1/auth/patient/login", body={"phone": phone, "password": "demo1234"})["tokens"]["accessToken"]


holder = patient("+7 700 000 00 02")
waiting = patient("+7 700 000 00 01")
visit_path = "/v1/patient/clinics/alpha/appointments"
availability = "/v1/patient/clinics/alpha/availability?branchId=101&doctorId=1103&serviceIds=1203"
day = api("GET", availability, holder)["availableDates"][3]
starts = [s["time"] for s in api("GET", availability + f"&date={day}", holder)["times"]]
assert any(time < "18:00" for time in starts) and "18:20" in starts
busy = api("POST", visit_path, holder, {
    "branchId": 101, "doctorId": 1103, "serviceIds": [1203], "day": day, "time": "18:20",
}, {"Idempotency-Key": f"walk-exact-waitlist-{os.getpid()}"})["appointment"]

def sign_in_large(browser, name="Серикова Динара"):
    page = browser.new_page(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True)
    page.set_default_timeout(15000)
    page.goto(base)
    button(page, re.compile("Размер текста")).click()
    button(page, re.compile("Размер текста")).click()
    button(page, "Войти как пациент").click()
    text(page, name).click()
    button(page, "Войти").click()
    home = button(page, "Подобрать время")
    consent = button(page, "Принимаю")
    expect(home.or_(consent).first).to_be_visible(timeout=15000)
    if consent.is_visible():
        consent.click()
    expect(home).to_be_visible()
    return page


with sync_playwright() as p:
    browser = p.chromium.launch(**launch)
    page = sign_in_large(browser)

    # Seeded consultation already confirmed by the demo clinic shows its preparation note.
    confirmed = next(v for v in api("GET", "/v1/patient/appointments?scope=upcoming", waiting)["appointments"]
                     if v["status"] == "confirmed" and v["place"]["clinicId"] == "alpha"
                     and any(s["id"] == 1203 for s in v["services"]))
    button(page, "Мои записи").click()
    cards = page.get_by_role("button", name=re.compile(f"{confirmed['timeFrom']}.*Нурланов"))
    cards.filter(visible=True).last.click()
    expect(text(page, "Как подготовиться")).to_be_visible()
    page.screenshot(path=out / "preparation-large.png")
    page.close()

    page = sign_in_large(browser)
    button(page, "Подобрать время").click()
    search = page.get_by_role("textbox", name="К кому и когда хотите записаться?")
    search.fill(f"Кардиолог {day} после 18:00, филиал Центр")
    button(page, "Найти свободное время").click()
    expect(text(page, "Среди проверенных дат нет подходящего времени")).to_be_visible()
    expect(text(page, re.compile("После 18:00"))).to_be_visible()
    sign_up = button(page, "Встать в лист ожидания")
    sign_up.scroll_into_view_if_needed()
    page.screenshot(path=out / "waitlist-conditions-large.png")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    sign_up.click()
    expect(text(page, "Вы в листе ожидания")).to_be_visible()
    preferences = api("GET", "/v1/patient/waitlist", waiting)["subscriptions"][0]
    assert preferences["dateFrom"] == preferences["dateTo"] == day
    assert preferences["preferences"]["after"] == "18:00" and preferences["preferences"]["afterExclusive"]
    assert not preferences["offers"]

    holder_page = sign_in_large(browser, "Петров Алексей")
    button(holder_page, "Мои записи").click()
    button(holder_page, re.compile("18:20.*Нурланов")).click()
    expect(holder_page).to_have_url(re.compile(fr"/appointment/alpha/{busy['id']}(?:\?.*)?$"))
    button(holder_page, "Отменить запись").click()
    with holder_page.expect_response(
        lambda response: response.request.method == "DELETE"
        and response.url.endswith(f"/appointments/{busy['id']}")
    ) as cancelled:
        button(holder_page, "Да, отменить").click()
    assert cancelled.value.ok, f"cancellation returned {cancelled.value.status}"
    expect(text(holder_page, "Запись отменена")).to_be_visible()
    print("Patient cancelled through the interface and saw confirmation.", flush=True)
    button(page, "Назад").click()
    button(page, re.compile("^Уведомления")).click()
    offer = button(page, "Записаться на это время")
    expect(offer).to_be_visible(timeout=40000)
    expect(text(page, re.compile("18:20"))).to_be_visible()
    offer.click()
    expect(text(page, "Вы записаны")).to_be_visible()
    results = api("GET", "/v1/patient/appointments?scope=upcoming", waiting)["appointments"]
    assert any(v["day"] == day and v["timeFrom"] == "18:20" for v in results)
    page.screenshot(path=out / "waitlist-booked-large.png")
    print("Exact waitlist and preparation verified in the 360 px browser at very large text.")
    browser.close()
