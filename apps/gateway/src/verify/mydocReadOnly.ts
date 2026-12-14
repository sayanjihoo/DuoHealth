import {
  createClinicLimiter,
  MyDocClient,
  PRIORITY,
  type MyDocBookingStaff,
  type MyDocJournalRecord,
  type MyDocPatientSeeing,
} from "@mydoc/mydoc-client";
import { normalizeMyDocDay, todayInMyDoc } from "@mydoc/shared";

/**
 * Read-only verification of a MyDoc subscriber: the two clinic branches, their specialties,
 * doctors, services and free windows, and — for one approved record — the patient's visit
 * history. It answers the customer's acceptance questions with checks, not screenshots:
 *
 * - every doctor offered for booking belongs to the branch (/users?branche_id) and has a
 *   registered specialty (/userpositions → /positions);
 * - every online service belongs to the branch and exists in the full /services list;
 * - free windows are for today or later and are not shorter than the service;
 * - every visit and protocol returned for the patient belongs to that patient (no mixing).
 *
 * The transport refuses anything but GET, so a run can never book, cancel or change data.
 * Patient output is counts, statuses and date ranges only: no name, phone, IIN or medical text.
 */

export type CheckStatus = "PASS" | "WARN" | "FAIL" | "SKIP";

export interface Check {
  id: string;
  status: CheckStatus;
  detail: string;
}

export interface NamedRef {
  id: number;
  name: string;
}

export interface BranchReport {
  branchId: number;
  /** short_name (public code shown in the app, e.g. «MD-2») */
  code: string | null;
  name: string | null;
  counts: {
    onlineServices: number;
    allServices: number;
    branchUsers: number;
    specialties: number;
    bookableDoctors: number;
    availabilityProbes: number;
    slotWindows: number;
  };
  /** Names are public catalog data; filled only with includeCatalogNames. */
  catalog?: {
    specialties: NamedRef[];
    doctors: (NamedRef & { specialty: string | null; serviceIds: number[] })[];
    services: (NamedRef & { durationMin: number })[];
  };
  checks: Check[];
}

export interface PatientReport {
  /** Never the patient's id: the operator knows which approved record was used. */
  scope: "approved-record";
  found: boolean;
  checks: Check[];
  visits: {
    total: number;
    active: number;
    cancelled: number;
    byStatus: Record<string, number>;
    firstDay: string | null;
    lastDay: string | null;
    branches: number[];
  };
  protocols: { total: number; final: number; draft: number; branches: number[] };
}

export interface VerificationReport {
  /** LIVE only when the run reached the documented production host. */
  evidence: "LIVE_MYDOC" | "NON_PRODUCTION_TARGET";
  targetHost: string;
  checkedAt: string;
  today: string;
  writes: false;
  refusedWrites: number;
  requests: number;
  branches: BranchReport[];
  patient: PatientReport | null;
  summary: { pass: number; warn: number; fail: number; skip: number };
}

export interface VerifyOptions {
  baseUrl: string;
  token: string;
  /** Default: every branch the token opens. The customer's acceptance names two. */
  branchIds?: number[];
  /** An approved demonstration record; omitted → the patient section is skipped. */
  patientId?: number;
  includeCatalogNames?: boolean;
  /** (service, doctor) pairs probed with /bookingavailability per branch. */
  availabilityProbesPerBranch?: number;
  minTimeMs?: number;
  now?: () => Date;
  fetch?: typeof fetch;
}

export const LIVE_MYDOC_HOST = "api.my-doc.kz";

export class ReadOnlyViolation extends Error {
  constructor(method: string, path: string) {
    super(`read-only verifier refused ${method} ${path}`);
    this.name = "ReadOnlyViolation";
  }
}

/** A fetch that lets only GET through. Counts refusals so the report can prove there were none. */
export function readOnlyFetch(inner: typeof fetch): {
  fetch: typeof fetch;
  stats: { requests: number; refused: number };
} {
  const stats = { requests: 0, refused: 0 };
  const guarded = (async (input: string | URL | Request, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method !== "GET") {
      stats.refused += 1;
      throw new ReadOnlyViolation(method, new URL(String(input)).pathname);
    }
    stats.requests += 1;
    return inner(input, init);
  }) as typeof fetch;
  return { fetch: guarded, stats };
}

