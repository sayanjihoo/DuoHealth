import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  AppointmentResponseSchema,
  AvailabilityResponseSchema,
  DoctorAppointmentResponseSchema,
  DoctorDocumentResponseSchema,
  PatientFilesResponseSchema,
  TemplatesResponseSchema,
  VisitDocumentsResponseSchema,
  type Appointment,
  type AuthResponse,
} from "@mydoc/shared";
import { createHarness, PHONES } from "./harness";

type Harness = Awaited<ReturnType<typeof createHarness>>;

let h: Harness;
let p1: AuthResponse;
let d1: AuthResponse;
let d2: AuthResponse;
let booked: Appointment;
let certificateId: number;

const send = (method: "PUT" | "POST", url: string, token: string, payload: object) =>
  h.app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, payload });

const docsUrl = (id: number) => `/v1/doctor/clinics/alpha/appointments/${id}/documents`;
const filled = {
  purpose: "Для бассейна",
  issued_on: "2026-12-10",
  text: "Демо-текст справки: противопоказаний к посещению бассейна не выявлено.",
};

beforeAll(async () => {
  h = await createHarness();
  p1 = await h.login("patient", PHONES.p1);
  d1 = await h.login("doctor", PHONES.d1);
  d2 = await h.login("doctor", PHONES.d2);
  // P1 books a cardiology consultation with Нурланов (D2, master 1103) in «Альфа».
  const t = p1.tokens.accessToken;
  const base = "/v1/patient/clinics/alpha/availability?branchId=101&serviceIds=1203&doctorId=1103";
  const first = AvailabilityResponseSchema.parse((await h.get(base, t)).json());
  const day = first.availableDates[1] ?? first.date;
  const avail = AvailabilityResponseSchema.parse((await h.get(`${base}&date=${day}`, t)).json());
  const res = await h.app.inject({
    method: "POST",
    url: "/v1/patient/clinics/alpha/appointments",
    headers: { authorization: `Bearer ${t}`, "idempotency-key": "documents-test-booking" },
    payload: { branchId: 101, serviceIds: [1203], doctorId: 1103, day, time: avail.times[0]!.time },
  });
  expect(res.statusCode).toBe(201);
  booked = AppointmentResponseSchema.parse(res.json()).appointment;
  const templates = TemplatesResponseSchema.parse(
    (await h.get("/v1/doctor/clinics/alpha/protocol-templates", d2.tokens.accessToken)).json(),
  );
  certificateId = templates.templates.find((x) => x.kind === "certificate")!.id;
});
afterAll(async () => {
  await h.close();
});

