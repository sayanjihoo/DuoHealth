import { createHash } from "node:crypto";
import {
  createClinicLimiter,
  MyDocClient,
  PRIORITY,
  type MyDocBranch,
  type MyDocLogger,
  type MyDocClientOptions,
} from "@mydoc/mydoc-client";
import {
  AppError,
  CAPABILITIES,
  BOOKING_SOURCE_UNAVAILABLE,
  type Branch,
  type CapabilityMap,
  type Clinic,
  type ClinicSource,
  type ClinicsResponse,
} from "@mydoc/shared";
import type { Bottleneck } from "@mydoc/mydoc-client";
import { TtlCache } from "../lib/cache";
import { decryptSecret } from "../lib/crypto";
import type { ClinicRecord, Storage } from "../storage/types";
import { assertAllowedMyDocUrl } from "./onboarding";
import { loadPatientSources, selectPatientSource } from "./patientSources";

const DAY_MS = 24 * 60 * 60 * 1000;
const SOURCE_CACHE_MS = 60_000;
const CLINIC_LIST_TIMEOUT_MS = 5_000;

export interface RegistryOptions {
  storage: Storage;
  accountSource: ClinicSource;
  tokenKey: Buffer;
  apiOrigins: readonly string[];
  minTimeMs: number;
  timeoutMs: number;
  fetch?: typeof fetch;
  logger?: MyDocLogger;
  onFailure?: NonNullable<MyDocClientOptions["onFailure"]>;
  onTiming?: NonNullable<MyDocClientOptions["onTiming"]>;
}

/**
 * Registry of connected clinics. A new clinic is a new row (CLI or admin API) — no app release.
 * Each clinic gets its own MyDoc client and its own limiter, because the 1 req / 2 s limit is
 * per subscriber token.
 */
export class ClinicRegistry {
  private readonly clients = new Map<string, MyDocClient>();
  private readonly subscriberLimiters = new Map<string, Bottleneck>();
  private readonly branchCache = new TtlCache<Branch[]>(200);
  private readonly sourceCache = new TtlCache<Awaited<ReturnType<typeof loadPatientSources>>>(200);

  constructor(private readonly options: RegistryOptions) {}

  list(): Promise<ClinicRecord[]> {
    return this.options.storage.clinics.list();
  }

  /** Clinics whose records can be accessed with the configured identity provider. */
  async accountClinics(): Promise<ClinicRecord[]> {
    return (await this.list()).filter((clinic) => clinic.source === this.options.accountSource);
  }

  async allowsAccountAccess(id: string): Promise<boolean> {
    return (await this.options.storage.clinics.get(id))?.source === this.options.accountSource;
  }

  async get(id: string): Promise<ClinicRecord> {
    const record = await this.options.storage.clinics.get(id);
    if (!record) throw new AppError("NOT_FOUND", "Клиника не найдена.");
    return record;
  }

  async client(id: string): Promise<MyDocClient> {
    const existing = this.clients.get(id);
    if (existing) return existing;
    const record = await this.get(id);
    if (record.source === "mydoc") assertAllowedMyDocUrl(record.baseUrl, this.options.apiOrigins);
    const concurrent = this.clients.get(id);
    if (concurrent) return concurrent;
    const token = decryptSecret(record.encryptedToken, this.options.tokenKey);
    const client = new MyDocClient({
      baseUrl: record.baseUrl,
      token,
      clinicId: record.id,
      limiter: this.limiterForToken(token),
      timeoutMs: this.options.timeoutMs,
      ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
      ...(this.options.logger ? { logger: this.options.logger } : {}),
      ...(this.options.onFailure ? { onFailure: this.options.onFailure } : {}),
      ...(this.options.onTiming ? { onTiming: this.options.onTiming } : {}),
    });
    this.clients.set(id, client);
    return client;
  }

  /** Multiple configuration aliases of a subscriber share the same limiter and cooldown. */
  limiterForToken(token: string): Bottleneck {
    const key = createHash("sha256").update(token).digest("hex");
    const existing = this.subscriberLimiters.get(key);
    if (existing) return existing;
    const limiter = createClinicLimiter({ minTimeMs: this.options.minTimeMs });
    this.subscriberLimiters.set(key, limiter);
    return limiter;
  }

