// Sprites connectors: the Sprite calls the gateway with no key at all.
// The gateway knows which Sprite is calling and attaches the stored credential.
// We discover connector URLs at boot from /v1/gateway/list, so no IDs live in config.

const GATEWAY = process.env.SPRITES_GATEWAY || 'https://api.sprites.dev/v1/gateway';

let cache = null;

export async function listConnectors() {
  if (cache) return cache;
  const res = await fetch(`${GATEWAY}/list`);
  if (!res.ok) throw new Error(`gateway list failed: ${res.status} ${await res.text()}`);
  cache = await res.json();
  return cache;
}

// Find the base URL for a provider ("openrouter", "box").
export async function baseUrl(provider) {
  const override = process.env[`${provider.toUpperCase()}_GATEWAY_URL`];
  if (override) return override.replace(/\/+$/, '');
  const data = await listConnectors();
  const items = data.connected || data.connectors || data.items || (Array.isArray(data) ? data : []);
  const hit = items.find((c) => String(c.provider || c.type || '').toLowerCase().startsWith(provider));
  if (!hit) {
    cache = null; // look again next time: the connector may be granted while we run
    throw new Error(`no ${provider} connector granted to this Sprite yet (Fly dashboard → Sprites → Connectors)`);
  }
  const url = hit.gateway_base_url || hit.base_url || hit.url;
  if (!url) throw new Error(`${provider} connector has no gateway_base_url`);
  return url.replace(/\/+$/, '');
}

export function resetCache() { cache = null; }
