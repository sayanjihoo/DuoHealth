import { randomUUID } from "node:crypto";
import { isMyDocError, toAppError } from "@mydoc/mydoc-client";
import { AppError } from "@mydoc/shared";
import type { IdempotencyRecord, Storage } from "../storage/types";

const TTL_MS = 24 * 60 * 60 * 1000;
type BookingResult = { appointmentId: number; patientId: number; newPatient?: boolean };
type BookingIdentity = Pick<
  IdempotencyRecord,
  "userId" | "key" | "requestHash" | "clinicId" | "operation" | "patientId"
>;

export function unknownBookingStatus(cause?: unknown): AppError {
  // Keep the public error envelope and code compatible with already installed APKs.
  return new AppError(
    "LOCK_TIMEOUT",
    "Статус записи пока неизвестен. Повторите проверку или уточните запись в клинике.",
    { cause, fields: { bookingStatus: "unknown" } },
  );
}

export function uncertainMyDocWrite(error: unknown): boolean {
  return isMyDocError(error) && (error.transient || error.kind === "bad_response");
}

/** A durable claim is written before dispatch. Replays can only read and reconcile it. */
export async function runBookingAttempt(
  storage: Storage["idempotency"],
  identity: BookingIdentity,
  prepare: () => Promise<() => Promise<BookingResult>>,
  recover: (startedAt: Date) => Promise<BookingResult | null>,
  invalidateSlots: () => void,
): Promise<BookingResult & { replayed: boolean; committed: boolean }> {
  async function save(attempt: IdempotencyRecord, result: BookingResult, replayed: boolean) {
    const committed = await storage.resolve(attempt, result.appointmentId, result.patientId);
    return { ...result, replayed, committed };
  }

  async function replay(attempt: IdempotencyRecord) {
    if (
      attempt.requestHash !== identity.requestHash ||
      attempt.clinicId !== identity.clinicId ||
      (attempt.operation !== undefined && attempt.operation !== identity.operation) ||
      (identity.patientId !== undefined &&
        attempt.patientId !== undefined &&
        attempt.patientId !== identity.patientId)
    ) {
      throw new AppError("CONFLICT", "Этот запрос уже отправлялся с другими данными.");
    }
    if (attempt.appointmentId !== null) {
      const patientId = attempt.patientId ?? identity.patientId;
      if (!patientId)
        throw new AppError("CONFLICT", "Этот запрос уже отправлялся с другими данными.");
      return { appointmentId: attempt.appointmentId, patientId, replayed: true, committed: false };
    }
    const result = attempt.startedAt ? await recover(attempt.startedAt) : null;
    if (!result) throw unknownBookingStatus();
    invalidateSlots();
    return save(attempt, result, true);
  }

  const previous = await storage.get(identity.userId, identity.key);
  if (previous) return replay(previous);

  const startedAt = new Date();
  const attempt: IdempotencyRecord = {
    ...identity,
    appointmentId: null,
    attemptId: randomUUID(),
    startedAt,
    expiresAt: new Date(startedAt.getTime() + TTL_MS),
  };
  if (!(await storage.claim(attempt))) {
    const reserved = await storage.get(attempt.userId, attempt.key);
    if (!reserved) throw unknownBookingStatus();
    return replay(reserved);
  }

  let result: BookingResult;
  let send: () => Promise<BookingResult>;
  try {
    send = await prepare();
  } catch (error) {
    await storage.release(attempt);
    throw error;
  }
  try {
    result = await send();
  } catch (error) {
    if (isMyDocError(error) && !uncertainMyDocWrite(error)) {
      // Provider rejections are definitive. Free the claim and the stale slot cache.
      if (["SLOT_TAKEN", "NO_WINDOW"].includes(toAppError(error).code)) {
        invalidateSlots();
      }
      await storage.release(attempt);
      throw error;
    }
    invalidateSlots();
    const found = await recover(startedAt);
    if (!found) throw unknownBookingStatus(error);
    result = found;
  }
  invalidateSlots();
  return save(attempt, result, false);
}
