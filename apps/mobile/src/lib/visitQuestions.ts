import { LabExampleIdSchema, type LabExampleId } from "@mydoc/shared";
import { secureStorage } from "./secureStorage";

export const VISIT_QUESTION_LIMIT = 3;
export const VISIT_QUESTION_LENGTH = 150;

const scopedKeys = "mydoc.visitQuestions.visitKeys";
const key = (example: LabExampleId, visit?: string) =>
  `mydoc.visitQuestions.${example}${visit ? `.visit.${visit}` : ""}`;
let pending: Promise<unknown> = Promise.resolve();

// Clear is ordered after any writes already started when the patient signs out.
function inOrder<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation);
  pending = result.catch(() => undefined);
  return result;
}

async function readScopedKeys(): Promise<string[]> {
  const stored = await secureStorage.get(scopedKeys);
  const keys: unknown = stored ? JSON.parse(stored) : [];
  return Array.isArray(keys)
    ? keys.filter(
        (item): item is string =>
          typeof item === "string" &&
          item.startsWith("mydoc.visitQuestions.") &&
          item !== scopedKeys,
      )
    : [];
}

export function readVisitQuestions(
  example: LabExampleId,
  owner: string,
  visit?: string,
): Promise<string[]> {
  return inOrder(async () => {
    const stored = await secureStorage.get(key(example, visit));
    if (!stored) return [];
    const data = JSON.parse(stored) as { owner?: unknown; questions?: unknown } | null;
    if (data?.owner !== owner || !Array.isArray(data.questions)) return [];
    return data.questions
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim().slice(0, VISIT_QUESTION_LENGTH))
      .filter(Boolean)
      .slice(0, VISIT_QUESTION_LIMIT);
  });
}

export function writeVisitQuestions(
  example: LabExampleId,
  owner: string,
  questions: string[],
  visit?: string,
) {
  return inOrder(async () => {
    const target = key(example, visit);
    if (!questions.length) return secureStorage.remove(target);
    if (visit) {
      const existing = await readScopedKeys();
      if (!existing.includes(target)) {
        await secureStorage.set(scopedKeys, JSON.stringify([...existing, target]));
      }
    }
    return secureStorage.set(target, JSON.stringify({ owner, questions }));
  });
}

export async function clearVisitQuestions() {
  await inOrder(async () => {
    const targets = await readScopedKeys().catch(() => []);
    const results = await Promise.allSettled(targets.map((target) => secureStorage.remove(target)));
    await Promise.allSettled([
      ...LabExampleIdSchema.options.map((example) => secureStorage.remove(key(example))),
      ...(results.every((result) => result.status === "fulfilled")
        ? [secureStorage.remove(scopedKeys)]
        : []),
    ]);
  });
}
