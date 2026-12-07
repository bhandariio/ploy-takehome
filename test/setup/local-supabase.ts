import { execFileSync } from "node:child_process";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    supabase: { url: string; secretKey: string; publishableKey: string };
  }
}

/** Points integration tests at the local Supabase stack, never the hosted project. */
export default function setup(project: TestProject) {
  let status: { API_URL?: string; SECRET_KEY?: string; PUBLISHABLE_KEY?: string };
  try {
    const out = execFileSync("npx", ["supabase", "status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    status = JSON.parse(out.slice(out.indexOf("{")));
  } catch {
    throw new Error("Local Supabase is not running. Start it with `npx supabase start`.");
  }
  if (!status.API_URL || !status.SECRET_KEY || !status.PUBLISHABLE_KEY) {
    throw new Error("`supabase status` did not report API_URL/SECRET_KEY/PUBLISHABLE_KEY. Is the local stack fully started?");
  }
  project.provide("supabase", {
    url: status.API_URL,
    secretKey: status.SECRET_KEY,
    publishableKey: status.PUBLISHABLE_KEY,
  });
}
