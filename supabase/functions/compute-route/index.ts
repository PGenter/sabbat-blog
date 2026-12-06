import { createClient } from "@supabase/supabase-js";
import {
  buildParts,
  directPart,
  pairKey,
  routeMatches,
  type RoutePart,
  type Station,
  type StoredRoute,
} from "./route.ts";

// Berechnet die Autoroute zwischen aufeinanderfolgenden Stationen eines
// Landes (OpenRouteService) und speichert sie in public.entry_routes
// (siehe supabase/snippets/entry-routes.sql).
//
// Aufruf aus der App (Administrator/Superuser) mit { section: "NZ" }.
// Es werden nur fehlende oder veraltete Abschnitte berechnet; Abschnitte, die
// nicht mehr gebraucht werden, werden gelöscht. Pro Aufruf höchstens
// MAX_PER_CALL neue Abschnitte (Rate-Limit von OpenRouteService), der Rest
// steht in "pending" und die App ruft einfach noch einmal auf.

const APP_URL = Deno.env.get("APP_URL") ?? "https://koala-kiwi-coconut.de";
const ORS_API_KEY = Deno.env.get("ORS_API_KEY") ?? "";
const ORS_URL =
  "https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson";

const MAX_PER_CALL = 15;
// OpenRouteService erlaubt im Gratis-Plan rund 40 Routen pro Minute
const ORS_SPACING_MS = 1600;
// Stationen dürfen so weit (Meter) von der nächsten Straße entfernt liegen
const SNAP_RADIUS_M = 5000;
// Sicherheitsnetz wie in der App (MAX_ENTRIES_PER_COUNTRY)
const MAX_ENTRIES = 500;

const supabaseAdmin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  getSecretKey(),
);

function getSecretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (typeof keys.default === "string" && keys.default) return keys.default;
  } catch {
    // ungültiges JSON -> Ersatz verwenden
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!legacy) throw new Error("Kein Secret-Key für Supabase gefunden");
  return legacy;
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }
  if (req.method !== "POST") {
    return json({ error: "method not allowed" }, 405, cors);
  }

  // --- Nur Administrator/Superuser ---
  const token = (req.headers.get("Authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );
  if (!token) return json({ error: "unauthorized" }, 401, cors);

  const { data: userData, error: userError } =
    await supabaseAdmin.auth.getUser(token);
  const role = userData?.user?.app_metadata?.role;
  if (userError || !userData?.user) {
    return json({ error: "unauthorized" }, 401, cors);
  }
  if (role !== "administrator" && role !== "superuser") {
    return json({ error: "forbidden" }, 403, cors);
  }

  let section: string;
  try {
    ({ section } = await req.json());
  } catch {
    return json({ error: "invalid json" }, 400, cors);
  }
  if (typeof section !== "string" || !section || section.length > 10) {
    return json({ error: "section fehlt" }, 400, cors);
  }

  if (!ORS_API_KEY) {
    return json({ error: "ORS_API_KEY ist nicht gesetzt" }, 500, cors);
  }

  // --- Stationen in Routen-Reihenfolge ---
  const { data: entries, error: entriesError } = await supabaseAdmin
    .from("entries")
    .select("id, latitude, longitude")
    .eq("section", section)
    .order("taken_at", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true })
    .limit(MAX_ENTRIES);

  if (entriesError) {
    console.error(entriesError);
    return json({ error: entriesError.message }, 500, cors);
  }

  const stations = ((entries ?? []) as Station[]).filter(
    (e) => typeof e.latitude === "number" && typeof e.longitude === "number",
  );
  const pairs: [Station, Station][] = [];
  for (let i = 0; i < stations.length - 1; i++) {
    pairs.push([stations[i], stations[i + 1]]);
  }

  // --- Vorhandene Abschnitte prüfen und aufräumen ---
  const { data: existing, error: existingError } = await supabaseAdmin
    .from("entry_routes")
    .select("from_entry_id, to_entry_id, from_lat, from_lng, to_lat, to_lng")
    .eq("section", section);

  if (existingError) {
    console.error(existingError);
    return json({ error: existingError.message }, 500, cors);
  }

  const stored = new Map<string, StoredRoute>();
  for (const route of (existing ?? []) as StoredRoute[]) {
    stored.set(pairKey(route.from_entry_id, route.to_entry_id), route);
  }

  const wanted = new Set(pairs.map(([a, b]) => pairKey(a.id, b.id)));
  const missing = pairs.filter(([a, b]) => {
    const route = stored.get(pairKey(a.id, b.id));
    return !route || !routeMatches(route, a, b);
  });

  const obsolete = [...stored.values()].filter(
    (r) => !wanted.has(pairKey(r.from_entry_id, r.to_entry_id)),
  );
  for (const route of obsolete) {
    await supabaseAdmin
      .from("entry_routes")
      .delete()
      .eq("from_entry_id", route.from_entry_id)
      .eq("to_entry_id", route.to_entry_id);
  }

  // --- Fehlende Abschnitte berechnen ---
  let computed = 0;
  let failed = 0;
  let rateLimited = false;

  for (const [from, to] of missing.slice(0, MAX_PER_CALL)) {
    if (computed + failed > 0) await sleep(ORS_SPACING_MS);

    const result = await fetchRoute(from, to);
    if (result.kind === "rate-limited") {
      rateLimited = true;
      break;
    }
    if (result.kind === "error") {
      failed++;
      continue;
    }

    const { error } = await supabaseAdmin.from("entry_routes").upsert({
      from_entry_id: from.id,
      to_entry_id: to.id,
      section,
      from_lat: from.latitude,
      from_lng: from.longitude,
      to_lat: to.latitude,
      to_lng: to.longitude,
      parts: result.parts,
      distance_m: result.distanceM,
      computed_at: new Date().toISOString(),
    });

    if (error) {
      console.error("Abschnitt konnte nicht gespeichert werden:", error);
      failed++;
    } else {
      computed++;
    }
  }

  return json(
    {
      computed,
      failed,
      removed: obsolete.length,
      pending: missing.length - computed - failed,
      rateLimited,
    },
    200,
    cors,
  );
});

