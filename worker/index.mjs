const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

const GRAPHQL_URL = "https://api.cloudflare.com/client/v4/graphql";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function clampDays(value) {
  const parsed = Number.parseInt(value, 10);
  if (parsed === 30) return 30;
  return 7;
}

function utcDateString(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, amount) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + amount);
  return next;
}

export function parseSiteTags(value) {
  return String(value || "")
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter((tag) => /^[a-f0-9]{32}$/i.test(tag));
}

function graphqlQuery(hasTags) {
  const tagVar = hasTags ? ", $tags: [string!]" : "";
  const tagFilter = hasTags ? "siteTag_in: $tags, " : "";
  const groups = (alias, dimensions, rangeFilter) => `
      ${alias}: rumPageloadEventsAdaptiveGroups(
        limit: 1000
        filter: {${tagFilter}${rangeFilter}}
        orderBy: [count_DESC]
      ) {
        count
        sum { visits }
        dimensions { ${dimensions} }
      }`;
  return `query WebStats($accountTag: string!, $start: Date!, $end: Date!, $prevStart: Date!${tagVar}) {
  viewer {
    accounts(filter: {accountTag: $accountTag}) {
      daily: rumPageloadEventsAdaptiveGroups(
        limit: 1000
        filter: {${tagFilter}date_geq: $prevStart, date_leq: $end}
      ) {
        count
        sum { visits }
        dimensions { date }
      }${groups("pages", "requestPath", "date_geq: $start, date_leq: $end")}${groups("countries", "countryName", "date_geq: $start, date_leq: $end")}${groups("devices", "deviceType", "date_geq: $start, date_leq: $end")}
    }
  }
}`;
}

function aggregate(items, key) {
  const totals = new Map();
  for (const item of items || []) {
    const dimensions = item && item.dimensions ? item.dimensions : {};
    const raw = dimensions[key];
    const name = String(raw == null ? "" : raw).trim() || "Desconocido";
    totals.set(name, (totals.get(name) || 0) + Number(item.count || 0));
  }
  return [...totals.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

function normalizePath(value) {
  const path = String(value || "").trim() || "/";
  if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
  return path;
}

function aggregatePaths(items) {
  const totals = new Map();
  for (const item of items || []) {
    const dimensions = item && item.dimensions ? item.dimensions : {};
    const path = normalizePath(dimensions.requestPath);
    totals.set(path, (totals.get(path) || 0) + Number(item.count || 0));
  }
  return [...totals.entries()]
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count);
}

export function summarizeStats(data, days, startDate, endDate) {
  const accounts = (((data || {}).viewer || {}).accounts) || [];
  const account = accounts[0] || {};
  const dailyGroups = Array.isArray(account.daily) ? account.daily : [];
  const startKey = utcDateString(startDate);
  const endKey = utcDateString(endDate);
  const dailyMap = new Map();

  for (const group of dailyGroups) {
    const date = String((group.dimensions || {}).date || "");
    if (!date) continue;
    const current = dailyMap.get(date) || { pageviews: 0, visits: 0 };
    current.pageviews += Number(group.count || 0);
    current.visits += Number((group.sum || {}).visits || 0);
    dailyMap.set(date, current);
  }

  let totalPageviews = 0;
  let totalVisits = 0;
  let previousPageviews = 0;
  let previousVisits = 0;

  for (const [date, value] of dailyMap) {
    if (date >= startKey && date <= endKey) {
      totalPageviews += value.pageviews;
      totalVisits += value.visits;
    } else if (date < startKey) {
      previousPageviews += value.pageviews;
      previousVisits += value.visits;
    }
  }

  const daily = [];
  for (let i = 0; i < days; i += 1) {
    const date = utcDateString(addDays(startDate, i));
    const value = dailyMap.get(date) || { pageviews: 0, visits: 0 };
    daily.push({ date, pageviews: value.pageviews, visits: value.visits });
  }

  const allPages = aggregatePaths(account.pages);
  const allCountries = aggregate(account.countries, "countryName");
  const allDevices = aggregate(account.devices, "deviceType");

  return {
    period_days: days,
    start_date: startKey,
    end_date: endKey,
    totals: {
      pageviews: totalPageviews,
      visits: totalVisits,
      previous_pageviews: previousPageviews,
      previous_visits: previousVisits
    },
    summary: {
      pages: allPages.length,
      countries: allCountries.length,
      devices: allDevices.length
    },
    daily,
    top_pages: allPages.slice(0, 8),
    countries: allCountries.slice(0, 6),
    devices: allDevices.slice(0, 6)
  };
}

export async function fetchCloudflareStats(env, days) {
  const accountId = String(env.CF_ACCOUNT_ID || "").trim();
  const apiToken = String(env.CF_API_TOKEN || "").trim();
  if (!accountId || !apiToken) {
    throw new Error("Cloudflare Web Analytics no está configurado.");
  }

  const today = new Date();
  const endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const startDate = addDays(endDate, -(days - 1));
  const previousStart = addDays(startDate, -days);
  const tags = parseSiteTags(env.RUM_SITE_TAGS);
  const hasTags = tags.length > 0;
  const variables = {
    accountTag: accountId,
    start: utcDateString(startDate),
    end: utcDateString(endDate),
    prevStart: utcDateString(previousStart)
  };
  if (hasTags) variables.tags = tags;

  const response = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ query: graphqlQuery(hasTags), variables })
  });
  if (!response.ok) {
    throw new Error(`Cloudflare respondió ${response.status}.`);
  }
  const payload = await response.json();
  if (Array.isArray(payload.errors) && payload.errors.length) {
    throw new Error("Cloudflare devolvió un error en la consulta.");
  }
  const stats = summarizeStats(payload.data || {}, days, startDate, endDate);
  return { ...stats, updated_at: new Date().toISOString() };
}