  /** Call after a clinic's token or URL changed. */
  invalidate(id: string): void {
    this.clients.delete(id);
    this.branchCache.delete(`branches:${id}`);
    this.sourceCache.deletePrefix(`${id}:`);
  }

  /** Branches from MyDoc (cached 24 h) merged with addresses from the registry. */
  async branches(id: string): Promise<Branch[]> {
    const record = await this.get(id);
    return this.branchCache.getOrLoad(`branches:${id}`, DAY_MS, async () => {
      const client = await this.client(id);
      const res = await client.branches({}, PRIORITY.normal);
      return mapBranches(record, res.items);
    });
  }

  async bookingSource(record: ClinicRecord, client: MyDocClient): Promise<number> {
    if (record.source === "mock") return record.patientSourceId ?? 1;
    const sources = await this.sourceCache.getOrLoad(
      `${record.id}:${record.encryptedToken}`,
      SOURCE_CACHE_MS,
      () => loadPatientSources(client),
    );
    const id = selectPatientSource(sources, record.patientSourceId);
    if (id === undefined) throw new AppError("SERVICE_UNAVAILABLE", BOOKING_SOURCE_UNAVAILABLE);
    return id;
  }

  /** Resolve an already authorised set of clinics without waiting on a slow subscriber. */
  async publicList(
    candidates: { record: ClinicRecord; branchIds?: number[] }[],
  ): Promise<ClinicsResponse> {
    if (!candidates.length) return { clinics: [] };
    const results = new Array<Clinic | undefined>(candidates.length);
    const load = Promise.all(
      candidates.map(async ({ record, branchIds }, index) => {
        try {
          results[index] = await this.toPublic(record, branchIds);
        } catch {
          this.options.logger?.warn({ clinicId: record.id }, "clinic omitted from list");
        }
      }),
    );

    // The coalesced branch lookup can finish for the next request after this response.
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, CLINIC_LIST_TIMEOUT_MS);
    });
    try {
      await Promise.race([load, deadline]);
    } finally {
      clearTimeout(timeout);
    }

    const clinics = results.filter((clinic): clinic is Clinic => clinic !== undefined);
    if (!clinics.length) throw new AppError("MYDOC_UNAVAILABLE");
    const unavailableCount = candidates.length - clinics.length;
    return unavailableCount ? { clinics, unavailableCount } : { clinics };
  }

  /** Public view of a clinic for the app; never includes the token or base URL. */
  async toPublic(
    record: ClinicRecord,
    branchIds: number[] = [],
    verifiedBranches?: MyDocBranch[],
  ): Promise<Clinic> {
    const all = verifiedBranches
      ? mapBranches(record, verifiedBranches)
      : await this.branches(record.id);
    return {
      id: record.id,
      name: record.name,
      city: record.city,
      source: record.source,
      branches: branchIds.length ? all.filter((b) => branchIds.includes(b.id)) : all,
      capabilities: fullCapabilities(record.capabilities),
    };
  }

  /** Warm reference caches at startup with background priority. */
  async warmUp(): Promise<void> {
    const clinics = await this.list();
    await Promise.allSettled(clinics.map((c) => this.branches(c.id)));
  }

  async close(): Promise<void> {
    this.clients.clear();
    await Promise.allSettled(
      [...this.subscriberLimiters.values()].map((limiter) =>
        limiter.stop({ dropWaitingJobs: false }),
      ),
    );
    this.subscriberLimiters.clear();
  }
}

function mapBranches(record: ClinicRecord, branches: MyDocBranch[]): Branch[] {
  return branches.map((b) => ({
    id: b.id,
    name: b.name,
    shortName: b.short_name,
    address: record.branchesMeta[String(b.id)]?.address ?? null,
    phone: record.branchesMeta[String(b.id)]?.phone,
  }));
}

/** Clinics saved before a capability existed get it as "unavailable" (the schema is exhaustive). */
export function fullCapabilities(partial: Partial<CapabilityMap>): CapabilityMap {
  return Object.fromEntries(
    CAPABILITIES.map((c) => [c, partial[c] ?? "unavailable"]),
  ) as CapabilityMap;
}
