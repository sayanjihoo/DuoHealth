import type { z } from "zod";
import { ApiErrorSchema, AuthTokensSchema, type ErrorCode } from "@mydoc/shared";
import { useSession } from "@/state/session";
import { API_URL, REQUEST_TIMEOUT_MS } from "./config";
import { REFRESH_TOKEN_KEY, secureStorage } from "./secureStorage";
import { tr } from "@/i18n/tr";

export type ClientErrorCode = ErrorCode | "NETWORK" | "TIMEOUT";

/** Every failure the UI sees: a code, a message to show as is, and whether to offer retry. */
export class ApiError extends Error {
  constructor(
    readonly code: ClientErrorCode,
    message: string,
    readonly retryable: boolean,
    readonly status: number | null = null,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

interface RequestOptions<S extends z.ZodType> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Response contract from @mydoc/shared; the response is validated against it. */
  schema?: S;
  /** false for login endpoints */
  auth?: boolean;
  headers?: Record<string, string>;
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${API_URL}${path}`, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new ApiError("TIMEOUT", tr("Сервер долго не отвечает. Повторите попытку."), true);
    }
    // `fields` is for field-level validation only; the technical cause goes to Error.cause.
    const networkError = new ApiError(
      "NETWORK",
      tr("Нет связи с сервером. Проверьте интернет и повторите."),
      true,
    );
    (networkError as Error).cause = error;
    throw networkError;
  } finally {
    clearTimeout(timer);
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null);
  const parsed = ApiErrorSchema.safeParse(body);
  if (parsed.success) {
    const e = parsed.data.error;
    // Server texts are Russian; known ones are shown in Kazakh too (i18n/kkDict.ts).
    const fields = Object.fromEntries(Object.entries(e.fields ?? {}).map(([k, v]) => [k, tr(v)]));
    return new ApiError(e.code, tr(e.message), e.retryable, res.status, fields);
  }
  return new ApiError(
    "INTERNAL",
    tr("Сервер ответил ошибкой. Повторите позже."),
    res.status >= 500,
    res.status,
  );
}

let refreshing: Promise<boolean> | null = null;

/** One refresh at a time, however many requests got 401 together. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = await secureStorage.get(REFRESH_TOKEN_KEY);
    if (!refreshToken) return false;
    try {
      const res = await send("/v1/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        if (res.status === 401) await secureStorage.remove(REFRESH_TOKEN_KEY);
        return false;
      }
      const json = (await res.json()) as { tokens: unknown };
      await useSession.getState().setTokens(AuthTokensSchema.parse(json.tokens));
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function api<S extends z.ZodType>(
  path: string,
  { method = "GET", body, schema, auth = true, headers = {} }: RequestOptions<S> = {},
): Promise<z.infer<S>> {
  const run = async () => {
    const token = useSession.getState().accessToken;
    return send(path, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  };

  let res = await run();
  if (res.status === 401 && auth) {
    if (await refreshSession()) {
      res = await run();
    } else {
      useSession.getState().expire();
      throw await toApiError(res);
    }
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as z.infer<S>;

  const json: unknown = await res.json();
  if (!schema) return json as z.infer<S>;
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ApiError(
      "INTERNAL",
      tr("Сервер прислал неожиданный ответ. Обновите приложение."),
      false,
      res.status,
    );
  }
  return parsed.data;
}
