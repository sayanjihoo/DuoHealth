import type Bottleneck from "bottleneck";
import { isMyDocError, MyDocError } from "./errors";
import { isDroppedByLimiter, PRIORITY, waitForDispatch, type Priority } from "./limiter";
import type * as T from "./types";

type QueryValue = string | number | boolean | null | undefined | ReadonlyArray<string | number>;
export type Query = object;

export interface MyDocLogger {
  debug(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
}

export interface MyDocClientOptions {
  /** e.g. "https://api.my-doc.kz/api" (no trailing slash needed) */
  baseUrl: string;
  /** Subscriber token. Sent as `Authorization: <token>` WITHOUT the Bearer prefix. */
  token: string;
  /** The clinic's own limiter — one per token. */
  limiter: Bottleneck;
  /** Used only in logs. */
  clinicId: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  logger?: MyDocLogger;
  onFailure?: (kind: MyDocError["kind"], httpStatus: number | null) => void;
  onTiming?: (queueMs: number, upstreamMs: number) => void;
  /** Backoff before retry n (1-based), ms. */
  retryDelayMs?: (attempt: number) => number;
}

export interface RequestOptions {
  query?: Query;
  body?: object;
  priority?: Priority;
  /**
   * Max automatic retries on network errors and 5xx. Only for idempotent calls (GET, DELETE).
   * POST /appointments is never retried blindly: the gateway reconciles via /journal instead.
   */
  retries?: number;
}

export interface MyDocResponse<D> {
  data: D;
  pagination: T.Pagination | null;
}

export interface PageResult<I> {
  items: I[];
  totalCount: number;
  truncated: boolean;
}

/** Query keys whose values are personal data and must never reach logs. */
const SENSITIVE_QUERY_KEYS = new Set(["fio", "phone", "iin", "client_name", "review", "comment"]);

function toSearchParams(query: Query | undefined): URLSearchParams {
  const params = new URLSearchParams();
  if (!query) return params;
  for (const [key, raw] of Object.entries(query) as [string, QueryValue][]) {
    if (raw === undefined || raw === null || raw === "") continue;
    params.set(key, Array.isArray(raw) ? raw.join(",") : String(raw));
  }
  return params;
}

function redactedQueryKeys(params: URLSearchParams): string {
  return [...params.keys()].map((k) => (SENSITIVE_QUERY_KEYS.has(k) ? `${k}=***` : k)).join(",");
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isEnvelope(value: unknown): value is T.MyDocEnvelope<unknown> {
  return typeof value === "object" && value !== null && "IsSuccess" in value;
}

/**
 * Client for one clinic (= one subscriber token). Every call goes through the clinic limiter.
 * Covers all 30 documented methods; methods marked "cash desk" are never used by patient flows.
 */
export class MyDocClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: (attempt: number) => number;

  constructor(private readonly options: MyDocClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.retryDelayMs = options.retryDelayMs ?? ((attempt) => 400 * 2 ** (attempt - 1));
  }

  get clinicId(): string {
    return this.options.clinicId;
  }

  async request<D>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    { query, body, priority = PRIORITY.normal, retries }: RequestOptions = {},
  ): Promise<MyDocResponse<D>> {
    const maxRetries = retries ?? (method === "GET" || method === "DELETE" ? 2 : 0);
    let attempt = 0;
    for (;;) {
      try {
        return await this.scheduleOnce<D>(method, path, query, body, priority);
      } catch (error) {
        if (!(error instanceof MyDocError)) throw error;
        this.options.onFailure?.(error.kind, error.httpStatus);
        if (!error.transient || attempt >= maxRetries) throw error;
        attempt += 1;
        this.options.logger?.warn(
          {
            clinicId: this.clinicId,
            method,
            path,
            attempt,
            kind: error.kind,
            status: error.httpStatus,
          },
          "mydoc retry",
        );
        await sleep(this.retryDelayMs(attempt));
      }
    }
  }