const check = (id: string, status: CheckStatus, detail: string): Check => ({ id, status, detail });

function errorText(error: unknown): string {
  // MyDocError messages carry method, path and the API's own message — never the token.
  return error instanceof Error ? error.message : String(error);
}

function countBy<T>(items: T[], key: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
}

const uniqueSorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

export async function verifyMyDoc(options: VerifyOptions): Promise<VerificationReport> {
  const now = options.now ?? (() => new Date());
  const guard = readOnlyFetch(options.fetch ?? globalThis.fetch.bind(globalThis));
  const client = new MyDocClient({
    baseUrl: options.baseUrl,
    token: options.token,
    clinicId: "verify",
    limiter: createClinicLimiter({ minTimeMs: options.minTimeMs ?? 2000, highWater: 1000 }),
    fetch: guard.fetch,
  });
  const today = todayInMyDoc(now());
  const targetHost = new URL(options.baseUrl).host;

  const allBranches = (await client.branches({}, PRIORITY.normal)).items;
  const branchIds = options.branchIds?.length
    ? options.branchIds
    : allBranches.map((branch) => branch.id);

  const branches: BranchReport[] = [];
  for (const branchId of branchIds) {
    branches.push(await verifyBranch(client, branchId, allBranches, today, options));
  }

  const patient =
    options.patientId === undefined
      ? null
      : await verifyPatient(client, options.patientId, new Set(branchIds));

  const all = [...branches.flatMap((b) => b.checks), ...(patient?.checks ?? [])];
  if (branchIds.length < 2) {
    all.push(
      check(
        "acceptance.two-branches",
        "FAIL",
        `${branchIds.length} branch(es) checked; the customer requires two real branches`,
      ),
    );
  } else {
    all.push(check("acceptance.two-branches", "PASS", `${branchIds.length} branches checked`));
  }
  const tally = countBy(all, (c) => c.status);

  return {
    evidence: targetHost === LIVE_MYDOC_HOST ? "LIVE_MYDOC" : "NON_PRODUCTION_TARGET",
    targetHost,
    checkedAt: now().toISOString(),
    today,
    writes: false,
    refusedWrites: guard.stats.refused,
    requests: guard.stats.requests,
    branches: branches.map((b) =>
      b.branchId === branchIds.at(-1)
        ? { ...b, checks: [...b.checks, ...all.filter((c) => c.id.startsWith("acceptance."))] }
        : b,
    ),
    patient,
    summary: {
      pass: tally.PASS ?? 0,
      warn: tally.WARN ?? 0,
      fail: tally.FAIL ?? 0,
      skip: tally.SKIP ?? 0,
    },
  };
}