describe("documents of the doctor (ТЗ 5.10)", () => {
  it("the visit offers documents and the signature PNGs uploaded to the MIS", async () => {
    const t = d2.tokens.accessToken;
    const appt = DoctorAppointmentResponseSchema.parse(
      (await h.get(`/v1/doctor/clinics/alpha/appointments/${booked.id}`, t)).json(),
    ).appointment;
    expect(appt.actions.documents).toBe("edit");

    const res = await h.get(docsUrl(booked.id), t);
    expect(res.statusCode).toBe(200);
    const body = VisitDocumentsResponseSchema.parse(res.json());
    expect(body).toMatchObject({ documents: [], mode: "demo" });
    expect(body.signature.signatureUrl).toMatch(/^http:\/\/mock\.test\/.+\/signature-1103\.png$/);
    expect(body.signature.stampUrl).toMatch(/\/stamp\.png$/);
    const png = await h.mock.inject({
      method: "GET",
      url: new URL(body.signature.stampUrl!).pathname,
    });
    expect(png.statusCode).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.rawPayload.subarray(1, 4).toString()).toBe("PNG");
  });

  it("draft → edit → sign; the patient sees only the signed one, which can no longer change", async () => {
    const t = d2.tokens.accessToken;
    // A protocol template is not a document.
    const wrong = await send("POST", docsUrl(booked.id), t, {
      templateId: 1,
      values: {},
      status: "draft",
      clientRef: "doc-test-wrong-template",
    });
    expect(wrong.statusCode).toBe(400);

    // Signing needs the required fields.
    const incomplete = await send("POST", docsUrl(booked.id), t, {
      templateId: certificateId,
      values: { purpose: "Для бассейна" },
      status: "signed",
      clientRef: "doc-test-incomplete",
    });
    expect(incomplete.statusCode).toBe(400);
    expect(Object.keys(ApiErrorSchema.parse(incomplete.json()).error.fields ?? {})).toEqual(
      expect.arrayContaining(["issued_on", "text"]),
    );

    const draftBody = {
      templateId: certificateId,
      values: { purpose: "Для бассейна" },
      status: "draft",
      clientRef: "doc-test-draft-0001",
    };
    const draft = await send("POST", docsUrl(booked.id), t, draftBody);
    expect(draft.statusCode).toBe(200);
    const doc = DoctorDocumentResponseSchema.parse(draft.json()).document;
    expect(doc).toMatchObject({ status: "draft", signedAt: null, appointmentId: booked.id });
    expect(doc.title).toBe("Справка: для бассейна");

    // A retry with the same clientRef does not create a second document.
    const retry = await send("POST", docsUrl(booked.id), t, draftBody);
    expect(DoctorDocumentResponseSchema.parse(retry.json()).document.id).toBe(doc.id);

    // The draft is not visible to the patient.
    const before = PatientFilesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/files", p1.tokens.accessToken)).json(),
    );
    expect(before.documents.map((d) => d.id)).not.toContain(doc.id);

    const signed = await send("PUT", `${docsUrl(booked.id)}/${doc.id}`, t, {
      values: filled,
      status: "signed",
    });
    expect(signed.statusCode).toBe(200);
    const signedDoc = DoctorDocumentResponseSchema.parse(signed.json()).document;
    expect(signedDoc.status).toBe("signed");
    expect(signedDoc.signedAt).not.toBeNull();

    // The file carries the signature and the seal.
    const file = await h.mock.inject({ method: "GET", url: new URL(signedDoc.url!).pathname });
    expect(file.statusCode).toBe(200);
    expect(file.body).toContain("signature-1103.png");
    expect(file.body).toContain("stamp.png");
    expect(file.body).toContain("ДЕМО-ДОКУМЕНТ");
    expect(file.body).not.toContain("ЧЕРНОВИК");

    const after = PatientFilesResponseSchema.parse(
      (await h.get("/v1/patient/clinics/alpha/files", p1.tokens.accessToken)).json(),
    );
    expect(after.documents.find((d) => d.id === doc.id)).toMatchObject({
      title: "Справка: для бассейна",
      signed: true,
      appointmentId: booked.id,
    });

    const again = await send("PUT", `${docsUrl(booked.id)}/${doc.id}`, t, {
      values: { ...filled, text: "Другой текст" },
      status: "draft",
    });
    expect(again.statusCode).toBe(409);

    const list = VisitDocumentsResponseSchema.parse((await h.get(docsUrl(booked.id), t)).json());
    expect(list.documents.map((d) => [d.id, d.status])).toEqual([[doc.id, "signed"]]);
  });

  it("another doctor and the patient cannot read or write the visit's documents", async () => {
    const other = d1.tokens.accessToken; // a doctor of the same clinic
    expect((await h.get(docsUrl(booked.id), other)).statusCode).toBe(404);
    const write = await send("POST", docsUrl(booked.id), other, {
      templateId: certificateId,
      values: filled,
      status: "signed",
      clientRef: "doc-test-other-doctor",
    });
    expect(write.statusCode).toBe(404);
    expect((await h.get(docsUrl(booked.id), p1.tokens.accessToken)).statusCode).toBe(403);
  });

  it("no documents on a cancelled visit", async () => {
    const cancel = await h.app.inject({
      method: "DELETE",
      url: `/v1/patient/clinics/alpha/appointments/${booked.id}`,
      headers: { authorization: `Bearer ${p1.tokens.accessToken}` },
    });
    expect(cancel.statusCode).toBe(200);
    const res = await send("POST", docsUrl(booked.id), d2.tokens.accessToken, {
      templateId: certificateId,
      values: filled,
      status: "signed",
      clientRef: "doc-test-cancelled",
    });
    expect(res.statusCode).toBe(409);
    const appt = DoctorAppointmentResponseSchema.parse(
      (
        await h.get(`/v1/doctor/clinics/alpha/appointments/${booked.id}`, d2.tokens.accessToken)
      ).json(),
    ).appointment;
    expect(appt.actions.documents).toBe("view");
  });
});
