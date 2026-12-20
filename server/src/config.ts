/**
 * @file config.ts
 * @purpose Validate environment and deployment boundaries.
 * @author Kalendar contributors
 * @date 2026-12-19
 * @version 0.2.0
 */
import { z } from "zod";

const optionalNonEmpty = z.preprocess(value => value === "" ? undefined : value, z.string().min(1).optional());

const schema = z.object({
  DATABASE_URL: z.string().startsWith("file:"),
  BETTER_AUTH_SECRET: z.string().min(32),
  PUBLIC_BASE_URL: z.url(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  ALLOW_INSECURE_DEMO: z.enum(["0", "1"]).default("0"),
  ALLOW_INSECURE_HTTP: z.enum(["0", "1"]).optional(),
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  LISTEN_HOST: z.string().default("127.0.0.1"),
  SMARTTHINGS_WEBHOOK_SECRET: optionalNonEmpty,
  GOOGLE_CLIENT_ID: optionalNonEmpty,
  GOOGLE_CLIENT_SECRET: optionalNonEmpty,
  PROVIDER_SECRETS_DIR: optionalNonEmpty,
  LOCAL_PHOTOS_ROOT: optionalNonEmpty
}).refine(
  value =>
    value.ALLOW_INSECURE_DEMO === "1" ||
    value.ALLOW_INSECURE_HTTP === "1" ||
    value.PUBLIC_BASE_URL.startsWith("https://")
);

export type Config = z.infer<typeof schema>;

/** Parse deployment settings without defaults for database or secrets; throws ZodError if invalid. */
export function loadConfig(environment = process.env): Config {
  return schema.parse(environment);
}
