import type { CursorPagination, MyDocEnvelope, OffsetPagination } from "@mydoc/mydoc-client";

export type RawQuery = Record<string, string | undefined>;

export function ok<T>(
  Data: T,
  Pagination: OffsetPagination | CursorPagination | null = null,
): MyDocEnvelope<T> {
  return { IsSuccess: true, Error: null, Data, Pagination };
}

export function fail(error: string): MyDocEnvelope<never> {
  return { IsSuccess: false, Error: error, Data: null, Pagination: null };
}

export function num(value: string | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export class BadQueryError extends Error {}

export function paginateOffset<T>(
  items: T[],
  query: RawQuery,
  {
    maxLimit = 1000,
    maxPage = Number.POSITIVE_INFINITY,
  }: { maxLimit?: number; maxPage?: number } = {},
): MyDocEnvelope<T[]> {
  const page = num(query.page) ?? 1;
  const limit = num(query.limit) ?? 50;
  if (page < 1 || page > maxPage || limit < 1 || limit > maxLimit) {
    throw new BadQueryError(
      `Некорректные параметры пагинации: page 1–${maxPage}, limit 1–${maxLimit}`,
    );
  }
  const start = (page - 1) * limit;
  return ok(items.slice(start, start + limit), {
    TotalCount: items.length,
    Page: page,
    Limit: limit,
    TotalPages: Math.max(1, Math.ceil(items.length / limit)),
  });
}

export function paginateCursor<T extends { id: number }>(
  items: T[],
  query: RawQuery,
): MyDocEnvelope<T[]> {
  const limit = Math.min(num(query.limit) ?? 50, 1000);
  const cursor = num(query.cursor) ?? 0;
  const sorted = [...items].sort((a, b) => a.id - b.id);
  const rest = sorted.filter((item) => item.id > cursor);
  const page = rest.slice(0, limit);
  const hasMore = rest.length > page.length;
  return ok(page, {
    Limit: limit,
    TotalCount: items.length,
    NextCursor: hasMore ? String(page[page.length - 1]!.id) : null,
    HasMore: hasMore,
  });
}

/** Exact-match filters on numeric/string fields, as the documentation lists them. */
export function byFields<T extends object>(
  items: T[],
  query: RawQuery,
  fields: (keyof T & string)[],
): T[] {
  return items.filter((item) =>
    fields.every((field) => {
      const expected = query[field];
      if (expected === undefined || expected === "") return true;
      return String((item as Record<string, unknown>)[field]) === expected;
    }),
  );
}

export function bySubstring<T extends object>(
  items: T[],
  query: RawQuery,
  fields: (keyof T & string)[],
): T[] {
  return items.filter((item) =>
    fields.every((field) => {
      const expected = query[field];
      if (!expected) return true;
      return String((item as Record<string, unknown>)[field] ?? "")
        .toLowerCase()
        .includes(expected.toLowerCase());
    }),
  );
}
