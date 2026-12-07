import { vi } from "vitest";

type Route = (url: URL) => Response | Promise<Response> | undefined;

export const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...init.headers },
  });

export const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

/** Sets Response.url, which fetch sets after following redirects. */
export function redirected(res: Response, finalUrl: string): Response {
  Object.defineProperty(res, "url", { value: finalUrl });
  return res;
}

/** A fetch mock that answers from `route`, 404 otherwise, and records every call. */
export function fakeFetch(route: Route) {
  return vi.fn(async (input: string, _init?: RequestInit) => {
    const res = await route(new URL(input));
    return res ?? new Response("not found", { status: 404 });
  });
}