async function isAdmin(request, env) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const supabaseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const supabaseKey = String(env.SUPABASE_KEY || "");
  if (!supabaseUrl || !supabaseKey) return false;

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/mi_rol`, {
      method: "POST",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${match[1]}`,
        "Content-Type": "application/json",
        "Accept-Profile": "public",
        "Content-Profile": "public"
      },
      body: "{}"
    });
    if (!response.ok) return false;
    const role = await response.json();
    return role === "admin";
  } catch (error) {
    console.error("No se pudo verificar el rol administrador", error);
    return false;
  }
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function createTurnstileProof(secret) {
  const expiresAt = Math.floor(Date.now() / 1000) + 180;
  const nonceBytes = crypto.getRandomValues(new Uint8Array(16));
  const nonce = bytesToHex(nonceBytes);
  const payload = `v1.${expiresAt}.${nonce}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return {
    proof: `${payload}.${bytesToHex(signature)}`,
    expiresAt
  };
}

async function handleTurnstileVerify(request, env) {
  if (request.method !== "POST") {
    return json({ success: false, error: "Método no permitido." }, 405);
  }

  const secret = String(env.TURNSTILE_SECRET_KEY || "").trim();
  const proofSecret = String(env.TURNSTILE_PROOF_SECRET || "").trim();
  if (!secret || proofSecret.length < 32) {
    return json({ success: false, error: "La verificación de seguridad no está configurada." }, 503);
  }

  let payload = null;
  try {
    payload = await request.json();
  } catch (error) {
    return json({ success: false, error: "Solicitud no válida." }, 400);
  }

  const token = payload && typeof payload.token === "string" ? payload.token.trim() : "";
  if (!token || token.length > 2048) {
    return json({ success: false, error: "Falta la verificación de seguridad." }, 400);
  }

  const form = new URLSearchParams({ secret, response: token });
  const remoteIp = String(request.headers.get("CF-Connecting-IP") || "").trim();
  if (remoteIp) form.set("remoteip", remoteIp);

  let verification = null;
  try {
    verification = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(8000)
    });
  } catch (error) {
    console.error("No se pudo contactar con Turnstile", error);
    return json({ success: false, error: "No se pudo verificar la comprobación de seguridad. Inténtalo de nuevo." }, 502);
  }

  let result = null;
  try {
    result = await verification.json();
  } catch (error) {
    result = null;
  }

  if (!verification.ok || !result || result.success !== true) {
    return json({ success: false, error: "La verificación de seguridad no es válida. Inténtalo de nuevo." }, 400);
  }

  let proof = null;
  try {
    proof = await createTurnstileProof(proofSecret);
  } catch (error) {
    console.error("No se pudo firmar la verificación de seguridad", error);
    return json({ success: false, error: "No se pudo completar la verificación de seguridad. Inténtalo de nuevo." }, 500);
  }

  return json({ success: true, proof: proof.proof, expires_at: proof.expiresAt });
}

async function handleWebstats(request, env) {
  if (request.method !== "GET") {
    return json({ success: false, error: "Método no permitido." }, 405);
  }

  const header = request.headers.get("authorization") || "";
  if (!header) {
    return json({ success: false, error: "Inicia sesión para ver las estadísticas." }, 401);
  }

  const admin = await isAdmin(request, env);
  if (!admin) {
    return json({ success: false, error: "No tienes permiso para ver estas estadísticas." }, 403);
  }

  const url = new URL(request.url);
  const days = clampDays(url.searchParams.get("days"));

  try {
    const stats = await fetchCloudflareStats(env, days);
    return json({ success: true, ...stats });
  } catch (error) {
    console.error("Error al consultar Cloudflare Web Analytics", error);
    return json({ success: false, error: "No se pudieron cargar las estadísticas web." }, 502);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/admin/webstats") {
      return handleWebstats(request, env);
    }
    if (url.pathname === "/api/turnstile/verify") {
      return handleTurnstileVerify(request, env);
    }
    if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  }
};
