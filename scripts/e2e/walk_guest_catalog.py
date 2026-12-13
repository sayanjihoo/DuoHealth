"""Verify public booking selection and the live confirmation boundary with synthetic data."""
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

output = Path(sys.argv[1])
base = sys.argv[2]
assert urlparse(base).hostname in {"127.0.0.1", "localhost"}, "Use an isolated demo."
output.mkdir(parents=True, exist_ok=True)
launch = {"args": ["--no-sandbox"]}
if os.getenv("CHROME_PATH"):
    launch["executable_path"] = os.environ["CHROME_PATH"]


def synthetic_live_catalog(route, with_phone):
    response = route.fetch()
    data = response.json()
    for clinic in data["clinics"]:
        clinic["source"] = "mydoc"
        for branch in clinic["branches"]:
            if with_phone:
                branch["phone"] = "+77000000000"
            else:
                branch.pop("phone", None)
    route.fulfill(response=response, json=data)


def pick_slot(page):
    expect(page.get_by_role("heading", name="Клиники и запись")).to_be_visible()
    page.get_by_text("Центр", exact=True).filter(visible=True).last.click()
    page.get_by_role("button", name=re.compile("^Консультация кардиолога")).filter(visible=True).first.click()
    page.get_by_role("button", name=re.compile("^Нурланов")).filter(visible=True).first.click()
    page.get_by_role("button", name=re.compile(r"^\d{2}:\d{2}$")).filter(visible=True).first.click()
    expect(page.get_by_text("Запись ещё не оформлена", exact=True)).to_be_visible()
    expect(page.get_by_text("Выбранное время", exact=True)).to_be_visible()
    expect(page.get_by_text("Данные пациента", exact=True)).to_have_count(0)
    expect(page.get_by_role("button", name="Записаться", exact=True)).to_have_count(0)


with sync_playwright() as p:
    browser = p.chromium.launch(**launch)
    requests = []
    page = browser.new_page(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True)
    page.on("request", lambda request: requests.append(request))
    page.route("**/v1/public/clinics", lambda route: synthetic_live_catalog(route, True))
    page.goto(base)
    expect(page).to_have_url(re.compile(r"/guest-book$"))
    expect(page.get_by_role("heading", name="Клиники и запись")).to_be_visible()
    for clinic in ("Бета", "Альфа"):
        page.get_by_role("button", name=re.compile(clinic)).filter(visible=True).last.click()
        expect(page.get_by_role("heading", name="Клиники и запись")).to_be_visible()
    page.screenshot(path=output / "01-guest-home.png")
    pick_slot(page)
    expect(page.get_by_role("button", name="Позвонить в клинику", exact=True)).to_be_visible()
    page.screenshot(path=output / "02-guest-confirmation.png")
    page.goto(base + "/records")
    expect(page.get_by_role("button", name="Войти как пациент", exact=True)).to_be_visible()
    page.get_by_role("button", name=re.compile("^Размер текста:")).click()
    page.get_by_role("button", name=re.compile("^Размер текста:")).click()
    page.get_by_text("Қазақша", exact=True).click()
    expect(page.get_by_role("heading", name="Клиникалар және жазылу")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.screenshot(path=output / "03-guest-kazakh-large-text.png")
    no_contact = browser.new_page(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True)
    no_contact.on("request", lambda request: requests.append(request))
    no_contact.route("**/v1/public/clinics", lambda route: synthetic_live_catalog(route, False))
    no_contact.goto(base)
    pick_slot(no_contact)
    expect(no_contact.get_by_text(re.compile("Номер филиала в каталоге не указан"))).to_be_visible()
    expect(no_contact.get_by_role("button", name="Позвонить в клинику", exact=True)).to_have_count(0)
    assert not [request.url for request in requests if request.method == "POST" and "/v1/" in request.url]
    browser.close()
print("Guest catalog, time selection, live confirmation boundary and protected route: PASS")
