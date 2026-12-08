"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * A short date ("Dec 7") in the viewer's timezone. The server renders in UTC,
 * so hydration first renders UTC too (matching the HTML), then switches to
 * local time; formatting locally on the first render would mismatch near
 * midnight and make React throw away the server HTML.
 */
export function LocalDate({ iso }: { iso: string }) {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return (
    <time dateTime={iso}>
      {new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: hydrated ? undefined : "UTC" })}
    </time>
  );
}
