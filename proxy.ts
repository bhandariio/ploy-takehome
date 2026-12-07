import { type NextRequest, NextResponse } from "next/server";

/**
 * Real 404s for unknown brands. With Cache Components the page streams its
 * shell before the brand is loaded, so notFound() inside it can only render
 * the not-found UI under a 200 (see the Next.js loading.js "Status codes"
 * docs). This check runs before rendering: a malformed id costs nothing, an
 * unknown one costs a single primary-key lookup.
 */
export const config = { matcher: "/brands/:brandId" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Any path no route matches renders app/not-found with a 404 status. */
const notFound = (req: NextRequest) => NextResponse.rewrite(new URL("/_brand-not-found", req.url), { status: 404 });

async function brandExists(id: string): Promise<boolean | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/rest/v1/brands?id=eq.${id}&select=id`, {
      headers: { apikey: key, authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return ((await res.json()) as unknown[]).length > 0;
  } catch {
    return null;
  }
}

export async function proxy(req: NextRequest) {
  // Server Actions POST to this path; only page loads need the check.
  if (req.method !== "GET" && req.method !== "HEAD") return NextResponse.next();
  const id = req.nextUrl.pathname.split("/")[2] ?? "";
  if (!UUID.test(id)) return notFound(req);
  // Unknown on lookup failure: let the page decide rather than block a real brand.
  if ((await brandExists(id)) === false) return notFound(req);
  return NextResponse.next();
}
