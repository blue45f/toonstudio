import { createHash } from "node:crypto";

import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

const CursorSchema = z.object({
  v: z.literal(1),
  scope: z.string().regex(/^[a-f0-9]{16}$/u),
  anchor: z.string().uuid(),
  createdAt: z.string().datetime({ offset: false }),
}).strict();
const CuratedCursorSchema = CursorSchema.extend({
  v: z.literal(2),
  priority: z.number().int().min(0).max(2),
}).strict();

function cursorScope(titleId: string): string {
  return createHash("sha256").update(titleId).digest("hex").slice(0, 16);
}

export function parseMarketplacePhotoCursor(value: string | undefined, titleId: string, curated = false) {
  if (value === undefined) return null;
  try {
    if (value.length > 512 || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error("encoding");
    const bytes = Buffer.from(value, "base64url");
    if (bytes.toString("base64url") !== value) throw new Error("encoding");
    const parsed = (curated ? CuratedCursorSchema : CursorSchema).parse(JSON.parse(bytes.toString("utf8")));
    if (parsed.scope !== cursorScope(titleId)
      || new Date(parsed.createdAt).toISOString() !== parsed.createdAt) throw new Error("scope");
    return parsed;
  } catch {
    throw new BadRequestException({ code: "review_photo_cursor_invalid" });
  }
}

export function encodeMarketplacePhotoCursor(titleId: string, anchor: string, createdAt: string, priority?: number): string {
  const value = { scope: cursorScope(titleId), anchor, createdAt };
  return Buffer.from(JSON.stringify(priority === undefined
    ? CursorSchema.parse({ ...value, v: 1 })
    : CuratedCursorSchema.parse({ ...value, v: 2, priority }))).toString("base64url");
}