type RouteResult =
  | { kind: "ok"; parts: RoutePart[]; distanceM: number | null }
  | { kind: "rate-limited" }
  | { kind: "error" };

async function fetchRoute(from: Station, to: Station): Promise<RouteResult> {
  let response: Response;
  try {
    response = await fetch(ORS_URL, {
      method: "POST",
      headers: {
        // OpenRouteService erwartet den Key ohne "Bearer"
        Authorization: ORS_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/geo+json, application/json",
      },
      body: JSON.stringify({
        coordinates: [
          [from.longitude, from.latitude],
          [to.longitude, to.latitude],
        ],
        radiuses: [SNAP_RADIUS_M, SNAP_RADIUS_M],
        extra_info: ["waytype"],
        instructions: false,
      }),
    });
  } catch (err) {
    console.error("OpenRouteService nicht erreichbar:", err);
    return { kind: "error" };
  }

  if (response.status === 429) return { kind: "rate-limited" };

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const code = body?.error?.code;
    // 2004: Route zu lang, 2009: keine Route (z. B. Insel ohne Fähre),
    // 2010: kein Straßenpunkt in der Nähe -> dauerhaft Luftlinie
    if (code === 2004 || code === 2009 || code === 2010) {
      return { kind: "ok", parts: directPart(from, to), distanceM: null };
    }
    console.error("OpenRouteService-Fehler:", response.status, body);
    return { kind: "error" };
  }

  const feature = body?.features?.[0];
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return { kind: "ok", parts: directPart(from, to), distanceM: null };
  }

  const parts = buildParts(
    coordinates,
    feature.properties?.extras?.waytypes?.values,
  );
  return {
    kind: "ok",
    parts: parts.length > 0 ? parts : directPart(from, to),
    distanceM: feature.properties?.summary?.distance ?? null,
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Erlaubt die App selbst und lokale Entwicklung (localhost)
function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  const allowed =
    origin === APP_URL || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ? origin
      : APP_URL;
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
