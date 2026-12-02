import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { DomainError } from "@creditpay/shared";

/**
 * One error shape for the whole API. Internal errors never leak provider messages,
 * SQL text or stack traces to the client.
 */
export function errorHandler(error: Error, c: Context): Response {
  if (error instanceof DomainError) {
    return c.json(error.toJSON(), error.status as 400);
  }

  if (error instanceof ZodError) {
    return c.json(
      {
        error: {
          code: "VALIDATION_FAILED",
          message: "Request validation failed",
          details: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
      },
      400,
    );
  }

  if (error instanceof HTTPException) {
    return c.json(
      { error: { code: error.status === 404 ? "NOT_FOUND" : "FORBIDDEN", message: error.message } },
      error.status,
    );
  }

  const requestId = c.get("requestId") as string | undefined;
  console.error(
    JSON.stringify({
      level: "error",
      requestId,
      message: error.message,
      stack: error.stack,
    }),
  );

  return c.json(
    {
      error: {
        code: "INTERNAL",
        message: "An unexpected error occurred",
        ...(requestId ? { requestId } : {}),
      },
    },
    500,
  );
}

export async function requestIdMiddleware(
  c: Context,
  next: () => Promise<void>,
): Promise<void> {
  const incoming = c.req.header("x-request-id");
  const requestId = incoming && incoming.length <= 100 ? incoming : crypto.randomUUID();
  c.set("requestId", requestId);
  c.header("x-request-id", requestId);
  await next();
}
