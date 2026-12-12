/**
 * Checks the authorized subscriber with the same gateway routes as the app.
 * Default mode is read-only. Write mode requires a disposable test patient and written approval.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import {
  AppointmentResponseSchema,
  AvailabilityResponseSchema,
  BookingDoctorsResponseSchema,
  BookingServicesResponseSchema,
  ClinicsResponseSchema,
  FirstAppointmentBodySchema,
  type Appointment,
} from "@mydoc/shared";
import { buildGateway } from "../src/app";
import { loadPatientSources, selectPatientSource } from "../src/clinics/patientSources";
import { loadConfig } from "../src/config";

const env = process.env;
const writes = process.argv.includes("--apply");
const token = env.MYDOC_TEST_TOKEN;
if (!token) {
  console.error("BLOCKED: configure the authorized test subscriber in MYDOC_TEST_TOKEN");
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
  AUTH_PROVIDER: "mydoc",
  LOG_LEVEL: "silent",
  JWT_SECRET: randomBytes(48).toString("hex"),
  CLINIC_TOKEN_ENC_KEY: randomBytes(32).toString("base64"),
  MYDOC_CLINIC_SANDBOX_NAME: "MyDoc sandbox",
  MYDOC_CLINIC_SANDBOX_TOKEN: token,
  MYDOC_CLINIC_SANDBOX_URL: env.MYDOC_TEST_API_URL,
  MYDOC_CLINIC_SANDBOX_SOURCE_ID: env.MYDOC_TEST_SOURCE_ID,
  MYDOC_API_ORIGINS: env.MYDOC_TEST_API_ORIGINS,
  MYDOC_ALLOW_FIRST_BOOKING: writes ? "true" : "false",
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
  if (!writes) {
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
      const availability = doctor
        ? AvailabilityResponseSchema.parse(
            await get(`${prefix}/availability?${query}&doctorId=${doctor.id}`),
          )
        : null;
      console.log(
        JSON.stringify({
          branchId: branch.id,
          serviceCount: services.length,
          doctorCount: doctors.length,
          slotCount: availability?.times.length ?? 0,
        }),
      );
    }
  }
  const selection = writes
    ? FirstAppointmentBodySchema.parse(
        JSON.parse(await readFile(env.MYDOC_TEST_APPOINTMENT_FILE!, "utf8")),
      )
    : null;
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
    stage = "exclusive write approval";
    // Open before dispatch. A crash or lost response must not permit another assertion of approval.
    attempt = await open(env.MYDOC_TEST_ATTEMPT_FILE!, "wx", 0o600);
    await attempt.writeFile(
      "Outcome uncertain until a successful readback. Do not create another record.\n",
    );
    await attempt.sync();
    const key = randomUUID();
    const submit = () =>
      app.inject({
        method: "POST",
        url: `${prefix}/first-appointment`,
        payload: selection,
        headers: { "idempotency-key": key },
      });
    stage = "single booking";
    const response = await submit();
    if (response.statusCode !== 201) throw new Error("booking not confirmed");
    const appointment = AppointmentResponseSchema.parse(response.json()).appointment;
    function verify(a: Appointment) {
      if (
        a.place.clinicId !== "sandbox" ||
        a.place.branchId !== selection!.branchId ||
        a.doctor.id !== selection!.doctorId ||
        a.day !== selection!.day ||
        a.timeFrom !== selection!.time ||
        [...selection!.serviceIds].sort().join(",") !==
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
    if (
      replay.statusCode !== 200 ||
      AppointmentResponseSchema.parse(replay.json()).appointment.id !== appointment.id
    ) {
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
