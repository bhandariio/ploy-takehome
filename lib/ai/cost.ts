type ProviderMetadata = Record<string, Record<string, unknown> | undefined> | undefined;

function gatewayMeta(pm: ProviderMetadata): Record<string, unknown> | undefined {
  return pm?.gateway;
}

/**
 * USD cost of one gateway call, from `providerMetadata.gateway`.
 *
 * Prefers `marketCost` over `cost`: with BYOK provider keys the gateway
 * charges nothing (`cost: "0"`) and the provider bills directly, so `cost`
 * would under-report real spend. Returns null when the gateway reported none.
 */
export function gatewayCostUsd(pm: ProviderMetadata): number | null {
  const meta = gatewayMeta(pm);
  for (const key of ["marketCost", "cost"]) {
    const value = meta?.[key];
    if (value === undefined || value === null || value === "") continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function gatewayGenerationId(pm: ProviderMetadata): string | null {
  const id = gatewayMeta(pm)?.generationId;
  return typeof id === "string" ? id : null;
}