  private async scheduleOnce<D>(
    method: string,
    path: string,
    query: Query | undefined,
    body: object | undefined,
    priority: Priority,
  ): Promise<MyDocResponse<D>> {
    try {
      const queuedAt = performance.now();
      return await this.options.limiter.schedule({ priority }, async () => {
        await waitForDispatch(this.options.limiter);
        const started = performance.now();
        try {
          return await this.send<D>(method, path, query, body);
        } finally {
          this.options.onTiming?.(started - queuedAt, performance.now() - started);
        }
      });
    } catch (error) {
      if (isDroppedByLimiter(error)) {
        throw new MyDocError({ kind: "queue_overflow", method, path, cause: error });
      }
      throw error;
    }
  }

  private async send<D>(
    method: string,
    path: string,
    query: Query | undefined,
    body: object | undefined,
  ): Promise<MyDocResponse<D>> {
    const params = toSearchParams(query);
    const qs = params.toString();
    const url = `${this.baseUrl}${path}${qs ? `?${qs}` : ""}`;
    const started = Date.now();
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        redirect: "error",
        headers: {
          Authorization: this.options.token,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const timeout = error instanceof Error && error.name === "TimeoutError";
      throw new MyDocError({ kind: timeout ? "timeout" : "network", method, path, cause: error });
    }

    let payload: unknown = null;
    const text = await response.text().catch(() => "");
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }

    this.options.logger?.debug(
      {
        clinicId: this.clinicId,
        method,
        path,
        query: redactedQueryKeys(params),
        status: response.status,
        ms: Date.now() - started,
      },
      "mydoc call",
    );

