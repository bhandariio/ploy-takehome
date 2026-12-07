"use client";

import { useEffect, useState } from "react";

export type WebFontStatus = "loading" | "ready" | "unavailable";

const requests = new Map<string, Promise<boolean>>();

/**
 * Loads a Google Fonts family once per page. Resolves false when Google does
 * not serve it (commercial fonts such as "Geograph" return HTTP 400).
 *
 * The <link> is added outside React on purpose: a React-managed stylesheet
 * (`precedence`) that fails to load surfaces as a runtime error, and a brand
 * font that is not on Google Fonts is an expected case, not an error.
 */
function loadGoogleFont(family: string): Promise<boolean> {
  let request = requests.get(family);
  if (!request) {
    request = new Promise<boolean>((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}&display=swap`;
      link.onload = () =>
        document.fonts.load(`16px "${family}"`).then(
          (faces) => resolve(faces.length > 0),
          () => resolve(false),
        );
      link.onerror = () => {
        link.remove();
        resolve(false);
      };
      document.head.appendChild(link);
    });
    requests.set(family, request);
  }
  return request;
}

/** Status of a Google Font for previews; waits for typing to settle before loading. */
export function useWebFont(family: string, debounceMs = 400): WebFontStatus {
  const [result, setResult] = useState<{ family: string; status: WebFontStatus }>({ family, status: "loading" });

  useEffect(() => {
    const name = family.trim();
    if (!name) return;
    let live = true;
    const timer = setTimeout(() => {
      void loadGoogleFont(name).then((ok) => {
        if (live) setResult({ family, status: ok ? "ready" : "unavailable" });
      });
    }, debounceMs);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [family, debounceMs]);

  return result.family === family ? result.status : "loading";
}
