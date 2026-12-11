import { PRIORITY, type MyDocClient } from "@mydoc/mydoc-client";

export async function loadPatientSources(client: MyDocClient) {
  const { items, truncated } = await client.patientSources({ limit: 50 }, PRIORITY.interactive);
  const ids = new Set(
    items
      .map(({ id }) => (typeof id === "number" || typeof id === "string" ? Number(id) : Number.NaN))
      .filter((id) => Number.isSafeInteger(id) && id > 0),
  );
  return { ids, truncated };
}

/** An incomplete catalog cannot establish that its first item is the only source. */
export function selectPatientSource(
  { ids, truncated }: Awaited<ReturnType<typeof loadPatientSources>>,
  configuredId: number | null,
): number | undefined {
  if (configuredId !== null) return ids.has(configuredId) ? configuredId : undefined;
  return !truncated && ids.size === 1 ? ids.values().next().value : undefined;
}
