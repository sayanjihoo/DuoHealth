import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AppointmentResponseSchema,
  AvailabilityResponseSchema,
  INBOX_TEXTS,
  InboxResponseSchema,
  TemplateResponseSchema,
  TemplatesResponseSchema,
  VisitsResponseSchema,
  visitForAppointment,
  type Appointment,
  type AuthResponse,
  type InboxItemDto,
} from "@mydoc/shared";
import { createHarness, PHONES } from "./harness";

/**
 * ТЗ 4.11 «готовы результаты»: the doctor finishes the protocol or signs a document in the app →
 * the patient gets one neutral inbox line (and a push, on by default) for that visit.
 */
type Harness = Awaited<ReturnType<typeof createHarness>>;

let h: Harness;
let p1: AuthResponse;
let d2: AuthResponse;
const PUSH_TOKEN = "ExponentPushToken[results-p1-000000000]";

const send = (method: "PUT" | "POST", url: string, auth: AuthResponse, payload: object) =>
  h.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${auth.tokens.accessToken}` },
    payload,
  });

const inbox = async (auth: AuthResponse) =>
  InboxResponseSchema.parse((await h.get("/v1/inbox", auth.tokens.accessToken)).json()).items;

const resultsFor = (items: InboxItemDto[], visit: Appointment) =>
  items.filter((i) => i.kind === "visit.results" && i.appointmentId === visit.id);

let seq = 0;
/** P1 books a consultation with Нурланов (D2, master 1103) in «Альфа». */
async function book(): Promise<Appointment> {
  const t = p1.tokens.accessToken;
  const base = "/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=1203&doctorId=1103";
  const first = AvailabilityResponseSchema.parse((await h.get(base, t)).json());
  const day = first.availableDates[1] ?? first.date;
  const avail = AvailabilityResponseSchema.parse((await h.get(`${base}&date=${day}`, t)).json());
  const res = await h.app.inject({
    method: "POST",
    url: "/v1/patient/clinics/alpha/appointments",
    headers: { authorization: `Bearer ${t}`, "idempotency-key": `results-test-${seq++}` },
    payload: { branchId: 101, serviceIds: [1203], doctorId: 1103, day, time: avail.times[0]!.time },
  });
  expect(res.statusCode).toBe(201);
  return AppointmentResponseSchema.parse(res.json()).appointment;
}

async function finalProtocol(visit: Appointment) {
  const templates = TemplatesResponseSchema.parse(
    (await h.get("/v1/doctor/clinics/alpha/protocol-templates", d2.tokens.accessToken)).json(),
  );
  const consult = templates.templates.find((x) => x.name === "Консультативный приём")!;
  const template = TemplateResponseSchema.parse(
    (
      await h.get(
        `/v1/doctor/clinics/alpha/protocol-templates/${consult.id}`,
        d2.tokens.accessToken,
      )
    ).json(),
  ).template;
  const values: Record<string, unknown> = {};
  for (const f of template.sections.flatMap((s) => s.fields)) {
    if (!f.required) continue;
    if (f.type === "select") values[f.id] = f.options![0];
    else if (f.type === "multiselect") values[f.id] = [f.options![0]];
    else if (f.type === "number") values[f.id] = 1;
    else if (f.type === "date") values[f.id] = visit.day;
    else if (f.type === "checkbox") values[f.id] = true;
    else values[f.id] = `Демо: ${f.label}`;
  }
  return { templateId: template.id, values };
}

const certificate = async () =>
  TemplatesResponseSchema.parse(
    (await h.get("/v1/doctor/clinics/alpha/protocol-templates", d2.tokens.accessToken)).json(),
  ).templates.find((x) => x.kind === "certificate")!.id;

beforeAll(async () => {
  h = await createHarness();
  p1 = await h.login("patient", PHONES.p1);
  d2 = await h.login("doctor", PHONES.d2);
  const device = await send("POST", "/v1/devices", p1, {
    expoPushToken: PUSH_TOKEN,
    platform: "ios",
  });
  expect(device.statusCode).toBe(201);
});
afterAll(async () => {
  await h.close();
});

describe("«Готовы результаты приёма» (ТЗ 4.11)", () => {
  it("a draft says nothing; the final protocol tells the patient once, with a neutral text", async () => {
    const visit = await book();
    const url = `/v1/doctor/clinics/alpha/appointments/${visit.id}/protocol`;
    const { templateId, values } = await finalProtocol(visit);

    const draft = await send("PUT", url, d2, {
      templateId,
      status: "draft",
      values: { complaints: "Демо: черновик" },
    });
    expect(draft.statusCode).toBe(200);
    expect(resultsFor(await inbox(p1), visit)).toHaveLength(0);
    expect(h.push.sent.filter((m) => m.to === PUSH_TOKEN)).toHaveLength(0);

    const final = await send("PUT", url, d2, { templateId, status: "final", values });
    expect(final.statusCode).toBe(200);
    const resultsUrl = "/v1/patient/clinics/alpha/visits";
    const visits = VisitsResponseSchema.parse(
      (await h.get(resultsUrl, p1.tokens.accessToken)).json(),
    ).visits;
    const exact = visitForAppointment(visit, visits);
    expect(exact?.appointmentId).toBe(visit.id);
    const downgrade = await send("PUT", url, d2, { templateId, status: "draft", values });
    expect(downgrade.statusCode).toBe(409);
    const afterConflict = VisitsResponseSchema.parse(
      (await h.get(resultsUrl, p1.tokens.accessToken)).json(),
    ).visits;
    expect(visitForAppointment(visit, afterConflict)?.id).toBe(exact?.id);
    const other = await h.login("patient", PHONES.p2);
    const otherVisits = VisitsResponseSchema.parse(
      (await h.get(resultsUrl, other.tokens.accessToken)).json(),
    ).visits;
    expect(visitForAppointment(visit, otherVisits)).toBeNull();
    expect((await h.get(`${resultsUrl}/${exact!.id}`, other.tokens.accessToken)).statusCode).toBe(
      404,
    );

    const lines = resultsFor(await inbox(p1), visit);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      clinicId: "alpha",
      title: INBOX_TEXTS.patient["visit.results"].title,
      body: INBOX_TEXTS.patient["visit.results"].body,
      day: visit.day,
      time: visit.timeFrom,
      read: false,
    });
    // Nothing about the doctor, the service or the diagnosis leaves the app.
    const pushes = h.push.sent.filter((m) => m.to === PUSH_TOKEN);
    expect(pushes).toHaveLength(1);
    const outside = JSON.stringify(pushes) + JSON.stringify(lines);
    expect(outside).not.toContain(visit.doctor.name);
    expect(outside).not.toContain("Демо:");

    // Editing a final protocol again does not notify twice.
    const edit = await send("PUT", url, d2, { templateId, status: "final", values });
    expect(edit.statusCode).toBe(200);
    expect(resultsFor(await inbox(p1), visit)).toHaveLength(1);

    // The doctor's own inbox gets nothing.
    expect((await inbox(d2)).some((i) => i.kind === "visit.results")).toBe(false);
  });

  it("a signed document tells the patient; one unread line per visit", async () => {
    const visit = await book();
    const docs = `/v1/doctor/clinics/alpha/appointments/${visit.id}/documents`;
    const templateId = await certificate();
    const values = {
      purpose: "Для бассейна",
      issued_on: "2026-12-10",
      text: "Демо-текст справки: противопоказаний не выявлено.",
    };

    const draft = await send("POST", docs, d2, {
      templateId,
      values: { purpose: "Для бассейна" },
      status: "draft",
      clientRef: "results-test-draft-1",
    });
    expect(draft.statusCode).toBe(200);
    expect(resultsFor(await inbox(p1), visit)).toHaveLength(0);

    const signed = await send("PUT", `${docs}/${draft.json().document.id}`, d2, {
      values,
      status: "signed",
    });
    expect(signed.statusCode).toBe(200);
    expect(resultsFor(await inbox(p1), visit)).toHaveLength(1);

    // A second document while the first line is unread: still one line.
    const second = await send("POST", docs, d2, {
      templateId,
      values,
      status: "signed",
      clientRef: "results-test-signed-2",
    });
    expect(second.statusCode).toBe(200);
    expect(resultsFor(await inbox(p1), visit)).toHaveLength(1);

    // Once read, a new document is news again.
    const read = await send("POST", "/v1/inbox/read", p1, { ids: "all" });
    expect(read.statusCode).toBeLessThan(300);
    const third = await send("POST", docs, d2, {
      templateId,
      values,
      status: "signed",
      clientRef: "results-test-signed-3",
    });
    expect(third.statusCode).toBe(200);
    expect(resultsFor(await inbox(p1), visit)).toHaveLength(2);
  });

  it("can be turned off like any other push, the inbox line stays", async () => {
    const off = await send("PUT", "/v1/notification-settings", p1, {
      settings: [{ event: "visit.results", push: false }],
    });
    expect(off.statusCode).toBe(200);
    const pushesBefore = h.push.sent.filter((m) => m.to === PUSH_TOKEN).length;
    const visit = await book();
    const { templateId, values } = await finalProtocol(visit);
    const res = await send(
      "PUT",
      `/v1/doctor/clinics/alpha/appointments/${visit.id}/protocol`,
      d2,
      { templateId, status: "final", values },
    );
    expect(res.statusCode).toBe(200);
    expect(resultsFor(await inbox(p1), visit)).toHaveLength(1);
    expect(h.push.sent.filter((m) => m.to === PUSH_TOKEN)).toHaveLength(pushesBefore);
  });
});
