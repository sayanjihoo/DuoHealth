import { LabExampleIdSchema, type LabExampleId } from "@mydoc/shared";
import { secureStorage } from "./secureStorage";

export const VISIT_QUESTION_LIMIT = 3;
export const VISIT_QUESTION_LENGTH = 150;

const key = (example: LabExampleId) => `mydoc.visitQuestions.${example}`;
let pending: Promise<unknown> = Promise.resolve();

// Clear is ordered after any writes already started when the patient signs out.
function inOrder<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation);
  pending = result.catch(() => undefined);
  return result;
}

export function readVisitQuestions(example: LabExampleId, owner: string): Promise<string[]> {
  return inOrder(async () => {
    const stored = await secureStorage.get(key(example));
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

export function writeVisitQuestions(example: LabExampleId, owner: string, questions: string[]) {
  return inOrder(() =>
    questions.length
      ? secureStorage.set(key(example), JSON.stringify({ owner, questions }))
      : secureStorage.remove(key(example)),
  );
}

export async function clearVisitQuestions() {
  await inOrder(async () => {
    await Promise.allSettled(
      LabExampleIdSchema.options.map((example) => secureStorage.remove(key(example))),
    );
  });
}
