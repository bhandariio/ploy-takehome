import "server-only";
import { z } from "zod";

/**
 * Server-side environment, validated once on first access.
 * Fails loudly with the list of missing/invalid keys instead of
 * surfacing as a confusing SDK error deep inside a request.
 */
const serverEnvSchema = z.object({
  // Optional on Vercel (OIDC auth is automatic), required for local dev.
  AI_GATEWAY_API_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().startsWith("sb_publishable_"),
  SUPABASE_SECRET_KEY: z.string().startsWith("sb_secret_"),
  FIRECRAWL_API_KEY: z.string().startsWith("fc-"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  // Treat `KEY=` (blank line in .env) as unset rather than as an invalid value.
  const raw = Object.fromEntries(
    Object.entries(process.env).filter(([, v]) => v !== ""),
  );
  const parsed = serverEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid server environment:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}
