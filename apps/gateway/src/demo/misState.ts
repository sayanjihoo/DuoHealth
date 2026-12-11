import type { buildMockApp } from "@mydoc/mock-mydoc";
import { addDaysToMyDocDate, todayInMyDoc } from "@mydoc/shared";
import type { Storage } from "../storage/types";

/**
 * DEMO deployment only: keeps the state of the in-process demo MIS (journal, patients, protocols,
 * documents…) in the gateway's PostgreSQL, so a redeploy or a restart does not erase what the
 * team and the jury booked. All data in it is synthetic (the mock's seed).
 *
 * - Saved a moment after every write to the demo MIS (debounced) and on shutdown.
 * - Restored at start while the seed is younger than DEMO_STATE_MAX_AGE_DAYS (default 7): the
 *   seed's work schedule covers 30 days ahead, and a week-old demo still looks alive.
 * - Older, missing or of another format → a fresh seed, and the gateway forgets inbox lines,
 *   waitlist, idempotency keys, sync cursors and first-booking links of the demo clinics: they
 *   would point at visit and patient ids of the old seed.
 * Without PostgreSQL (STORAGE=memory) nothing is kept: the process memory goes anyway.
 */

const SNAPSHOT = "demo-mis";
/** Bump when the shape of the mock's store changes incompatibly: old snapshots are dropped. */
const FORMAT = 1;
/** Fields that always come from the current code, not from the snapshot. */
const FROM_CODE = new Set(["key", "name", "token", "templates", "photos", "worktime"]);

interface Saved {
  format: number;
  seedDay: string;
  subscribers: Record<string, unknown>[];
}

const replacer = (_key: string, value: unknown) => {
  if (value instanceof Map) return { __map: [...value.entries()] };
  if (value instanceof Set) return { __set: [...value.values()] };
  return value;
};
const reviver = (_key: string, value: unknown) => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const v = value as { __map?: [unknown, unknown][]; __set?: unknown[] };
    if (v.__map) return new Map(v.__map);
    if (v.__set) return new Set(v.__set);
  }
  return value;
};

export interface DemoMisState {
  /** "restored" — the snapshot was applied; "fresh" — the demo starts from a new seed. */
  readonly outcome: "restored" | "fresh" | "off";
  /** Call after every write to the demo MIS. */
  changed(): void;
  /** Save now (shutdown). */
  flush(): Promise<void>;
}

export async function attachDemoMisState(options: {
  storage: Storage;
  mock: Pick<ReturnType<typeof buildMockApp>, "store">;
  /** Gateway ids of the clinics the demo MIS serves (seeded demo clinics). */
  clinicIds: string[];
  maxAgeDays: number;
  /** True when the storage outlives the process (PostgreSQL); false — keep nothing. */
  persistent: boolean;
  log: (obj: object, msg: string) => void;
  debounceMs?: number;
}): Promise<DemoMisState> {
  const { storage, mock, clinicIds, log } = options;
  if (!options.persistent) {
    return { outcome: "off", changed: () => undefined, flush: async () => undefined };
  }

  const today = todayInMyDoc();
  let seedDay = today;
  let outcome: "restored" | "fresh" = "fresh";
  const row = await storage.snapshots.get(SNAPSHOT);
  const saved = row ? (JSON.parse(JSON.stringify(row.data), reviver) as Saved) : null;
  if (
    saved &&
    saved.format === FORMAT &&
    saved.seedDay >= addDaysToMyDocDate(today, -options.maxAgeDays)
  ) {
    for (const fresh of mock.store.subscribers) {
      const old = saved.subscribers.find((s) => s.key === fresh.key);
      if (!old) continue;
      const target = fresh as unknown as Record<string, unknown>;
      for (const [field, value] of Object.entries(old)) {
        if (FROM_CODE.has(field) || !(field in target)) continue;
        target[field] =
          field === "nextId" ? { ...(target.nextId as object), ...(value as object) } : value;
      }
    }
    seedDay = saved.seedDay;
    outcome = "restored";
    log({ seedDay, savedAt: row!.savedAt }, "demo MIS state restored");
  } else {
    for (const id of clinicIds) await storage.resetClinic(id);
    log(
      { reason: saved ? "too old or other format" : "no snapshot" },
      "demo MIS starts from a fresh seed",
    );
  }

  const save = async () => {
    const data: Saved = {
      format: FORMAT,
      seedDay,
      subscribers: JSON.parse(JSON.stringify(mock.store.subscribers, replacer)) as Record<
        string,
        unknown
      >[],
    };
    await storage.snapshots.put(SNAPSHOT, data);
  };
  if (outcome === "fresh") await save();

  let timer: NodeJS.Timeout | null = null;
  let saving: Promise<void> = Promise.resolve();
  const run = () => {
    timer = null;
    saving = saving
      .then(save)
      .catch((error: unknown) => log({ err: String(error) }, "demo MIS state not saved"));
  };
  return {
    outcome,
    changed: () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, options.debounceMs ?? 1500);
      timer.unref();
    },
    flush: async () => {
      if (timer) {
        clearTimeout(timer);
        run();
      }
      await saving;
    },
  };
}
