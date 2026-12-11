import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { availableMemory } from "node:process";
import { setTimeout as pause } from "node:timers/promises";
import type { AssistantModelConfig } from "./model";

const origin = "http://127.0.0.1:44971";
const fallback = () => new Response(null, { status: 503 });
const idleMs = 2 * 60_000;

export function createPreviewRuntime(
  binary: string | undefined,
  weights: string | undefined,
  compact: boolean,
) {
  if (!binary || !weights || !existsSync(binary) || !existsSync(weights)) return undefined;
  const executable = binary;
  const modelPath = weights;
  // In Alpine/x64 the compact worker peaks at 361 MiB RSS, most of it file-backed.
  const requiredFreeBytes = (compact ? 375 : 665) * 1024 ** 2;

  let child: ChildProcess | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let state = "idle";

  function stop() {
    if (idle) clearTimeout(idle);
    child?.kill();
  }

  async function prepare(signal: AbortSignal) {
    if (!child) {
      // Jury traffic wins if the instance has insufficient headroom to load the model.
      if (availableMemory() < requiredFreeBytes) {
        state = "memory-limited";
        return false;
      }
      state = "starting";
      const worker = spawn(
        executable,
        [
          "--model",
          modelPath,
          "--alias",
          "duohealth-preview",
          "--host",
          "127.0.0.1",
          "--port",
          "44971",
          "--parallel",
          "1",
          "--threads",
          "2",
          "--threads-batch",
          "2",
          "--ctx-size",
          compact ? "512" : "768",
          "--batch-size",
          "128",
          "--ubatch-size",
          "64",
          "--n-gpu-layers",
          "0",
          ...(compact ? ["--no-warmup", "--no-repack"] : []),
        ],
        // Inference runs with fixed educational facts. Avoid dumping prompts in server logs.
        { stdio: "ignore", env: { LANG: "C.UTF-8" } },
      );
      child = worker;
      const clearWorker = () => {
        if (child === worker) {
          child = undefined;
          state = busy ? "worker-exited" : "idle";
        }
      };
      worker.once("error", clearWorker);
      worker.once("exit", clearWorker);
    }
    while (child && !signal.aborted) {
      const attempt = AbortSignal.any([signal, AbortSignal.timeout(700)]);
      const health = await fetch(`${origin}/health`, { signal: attempt }).catch(() => null);
      if (health?.ok) return true;
      await pause(200, undefined, { signal });
    }
    return false;
  }

  const transport: typeof fetch = async (_url, init) => {
    if (busy || !init?.signal || !init.body || typeof init.body !== "string") return fallback();
    if (idle) clearTimeout(idle);
    busy = true;
    try {
      if (!(await prepare(init.signal))) return fallback();
      const response = await fetch(`${origin}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: init.signal,
        body: init.body,
      });
      state = response.ok ? "ready" : "worker-rejected";
      return response.ok ? new Response(await response.text()) : fallback();
    } catch {
      state = init.signal.aborted ? "timed-out" : "worker-unavailable";
      return fallback();
    } finally {
      busy = false;
      idle = setTimeout(stop, idleMs);
      idle.unref();
    }
  };

  const model: AssistantModelConfig = {
    model: "duohealth-preview",
    transport,
    timeoutMs: 16_000,
    previewState: () => state,
  };
  return { model, stop };
}
