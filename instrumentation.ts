import type { Instrumentation } from "next";

// Structured log line for every unhandled server error (routes, pages, server actions).
// Path only (no query string or headers), so no user secrets reach the logs.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const e = err as Error & { digest?: string };
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      event: "server.error",
      method: request.method,
      path: request.path.split("?")[0],
      routePath: context.routePath,
      routeType: context.routeType,
      digest: e.digest,
      error: e.message,
    }),
  );
};
