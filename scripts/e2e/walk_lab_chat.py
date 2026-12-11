"""Verify the local teaching chat in an isolated demo, including privacy and retry."""
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

out = Path(sys.argv[1])
base = sys.argv[2].rstrip("/")
assert urlparse(base).hostname in {"127.0.0.1", "localhost"}, "Use the local synthetic gateway."
launch = {"args": ["--no-sandbox"]}
if os.getenv("CHROME_PATH"):
    launch["executable_path"] = os.environ["CHROME_PATH"]


def text(page, name):
    return page.get_by_text(name, exact=True).filter(visible=True).last


def button(page, name):
    return page.get_by_role("button", name=name, exact=True).filter(visible=True).last


def lab_entry(page, language):
    kk = language == "kk"
    page.goto(base)
    if kk:
        page.get_by_role("tab", name="Қазақша").click()
    else:
        text_size = page.get_by_role("button", name=re.compile("Размер текста"))
        text_size.click()
        text_size.click()
    button(page, "Пациент ретінде кіру" if kk else "Войти как пациент").click()
    text(page, "Серикова Динара").click()
    button(page, "Кіру" if kk else "Войти").click()
    consent = button(page, "Қабылдаймын" if kk else "Принимаю")
    home = button(page, "Уақыт таңдау" if kk else "Подобрать время")
    expect(consent.or_(home).first).to_be_visible(timeout=15000)
    if consent.is_visible():
        consent.click()
    expect(home).to_be_visible()
    if kk:
        page.get_by_role("button", name="Талдауды түсіндіру", exact=False).filter(visible=True).last.click()
    else:
        text(page, "Медкарта").click()
        page.get_by_role("tab", name="Анализы", exact=True).click()
        button(page, "Пояснить анализ").click()


def message(page, phrase, kk=False, double=False):
    field = page.get_by_role("textbox", name="Сұрағыңыз" if kk else "Ваш вопрос")
    field.fill(phrase)
    send = button(page, "Жіберу" if kk else "Отправить")
    send.scroll_into_view_if_needed()
    if double:
        send.evaluate("(el) => { el.click(); el.click(); }")
    else:
        send.click()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(**launch)
    session = browser.new_context(viewport={"width": 360, "height": 780}, is_mobile=True, has_touch=True)
    page = session.new_page()
    page.set_default_timeout(15000)
    requests = []

    def watch(request):
        if request.url.endswith("/lab-chat") and request.method == "POST":
            requests.append(json.loads(request.post_data))

    page.on("request", watch)
    lab_entry(page, "ru")
    button(page, "Общий анализ крови").click()
    button(page, "Обсудить анализ").click()
    message(page, "как повысить", double=True)
    expect(text(page, "Ниже интервала бланка")).to_be_visible()
    expect(text(page, "Локальный режим")).to_be_visible()
    advice = "В этом бланке гемоглобин ниже интервала. Как его повысить, зависит от причины. Возьми прошлые анализы на приём и спроси врача, нужно ли проверить запасы железа, например по ферритину, и когда повторить общий анализ крови."
    expect(text(page, advice)).to_be_visible()
    expect(button(page, "Подобрать время")).to_be_visible()
    assert len(requests) == 1
    page.screenshot(path=out / "lab-chat-improve.png")
    message(page, "как повышать? Вымышленный код ZQTEST")
    expect(page.get_by_text(advice, exact=True).filter(visible=True)).to_have_count(2)
    assert len(requests) == 2 and "ZQTEST" not in json.dumps(requests)
    message(page, "Это доказывает нехватку железа?")
    expect(text(page, "По одному показателю нельзя установить причину изменения. Спросите врача, какие другие результаты помогут разобраться.")).to_be_visible()
    assert requests[-1]["history"][-1]["marker"] == "hemoglobin"
    message(page, "А ферритин есть?")
    expect(text(page, "В этом учебном бланке нет показателя «Ферритин».")).to_be_visible()

    page.route("**/lab-chat", lambda route: route.abort("internetdisconnected"))
    message(page, "Что спросить у врача по нему?")
    expect(button(page, "Повторить")).to_be_visible()
    expect(text(page, "Сейчас доступно готовое пояснение.")).to_be_visible()
    assert text(page, "А ферритин есть?").count() == 1
    page.unroute("**/lab-chat")
    button(page, "Повторить").click()
    expect(button(page, "Повторить")).to_have_count(0)
    assert text(page, "Что спросить у врача по нему?").count() == 1
    expect(button(page, "Подобрать время")).to_be_visible()
    expect(text(page, "Учебные данные")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    page.screenshot(path=out / "lab-chat-large.png")
    button(page, "Подобрать время").click()
    expect(page).to_have_url(re.compile(r"/book(?:\?.*)?$"))

    button(page, "Назад").click()
    button(page, "К бланку").click()
    button(page, "Пример с разными единицами").click()
    button(page, "Обсудить анализ").click()
    expect(text(page, "А ферритин есть?")).to_have_count(0)
    session.set_offline(True)
    before = len(requests)
    message(page, "Почему сравнение недоступно?")
    expect(text(page, "Единицы результата и интервала различаются.")).to_be_visible()
    expect(text(page, "В бланке нет референсного интервала.")).to_be_visible()
    assert len(requests) == before
    session.set_offline(False)
    session.close()

    kk = browser.new_page(viewport={"width": 360, "height": 780}, locale="kk-KZ")
    lab_entry(kk, "kk")
    button(kk, "Қанның жалпы талдауы").click()
    button(kk, "Талдауды талқылау").click()
    message(kk, "Қалай көтеруге болады?", kk=True)
    expect(text(kk, "Жергілікті режим")).to_be_visible()
    expect(kk.get_by_text("Бұл бланкіде гемоглобин аралықтан төмен.", exact=False)).to_be_visible()
    message(kk, "Дәрігерге осы нәтиже туралы не сұрауға болатынын толығырақ түсіндір, пожалуйста", kk=True)
    expect(button(kk, "Уақыт таңдау")).to_be_visible()
    assert kk.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    kk.screenshot(path=out / "lab-chat-kazakh.png")
    browser.close()

print("Lab chat browser checks passed (RU, KK, duplicate submission, context, retry, privacy, offline, form reset).")
