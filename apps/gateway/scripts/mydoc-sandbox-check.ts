/**
 * Checks the authorized subscriber with the same gateway routes as the app.
 * Default mode is read-only. Write mode requires a disposable test patient and written approval.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { z } from "zod";
import {
  AppointmentResponseSchema,
  AvailabilityResponseSchema,
  BookingDoctorsResponseSchema,
  BookingServicesResponseSchema,
  ClinicsResponseSchema,
  CreateAppointmentBodySchema,
  addDaysToMyDocDate,
  todayInMyDoc,
  type Appointment,
} from "@mydoc/shared";
import { buildGateway } from "../src/app";
import { loadPatientSources, selectPatientSource } from "../src/clinics/patientSources";
import { loadConfig } from "../src/config";
import { createAppointment } from "../src/patient/appointments";
import type { MembershipRecord } from "../src/storage/types";

const ApprovedBookingSchema = CreateAppointmentBodySchema.extend({
  syntheticTestCardId: z.number().int().positive(),
  confirmedSynthetic: z.literal(true),
});

const env = process.env;
const writes = process.argv.includes("--apply");
const preflight = process.argv.includes("--preflight");
const token = env.MYDOC_TEST_TOKEN;
if (!token) {
  console.error("BLOCKED: configure the authorized test subscriber in MYDOC_TEST_TOKEN");
  process.exit(2);
}
if (preflight && (writes || !env.MYDOC_TEST_APPOINTMENT_FILE)) {
  console.error("BLOCKED: preflight requires a slot fixture and cannot be combined with --apply");
  process.exit(2);
}
if (
  writes &&
  (env.MYDOC_TEST_WRITE_APPROVED !== "1" ||
    !env.MYDOC_TEST_ATTEMPT_FILE ||
    !env.MYDOC_TEST_APPOINTMENT_FILE)
) {
  console.error(
    "BLOCKED: write mode requires explicit approval, a synthetic fixture and an unused attempt file",
  );
  process.exit(2);
}

const config = loadConfig({
  NODE_ENV: "test",
  DEPLOYMENT_PROFILE: "test-sandbox",
  AUTH_PROVIDER: "mydoc",
  LOG_LEVEL: "silent",
  JWT_SECRET: randomBytes(48).toString("hex"),
  CLINIC_TOKEN_ENC_KEY: randomBytes(32).toString("base64"),
  MYDOC_CLINIC_SANDBOX_NAME: "MyDoc sandbox",
  MYDOC_CLINIC_SANDBOX_TOKEN: token,
  MYDOC_CLINIC_SANDBOX_URL: env.MYDOC_TEST_API_URL,
  MYDOC_CLINIC_SANDBOX_SOURCE_ID: env.MYDOC_TEST_SOURCE_ID,
  MYDOC_API_ORIGINS: env.MYDOC_TEST_API_ORIGINS,
  MYDOC_MIN_TIME_MS: "2000",
  SYNC_INTERVAL_MS: "0",
  PUSH_PROVIDER: "off",
});
const { app, deps } = await buildGateway({ config, logger: false });
const prefix = "/v1/public/clinics/sandbox";
let stage = "catalog";
let attempt: Awaited<ReturnType<typeof open>> | undefined;

try {
  await app.ready();
  async function get(path: string): Promise<unknown> {
    const response = await app.inject(path);
    if (response.statusCode !== 200) throw new Error("catalog request failed");
    return response.json();
  }
  const clinics = ClinicsResponseSchema.parse(await get("/v1/public/clinics")).clinics;
  const connected = clinics.find((c) => c.id === "sandbox" && c.source === "mydoc");
  if (!connected?.branches.length) throw new Error("no sandbox branches");
  const record = await deps.registry.get("sandbox");
  const client = await deps.registry.client("sandbox");
  if (!writes && !preflight) {
    const tomorrow = addDaysToMyDocDate(todayInMyDoc(new Date()), 1);
    console.log(
      JSON.stringify({
        scope: "authorized-subscriber",
        writes,
        branchCount: connected.branches.length,
      }),
    );
    stage = "patient sources";
    const sources = await loadPatientSources(client);
    const selected = selectPatientSource(sources, record.patientSourceId);
    console.log(
      JSON.stringify({
        sourceIds: [...sources.ids],
        sourcesTruncated: sources.truncated,
        selectedSourceId: selected ?? null,
      }),
    );
    for (const branch of connected.branches) {
      stage = "service and doctor";
      const services = BookingServicesResponseSchema.parse(
        await get(`${prefix}/services?branchId=${branch.id}`),
      ).services;
      const service = services[0];
      const query = `branchId=${branch.id}&serviceIds=${service?.id ?? ""}`;
      const doctors = service
        ? BookingDoctorsResponseSchema.parse(await get(`${prefix}/doctors?${query}`)).doctors
        : [];
      const doctor = doctors[0];
      stage = "availability";
      let availability = doctor
        ? AvailabilityResponseSchema.parse(
            await get(`${prefix}/availability?${query}&doctorId=${doctor.id}&date=${tomorrow}`),
          )
        : null;
      const later = availability?.availableDates.find((date) => date > tomorrow);
      if (doctor && later && !availability?.times.length) {
        availability = AvailabilityResponseSchema.parse(
          await get(`${prefix}/availability?${query}&doctorId=${doctor.id}&date=${later}`),
        );
      }
      stage = "worktime";
      const worktime = doctor
        ? await client
            .worktime({
              branch_id: branch.id,
              user_id: doctor.id,
              limit: 25,
            })
            .then((result) => ({ status: "verified", rows: result.items.length }))
            .catch(() => ({ status: "unavailable", rows: null }))
        : { status: "no-specialist", rows: null };
      const label = [branch.shortName, branch.name]
        .map(
          (value) =>
            value
              ?.normalize("NFKC")
              .toUpperCase()
              .match(/\bMD(?:[\s\p{Pd}_]*2)?\b/u)?.[0],
        )
        .find((value) => value !== undefined);
      console.log(
        JSON.stringify({
          branchId: branch.id,
          branchCode: label?.endsWith("2") ? "MD-2" : (label ?? null),
          serviceCount: services.length,
          doctorCount: doctors.length,
          checkedDay: availability?.date ?? tomorrow,
          slotCount: availability && availability.date >= tomorrow ? availability.times.length : 0,
          candidate:
            service &&
            doctor &&
            availability &&
            availability.date >= tomorrow &&
            availability.times[0]
              ? {
                  branchId: branch.id,
                  serviceIds: [service.id],
                  doctorId: doctor.id,
                  day: availability.date,
                  time: availability.times[0].time,
                }
              : null,
          worktime,
        }),
      );
    }
  }
  const fixture: unknown =
    writes || preflight
      ? JSON.parse(await readFile(env.MYDOC_TEST_APPOINTMENT_FILE!, "utf8"))
      : null;
  const approved = writes ? ApprovedBookingSchema.parse(fixture) : null;
  const selection = approved ?? (preflight ? CreateAppointmentBodySchema.parse(fixture) : null);
  if (selection) {
    const branch = connected.branches.find((b) => b.id === selection.branchId);
    if (!branch) throw new Error("branch does not belong to sandbox");
    stage = "patient sources";
    const sourceId = await deps.registry.bookingSource(record, client);
    stage = "service and doctor";
    const services = BookingServicesResponseSchema.parse(
      await get(`${prefix}/services?branchId=${branch.id}`),
    ).services;
    const ids = selection.serviceIds;
    if (!ids.length || !ids.every((id) => services.some((service) => service.id === id))) {
      throw new Error("service not online in branch");
    }
    const query = `branchId=${branch.id}&serviceIds=${ids.join(",")}`;
    const doctors = BookingDoctorsResponseSchema.parse(
      await get(`${prefix}/doctors?${query}`),
    ).doctors;
    const doctor = doctors.find((d) => d.id === selection.doctorId);
    if (!doctor) throw new Error("no matching specialist");
    stage = "availability";
    const availability = AvailabilityResponseSchema.parse(
      await get(`${prefix}/availability?${query}&doctorId=${doctor.id}&date=${selection.day}`),
    );
    console.log(
      JSON.stringify({
        scope: "authorized-subscriber",
        writes,
        sourcesChecked: Boolean(sourceId),
        branchCount: connected.branches.length,
        serviceCount: services.length,
        doctorCount: doctors.length,
        slotCount: availability.times.length,
      }),
    );

    if (
      availability.date !== selection.day ||
      !availability.times.some((item) => item.time === selection.time)
    )
      throw new Error("slot not available");
  }
  if (preflight) {
    console.log(JSON.stringify({ preflight: "PASS", patientLookup: false, writes: false }));
  }
  if (approved) {
    stage = "approved existing test card";
    const card = await client.patients(
      { id: approved.syntheticTestCardId, limit: 2 },
      { maxPages: 1 },
    );
    const matching = card.items.filter((patient) => patient.id === approved.syntheticTestCardId);
    if (card.truncated || matching.length !== 1) throw new Error("test card not confirmed");
    const body = CreateAppointmentBodySchema.parse(approved);
    const user = await deps.storage.users.create({
      phone: "77000000000",
      displayName: "Sandbox operator",
    });
    const { session } = await deps.sessions.create(user, ["patient"], "patient", null);
    const now = new Date();
    const membership: MembershipRecord = {
      userId: user.id,
      role: "patient",
      clinicId: "sandbox",
      mydocPatientId: approved.syntheticTestCardId,
      mydocUserId: null,
      branchIds: [],
      linkedAt: now,
      linkedBy: "iin",
    };
    stage = "exclusive write approval";
    // Open before dispatch. A crash or lost response must not permit another assertion of approval.
    attempt = await open(env.MYDOC_TEST_ATTEMPT_FILE!, "wx", 0o600);
    await attempt.writeFile(
      "Outcome uncertain until a successful readback. Do not create another record.\n",
    );
    await attempt.sync();
    const key = randomUUID();
    const submit = () =>
      createAppointment(deps, { user, session, role: "patient" }, membership, body, key, now);
    stage = "single booking";
    const response = await submit();
    if (response.replayed) throw new Error("unexpected replay on first request");
    const { appointment } = AppointmentResponseSchema.parse({ appointment: response.appointment });
    function verify(a: Appointment) {
      if (
        a.place.clinicId !== "sandbox" ||
        a.place.branchId !== body.branchId ||
        a.doctor.id !== body.doctorId ||
        a.day !== body.day ||
        a.timeFrom !== body.time ||
        [...body.serviceIds].sort().join(",") !==
          a.services
            .map((s) => s.id)
            .sort()
            .join(",")
      ) {
        throw new Error("journal readback differs");
      }
    }
    // The gateway builds the response from a read of /journal after creation.
    verify(appointment);
    stage = "idempotent replay";
    const replay = await submit();
    if (!replay.replayed || replay.appointment.id !== appointment.id) {
      throw new Error("idempotent replay not confirmed");
    }
    await attempt.writeFile(
      "Gateway journal readback and idempotent replay passed. Confirm in desktop MIS.\n",
    );
    await attempt.sync();
    console.log(JSON.stringify({ journalReadback: "PASS", replay: "PASS", desktopMis: "PENDING" }));
    // The synthetic journal identifier is made available only to the authorized operator.
    await attempt.writeFile(`Synthetic journal ID: ${appointment.id}\n`);
  }
} catch {
  console.error(
    `Sandbox check stopped at ${stage}. See the operator's runbook; no response bodies are logged.`,
  );
  process.exitCode = 1;
} finally {
  await attempt?.close();
  await app.close();
}
