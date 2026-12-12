/**
 * `/admin` — page for the person who connects clinics in a pilot (ТЗ 1.2: a new clinic without
 * an app release). Plain HTML + one script, no build step and no third-party code. The page holds
 * no secrets: the admin key and the MyDoc token are typed in, sent once over HTTPS to
 * `/v1/admin/clinics` and kept only in the page's memory.
 */

export const ADMIN_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'unsafe-inline'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

export const ADMIN_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="data:,">
<title>Подключение клиники · MyDoc Mobile</title>
<style>
  :root { --paper:#F2F5F6; --ink:#13242C; --muted:#56676F; --line:#D9E3E7; --primary:#1D6A86;
          --ok:#1F7A4D; --okSoft:#E4F3EA; --bad:#B3261E; --badSoft:#FBE9E7; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink);
         font: 16px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 28px; margin: 0 0 8px; }
  h2 { font-size: 20px; margin: 32px 0 12px; }
  p.lead { color: var(--muted); margin: 0 0 24px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:14px; padding:20px; }
  label { display:block; font-weight:600; margin: 14px 0 6px; }
  label small { font-weight:400; color:var(--muted); }
  input { width:100%; min-height:48px; padding:10px 12px; font-size:17px; color:var(--ink);
          border:1px solid var(--line); border-radius:10px; background:#fff; }
  input:focus { outline: 2px solid var(--primary); border-color: transparent; }
  button { min-height:48px; padding: 0 20px; margin-top: 18px; font-size:16px; font-weight:600;
           border-radius:10px; border:1px solid var(--primary); cursor:pointer; }
  button.primary { background:var(--primary); color:#fff; }
  button.secondary { background:#fff; color:var(--primary); }
  button:disabled { opacity:.6; cursor:wait; }
  .row { display:grid; grid-template-columns: 1fr 1fr; gap: 0 16px; }
  @media (max-width: 560px) { .row { grid-template-columns: 1fr; } }
  .msg { margin-top:16px; padding:12px 14px; border-radius:10px; display:none; }
  .msg.ok { display:block; background:var(--okSoft); color:var(--ok); }
  .msg.bad { display:block; background:var(--badSoft); color:var(--bad); }
  table { width:100%; border-collapse: collapse; margin-top: 8px; }
  th, td { text-align:left; padding: 10px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-size: 13px; color: var(--muted); font-weight: 600; }
  .tag { display:inline-block; padding: 1px 8px; border-radius: 99px; font-size: 13px; }
  .tag.ok { background: var(--okSoft); color: var(--ok); }
  .tag.bad { background: var(--badSoft); color: var(--bad); }
  .tag.demo { background: #FFF3DC; color: #8A5300; }
  ol { padding-left: 20px; color: var(--muted); }
</style>
</head>
<body>
<main>
  <h1>Подключение клиники</h1>
  <p class="lead">Клиника появится в приложении MyDoc сразу, без выпуска новой версии.
    Перед подключением шлюз проверяет доступ к филиалам и доступность источника записи.
    Токен хранится на сервере в зашифрованном виде (AES-256-GCM).</p>

  <div class="card">
    <label for="key">Ключ администратора <small>— переменная ADMIN_API_KEY на сервере</small></label>
    <input id="key" type="password" autocomplete="off" spellcheck="false">
    <button id="list" class="secondary" type="button">Показать подключённые клиники</button>
    <div id="listMsg" class="msg" role="status"></div>
    <div style="overflow-x:auto">
      <table id="clinics" hidden>
        <thead><tr><th>Клиника</th><th>ID</th><th>Связь с МИС</th><th>Филиалов</th><th>Лист ожидания</th></tr></thead>
        <tbody></tbody>
      </table>
    </div>
    <p class="lead">Метрики за последние 30 календарных дней по времени Казахстана. Для предложений, отправленных за этот период, считаются принятия и успешные записи или переносы. Повторные нажатия не увеличивают счётчик.</p>
  </div>

  <h2>Новая клиника</h2>
  <div class="card">
    <form id="add" novalidate>
      <div class="row">
        <div>
          <label for="name">Название в приложении</label>
          <input id="name" required minlength="2" maxlength="200" placeholder="Клиника «Здоровье»">
        </div>
        <div>
          <label for="city">Город <small>— необязательно</small></label>
          <input id="city" maxlength="100" placeholder="Петропавловск">
        </div>
      </div>
      <label for="id">ID клиники <small>— латиница, цифры и дефис; не меняется</small></label>
      <input id="id" required pattern="[a-z0-9-]+" maxlength="64" placeholder="zdorovie-ptr"
             autocapitalize="off" spellcheck="false">
      <label for="token">Токен подписчика MyDoc <small>— из настроек клиники в MyDoc</small></label>
      <input id="token" type="password" required autocomplete="off" spellcheck="false">
      <div class="row">
        <div>
          <label for="baseUrl">Адрес API</label>
          <input id="baseUrl" value="https://api.my-doc.kz/api" spellcheck="false">
        </div>
        <div>
          <label for="sourceId">ID источника записи <small>— если в MyDoc несколько источников</small></label>
          <input id="sourceId" inputmode="numeric">
        </div>
      </div>
      <button id="submit" class="primary" type="submit">Проверить токен и подключить</button>
      <div id="addMsg" class="msg" role="status"></div>
    </form>
  </div>

  <h2>Что дальше</h2>
  <ol>
    <li>Пациенты видят клинику в «Записаться»; карточка пациента находится в MyDoc по ИИН, новому пациенту она заводится при первой записи. Данные остаются в MyDoc, переносить ничего не нужно.</li>
    <li>Врачам и регистратуре ничего менять не нужно: записи из приложения приходят в журнал MyDoc.</li>
    <li>Сменить токен — подключите клинику ещё раз с тем же ID.</li>
  </ol>
</main>
<script src="/admin/app.js"></script>
</body>
</html>
`;

export const ADMIN_JS = `"use strict";
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var key = function () { return $("key").value.trim(); };

  function show(el, ok, text) {
    el.className = "msg " + (ok ? "ok" : "bad");
    el.textContent = text;
  }

  async function call(method, url, body) {
    var res = await fetch(url, {
      method: method,
      headers: Object.assign(
        { "x-admin-key": key(), accept: "application/json" },
        body ? { "content-type": "application/json" } : {}
      ),
      body: body ? JSON.stringify(body) : undefined,
      credentials: "omit",
      cache: "no-store",
    });
    var json = await res.json().catch(function () { return null; });
    if (!res.ok) {
      var message = json && json.error && json.error.message;
      if (res.status === 403) message = "Неверный ключ администратора.";
      if (res.status === 429) message = "Слишком много попыток. Подождите минуту.";
      var fields = json && json.error && json.error.fields;
      if (fields) message += " " + Object.values(fields).join(" ");
      throw new Error(message || "Сервер ответил ошибкой " + res.status + ".");
    }
    return json;
  }

  function cell(text) {
    var td = document.createElement("td");
    td.textContent = text;
    return td;
  }

  function tag(text, kind) {
    var td = document.createElement("td");
    var span = document.createElement("span");
    span.className = "tag " + kind;
    span.textContent = text;
    td.appendChild(span);
    return td;
  }

  async function loadList() {
    var msg = $("listMsg");
    if (!key()) return show(msg, false, "Введите ключ администратора.");
    $("list").disabled = true;
    try {
      var data = await call("GET", "/v1/admin/clinics");
      var body = $("clinics").tBodies[0];
      body.textContent = "";
      data.clinics.forEach(function (c) {
        var tr = document.createElement("tr");
        tr.appendChild(cell(c.name + (c.city ? " · " + c.city : "")));
        tr.appendChild(cell(c.id));
        tr.appendChild(
          c.source === "mock"
            ? tag("демо-МИС", "demo")
            : c.status === "ok" ? tag("работает", "ok") : tag("не отвечает", "bad")
        );
        tr.appendChild(cell(c.branches === null ? "—" : String(c.branches)));
        var w = c.waitlist;
        var median = w.medianTimeToBookSeconds == null ? "—" : Math.round(w.medianTimeToBookSeconds) + " с";
        tr.appendChild(cell(w.offersSent + " отправлено · " + w.offersAccepted + " принято · " +
          w.slotsFilled + " подтверждено · " + w.offersExpired + " истекло. " +
          "Медиана от отправки до записи: " + median + ". " + w.periodFrom + " – " + w.periodTo +
          " · " + (w.source === "demo" ? "События демо-МИС" : "События шлюза MyDoc")));
        var h = w.windowHistory;
        if (h) {
          var history = document.createElement("details");
          var label = document.createElement("summary");
          label.textContent = "История освободившегося окна · " + h.day + " " + h.time;
          history.appendChild(label);
          [["Окно освободилось",h.releasedAt],["Предложение отправлено",h.sentAt], ["Пациент принял предложение",h.acceptedAt],
           ["Запись подтверждена",h.bookedAt]].forEach(function(event) {
            if (!event[1]) return;
            var line = document.createElement("p");
            line.textContent = event[0] + " · " + new Date(event[1]).toLocaleString("ru",{timeZone:"Asia/Almaty"}) + " (UTC+5)";
            history.appendChild(line);
          });
          if (h.appointmentId != null) history.appendChild(document.createTextNode("Запись №" + h.appointmentId));
          if (h.bookedAt) history.appendChild(document.createTextNode(" · От предложения до подтверждения прошло " + Math.round((Date.parse(h.bookedAt)-Date.parse(h.sentAt))/1000) + " с."));
          if (h.releasedAt && h.bookedAt) history.appendChild(document.createTextNode(" От освобождения до заполнения окна прошло " + Math.round((Date.parse(h.bookedAt)-Date.parse(h.releasedAt))/1000) + " с."));
          tr.lastElementChild.appendChild(history);
        }
        body.appendChild(tr);
      });
      $("clinics").hidden = false;
      msg.className = "msg";
    } catch (e) {
      show(msg, false, e.message);
    } finally {
      $("list").disabled = false;
    }
  }

  async function add(event) {
    event.preventDefault();
    var msg = $("addMsg");
    if (!key()) return show(msg, false, "Введите ключ администратора вверху страницы.");
    var payload = {
      id: $("id").value.trim(),
      name: $("name").value.trim(),
      city: $("city").value.trim() || null,
      token: $("token").value.trim(),
      baseUrl: $("baseUrl").value.trim() || undefined,
    };
    var source = $("sourceId").value.trim();
    if (source && (!/^[0-9]+$/.test(source) || !Number.isSafeInteger(Number(source)) || Number(source) < 1)) {
      return show(msg, false, "ID источника записи должен быть положительным целым числом.");
    }
    payload.patientSourceId = source ? Number(source) : null;
    if (!payload.name || !payload.id || !payload.token) {
      return show(msg, false, "Заполните название, ID и токен.");
    }
    $("submit").disabled = true;
    show(msg, true, "Проверяем филиалы и источник записи в MyDoc…");
    try {
      var data = await call("POST", "/v1/admin/clinics", payload);
      $("token").value = "";
      show(
        msg,
        true,
        "«" + data.clinic.name + "» подключена, филиалов в MyDoc: " + data.branchesFound +
          ", ID источника записи: " + data.patientSourceId + "."
      );
      loadList();
    } catch (e) {
      show(msg, false, e.message);
    } finally {
      $("submit").disabled = false;
    }
  }

  $("list").addEventListener("click", loadList);
  $("add").addEventListener("submit", add);
})();
`;
