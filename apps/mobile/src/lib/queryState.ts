import type { FetchStatus } from "@tanstack/react-query";

/**
 * No data yet and a request is running OR waiting for the network. TanStack's `isLoading` is
 * false while a query waits offline (fetchStatus "paused"), which left screens blank; a disabled
 * query (fetchStatus "idle") is not waiting for anything.
 */
export function awaitingData(query: { isPending: boolean; fetchStatus: FetchStatus }): boolean {
  return query.isPending && query.fetchStatus !== "idle";
}
