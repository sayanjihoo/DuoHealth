from reportlab import rl_config
from reportlab.lib.colors import HexColor, white
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

rl_config.useA85 = 0

pdfmetrics.registerFont(TTFont("Noto", "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"))
pdfmetrics.registerFont(TTFont("NotoBold", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"))
width, height = 960, 540
pdf = Canvas("docs/demo/presentation.pdf", pagesize=(width, height), pageCompression=1, invariant=1)
pdf.setTitle("MyDoc Mobile | DuoTech")
pdf.setAuthor("DuoTech")
pdf.setSubject("MedTech Hackathon 2026")
ink = HexColor("#123238")
muted = HexColor("#476368")
teal = HexColor("#006A62")
mint = HexColor("#E3F3ED")
paper = HexColor("#F5F8F6")
border = HexColor("#CADFDC")
warm = HexColor("#F4EBDD")
github = "https://github.com/sayanjihoo/DuoHealth"
release = "https://mydocgateway-production.up.railway.app/jury/#try"
web = "https://mydocgateway-production.up.railway.app/"
screens = "scripts/presentation/assets"

def line(x, y, value, size=17, color=ink, bold=False, link=None):
    pdf.setFillColor(color)
    font = "NotoBold" if bold else "Noto"
    pdf.setFont(font, size)
    pdf.drawString(x, y, value)
    length = pdfmetrics.stringWidth(value, font, size)
    if link:
        pdf.linkURL(link, (x, y - 4, x + length, y + size), relative=0)
    return length

def paragraph(x, y, value, max_width, size=18, leading=28, color=muted):
    pending = ""
    for word in value.split():
        candidate = f"{pending} {word}".strip()
        if pending and pdfmetrics.stringWidth(candidate, "Noto", size) > max_width:
            line(x, y, pending, size, color)
            y -= leading
            pending = word
        else:
            pending = candidate
    if pending:
        line(x, y, pending, size, color)
        y -= leading
    return y

def card(x, y, w, h, color=white):
    pdf.setFillColor(color)
    pdf.roundRect(x, y, w, h, 16, stroke=0, fill=1)

def page(number, section, title=None):
    pdf.setFillColor(paper)
    pdf.rect(0, 0, width, height, fill=1, stroke=0)
    line(48, 496, section, 13, teal, True)
    if title:
        line(48, 436, title, 36, ink, True)
    pdf.setStrokeColor(border)
    pdf.line(48, 51, 912, 51)
    line(48, 27, "DUOTECH  /  MEDTECH HACKATHON 2026", 11, muted)
    line(880, 27, f"{number} / 7", 11, muted)

def list_entry(x, y, title, description, w):
    line(x, y, title, 19, ink, True)
    return paragraph(x, y - 29, description, w, 17, 24)

page(1, "КОМАНДА DUOTECH")
line(48, 390, "MyDoc Mobile", 72, ink, True)
paragraph(52, 325, "Свободное время и результат приёма нужны пациенту с телефона. Врач ведёт расписание и протоколы в МИС.", 555, 24, 34)
paragraph(52, 218, "Два кабинета в одном приложении для клиник MyDoc.", 555, 17, 24)
line(52, 164, "Саян Нурланов  ·  Адиль Курманбек", 16, muted)
card(653, 136, 259, 275, mint)
line(678, 357, "Пациент", 23, teal, True)
paragraph(678, 320, "Выбирает время и получает итог приёма.", 205, 17, 26)
line(678, 231, "Врач", 23, teal, True)
paragraph(678, 194, "Видит запись и оформляет протокол.", 205, 17, 26)
pdf.showPage()

page(2, "СЦЕНАРИЙ НА ДЕМО-СТЕНДЕ", "От записи до заключения")
list_entry(48, 355, "1. Пациент записывается", "Выбирает клинику, филиал, услугу, врача и время.", 435)
list_entry(48, 274, "2. Врач оформляет приём", "Открывает запись в расписании, заполняет шаблон и сохраняет итоговый протокол.", 435)
list_entry(48, 170, "3. Пациент получает результат", "На «Живом талоне» видны время, врач и адрес. После визита из него открывается заключение.", 435)
line(48, 82, "Скриншоты с вымышленными данными", 13, muted)
for x, filename in [(539, "01-visit-ticket.png"), (723, "02-protocol.png")]:
    card(x - 4, 63, 160, 336, white)
    pdf.drawImage(f"{screens}/{filename}", x, 68, width=152, height=326, preserveAspectRatio=True, anchor="c")
pdf.showPage()

page(3, "ИНТЕГРАЦИЯ", "Как приложение работает с MyDoc")
for x, title, description in [
    (48, "Приложение", "React Native и Expo. Интерфейс на русском и казахском."),
    (342, "Сервер приложения", "Fastify и PostgreSQL. Проверка прав, лимит на клинику и защита от повторной записи."),
    (636, "MyDoc", "Клиника подключается на сервере. Токен подписчика хранится там в зашифрованном виде."),
]:
    card(x, 209, 276, 161)
    line(x + 20, 327, title, 22, teal, True)
    paragraph(x + 20, 290, description, 230, 17, 24)
card(48, 100, 864, 84, mint)
paragraph(68, 147, "Стенд использует две демо-клиники. Для §11.3 организатор подтвердил проверку двух филиалов. Контрольная запись на тестовом MyDoc пока не подтверждена.", 814, 18, 27)
pdf.showPage()

page(4, "ДОПОЛНИТЕЛЬНЫЙ СЦЕНАРИЙ", "Освободилось нужное время")
card(48, 91, 320, 300, mint)
card(387, 65, 160, 340)
card(566, 91, 346, 300)
line(66, 357, "Лист ожидания", 23, teal, True)
list_entry(66, 306, "После 18:00, Центр", "Днём запись доступна. Отмена вечернего приёма открывает окно на 18:20.", 278)
list_entry(66, 178, "Подтверждение", "Шлюз заново проверяет слот. Повтор открывает уже созданную запись.", 278)
pdf.drawImage(f"{screens}/waitlist-conditions-large.png", 391, 67, width=152, height=336, preserveAspectRatio=True, anchor="c")
line(587, 357, "Отчёт клиники", 23, teal, True)
list_entry(587, 306, "За 30 дней", "Предложения, принятия и успешные записи или переносы. Повторы учитываются один раз.", 303)
list_entry(587, 190, "История окна", "В отчёте клиники видны отправка, принятие и номер подтверждённой записи. Сверьте её в расписании врача.", 303)
pdf.showPage()

page(5, "УЧЕБНЫЙ ЧАТ", "Вопросы к врачу по анализу")
card(48, 135, 414, 240)
card(480, 135, 432, 240, mint)
list_entry(70, 338, "Пациент видит факты бланка", "Гемоглобин 112 г/л. Интервал в учебном бланке 120–150 г/л. Код определяет статус и показывает источник сравнения.", 370)
list_entry(70, 202, "После диалога", "Выбрать и сохранить до трёх вопросов к приёму.", 370)
list_entry(502, 338, "Qwen формулирует ответ", "Модель получает учебную справку и тему вопроса. Сами числа, единицы и статус остаются в карточках.", 388)
list_entry(502, 202, "При сбое модели", "Доступно локальное пояснение.", 388)
line(48, 90, "Учебные данные · Android APK и отдельный предпросмотр iOS", 15, muted)
pdf.showPage()

page(6, "ПОДТВЕРЖДЕНИЕ И СОГЛАСОВАНИЕ")
line(48, 446, "Что работает через настоящий API MyDoc", 33, ink, True)
line(48, 404, "и какие локальные реализации согласованы", 30, ink, True)
card(48, 124, 414, 242, mint)
card(480, 124, 432, 242)
list_entry(70, 330, "Тестовый MyDoc · чтение", "MD и MD‑2, онлайн-услуги, специалисты, источники и свободные окна. На момент проверки: 39 окон 14 декабря и 40 окон 15 декабря.", 370)
paragraph(70, 210, "Контрольная запись и сверка в настольной МИС ждут согласованную тестовую карточку и разрешение.", 370, 16, 23)
list_entry(502, 330, "Согласованный локальный режим", "Оба кабинета работают на вымышленных аккаунтах. Врач оформляет протокол, пациент видит опубликованный результат.", 370)
paragraph(502, 210, "Оплата, бонусы и медиа демонстрируются локально там, где API ещё недоступен.", 370, 16, 23)
line(48, 81, "Публичный показ использует синтетические данные.", 15, muted)
pdf.showPage()

page(7, "САМОСТОЯТЕЛЬНАЯ ПРОВЕРКА", "Ссылки для жюри")
for idx, (name, description, url) in enumerate([
    ("Android (GitHub)", "Исходный код релиза и установочный APK для ARM64.", release),
    ("Страница жюри", "Вход, инструкция, QR и демо-сценарии.", web + "jury/"),
    ("Исходный код", "Актуальная рабочая ветка и инструкция запуска.", github + "/tree/codex/mobile-notification-compat"),
    ("Технический отчёт", "Покрытие требований, ограничения и состояние проверок.", github + "/blob/codex/mobile-notification-compat/docs/moderation-report.md"),
]):
    y = 365 - idx * 68
    line(48, y, name, 22, teal, True, url)
    line(48, y - 27, description, 17, muted)
card(610, 116, 302, 249, mint)
line(632, 322, "iOS (Expo Go)", 24, teal, True, "exps://mydocgateway-production.up.railway.app/expo-go-ios/manifest.json")
paragraph(632, 288, "Манифест и файлы доступны по HTTPS. Откройте QR в Expo Go с поддержкой SDK 58.", 265, 15, 22)
pdf.drawImage("docs/demo/expo-go-qr.png", 716, 123, width=102, height=102)
line(48, 69, "Скачивание APK и файлы Expo Go проверены. Проход на Android и iPhone ожидает проверки.", 12, muted)
pdf.showPage()
pdf.save()
