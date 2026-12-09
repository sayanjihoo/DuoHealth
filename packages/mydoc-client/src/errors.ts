import { AppError, type ErrorCode } from "@mydoc/shared";

export type MyDocErrorKind =
  /** HTTP status other than 200 */
  | "http"
  /** HTTP 200 with IsSuccess: false */
  | "api"
  /** DNS, TCP, TLS failure */
  | "network"
  | "timeout"
  /** Not JSON or not the documented envelope */
  | "bad_response"
  /** Dropped by the per-clinic limiter because the queue overflowed */
  | "queue_overflow";

/** A failed call to MyDoc. Never carries the token or request PII. */
export class MyDocError extends Error {
  readonly kind: MyDocErrorKind;
  readonly httpStatus: number | null;
  /** The `Error` text from the MyDoc envelope, if any. */
  readonly apiMessage: string | null;
  readonly method: string;
  readonly path: string;

  constructor(init: {
    kind: MyDocErrorKind;
    method: string;
    path: string;
    httpStatus?: number | null;
    apiMessage?: string | null;
    cause?: unknown;
  }) {
    super(
      `MyDoc ${init.method} ${init.path} failed: ${init.kind}` +
        (init.httpStatus ? ` HTTP ${init.httpStatus}` : "") +
        (init.apiMessage ? ` — ${init.apiMessage}` : ""),
      { cause: init.cause },
    );
    this.name = "MyDocError";
    this.kind = init.kind;
    this.httpStatus = init.httpStatus ?? null;
    this.apiMessage = init.apiMessage ?? null;
    this.method = init.method;
    this.path = init.path;
  }

  /** Worth retrying for idempotent requests. */
  get transient(): boolean {
    if (this.kind === "network" || this.kind === "timeout") return true;
    return this.kind === "http" && this.httpStatus !== null && this.httpStatus >= 500;
  }
}

export function isMyDocError(value: unknown): value is MyDocError {
  return value instanceof MyDocError;
}

/**
 * MyDoc business errors come as free Russian text. The documentation lists them but not their
 * exact wording, so we match lower-cased substrings. Unknown texts are logged (without PII) by
 * the gateway so this table can be extended. TODO(verify): wording against live responses.
 */
export const MYDOC_ERROR_SUBSTRINGS: ReadonlyArray<readonly [string, ErrorCode]> = [
  ["время занято", "SLOT_TAKEN"],
  ["время уже занято", "SLOT_TAKEN"],
  ["занято", "SLOT_TAKEN"],
  ["нет подходящего окна", "NO_WINDOW"],
  ["нет свободного окна", "NO_WINDOW"],
  ["окна", "NO_WINDOW"],
  ["черном списке", "PATIENT_BLACKLISTED"],
  ["чёрном списке", "PATIENT_BLACKLISTED"],
  ["blacklist", "PATIENT_BLACKLISTED"],
  ["онлайн-запис", "NO_ONLINE_ACCESS"],
  ["онлайн запис", "NO_ONLINE_ACCESS"],
  ["online_access", "NO_ONLINE_ACCESS"],
  ["услуга недоступна", "SERVICE_UNAVAILABLE"],
  ["недоступна", "SERVICE_UNAVAILABLE"],
  ["запись отменена", "APPOINTMENT_CANCELLED"],
  ["уже отменена", "APPOINTMENT_CANCELLED"],
  ["lock", "LOCK_TIMEOUT"],
  ["блокировк", "LOCK_TIMEOUT"],
  ["не найден", "NOT_FOUND"],
  ["not found", "NOT_FOUND"],
];

/** Maps a MyDoc business error text to our code, or null if the text is unknown. */
export function matchMyDocErrorText(text: string): ErrorCode | null {
  const lower = text.toLowerCase();
  for (const [needle, code] of MYDOC_ERROR_SUBSTRINGS) {
    if (lower.includes(needle)) return code;
  }
  return null;
}

/**
 * Converts a MyDoc failure into an AppError for our clients.
 * 401/403 from MyDoc mean OUR clinic token or setup is wrong — the user must not be logged out,
 * so they become MYDOC_UNAVAILABLE rather than UNAUTHORIZED/FORBIDDEN.
 */
export function toAppError(error: MyDocError): AppError {
  switch (error.kind) {
    case "network":
    case "timeout":
    case "bad_response":
      return new AppError("MYDOC_UNAVAILABLE", undefined, { cause: error });
    case "queue_overflow":
      return new AppError("RATE_LIMITED", undefined, { cause: error });
    case "http": {
      const status = error.httpStatus ?? 500;
      if (status === 404) return new AppError("NOT_FOUND", undefined, { cause: error });
      if (status === 429) return new AppError("RATE_LIMITED", undefined, { cause: error });
      const byText = error.apiMessage ? matchMyDocErrorText(error.apiMessage) : null;
      if (byText && status < 500 && status !== 401 && status !== 403) {
        return new AppError(byText, undefined, { cause: error });
      }
      if (status === 405) return new AppError("INTERNAL", undefined, { cause: error });
      return new AppError("MYDOC_UNAVAILABLE", undefined, { cause: error });
    }
    case "api": {
      const byText = error.apiMessage ? matchMyDocErrorText(error.apiMessage) : null;
      if (byText) return new AppError(byText, undefined, { cause: error });
      return new AppError(
        "CONFLICT",
        "МИС MyDoc отклонила операцию. Обновите экран и попробуйте ещё раз.",
        { cause: error },
      );
    }
  }
}