async function verifyBranch(
  client: MyDocClient,
  branchId: number,
  allBranches: { id: number; name: string; short_name: string | null }[],
  today: string,
  options: VerifyOptions,
): Promise<BranchReport> {
  const checks: Check[] = [];
  const branch = allBranches.find((b) => b.id === branchId);
  checks.push(
    branch && branch.name.trim()
      ? check("branch.exists", "PASS", "listed by /branches with a name")
      : check("branch.exists", "FAIL", "not listed by /branches for this token"),
  );

  const report: BranchReport = {
    branchId,
    code: branch?.short_name ?? null,
    name: branch?.name ?? null,
    counts: {
      onlineServices: 0,
      allServices: 0,
      branchUsers: 0,
      specialties: 0,
      bookableDoctors: 0,
      availabilityProbes: 0,
      slotWindows: 0,
    },
    checks,
  };
  if (!branch) return report;

  // --- reference data -------------------------------------------------------------------
  const [online, all, users, positions, links] = await Promise.all([
    client.bookingServices({ branch_id: branchId }, PRIORITY.normal),
    client.services({ branch_id: branchId }, PRIORITY.normal),
    client.users({ branche_id: branchId }, PRIORITY.normal),
    // Subscriber-wide: a doctor working in two branches may have the position linked in one.
    client.positions({}, PRIORITY.normal),
    client.userPositions({}, PRIORITY.normal),
  ]);

  const onlineServices = online.services.filter((s) => Number(s.status) !== 0);
  const allById = new Map(all.items.map((s) => [s.id, s]));
  const userIds = new Set(users.items.map((u) => u.id));
  const positionName = new Map(positions.items.map((p) => [p.id, p.name]));
  const specialtiesOf = new Map<number, string[]>();
  for (const link of links.items) {
    const name = positionName.get(link.pos_id);
    if (!name) continue;
    const known = specialtiesOf.get(link.user_id) ?? [];
    // The branch's own link first: it is what the branch registered for the doctor.
    if (!known.includes(name)) {
      specialtiesOf.set(
        link.user_id,
        Number(link.branch_id) === branchId ? [name, ...known] : [...known, name],
      );
    }
  }
  report.counts.onlineServices = onlineServices.length;
  report.counts.allServices = all.items.length;
  report.counts.branchUsers = users.items.length;

  checks.push(
    onlineServices.length > 0
      ? check("services.online", "PASS", `${onlineServices.length} online services`)
      : check("services.online", "FAIL", "no online services in /bookingservices"),
  );
  const foreign = onlineServices.filter((s) => Number(s.branch_id) !== branchId);
  checks.push(
    foreign.length === 0
      ? check("services.branch", "PASS", "every online service belongs to the branch")
      : check("services.branch", "FAIL", `${foreign.length} online services of another branch`),
  );
  const unknown = onlineServices.filter((s) => !allById.has(s.id));
  checks.push(
    unknown.length === 0
      ? check("services.registered", "PASS", "every online service is in /services")
      : check(
          "services.registered",
          "FAIL",
          `${unknown.length} online services absent from /services`,
        ),
  );
  const durationDiff = onlineServices.filter((s) => {
    const full = allById.get(s.id);
    return full !== undefined && Number(full.duration) !== Number(s.duration);
  });
  checks.push(
    durationDiff.length === 0
      ? check("services.duration", "PASS", "online and full catalog durations agree")
      : check(
          "services.duration",
          "WARN",
          `${durationDiff.length} services differ between /bookingservices and /services duration`,
        ),
  );
  const categoryIds = new Set(online.categories.map((c) => c.id));
  const orphanCategory = onlineServices.filter((s) => !categoryIds.has(s.cat_id));
  checks.push(
    orphanCategory.length === 0
      ? check("services.categories", "PASS", "every online service has a listed category")
      : check(
          "services.categories",
          "WARN",
          `${orphanCategory.length} online services reference an unlisted category`,
        ),
  );

  // --- doctors per service ----------------------------------------------------------------
  const staffByService = new Map<number, MyDocBookingStaff[]>();
  for (const service of onlineServices) {
    try {
      staffByService.set(
        service.id,
        await client.bookingStaff(
          { branch_id: branchId, service_ids: String(service.id) },
          PRIORITY.normal,
        ),
      );
    } catch (error) {
      checks.push(check(`staff.service-${service.id}`, "FAIL", errorText(error)));
    }
  }
  const doctors = new Map<number, { staff: MyDocBookingStaff; serviceIds: number[] }>();
  for (const [serviceId, staff] of staffByService) {
    for (const doctor of staff) {
      const entry = doctors.get(doctor.id) ?? { staff: doctor, serviceIds: [] };
      entry.serviceIds.push(serviceId);
      doctors.set(doctor.id, entry);
    }
  }
  report.counts.bookableDoctors = doctors.size;
  const branchSpecialties = [
    ...new Set([...doctors.keys()].flatMap((id) => specialtiesOf.get(id) ?? [])),
  ].sort((a, b) => a.localeCompare(b, "ru"));
  report.counts.specialties = branchSpecialties.length;
  checks.push(
    branchSpecialties.length > 0
      ? check(
          "specialties.registered",
          "PASS",
          `${branchSpecialties.length} specialties of bookable doctors`,
        )
      : check(
          "specialties.registered",
          "FAIL",
          "no bookable doctor has a position in /userpositions",
        ),
  );
  checks.push(
    doctors.size > 0
      ? check("doctors.bookable", "PASS", `${doctors.size} doctors offered for online booking`)
      : check("doctors.bookable", "FAIL", "no doctor offered by /bookingstaff"),
  );
  const outside = [...doctors.keys()].filter((id) => !userIds.has(id));
  checks.push(
    outside.length === 0
      ? check("doctors.branch", "PASS", "every bookable doctor is a user of the branch")
      : check(
          "doctors.branch",
          "FAIL",
          `${outside.length} bookable doctors not in /users of the branch`,
        ),
  );
  const noSpecialty = [...doctors.keys()].filter((id) => !specialtiesOf.has(id));
  checks.push(
    noSpecialty.length === 0
      ? check("doctors.specialty", "PASS", "every bookable doctor has a registered position")
      : check(
          "doctors.specialty",
          "WARN",
          `${noSpecialty.length} bookable doctors have no /userpositions link`,
        ),
  );
  const positionMismatch = [...doctors.values()].filter(({ staff }) => {
    const registered = specialtiesOf.get(staff.id);
    return staff.position && registered && !registered.includes(staff.position);
  });
  checks.push(
    positionMismatch.length === 0
      ? check("doctors.position-consistent", "PASS", "booking position matches /positions")
      : check(
          "doctors.position-consistent",
          "WARN",
          `${positionMismatch.length} doctors show a position in booking that is not their registered one`,
        ),
  );

  // --- free windows -----------------------------------------------------------------------
  const probes = [...staffByService]
    .flatMap(([serviceId, staff]) => staff.map((d) => ({ serviceId, doctorId: d.id })))
    .slice(0, options.availabilityProbesPerBranch ?? 3);
  let staleDates = 0;
  let shortWindows = 0;
  let badWindows = 0;
  for (const probe of probes) {
    try {
      const res = await client.bookingAvailability(
        { branch_id: branchId, service_ids: String(probe.serviceId), staff_id: probe.doctorId },
        PRIORITY.normal,
      );
      report.counts.availabilityProbes += 1;
      report.counts.slotWindows += res.slots.length;
      if (res.date && normalizeMyDocDay(res.date) < today) staleDates += 1;
      staleDates += res.available_dates.filter((d) => normalizeMyDocDay(d) < today).length;
      const service = allById.get(probe.serviceId);
      const minimum = Number(res.min_duration ?? service?.duration ?? 0);
      for (const w of res.slots) {
        if (!(w.from >= 0 && w.to > w.from && w.to <= 24 * 3600)) badWindows += 1;
        else if (minimum > 0 && w.to - w.from < minimum) shortWindows += 1;
      }
    } catch (error) {
      checks.push(
        check(`availability.${probe.serviceId}-${probe.doctorId}`, "FAIL", errorText(error)),
      );
    }
  }
  if (probes.length === 0) {
    checks.push(check("availability.current", "SKIP", "no (service, doctor) pair to probe"));
  } else {
    checks.push(
      staleDates === 0
        ? check("availability.current", "PASS", `no past dates offered (today ${today})`)
        : check("availability.current", "FAIL", `${staleDates} past dates offered as available`),
    );
    checks.push(
      badWindows === 0
        ? check("availability.windows", "PASS", `${report.counts.slotWindows} windows well-formed`)
        : check("availability.windows", "FAIL", `${badWindows} malformed windows`),
    );
    checks.push(
      shortWindows === 0
        ? check("availability.duration", "PASS", "no window shorter than the service")
        : check(
            "availability.duration",
            "WARN",
            `${shortWindows} windows shorter than the service`,
          ),
    );
  }

  if (options.includeCatalogNames) {
    report.catalog = {
      specialties: positions.items
        .filter((p) => branchSpecialties.includes(p.name))
        .map((p) => ({ id: p.id, name: p.name }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru")),
      doctors: [...doctors.values()]
        .map(({ staff, serviceIds }) => ({
          id: staff.id,
          name: staff.fullname,
          specialty: specialtiesOf.get(staff.id)?.[0] ?? staff.position ?? null,
          serviceIds: uniqueSorted(serviceIds),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru")),
      services: onlineServices
        .map((s) => ({ id: s.id, name: s.name, durationMin: Math.round(Number(s.duration) / 60) }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru")),
    };
  }
  return report;
}

async function verifyPatient(
  client: MyDocClient,
  patientId: number,
  verifiedBranches: Set<number>,
): Promise<PatientReport> {
  const checks: Check[] = [];
  const empty: PatientReport = {
    scope: "approved-record",
    found: false,
    checks,
    visits: {
      total: 0,
      active: 0,
      cancelled: 0,
      byStatus: {},
      firstDay: null,
      lastDay: null,
      branches: [],
    },
    protocols: { total: 0, final: 0, draft: 0, branches: [] },
  };

  const patients = await client.patients(
    { id: patientId, limit: 5 },
    { maxPages: 1, priority: PRIORITY.normal },
  );
  const card = patients.items.find((p) => p.id === patientId);
  if (!card) {
    checks.push(check("patient.card", "FAIL", "the approved record is not visible to this token"));
    return empty;
  }
  checks.push(check("patient.card", "PASS", "the approved record exists"));

  let journal: MyDocJournalRecord[] = [];
  try {
    journal = (
      await client.journal({ patient_id: patientId }, { maxPages: 10, priority: PRIORITY.normal })
    ).items;
  } catch (error) {
    checks.push(check("visits.read", "FAIL", errorText(error)));
  }
  const otherOwner = journal.filter((r) => Number(r.patient_id) !== patientId);
  checks.push(
    otherOwner.length === 0
      ? check("visits.isolation", "PASS", `${journal.length} visits, all of this patient`)
      : check(
          "visits.isolation",
          "FAIL",
          `${otherOwner.length} visits of another patient returned`,
        ),
  );
  checks.push(
    journal.length > 0
      ? check("visits.history", "PASS", `${journal.length} visits in /journal`)
      : check("visits.history", "WARN", "no visits in /journal for the approved record"),
  );
  const days = journal.map((r) => normalizeMyDocDay(r.day)).sort();
  const visitBranches = uniqueSorted(journal.map((r) => Number(r.branch_id)));
  const outsideBranches = visitBranches.filter((b) => !verifiedBranches.has(b));
  checks.push(
    outsideBranches.length === 0
      ? check("visits.branches", "PASS", "visits are in the verified branches")
      : check(
          "visits.branches",
          "WARN",
          `${outsideBranches.length} visit branches were not verified`,
        ),
  );

  let seeings: MyDocPatientSeeing[] = [];
  try {
    seeings = (
      await client.patientSeeing(
        { patient_id: patientId },
        { maxPages: 10, priority: PRIORITY.normal },
      )
    ).items;
  } catch (error) {
    checks.push(check("protocols.read", "FAIL", errorText(error)));
  }
  const otherSeeing = seeings.filter((s) => Number(s.patient_id) !== patientId);
  checks.push(
    otherSeeing.length === 0
      ? check("protocols.isolation", "PASS", `${seeings.length} protocols, all of this patient`)
      : check(
          "protocols.isolation",
          "FAIL",
          `${otherSeeing.length} protocols of another patient returned`,
        ),
  );

  return {
    scope: "approved-record",
    found: true,
    checks,
    visits: {
      total: journal.length,
      active: journal.filter((r) => Number(r.rec_status) === 1).length,
      cancelled: journal.filter((r) => Number(r.rec_status) === 0).length,
      byStatus: countBy(journal, (r) => String(r.status)),
      firstDay: days[0] ?? null,
      lastDay: days.at(-1) ?? null,
      branches: visitBranches,
    },
    protocols: {
      total: seeings.length,
      final: seeings.filter((s) => Number(s.status) === 1).length,
      draft: seeings.filter((s) => Number(s.status) !== 1).length,
      branches: uniqueSorted(seeings.map((s) => Number(s.branch_id))),
    },
  };
}
