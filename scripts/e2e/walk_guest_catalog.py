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


def synthetic_live_catalog(route):
    response = route.fetch()
    data = response.json()
    for clinic in data["clinics"]:
        clinic["source"] = "mydoc"
        for branch in clinic["branches"]:
            branch["phone"] = "+77000000000"
    route.fulfill(response=response, json=data)


with sync_playwright() as p:
    browser = p.chromium.launch(**launch)
    page = browser.new_page(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True)
    page.route("**/v1/public/clinics", synthetic_live_catalog)
    page.goto(base)
    booking = page.get_by_role("button", name="Найти врача и время", exact=True)
    expect(booking).to_be_visible()
    page.screenshot(path=output / "01-guest-home.png")
    booking.click()
    page.get_by_text("Центр", exact=True).filter(visible=True).last.click()
    page.get_by_role("button", name=re.compile("^Консультация кардиолога")).filter(visible=True).first.click()
    page.get_by_role("button", name=re.compile("^Нурланов")).filter(visible=True).first.click()
    page.get_by_role("button", name=re.compile(r"^\d{2}:\d{2}$")).filter(visible=True).first.click()
    expect(page.get_by_text("Подтвердите запись через клинику", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Позвонить в клинику", exact=True)).to_be_visible()
    expect(page.get_by_text("Данные пациента", exact=True)).to_have_count(0)
    expect(page.get_by_role("button", name="Записаться", exact=True)).to_have_count(0)
    page.screenshot(path=output / "02-guest-confirmation.png")
    page.goto(base + "/records")
    expect(page.get_by_role("button", name="Войти как пациент", exact=True)).to_be_visible()
    page.get_by_role("button", name=re.compile("^Размер текста:")).click()
    page.get_by_role("button", name=re.compile("^Размер текста:")).click()
    page.get_by_text("Қазақша", exact=True).click()
    expect(page.get_by_role("button", name="Дәрігер мен уақытты табу", exact=True)).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    page.screenshot(path=output / "03-guest-kazakh-large-text.png")
    browser.close()
print("Guest catalog, time selection, live confirmation boundary and protected route: PASS")
