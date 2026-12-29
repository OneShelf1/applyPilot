import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { badRequest } from "../lib/errors.js";

/**
 * Validates and replaces req.body / req.params / req.query with the parsed result.
 * Schemas are strict: unknown fields are rejected, which also blocks "$where"-style
 * NoSQL injection payloads where a string is expected.
 */
export function validate(schemas: { body?: z.ZodType; params?: z.ZodType; query?: z.ZodType }) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const errors: Record<string, string> = {};
    const run = (part: "body" | "params" | "query", schema?: z.ZodType) => {
      if (!schema) return undefined;
      const r = schema.safeParse(req[part] ?? {});
      if (!r.success) {
        for (const i of r.error.issues) {
          const key = i.path.join(".") || part;
          errors[key] ??= i.code === "unrecognized_keys" ? `Unexpected field(s): ${i.keys.join(", ")}` : i.message;
        }
        return undefined;
      }
      return r.data;
    };
    const body = run("body", schemas.body);
    const params = run("params", schemas.params);
    const query = run("query", schemas.query);
    if (Object.keys(errors).length) return next(badRequest("Please fix the highlighted fields.", { fields: errors }));
    if (schemas.body) req.body = body;
    if (schemas.params) Object.assign(req.params, params);
    if (schemas.query) Object.defineProperty(req, "query", { value: query, writable: true }); // Express 5: req.query is a getter
    next();
  };
}

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id.");
export const idParams = z.object({ id: objectId }).strict();
