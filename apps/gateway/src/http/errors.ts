import type { FastifyError, FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { isMyDocError, toAppError } from "@mydoc/mydoc-client";
import { AppError, isAppError } from "@mydoc/shared";

/** Every error leaves the gateway as { error: { code, message (Russian), retryable } }. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error, req, reply) => {
    if (isAppError(error)) {
      if (error.status >= 500)
        req.log.warn({ code: error.code, cause: describeCause(error.cause) }, "app error");
      return reply.code(error.status).send(error.toBody());
    }

    if (isMyDocError(error)) {
      const mapped = toAppError(error);
      req.log.warn(
        {
          mydoc: {
            kind: error.kind,
            status: error.httpStatus,
            method: error.method,
            path: error.path,
          },
          code: mapped.code,
        },
        "mydoc error",
      );
      return reply.code(mapped.status).send(mapped.toBody());
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields: Record<string, string> = {};
      for (const issue of error.validation) {
        const path = issue.instancePath.replace(/^\//, "").replace(/\//g, ".") || "body";
        fields[path] = issue.message ?? "Некорректное значение";
      }
      const appError = new AppError("VALIDATION", undefined, { fields });
      return reply.code(appError.status).send(appError.toBody());
    }

    const status = (error as FastifyError).statusCode ?? 500;
    if (status === 429) return reply.code(429).send(new AppError("RATE_LIMITED").toBody());
    if (status === 404) return reply.code(404).send(new AppError("NOT_FOUND").toBody());
    if (status >= 400 && status < 500) {
      return reply.code(400).send(new AppError("VALIDATION").toBody());
    }
    req.log.error(
      { errorType: error instanceof Error ? error.name : undefined },
      "unhandled error",
    );
    return reply.code(500).send(new AppError("INTERNAL").toBody());
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send(new AppError("NOT_FOUND").toBody()));
}

function describeCause(cause: unknown): string | undefined {
  return isMyDocError(cause) ? cause.kind : cause instanceof Error ? cause.name : undefined;
}
