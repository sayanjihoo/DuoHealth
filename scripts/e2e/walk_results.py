# «Готовы результаты приёма» (ТЗ 4.11 + 4.4) — Playwright walk of the all-in-one demo server.
#   python3 scripts/e2e/walk_results.py <screenshots-dir> [base-url, default http://localhost:8080]
# Setup through the API (as the apps would do it): the patient books a consultation, the doctor
# finishes the protocol. Then in the web build the patient sees the banner on «Главная», opens the
# visit with its protocol; in the Kazakh interface the inbox line is in Kazakh too.
import json
import os
import sys
import urllib.request
from playwright.sync_api import sync_playwright

LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
OUT = sys.argv[1]
BASE = (sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8080").rstrip("/")
n = [0]


def api(method, path, token=None, body=None, headers=None):
    req = urllib.request.Request(BASE + path, method=method)
    req.add_header("accept", "application/json")
    if token:
        req.add_header("authorization", "Bearer " + token)
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header("content-type", "application/json")
    with urllib.request.urlopen(req, data) as res:
        return json.load(res)


def login(kind, phone):
    return api("POST", f"/v1/auth/{kind}/login", body={"phone": phone, "password": "demo1234"})["tokens"]["accessToken"]


def shot(page, name):
    page.wait_for_timeout(600)
    path = f"{OUT}/{n[0]:02d}-{name}.png"
    n[0] += 1
    page.screenshot(path=path)
    print("shot", path, flush=True)


def visible_text(page, text):
    return page.get_by_text(text, exact=False).filter(visible=True)


# --- setup: a visit with a final protocol -------------------------------------------------------
p1 = login("patient", "+7 700 000 00 01")
d2 = login("doctor", "+7 700 000 01 02")
base = "/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=1203&doctorId=1103"
first = api("GET", base, p1)
day = (first["availableDates"][1:2] or [first["date"]])[0]
avail = api("GET", f"{base}&date={day}", p1)
booked = api(
    "POST",
    "/v1/patient/clinics/alpha/appointments",
    p1,
    {"branchId": 101, "serviceIds": [1203], "doctorId": 1103, "day": day, "time": avail["times"][0]["time"]},
    {"idempotency-key": f"walk-results-{os.getpid()}"},
)["appointment"]
templates = api("GET", "/v1/doctor/clinics/alpha/protocol-templates", d2)["templates"]
consult = next(t for t in templates if t["name"] == "Консультативный приём")
template = api("GET", f"/v1/doctor/clinics/alpha/protocol-templates/{consult['id']}", d2)["template"]
values = {}
for f in (f for s in template["sections"] for f in s["fields"] if f["required"]):
    t = f["type"]
    values[f["id"]] = (
        f["options"][0] if t == "select" else [f["options"][0]] if t == "multiselect" else 1 if t == "number"
        else booked["day"] if t == "date" else True if t == "checkbox" else "Демо: " + f["label"]
    )
api("PUT", f"/v1/doctor/clinics/alpha/appointments/{booked['id']}/protocol", d2,
    {"templateId": template["id"], "status": "final", "values": values})
print("visit", booked["id"], booked["day"], booked["timeFrom"], "protocol final")

with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)

    # --- Russian: banner on «Главная» → the published visit result ----------------------------
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ru-RU")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(BASE)
    page.wait_for_timeout(2500)
    page.get_by_text("Войти как пациент", exact=True).filter(visible=True).last.click()
    page.wait_for_timeout(800)
    page.get_by_text("Серикова Динара", exact=True).filter(visible=True).last.click()
    page.get_by_text("Войти", exact=True).first.click()
    page.wait_for_timeout(5000)
    if page.get_by_text("Принимаю", exact=True).count():
        page.get_by_text("Принимаю", exact=True).filter(visible=True).last.click()
        page.wait_for_timeout(2500)
    banner = visible_text(page, "Готовы результаты приёма")
    assert banner.count(), "no «Готовы результаты приёма» banner on Главная"
    shot(page, "home-banner")
    banner.first.click()
    page.wait_for_timeout(4000)
    body = page.inner_text("body").lower()
    assert "заключение опубликовано" in body, "visit does not show the published result state"
    assert "протокол приёма" in body, "visit screen has no link to the protocol"
    shot(page, "visit-results")
    page.get_by_text("Протокол приёма", exact=False).filter(visible=True).first.click()
    page.wait_for_timeout(3500)
    shot(page, "protocol")
    assert not errors, errors
    page.close()

    # --- Kazakh: the inbox line is translated -----------------------------------------------
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="kk-KZ")
    ctx.add_init_script("localStorage.setItem('mydoc.language', 'kk')")
    page = ctx.new_page()
    page.goto(BASE)
    page.wait_for_timeout(2500)
    page.get_by_text("Пациент ретінде кіру", exact=True).filter(visible=True).last.click()
    page.wait_for_timeout(800)
    page.get_by_text("Серикова Динара", exact=True).filter(visible=True).last.click()
    page.get_by_text("Кіру", exact=True).first.click()
    page.wait_for_timeout(5000)
    if page.get_by_text("Қабылдаймын", exact=True).count():
        page.get_by_text("Қабылдаймын", exact=True).filter(visible=True).last.click()
        page.wait_for_timeout(2500)
    assert visible_text(page, "Қабылдау нәтижелері дайын").count(), "banner is not in Kazakh"
    shot(page, "home-kk")
    # Web keeps the session in memory only: navigate inside the app, not with page.goto().
    page.get_by_text("Хабарламалар", exact=False).filter(visible=True).first.click()
    page.wait_for_timeout(3000)
    text = page.inner_text("body")
    assert "Қабылдау нәтижелері дайын" in text, "inbox line is not in Kazakh"
    assert "Готовы результаты приёма" not in text, "Russian inbox text left in the Kazakh interface"
    shot(page, "inbox-kk")
    browser.close()

print("ok")
