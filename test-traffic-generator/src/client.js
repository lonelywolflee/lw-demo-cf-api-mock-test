// A small HTTP client for one sequence run: carries the login token (JWT) as
// "Authorization: Bearer", records every step, and stops the sequence at the first non-2xx answer.
// When the GENERATOR_KEY secret is set, every request also carries "x-traffic-generator: <key>",
// so the target zone can let generator traffic past challenges with a WAF skip rule.

export class StepFailed extends Error {}

const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

export function parseRange(text, fallback) {
  const match = /^(\d+)-(\d+)$/.exec(text || "");
  if (!match) return fallback;
  const [min, max] = [Number(match[1]), Number(match[2])];
  return min <= max ? [min, max] : fallback;
}

export const pickBetween = ([min, max]) => between(min, max);

export function createClient(baseUrl, pauseRange, generatorKey) {
  const base = baseUrl.replace(/\/+$/, "") + "/api/v3";
  const steps = [];
  let token = "";

  async function call(method, path, { query, body, bytes, headers } = {}) {
    // A person does not fire requests back to back.
    if (steps.length > 0 && pauseRange[1] > 0) {
      await new Promise((resolve) => setTimeout(resolve, pickBetween(pauseRange)));
    }

    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query || {})) url.searchParams.set(key, value);

    const response = await fetch(url, {
      method,
      headers: {
        accept: "application/json",
        "user-agent": "petstore-traffic-generator/1.0",
        ...(body ? { "content-type": "application/json" } : {}),
        ...(bytes ? { "content-type": "application/octet-stream" } : {}),
        ...(generatorKey ? { "x-traffic-generator": generatorKey } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: bytes ?? (body ? JSON.stringify(body) : undefined),
    });

    const data = await response.json().catch(() => null);
    steps.push({ step: `${method} ${path}`, status: response.status });
    if (!response.ok) throw new StepFailed(`${method} ${path} answered ${response.status}`);
    return data;
  }

  return {
    call,
    steps,
    setToken(value) { token = value || ""; },
  };
}