    const apiMessage = isEnvelope(payload) ? payload.Error : null;
    if (response.status !== 200) {
      throw new MyDocError({ kind: "http", method, path, httpStatus: response.status, apiMessage });
    }
    if (!isEnvelope(payload)) {
      throw new MyDocError({ kind: "bad_response", method, path, httpStatus: response.status });
    }
    if (!payload.IsSuccess) {
      throw new MyDocError({ kind: "api", method, path, httpStatus: 200, apiMessage });
    }
    return { data: payload.Data as D, pagination: payload.Pagination };
  }

  // ---------- pagination helpers ----------

  /** Walks offset pages until all items are read or maxPages is hit. */
  async listOffset<I>(
    path: string,
    query: T.OffsetQuery & Query = {},
    { maxPages = 20, priority }: { maxPages?: number; priority?: Priority } = {},
  ): Promise<PageResult<I>> {
    const items: I[] = [];
    let page = query.page ?? 1;
    let totalCount = 0;
    for (let i = 0; i < maxPages; i += 1) {
      const res = await this.request<I[]>("GET", path, {
        query: { ...query, page, limit: query.limit ?? 100 },
        ...(priority ? { priority } : {}),
      });
      const pg = res.pagination as T.OffsetPagination | null;
      items.push(...(res.data ?? []));
      totalCount = pg?.TotalCount ?? items.length;
      if (!pg || page >= pg.TotalPages) return { items, totalCount, truncated: false };
      page += 1;
    }
    return { items, totalCount, truncated: true };
  }

  /** Follows NextCursor until HasMore is false or maxPages is hit. */
  async listCursor<I>(
    path: string,
    query: T.CursorQuery & Query = {},
    { maxPages = 20, priority }: { maxPages?: number; priority?: Priority } = {},
  ): Promise<PageResult<I> & { nextCursor: string | number | null }> {
    const items: I[] = [];
    let cursor = query.cursor;
    let totalCount = 0;
    for (let i = 0; i < maxPages; i += 1) {
      const res = await this.request<I[]>("GET", path, {
        query: { ...query, cursor, limit: query.limit ?? 100 },
        ...(priority ? { priority } : {}),
      });
      const pg = res.pagination as T.CursorPagination | null;
      items.push(...(res.data ?? []));
      totalCount = pg?.TotalCount ?? items.length;
      if (!pg || !pg.HasMore || pg.NextCursor === null) {
        return { items, totalCount, truncated: false, nextCursor: pg?.NextCursor ?? null };
      }
      cursor = pg.NextCursor;
    }
    return { items, totalCount, truncated: true, nextCursor: cursor ?? null };
  }

  // ---------- 30 documented methods ----------

  /** 1. GET /branches */
  branches(q: T.BranchesQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocBranch>("/branches", q, { priority: p });
  }
  /** 2. GET /branches/{id} */
  branch(id: number, p?: Priority) {
    return this.data<T.MyDocBranch>("GET", `/branches/${id}`, { priority: p });
  }
  /** 3. GET /patients (cursor) */
  patients(q: T.PatientsQuery, opts?: { maxPages?: number; priority?: Priority }) {
    return this.listCursor<T.MyDocPatient>("/patients", q, opts);
  }
  /** 4. POST /patients — returns the existing id when the IIN already exists (no duplicate). */
  createPatient(body: T.CreatePatientBody) {
    return this.data<T.CreatePatientResult>("POST", "/patients", {
      body,
      priority: PRIORITY.interactive,
    });
  }
  /** 5. GET /patientsources */
  patientSources(q: T.PatientSourcesQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocPatientSource>("/patientsources", q, { priority: p });
  }
  /** 6. GET /services */
  services(q: T.ServicesQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocService>("/services", q, { priority: p });
  }
  /** 7. GET /servicecategories */
  serviceCategories(q: T.ServiceCategoriesQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocServiceCategory>("/servicecategories", q, { priority: p });
  }
  /**
   * 8. Visits with protocol groups, read only (cursor). The docs say /patient-seeing, but the live
   * API answers that path with «Ресурс не найден» — it serves /patientseeing (checked 10 Dec 2026).
   */
  async patientSeeing(q: T.PatientSeeingQuery, opts?: { maxPages?: number; priority?: Priority }) {
    try {
      return await this.listCursor<T.MyDocPatientSeeing>(this.seeingPath, q, opts);
    } catch (error) {
      // If MyDoc aligns the route with its documentation, switch once to the other spelling.
      if (!isRouteMissing(error)) throw error;
      this.seeingPath = this.seeingPath === "/patientseeing" ? "/patient-seeing" : "/patientseeing";
      return this.listCursor<T.MyDocPatientSeeing>(this.seeingPath, q, opts);
    }
  }
  private seeingPath: "/patientseeing" | "/patient-seeing" = "/patientseeing";
  /** 9. GET /journal (cursor) — appointments. */
  journal(q: T.JournalQuery, opts?: { maxPages?: number; priority?: Priority }) {
    return this.listCursor<T.MyDocJournalRecord>("/journal", q, opts);
  }
  /** 10. GET /journaldatalog (cursor by id) — one page of the change feed. */
  journalDataLog(q: T.JournalDataLogQuery, p: Priority = PRIORITY.background) {
    return this.request<T.MyDocJournalLogEntry[]>("GET", "/journaldatalog", {
      query: q,
      priority: p,
    });
  }
  /** 11. GET /journalpayments (cursor) */
  journalPayments(q: T.JournalPaymentsQuery, opts?: { maxPages?: number; priority?: Priority }) {
    return this.listCursor<T.MyDocJournalPayment>("/journalpayments", q, opts);
  }
  /** 12. POST /payments — CASH DESK operation. Never call from patient flows. */
  createCashDeskPayment(body: T.CreatePaymentBody) {
    return this.data<T.CreatePaymentResult>("POST", "/payments", { body });
  }
  /** 13. POST /payments/cancel — CASH DESK operation. Never call from patient flows. */
  cancelCashDeskPayment(body: T.CancelPaymentBody) {
    return this.data<unknown>("POST", "/payments/cancel", { body });
  }
  /** 14. GET /cashboxes */
  cashboxes(q: T.CashboxesQuery = {}) {
    return this.listOffset<T.MyDocCashbox>("/cashboxes", q);
  }
  /** 15. GET /cashboxitems (also documented as /cashbox-items) */
  cashboxItems(q: T.CashboxItemsQuery = {}) {
    return this.listOffset<T.MyDocCashboxItem>("/cashboxitems", q);
  }
  /** 16. GET /cashshifts */
  cashShifts(q: T.CashShiftsQuery = {}) {
    return this.listOffset<T.MyDocCashShift>("/cashshifts", q);
  }
  /** 17. GET /worktime */
  worktime(q: T.WorktimeQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocWorktime>("/worktime", q, { priority: p });
  }
  /** 18. GET /users — no phone field. */
  users(q: T.UsersQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocUser>("/users", q, { priority: p });
  }
  /** 19. GET /positions */
  positions(q: T.PositionsQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocPosition>("/positions", q, { priority: p });
  }
  /** 20. GET /userpositions */
  userPositions(q: T.UserPositionsQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocUserPosition>("/userpositions", q, { priority: p });
  }
  /** 21. GET /paymentchecks (limit ≤ 100) */
  paymentChecks(q: T.PaymentChecksQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocPaymentCheck>(
      "/paymentchecks",
      { ...q, limit: Math.min(q.limit ?? 100, 100) },
      { priority: p },
    );
  }
  /** 22. GET /countries (limit ≤ 100) */
  countries(q: T.CountriesQuery = {}) {
    return this.listOffset<T.MyDocCountry>("/countries", {
      ...q,
      limit: Math.min(q.limit ?? 100, 100),
    });
  }
  /** 23. GET /bookingservices — online services with free slots. */
  bookingServices(q: T.BookingServicesQuery, p: Priority = PRIORITY.interactive) {
    return this.data<T.BookingServicesResult>("GET", "/bookingservices", { query: q, priority: p });
  }
  /** 24. GET /bookingstaff */
  bookingStaff(q: T.BookingStaffQuery, p: Priority = PRIORITY.interactive) {
    return this.data<T.MyDocBookingStaff[]>("GET", "/bookingstaff", { query: q, priority: p });
  }
  /** 25. GET /bookingavailability — free WINDOWS, not start times. */
  bookingAvailability(q: T.BookingAvailabilityQuery, p: Priority = PRIORITY.interactive) {
    return this.data<T.BookingAvailabilityResult>("GET", "/bookingavailability", {
      query: q,
      priority: p,
    });
  }
  /** 26. POST /appointments — never retried automatically. */
  createAppointment(body: T.CreateAppointmentBody) {
    return this.data<T.CreateAppointmentResult>("POST", "/appointments", {
      body,
      priority: PRIORITY.interactive,
      retries: 0,
    });
  }
  /** 27. DELETE /appointments/{id} — soft cancel, idempotent. */
  cancelAppointment(id: number, q: T.CancelAppointmentQuery) {
    return this.data<T.CancelAppointmentResult>("DELETE", `/appointments/${id}`, {
      query: q,
      priority: PRIORITY.interactive,
    });
  }
  /** 28. PATCH /appointments/{id} — reschedule; patient and branch stay the same. */
  rescheduleAppointment(id: number, body: T.RescheduleAppointmentBody) {
    return this.data<T.RescheduleAppointmentResult>("PATCH", `/appointments/${id}`, {
      body,
      priority: PRIORITY.interactive,
      retries: 0,
    });
  }
  /** 29. GET /reviews (read only) */
  reviews(q: T.ReviewsQuery = {}, p?: Priority) {
    return this.listOffset<T.MyDocReview>(
      "/reviews",
      { ...q, limit: Math.min(q.limit ?? 100, 100) },
      {
        priority: p,
      },
    );
  }
  /** 30. GET /reviews/{id} */
  review(id: number) {
    return this.data<T.MyDocReview>("GET", `/reviews/${id}`);
  }

  private async data<D>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    options?: RequestOptions,
  ): Promise<D> {
    return (await this.request<D>(method, path, options)).data;
  }
}

/** «Ресурс не найден» / HTTP 404 for the route itself, not an empty result. */
function isRouteMissing(error: unknown): boolean {
  if (!isMyDocError(error)) return false;
  if (error.httpStatus === 404) return true;
  return /ресурс не найден/i.test(error.apiMessage ?? "");
}
