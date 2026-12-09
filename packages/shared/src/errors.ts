import { z } from "zod";

/** Error codes of our gateway API. MyDoc error texts are mapped onto these by substring tables. */
export const ERROR_CODES = [
  "UNAUTHORIZED",
  "FORBIDDEN",
  "VALIDATION",
  "NOT_FOUND",
  "SLOT_TAKEN",
  "NO_WINDOW",
  "SERVICE_UNAVAILABLE",
  "PATIENT_BLACKLISTED",
  "NO_ONLINE_ACCESS",
  "APPOINTMENT_CANCELLED",
  "LOCK_TIMEOUT",
  "MYDOC_UNAVAILABLE",
  "RATE_LIMITED",
  "CAPABILITY_UNAVAILABLE",
  "CONFLICT",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
export const ErrorCodeSchema = z.enum(ERROR_CODES);

export interface ErrorDefaults {
  status: number;
  message: string;
  retryable: boolean;
}

/** HTTP status, user-facing Russian text and retry hint for every code. */
export const ERROR_DEFAULTS: Record<ErrorCode, ErrorDefaults> = {
  UNAUTHORIZED: { status: 401, message: "Сессия истекла. Войдите заново.", retryable: false },
  FORBIDDEN: { status: 403, message: "Нет доступа к этим данным.", retryable: false },
  VALIDATION: { status: 400, message: "Проверьте введённые данные.", retryable: false },
  NOT_FOUND: { status: 404, message: "Не найдено.", retryable: false },
  SLOT_TAKEN: {
    status: 409,
    message: "Это время только что заняли. Выберите другое.",
    retryable: false,
  },
  NO_WINDOW: {
    status: 409,
    message: "У врача нет свободного окна на это время. Выберите другое.",
    retryable: false,
  },
  SERVICE_UNAVAILABLE: {
    status: 409,
    message: "Услуга недоступна у этого врача или в этом филиале.",
    retryable: false,
  },
  PATIENT_BLACKLISTED: {
    status: 403,
    message: "Онлайн-запись недоступна. Пожалуйста, позвоните в клинику.",
    retryable: false,
  },
  NO_ONLINE_ACCESS: {
    status: 403,
    message: "Для вашей карточки не включена онлайн-запись. Обратитесь в регистратуру клиники.",
    retryable: false,
  },
  APPOINTMENT_CANCELLED: { status: 409, message: "Эта запись уже отменена.", retryable: false },
  LOCK_TIMEOUT: {
    status: 503,
    message: "Запись сейчас редактируется в клинике. Повторите через несколько секунд.",
    retryable: true,
  },
  MYDOC_UNAVAILABLE: {
    status: 502,
    message: "МИС MyDoc временно недоступна. Повторите чуть позже.",
    retryable: true,
  },
  RATE_LIMITED: {
    status: 429,
    message: "Слишком много запросов. Подождите немного и повторите.",
    retryable: true,
  },
  CAPABILITY_UNAVAILABLE: {
    status: 501,
    message: "Функция требует метода API MyDoc, которого пока нет.",
    retryable: false,
  },
  CONFLICT: { status: 409, message: "Данные изменились. Обновите экран.", retryable: false },
  INTERNAL: { status: 500, message: "Что-то пошло не так. Повторите позже.", retryable: true },
};

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    retryable: z.boolean(),
    /** Field-level validation issues; never contains PII. */
    fields: z.record(z.string(), z.string()).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Error thrown inside the gateway and serialised by its error handler. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly fields: Record<string, string> | undefined;

  constructor(
    code: ErrorCode,
    message?: string,
    options: { fields?: Record<string, string>; cause?: unknown } = {},
  ) {
    const defaults = ERROR_DEFAULTS[code];
    super(message ?? defaults.message, { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.status = defaults.status;
    this.retryable = defaults.retryable;
    this.fields = options.fields;
  }

  toBody(): ApiError {
    return {
      error: {
        code: this.code,
        message: this.message,
        retryable: this.retryable,
        ...(this.fields ? { fields: this.fields } : {}),
      },
    };
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
