/**
 * Checks the authorized subscriber with the same gateway routes as the app.
 * Default mode is read-only. Write mode requires a disposable test patient and written approval.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { z } from "zod";
import {
  AppointmentResponseSchema,
  AvailabilityResponseSchema,
  BookingDoctorsResponseSchema,
  BookingServicesResponseSchema,
  ClinicsResponseSchema,
  CreateAppointmentBodySchema,
  addDaysToMyDocDate,
  hhmmToSeconds,
  myDocDateToUnix,
  normalizeMyDocDay,
  normalizeMyDocTime,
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
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
let postDispatched = false;
const { app, deps } = await buildGateway({
  config,
  logger: false,
  mydocFetch: async (input, init) => {
    if (init?.method !== "POST") return fetch(input, init);
    if (!attempt || postDispatched || !new URL(String(input)).pathname.endsWith("/appointments")) {
      throw new Error("Only the approved single booking write is allowed");
    }
    postDispatched = true;
    const dispatchedAt = new Date().toISOString();
    const endpoint = "/appointments";
    const proof = { dispatchedAt, endpoint, revision };
    await attempt.writeFile(`${JSON.stringify({ ...proof, result: "DISPATCHING" })}\n`);
    await attempt.sync();
    const response = await fetch(input, init);
    const parsed = (await response
      .clone()
      .json()
      .catch((): unknown => null)) as { IsSuccess?: unknown } | null;
    const result =
      typeof parsed?.IsSuccess === "boolean"
        ? parsed.IsSuccess
          ? "ACCEPTED"
          : "REJECTED"
        : "UNKNOWN";
    const receipt = { ...proof, httpStatus: response.status, result };
    await attempt.writeFile(`${JSON.stringify(receipt)}\n`);
    await attempt.sync();
    console.log(JSON.stringify(receipt));
    return response;
  },
});
const prefix = "/v1/public/clinics/sandbox";
let stage = "catalog";
let attempt: Awaited<ReturnType<typeof open>> | undefined;
let slotDurationSec = 0;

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
  async function serviceDurations(branchId: number, ids: number[]) {
    const result = await Promise.all(
      ids.map(async (id) => {
        const page = await client.services({ id, branch_id: branchId, status: 1, limit: 2 });
        const matches = page.items.filter((s) => s.id === id && s.branch_id === branchId);
        const duration = matches[0]?.duration;
        return !page.truncated && matches.length === 1 && duration ? duration : null;
      }),
    );
    return result;
  }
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
      stage = "services";
      const durations = service ? await serviceDurations(branch.id, [service.id]) : [];
      stage = "worktime";
      const worktime = doctor
        ? await client
            .worktime({
              branch_id: branch.id,
              doc_id: doctor.id,
              day: myDocDateToUnix(availability?.date ?? tomorrow),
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
          serviceDuration: durations[0] ?? null,
          catalogDurationMin: service?.durationMin ?? null,
          availabilityDurationMin: availability?.durationMin ?? null,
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
    const sources = await client.patientSources({ id: sourceId, limit: 2 });
    const source = sources.items.find(({ id }) => Number(id) === sourceId);
    if (!source || sources.truncated) throw new Error("selected source not confirmed");
    stage = "country";
    const countries = await client.countries({ id: record.defaultCountryId, limit: 2 });
    if (countries.truncated || !countries.items.some(({ id }) => id === record.defaultCountryId)) {
      throw new Error("default country not confirmed");
    }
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
    stage = "services";
    const durations = await serviceDurations(branch.id, ids);
    if (durations.some((duration) => !Number.isSafeInteger(duration) || Number(duration) <= 0)) {
      throw new Error("service duration absent");
    }
    stage = "availability";
    const availability = AvailabilityResponseSchema.parse(
      await get(`${prefix}/availability?${query}&doctorId=${doctor.id}&date=${selection.day}`),
    );
    slotDurationSec = Math.max(
      durations.reduce<number>((sum, duration) => sum + (duration ?? 0), 0),
      availability.durationMin * 60,
    );
    console.log(
      JSON.stringify({
        scope: "authorized-subscriber",
        writes,
        sourceId,
        sourceName: source.name,
        countryId: record.defaultCountryId,
        branchCount: connected.branches.length,
        serviceCount: services.length,
        doctorCount: doctors.length,
        serviceDurations: durations,
        availabilityDurationMin: availability.durationMin,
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
    if (card.truncated || matching.length !== 1 || Number(matching[0]?.online_access) !== 1) {
      throw new Error("test card or online access not confirmed");
    }
    const body = CreateAppointmentBodySchema.parse(approved);
    stage = "journal before write";
    const previous = await client.journal(
      {
        patient_id: approved.syntheticTestCardId,
        day: body.day,
        rec_status: 1,
        limit: 50,
      },
      { maxPages: 1 },
    );
    const start = hhmmToSeconds(body.time);
    const overlaps = previous.items.some((row) => {
      if (row.patient_id !== approved.syntheticTestCardId) return true;
      if (Number(row.rec_status) !== 1 || normalizeMyDocDay(row.day) !== body.day) return false;
      const from = hhmmToSeconds(normalizeMyDocTime(row.timefrom));
      const to = hhmmToSeconds(normalizeMyDocTime(row.timeto));
      return from < start + slotDurationSec && start < to;
    });
    if (previous.truncated || overlaps)
      throw new Error("existing record or unreliable journal filter");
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
