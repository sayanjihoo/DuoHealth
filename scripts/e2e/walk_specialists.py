"""Specialists of a branch on synthetic data: specialty groups, the data time, doctor-first booking.

python3 scripts/e2e/walk_specialists.py <screenshots dir> http://127.0.0.1:8080
"""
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

with sync_playwright() as p:
    browser = p.chromium.launch(**launch)
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ru-RU")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    specialists = []
    page.on(
        "response",
        lambda r: specialists.append(r.status) if "/specialists?" in r.url else None,
    )

    page.goto(base)
    expect(page).to_have_url(re.compile(r"/guest-book$"))
    expect(page.get_by_role("heading", name="Клиники и запись")).to_be_visible()
    page.get_by_role("button", name=re.compile("Альфа")).filter(visible=True).last.click()
    page.get_by_text("Центр", exact=True).filter(visible=True).last.click()

    page.get_by_role("button", name="Врачи и специальности").filter(visible=True).last.click()
    # The synthetic clinic says where its data comes from, with the time it was read.
    expect(page.get_by_text(re.compile(r"^Данные демо-МИС на \d{2}:\d{2}$")).last).to_be_visible()
    expect(page.get_by_text("Данные MyDoc на", exact=False)).to_have_count(0)
    for specialty in ["Врач УЗИ", "Кардиолог", "Терапевт"]:
        expect(page.get_by_text(specialty, exact=True).filter(visible=True).first).to_be_visible()
    expect(page.get_by_text("Нурланов Ерлан Маратович").filter(visible=True).first).to_be_visible()
    page.screenshot(path=str(output / "specialists-ru.png"), full_page=True)

    # Search narrows to one doctor by specialty.
    page.get_by_label("Врач, специальность или услуга").filter(visible=True).last.fill("кардиолог")
    expect(page.get_by_text("Ахметова Айгерим Болатовна").filter(visible=True)).to_have_count(0)

    # A service under the doctor opens the time step for that doctor and service.
    page.get_by_role("button", name=re.compile("^Консультация кардиолога")).filter(
        visible=True
    ).first.click()
    expect(page.get_by_role("button", name=re.compile(r"^\d{2}:\d{2}$")).filter(visible=True).first).to_be_visible()
    expect(page.get_by_text(re.compile("Нурланов")).filter(visible=True).first).to_be_visible()
    page.get_by_role("button", name=re.compile(r"^\d{2}:\d{2}$")).filter(visible=True).first.click()
    expect(page.get_by_text("Консультация кардиолога").filter(visible=True).first).to_be_visible()
    page.screenshot(path=str(output / "specialists-confirm.png"), full_page=True)

    assert specialists and all(s == 200 for s in specialists), specialists
    assert not errors, errors
    browser.close()
print("walk_specialists: PASS")
