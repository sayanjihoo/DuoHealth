"""Check the ticket and its navigation in an isolated demo web build.

Usage: python3 scripts/e2e/walk_visit_ticket.py http://127.0.0.1:3000 <screenshots-dir>
"""
import os, re, sys
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

base = sys.argv[1]
assert urlparse(base).hostname in ("localhost", "127.0.0.1"), "Run on an isolated demo."
out = Path(sys.argv[2])
out.mkdir(exist_ok=True)

def button(page, label):
    return page.get_by_role("button", name=label, exact=True).filter(visible=True).last

def visible(page, label):
    return page.get_by_text(label, exact=True).filter(visible=True).last

def sign_in(browser, lang="ru", large=False, *, clock=None, setup=None):
    page = browser.new_page(viewport={"width":360,"height":800}, is_mobile=True, has_touch=True)
    if clock:
        page.clock.set_fixed_time(clock)
    if setup:
        setup(page)
    page.goto(base)
    if lang == "kk":
        page.get_by_role("tab", name="Қазақша").click()
    if large:
        text_size = page.get_by_role("button", name=re.compile("Размер текста")).filter(visible=True).last
        text_size.click()
        text_size.click()
    button(page, "Войти как пациент" if lang == "ru" else "Пациент ретінде кіру").click()
    visible(page, "Серикова Динара").click()
    button(page, "Войти" if lang == "ru" else "Кіру").click()
    consent = button(page,"Принимаю" if lang == "ru" else "Қабылдаймын")
    home = button(page,"Новый талон" if lang == "ru" else "Жаңа талон")
    expect(consent.or_(home).first).to_be_visible(timeout=15000)
    if consent.is_visible():
        consent.click()
    expect(home).to_be_visible(timeout=15000)
    return page

def swipe(page, element):
    box = element.bounding_box()
    client=page.context.new_cdp_session(page)
    x = int(box["x"])+240
    y = int(box["y"])+10
    client.send("Input.dispatchTouchEvent",dict(type="touchStart", touchPoints=[dict(x=x,y=y)]))
    for delta in [25,55,90,139]:
        client.send("Input.dispatchTouchEvent",dict(type="touchMove",touchPoints=[dict(x=x-delta,y=y)]))
    client.send("Input.dispatchTouchEvent",dict(type="touchEnd",touchPoints=[]))

with sync_playwright() as pw:
    launch = {"args": ["--no-sandbox"]}
    if os.getenv("CHROME_PATH"):
        launch["executable_path"] = os.environ["CHROME_PATH"]
    browser = pw.chromium.launch(**launch)
    appointments = []

    def capture(response):
        if "/v1/patient/appointments?" in response.url and response.ok:
            appointments.extend(response.json()["appointments"])

    p=sign_in(browser, setup=lambda page: page.on("response", capture))
    expect(button(p,"Открыть запись")).to_be_visible(timeout=10000)
    expect(p.get_by_role("tab")).to_have_count(0)
    p.screenshot(path=out/"DuoHealth-ticket-appointment.png")
    button(p,"Мои вопросы врачу").click()
    p.get_by_role("textbox",name="Мои вопросы врачу").fill("Какие результаты принести на следующий приём?")
    button(p,"Демо очереди").click()
    expect(visible(p,"Сейчас принимают A16")).to_be_visible()
    p.screenshot(path=out/"DuoHealth-ticket-waiting.png")
    button(p,"Следующий пациент").click()
    called=visible(p,"Вас приглашают")
    expect(called).to_be_visible()
    assert called.evaluate("""el => {for(;el;el=el.parentElement) if(getComputedStyle(el).backgroundColor==='rgb(217, 250, 98)') return true;return false;}""")
    expect(visible(p,"Этаж 2 · кабинет 214")).to_be_visible()
    p.wait_for_timeout(230)
    p.screenshot(path=out/"DuoHealth-ticket-called.png")
    button(p,"К врачу").click()
    expect(p.get_by_role("textbox",name="Мои вопросы врачу")).to_have_value("Какие результаты принести на следующий приём?")
    expect(visible(p,"У врача")).to_be_visible()
    p.screenshot(path=out/"DuoHealth-ticket-doctor.png")
    button(p,"Выйти из демо").click()
    expect(button(p,"Открыть запись")).to_be_visible()
    swipe(p,button(p,"Открыть запись"))
    expect(p).to_have_url(re.compile(r"/records$"))
    visit=p.get_by_role("button",name=re.compile("^Приём")).filter(visible=True).first
    expect(visit).to_be_visible()
    p.screenshot(path=out/"DuoHealth-ticket-history.png")
    visit.click()
    expect(p).to_have_url(re.compile(r"/visit/[^/]+/\d+$"))
    button(p,"Назад").click()
    button(p,"К талону").click()
    button(p,"Новый талон").click()
    expect(p).to_have_url(re.compile(r"/book$"))
    print("RU 360 px: upcoming, questions, simulated call, clinic directions, swipe, past visit and new booking verified.")

    kk=sign_in(browser,"kk")
    expect(visible(kk,"Жанды талон")).to_be_visible()
    expect(button(kk,"Кезек демосы")).to_be_visible()
    button(kk,"Кезек демосы").click()
    button(kk,"Келесі пациент").click()
    expect(visible(kk,"Сізді шақырып жатыр")).to_be_visible()
    assert kk.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    print("KK 360 px: localized simulated queue and no horizontal overflow.")

    def no_upcoming(page):
        page.route("**/v1/patient/appointments?*", lambda route: route.fulfill(
            status=200, json={"appointments": [], "unavailableClinics": []}
        ) if "scope=upcoming" in route.request.url else route.continue_())

    post=sign_in(browser, setup=no_upcoming)
    expect(visible(post,"После приёма")).to_be_visible()
    expect(button(post,"Открыть заключение")).to_be_visible()
    post.screenshot(path=out/"DuoHealth-ticket-result.png")
    button(post,"Открыть заключение").click()
    expect(post).to_have_url(re.compile(r"/visit/[^/]+/\d+$"))
    print("Published result is available from the post-visit ticket.")

    first = next(a for a in appointments if a["place"]["clinicId"] == "alpha")
    start = datetime.fromisoformat(first["day"]+"T"+first["timeFrom"]+":00+05:00")
    morning = sign_in(browser, large=True, clock=start-timedelta(hours=2))
    button(morning,"Время на дорогу").click()
    button(morning,"30 мин").click()
    expect(visible(morning,"Выйти из дома")).to_be_visible()
    expect(visible(morning, (start - timedelta(minutes=30)).strftime("%H:%M"))).to_be_in_viewport()
    assert morning.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    morning.screenshot(path=out/"DuoHealth-ticket-departure.png")
    print("At very large text the ticket subtracts the selected travel time in UTC+5.")
    browser.close()
