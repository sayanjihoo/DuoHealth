import { z } from "zod";

const completionSchema = z.object({
  choices: z.tuple([z.object({ message: z.object({ content: z.string().max(4096) }) })]),
});

export type AssistantModelConfig = {
  model: string;
  apiKey?: string;
  transport?: typeof fetch;
  timeoutMs?: number;
  maxTokens?: number;
  previewState?: () => string;
};
export const ASSISTANT_TIMEOUT_MS = 4500;

/** The caller passes only server-owned examples. The model has no tools. */
export async function exampleCompletion<T>(
  config: AssistantModelConfig | undefined,
  schema: z.ZodType<T>,
  instruction: string,
  example: object | string,
  fetchModel: typeof fetch = fetch,
): Promise<T | null> {
  if (!config) return null;
  try {
    const response = await (config.transport ?? fetchModel)(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        },
        signal: AbortSignal.timeout(config.timeoutMs ?? ASSISTANT_TIMEOUT_MS),
        body: JSON.stringify({
          model: config.model,
          response_format: config.transport
            ? {
                type: "json_schema",
                json_schema: { name: "teaching_reply", schema: z.toJSONSchema(schema) },
              }
            : { type: "json_object" },
          ...(config.transport
            ? { max_tokens: config.maxTokens ?? 96, temperature: 0, stream: false }
            : { max_completion_tokens: 400 }),
          messages: [
            { role: "system", content: instruction },
            {
              role: "user",
              content: typeof example === "string" ? example : JSON.stringify(example),
            },
          ],
        }),
      },
    );
    if (!response.ok) return null;
    const parsed = completionSchema.safeParse(await response.json());
    if (!parsed.success) return null;
    const result = schema.safeParse(JSON.parse(parsed.data.choices[0].message.content));
    return result.success ? result.data : null;
  } catch {
    // Timeouts, bad output and provider errors all leave the local example usable.
    return null;
  }
}
