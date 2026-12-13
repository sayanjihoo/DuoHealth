import { z } from "zod";
import {
  createClinicLimiter,
  MyDocClient,
  MyDocError,
  type MyDocBranch,
  type Bottleneck,
} from "@mydoc/mydoc-client";
import {
  AppError,
  CapabilityModeSchema,
  CAPABILITIES,
  ClinicIdSchema,
  ClinicSourceSchema,
} from "@mydoc/shared";
import { decryptSecret, encryptSecret, safeEqual } from "../lib/crypto";
import { LIVE_CLINIC_CAPABILITIES } from "../http/context";
import type { ClinicRecord, Storage } from "../storage/types";
import { loadPatientSources, selectPatientSource } from "./patientSources";

export function assertAllowedMyDocUrl(raw: string, origins: readonly string[]): void {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !origins.includes(url.origin)
  ) {
    throw new AppError("VALIDATION", "Адрес шлюза MyDoc должен быть настроен оператором.");
  }
}

export const NewClinicSchema = z.object({
  id: ClinicIdSchema,
  name: z.string().min(2).max(200),
  city: z.string().max(100).nullable().default(null),
  baseUrl: z.string().url().default("https://api.my-doc.kz/api"),
  /** MyDoc subscriber token. Encrypted before storage, never returned. */
  token: z.string().min(8).max(512),
  source: ClinicSourceSchema.default("mydoc"),
  patientSourceId: z.number().int().positive().nullable().optional(),
  defaultCountryId: z.number().int().positive().default(1),
  slotStepMin: z.number().int().min(5).max(60).default(15),
  branchesMeta: z
    .record(
      z.string(),
      z.object({
        address: z.string().max(300).nullable(),
        phone: z
          .string()
          .regex(/^\+\d{7,15}$/)
          .optional(),
      }),
    )
    .default({}),
  capabilities: z.partialRecord(z.enum(CAPABILITIES), CapabilityModeSchema).default({}),
});
export type NewClinic = z.input<typeof NewClinicSchema>;

/**
 * Connects a clinic without an app release. For a verified connection, checks access to branches
 * and a usable booking source before encrypting the token and storing the clinic.
 */
export async function onboardClinic(
  input: NewClinic,
  options: {
    storage: Storage;
    tokenKey: Buffer;
    verify: boolean;
    apiOrigins: readonly string[];
    minTimeMs?: number;
    subscriberLimiter?: (token: string) => Bottleneck;
    fetch?: typeof fetch;
  },
): Promise<{ record: ClinicRecord; branches: MyDocBranch[] }> {
  const data = NewClinicSchema.parse(input);
  // Only configured demo seeds may register a synthetic subscriber.
  if (data.source !== "mydoc")
    throw new AppError("VALIDATION", "Демо-клиники задаются на сервере.");
  assertAllowedMyDocUrl(data.baseUrl, options.apiOrigins);
  const existing = await options.storage.clinics.get(data.id);
  // Membership and journal ids are scoped to this key and may collide in another subscriber.
  // Metadata can change, but changing the subscriber requires an explicit migration of those links.
  if (
    existing &&
    (existing.source !== data.source ||
      new URL(existing.baseUrl).href !== new URL(data.baseUrl).href ||
      !safeEqual(decryptSecret(existing.encryptedToken, options.tokenKey), data.token))
  ) {
    throw new AppError(
      "CONFLICT",
      "Этот ID уже связан с другим подключением. Используйте новый ID клиники.",
    );
  }

  let patientSourceId =
    data.patientSourceId === undefined ? (existing?.patientSourceId ?? null) : data.patientSourceId;
  let branches: MyDocBranch[] = [];
  if (options.verify) {
    const limiter =
      options.subscriberLimiter?.(data.token) ??
      createClinicLimiter({ minTimeMs: options.minTimeMs ?? 2_000 });
    const probe = new MyDocClient({
      baseUrl: data.baseUrl,
      token: data.token,
      clinicId: data.id,
      limiter,
      timeoutMs: 10_000,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    let endpoint = "/branches";
    try {
      branches = (await probe.branches({ limit: 50 })).items;
      if (!branches.length) throw new AppError("VALIDATION", "У подписчика MyDoc нет филиалов.");
      if (data.capabilities.booking !== "unavailable") {
        endpoint = "/patientsources";
        const sources = await loadPatientSources(probe);
        const selected = selectPatientSource(sources, patientSourceId);
        if (selected === undefined) {
          const ids = [...sources.ids].slice(0, 10).join(", ");
          throw new AppError(
            "VALIDATION",
            ids
              ? `Укажите доступный ID источника записи из /patientsources. Найденные ID: ${ids}.`
              : "У подписчика MyDoc нет источников записи. Добавьте источник в МИС.",
          );
        }
        patientSourceId = selected;
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      const detail =
        error instanceof MyDocError ? `${error.kind} ${error.httpStatus ?? ""}`.trim() : "network";
      const message =
        endpoint === "/branches"
          ? `MyDoc не принял токен или адрес (${detail}).`
          : `Не удалось проверить источники записи в MyDoc (${detail}).`;
      throw new AppError("VALIDATION", message);
    } finally {
      if (!options.subscriberLimiter) await limiter.stop();
    }
  }
  const record: ClinicRecord = {
    id: data.id,
    name: data.name,
    city: data.city,
    source: data.source,
    baseUrl: data.baseUrl,
    encryptedToken: existing?.encryptedToken ?? encryptSecret(data.token, options.tokenKey),
    capabilities: Object.fromEntries(
      CAPABILITIES.map((key) => [
        key,
        data.capabilities[key] === "unavailable" ? "unavailable" : LIVE_CLINIC_CAPABILITIES[key],
      ]),
    ) as ClinicRecord["capabilities"],
    patientSourceId,
    defaultCountryId: data.defaultCountryId,
    branchesMeta: data.branchesMeta,
    slotStepMin: data.slotStepMin,
    createdAt: existing?.createdAt ?? new Date(),
  };
  if (
    !(await options.storage.clinics.upsert(record, {
      expectedToken: existing?.encryptedToken ?? null,
    }))
  ) {
    throw new AppError(
      "CONFLICT",
      "Подключение изменилось. Обновите список клиник и попробуйте снова.",
    );
  }
  return { record, branches };
}
