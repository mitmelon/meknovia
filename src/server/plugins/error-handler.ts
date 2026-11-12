import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { HttpError } from "../utils/index.js";

/**
 * Consistent error responses across the API.
 * Always returns `{ error: { code, message, details? } }`.
 *
 * When `spaIndex` is provided (production), unknown non-API GET routes fall
 * back to the SPA's index.html so client-side routes survive a refresh.
 * Unknown /api/* routes always get a JSON 404, never the SPA HTML.
 */
export async function errorHandlerPlugin(
  app: FastifyInstance,
  opts: { spaIndex?: () => Promise<string> } = {},
): Promise<void> {
  app.setErrorHandler((err, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
    }

    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: err.flatten().fieldErrors,
        },
      });
    }

    // Fastify body size / multipart errors
    const code = (err as { code?: string }).code;
    if (code === "FST_ERR_CTP_BODY_TOO_LARGE" || code === "FST_REQ_FILE_TOO_LARGE") {
      return reply.status(413).send({
        error: { code: "FILE_TOO_LARGE", message: "Uploaded file is too large" },
      });
    }

    req.log.error({ err }, "Unhandled error");
    const e = err as { statusCode?: number; message?: string };
    const status = e.statusCode ?? 500;
    return reply.status(status).send({
      error: {
        code: status >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
        message: status >= 500 ? "Something went wrong" : (e.message ?? "Request error"),
      },
    });
  });

  app.setNotFoundHandler(async (req, reply) => {
    const isApi = req.url.startsWith("/api/");
    if (!isApi && req.method === "GET" && opts.spaIndex) {
      const html = await opts.spaIndex();
      return reply.type("text/html").send(html);
    }
    return reply.status(404).send({
      error: { code: "NOT_FOUND", message: "Route not found" },
    });
  });
}
