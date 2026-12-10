# Accessibility audit of the web build (Playwright). Usage:
#   python3 scripts/e2e/a11y_audit.py <screenshots-dir> [base-url, default http://localhost:8081]
# On every main screen of the patient and the doctor, at normal and at «Очень крупный» text,
# on a small phone (375×667), checks:
#   - every button/link/tab/field has a name a screen reader can say;
#   - touch targets are at least 44×44 pt (Apple HIG; Material asks 48);
#   - pictures have a text alternative or are hidden from screen readers;
#   - the screen has a heading;
#   - text contrast is at least 4.5:1 (3:1 for large text), WCAG 2.1 AA;
#   - nothing sticks out past the right edge of the screen.
# Exit code 1 if anything is found; the list is printed. RN-web keeps hidden screens in the
# DOM, so only elements that are actually visible are checked.
import os
import sys
from playwright.sync_api import sync_playwright

LAUNCH = {"args": ["--no-sandbox"], **({"executable_path": os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {})}
OUT = sys.argv[1]
BASE = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081"
MIN_TARGET = 44

AUDIT_JS = r"""
(minTarget) => {
  const visible = (el) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight * 6;
  };
  const hiddenFromAT = (el) => !!el.closest("[aria-hidden='true']");
  const nameOf = (el) => {
    const label = el.getAttribute("aria-label");
    if (label && label.trim()) return label.trim();
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const t = by.split(/\s+/).map((id) => document.getElementById(id)?.innerText ?? "").join(" ");
      if (t.trim()) return t.trim();
    }
    if (el.innerText && el.innerText.trim()) return el.innerText.trim();
    return (el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("alt") || "").trim();
  };
  const short = (s) => (s.length > 40 ? s.slice(0, 40) + "…" : s).replace(/\s+/g, " ");
  const issues = [];

  const interactive = document.querySelectorAll(
    "[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=switch],a[href],button,input:not([type=hidden]),textarea,select"
  );
  for (const el of interactive) {
    if (!visible(el) || hiddenFromAT(el)) continue;
    // a role inside another control is part of it (RN-web nests text in pressables)
    if (el.parentElement?.closest("[role=button],[role=link],[role=tab],button,a[href]")) continue;
    const name = nameOf(el);
    const role = el.getAttribute("role") || el.tagName.toLowerCase();
    if (!name) issues.push({ kind: "no-name", what: `${role} ${el.outerHTML.slice(0, 80)}` });
    const r = el.getBoundingClientRect();
    const isField = ["input", "textarea", "select"].includes(el.tagName.toLowerCase());
    const box = isField ? el.parentElement.getBoundingClientRect() : r;
    if (box.width < minTarget - 0.5 || box.height < minTarget - 0.5) {
      issues.push({ kind: "small-target", what: `${role} «${short(name)}» ${Math.round(box.width)}×${Math.round(box.height)}` });
    }
  }

  for (const img of document.querySelectorAll("img")) {
    if (!visible(img) || hiddenFromAT(img)) continue;
    const alt = img.getAttribute("alt");
    const holder = img.closest("[role=img],[aria-label]");
    if (alt === null && !holder) issues.push({ kind: "img-no-alt", what: img.src.slice(-60) });
  }

  const headings = [...document.querySelectorAll("[role=heading],h1,h2,h3,h4,h5,h6")].filter(visible);
  if (!headings.length) issues.push({ kind: "no-heading", what: document.title });

  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(",").map((x) => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const background = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0.5) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  // a horizontally scrolling strip (days, chips) or clipped box is allowed to be wider
  const inScroller = (el) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      if (["auto", "scroll", "hidden"].includes(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1) return true;
    }
    return false;
  };
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue.trim();
    const el = node.parentElement;
    if (!text || !el || !visible(el) || hiddenFromAT(el)) continue;
    const st = getComputedStyle(el);
    const fg = parse(st.color);
    if (!fg) continue;
    const bg = background(el);
    const a = fg.a;
    const mixed = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
    const [l1, l2] = [lum(mixed), lum(bg)].sort((x, y) => y - x);
    const ratio = (l1 + 0.05) / (l2 + 0.05);
    const size = parseFloat(st.fontSize);
    const bold = parseInt(st.fontWeight, 10) >= 600 || /Bold|SemiBold/.test(st.fontFamily);
    const large = size >= 24 || (size >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    // disabled controls are exempt (WCAG 1.4.3)
    if (ratio < need && !el.closest("[aria-disabled='true']")) {
      const key = `${short(text)}|${st.color}`;
      if (!seen.has(key)) {
        seen.add(key);
        issues.push({ kind: "contrast", what: `«${short(text)}» ${ratio.toFixed(2)}:1 (${st.color} on rgb(${bg.r},${bg.g},${bg.b}))` });
      }
    }
    const r = el.getBoundingClientRect();
    if (r.right > innerWidth + 1 && !inScroller(el)) {
      issues.push({ kind: "overflow", what: `«${short(text)}» right=${Math.round(r.right)} > ${innerWidth}` });
    }
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) {
    issues.push({ kind: "overflow", what: `page ${document.documentElement.scrollWidth}px wide` });
  }
  return issues;
}
"""

found = []
n = [0]


def audit(page, screen, mode):
    page.wait_for_timeout(1500)
    issues = page.evaluate(AUDIT_JS, MIN_TARGET)
    path = f"{OUT}/{n[0]:02d}-{mode}-{screen}.png"
    n[0] += 1
    page.screenshot(path=path, full_page=True)
    for i in issues:
        found.append((mode, screen, i["kind"], i["what"]))
    print(f"{mode:7} {screen:22} {len(issues)} issue(s)", flush=True)


def click(page, t):
    page.get_by_text(t, exact=True).last.click()


def tab_button(page, name):
    """The tab bar item (a screen may also have a button with the same text)."""
    return page.locator("[role=tablist] [role=button], [role=tablist] [role=tab], [role=tablist] a").filter(
        has_text=name
    ).filter(visible=True).first


def walk(browser, mode):
    ctx = browser.new_context(viewport={"width": 375, "height": 667}, locale="ru-RU")
    if mode == "xlarge":
        ctx.add_init_script("localStorage.setItem('mydoc.textSize', 'xlarge')")
    page = ctx.new_page()
    page.goto(BASE)
    page.wait_for_timeout(3000)
    audit(page, "welcome", mode)

    click(page, "Войти как пациент")
    page.wait_for_timeout(1000)
    audit(page, "patient-login", mode)
    click(page, "Серикова Динара")
    page.get_by_text("Войти", exact=True).first.click()
    page.wait_for_timeout(5000)
    if page.get_by_text("Принимаю", exact=True).count():
        audit(page, "consent", mode)
        click(page, "Принимаю")
        page.wait_for_timeout(2500)
    audit(page, "patient-home", mode)
    click(page, "Записаться к врачу")
    page.wait_for_timeout(3000)
    audit(page, "booking", mode)
    page.go_back()
    page.wait_for_timeout(1500)
    for tab, name in (("Мои записи", "appointments"), ("Медкарта", "records"), ("Ещё", "more")):
        tab_button(page, tab).click()
        page.wait_for_timeout(2500)
        audit(page, name, mode)
    click(page, "Выйти")
    page.wait_for_timeout(2500)

    click(page, "Войти как врач")
    page.wait_for_timeout(1000)
    audit(page, "doctor-login", mode)
    click(page, "Ахметова Айгерим")
    page.wait_for_timeout(500)
    page.get_by_text("Войти", exact=True).first.click()
    page.wait_for_timeout(5000)
    if page.get_by_text("Принимаю", exact=True).count():
        click(page, "Принимаю")
        page.wait_for_timeout(2500)
    page.wait_for_timeout(4000)
    audit(page, "doctor-schedule", mode)
    ctx.close()


with sync_playwright() as p:
    browser = p.chromium.launch(**LAUNCH)
    for mode in ("normal", "xlarge"):
        walk(browser, mode)
    browser.close()

for mode, screen, kind, what in found:
    print(f"  {mode:7} {screen:18} {kind:13} {what}")
print(f"total: {len(found)}")
sys.exit(1 if found else 0)
