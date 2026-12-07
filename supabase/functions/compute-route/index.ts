import { createClient } from "@supabase/supabase-js";
import {
  buildParts,
  directPart,
  distanceM,
  ferryCandidates,
  findCoasts,
  splitRouteAt,
  type LatLng,
  pairKey,
  roundLatLng,
  samplesBetween,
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
const ORS_BASE = "https://api.heigit.org/openrouteservice/v2";
const DIRECTIONS_URL = `${ORS_BASE}/directions/driving-car/geojson`;
const SNAP_URL = `${ORS_BASE}/snap/driving-car/json`;

// Pro Abschnitt meist 1 Anfrage, bei Wasser bis zu ~7
const MAX_PER_CALL = 6;
// OpenRouteService erlaubt im Gratis-Plan rund 40 Routen pro Minute
const ORS_SPACING_MS = 1600;
// Liegt eine Station weiter (Meter) von der nächsten Straße entfernt, gilt
// sie als "im Wasser" (bzw. abseits jeder Straße)
const STATION_SNAP_RADIUS_M = 2000;
// Suche nach den Küsten auf der Luftlinie: Zahl der Stichproben und Umkreis
const COAST_SAMPLES = 60;
const SAMPLE_SNAP_RADIUS_M = 1000;
// So viele Küstenpunkte werden höchstens per Auto angefahren (Startseite)
const MAX_COAST_TRIES = 3;
// Eine Station im Wasser darf so weit (Meter) neben der Route der Nachbarn
// liegen, damit diese Route geteilt wird
const THROUGH_MAX_DISTANCE_M = 15000;
// Ohne Straße darf eine Station so weit (Meter) vom Fährhafen entfernt liegen
const PORT_WITHOUT_ROAD_M = 5000;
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
    .select("from_entry_id, to_entry_id, from_lat, from_lng, to_lat, to_lng, parts")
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
  const legs = missing.slice(0, MAX_PER_CALL);
  let computed = 0;
  let failed = 0;
  let rateLimited = false;

  try {
    // Stationen ohne Straße in der Nähe (z. B. Foto auf der Fähre mitten im
    // Wasser) bekommen keine Autoroute bis zum Marker
    // inkl. Nachbarn (für Routen "durch" eine Station im Wasser)
    const position = new Map(stations.map((s, i) => [String(s.id), i]));
    const involved = new Map<string, Station>();
    for (const [a, b] of legs) {
      const i = position.get(String(a.id))!;
      for (const s of stations.slice(Math.max(0, i - 1), i + 3)) {
        involved.set(String(s.id), s);
      }
    }
    const offshore = await findOffshoreStations([...involved.values()]);

    // Gültige Abschnitte (gespeichert oder in diesem Aufruf berechnet), um
    // bei der Abreise von einer Insel den Anreiseweg wiederzuverwenden
    const legParts = new Map<string, RoutePart[]>();
    for (let i = 0; i < pairs.length; i++) {
      const [a, b] = pairs[i];
      const route = stored.get(pairKey(a.id, b.id));
      if (route?.parts && routeMatches(route, a, b)) {
        legParts.set(pairKey(a.id, b.id), route.parts);
      }
    }

    for (const [from, to] of legs) {
      const i = position.get(String(from.id))!;
      const prev = stations[i - 1] ?? null;
      const result = await computeLeg({
        prev,
        from,
        to,
        next: stations[i + 2] ?? null,
        offshore,
        arrivalParts: prev ? legParts.get(pairKey(prev.id, from.id)) ?? null : null,
      });
      if (result.kind !== "ok") {
        failed++;
        continue;
      }
      legParts.set(pairKey(from.id, to.id), result.parts);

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
  } catch (err) {
    if (!(err instanceof RateLimitedError)) throw err;
    rateLimited = true;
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

/* ------------------------------------------------------------------------
   Berechnung eines Abschnitts
   ------------------------------------------------------------------------ */

type LegResult =
  | { kind: "ok"; parts: RoutePart[]; distanceM: number | null }
  | { kind: "error" };

type LegInput = {
  prev: Station | null;
  from: Station;
  to: Station;
  next: Station | null;
  offshore: Set<string>;
  // Abschnitt prev -> from (für den Rückweg von einer Insel)
  arrivalParts: RoutePart[] | null;
};

async function computeLeg(leg: LegInput): Promise<LegResult> {
  const { prev, from, to, next, offshore } = leg;
  const fromOffshore = offshore.has(String(from.id));
  const toOffshore = offshore.has(String(to.id));
  const isLand = (s: Station | null): s is Station =>
    !!s && !offshore.has(String(s.id));

  if (!fromOffshore && !toOffshore) {
    const direct = await fetchDirections(coord(from), coord(to));
    // Normalfall: Autoroute (inkl. Fähren, die in OpenStreetMap für Autos
    // eingetragen sind)
    if (direct.kind !== "no-route") return direct;
  }

  // Fähre, die OpenRouteService nicht kennt (z. B. Wellington - Picton,
  // Denarau - Malolo Lailai); auch für Inseln ohne Straße
  const ferry = await knownFerryRoute(from, to);
  if (ferry) return ferry;

  // Abreise von einer Insel: auf demselben Weg zurück, auf dem man gekommen
  // ist (Boote fahren meist hin und zurück zum selben Anleger)
  if (leg.arrivalParts) {
    const back = await returnRoute(leg.arrivalParts, to);
    if (back) return back;
  }

  // Station im Wasser (z. B. Foto auf der Fähre): die Route der Nachbarn
  // "durch" diese Station berechnen und an der nächstgelegenen Stelle teilen.
  // So folgt die Linie der echten Fährverbindung.
  if (isLand(prev) && isLand(to)) {
    const through = await carRoute(prev, to);
    if (through.kind === "ok") {
      const split = splitRouteAt(through.parts, [from.latitude, from.longitude]);
      if (split && split.distanceM <= THROUGH_MAX_DISTANCE_M) {
        return {
          kind: "ok",
          parts: [
            ...(split.distanceM > 30
              ? [waterLink([from.latitude, from.longitude], split.at)]
              : []),
            ...split.after,
          ],
          distanceM: null,
        };
      }
    }
  }
  if (isLand(from) && isLand(next)) {
    const through = await carRoute(from, next);
    if (through.kind === "ok") {
      const split = splitRouteAt(through.parts, [to.latitude, to.longitude]);
      if (split && split.distanceM <= THROUGH_MAX_DISTANCE_M) {
        return {
          kind: "ok",
          parts: [
            ...split.before,
            ...(split.distanceM > 30
              ? [waterLink(split.at, [to.latitude, to.longitude])]
              : []),
          ],
          distanceM: null,
        };
      }
    }
  }

  // Keine Autoroute: bis zur Küste fahren, dann übers Wasser
  return coastRoute(from, to, fromOffshore, toOffshore);
}

// Weg zwischen Station und Fährhafen: per Auto, oder - auf kleinen Inseln
// ohne Straßen (z. B. Malolo Lailai) - als kurze gestrichelte Linie
async function portRoute(
  station: number[],
  port: LatLng,
  direction: "to-port" | "from-port",
): Promise<{ kind: "ok"; parts: RoutePart[]; distanceM: number | null } | null> {
  const portCoord = [port[1], port[0]];
  const road = direction === "to-port"
    ? await fetchDirections(station, portCoord)
    : await fetchDirections(portCoord, station);
  if (road.kind === "ok") return road;
  const stationLatLng: LatLng = [station[1], station[0]];
  if (distanceM(stationLatLng, port) > PORT_WITHOUT_ROAD_M) return null;
  const link: RoutePart = {
    mode: "direct",
    coords: direction === "to-port"
      ? [roundLatLng(stationLatLng), roundLatLng(port)]
      : [roundLatLng(port), roundLatLng(stationLatLng)],
  };
  return { kind: "ok", parts: [link], distanceM: null };
}

// Den Anreiseweg ab der letzten Überfahrt umkehren und vom Ausgangshafen per
// Auto zum Ziel fahren.
async function returnRoute(
  arrival: RoutePart[],
  to: Station,
): Promise<LegResult | null> {
  let k = -1;
  for (let i = arrival.length - 1; i >= 0; i--) {
    if (arrival[i].mode !== "road") {
      k = i;
      break;
    }
  }
  if (k === -1) return null;

  const crossing = arrival[k];
  const harbour = crossing.coords[0];
  const road = await fetchDirections([harbour[1], harbour[0]], coord(to));
  if (road.kind !== "ok") return null;

  const reversed = arrival
    .slice(k)
    .reverse()
    .map((part) => ({ mode: part.mode, coords: [...part.coords].reverse() }));
  return {
    kind: "ok",
    parts: [...reversed, ...road.parts],
    distanceM: road.distanceM,
  };
}

// Autoroute zwischen zwei Stationen, notfalls über eine bekannte Fähre
async function carRoute(a: Station, b: Station): Promise<LegResult | { kind: "no-route" }> {
  const direct = await fetchDirections(coord(a), coord(b));
  if (direct.kind !== "no-route") return direct;
  return (await knownFerryRoute(a, b)) ?? { kind: "no-route" };
}

function coord(s: Station) {
  return [s.longitude, s.latitude];
}

// gestrichelte Verbindung zwischen Route und Station im Wasser
function waterLink(a: LatLng, b: LatLng): RoutePart {
  return { mode: "ferry", coords: [roundLatLng(a), roundLatLng(b)] };
}

// Auto bis zur Küste, gestrichelt übers Wasser, ab der anderen Küste wieder
// Auto. Die Küsten werden auf der Luftlinie gesucht: Stichproben, die an
// keiner Straße liegen, gelten als Wasser (siehe findCoasts).
async function coastRoute(
  from: Station,
  to: Station,
  fromOffshore: boolean,
  toOffshore: boolean,
): Promise<LegResult> {
  const samples = samplesBetween(from, to, COAST_SAMPLES);
  const snapped = await snapLocations(samples, SAMPLE_SNAP_RADIUS_M);
  if (!snapped) return { kind: "error" };

  const coasts = findCoasts(snapped.map((s) => s !== null));
  if (!coasts) {
    // Kein Wasser dazwischen, trotzdem keine Route: Luftlinie
    return { kind: "ok", parts: directPart(from, to), distanceM: null };
  }

  const head: RoutePart[] = [];
  const tail: RoutePart[] = [];
  let distanceM = 0;
  let headIndex = -1;

  if (!fromOffshore) {
    // Küste möglichst nah am Ziel, die per Auto erreichbar ist
    for (const index of coasts.fromCandidates.slice(0, MAX_COAST_TRIES)) {
      const road = await fetchDirections(coord(from), snapped[index]!);
      if (road.kind === "ok") {
        head.push(...road.parts);
        distanceM += road.distanceM ?? 0;
        headIndex = index;
        break;
      }
    }
  }
  if (!toOffshore) {
    // Küste möglichst nah am Start, von der aus das Ziel per Auto
    // erreichbar ist (zurück aufs Festland, dann fahren)
    const candidates = coasts.toCandidates
      .filter((index) => index > headIndex)
      .slice(0, MAX_COAST_TRIES);
    for (const index of candidates) {
      const road = await fetchDirections(snapped[index]!, coord(to));
      if (road.kind === "ok") {
        tail.push(...road.parts);
        distanceM += road.distanceM ?? 0;
        break;
      }
    }
  }

  const waterStart: LatLng =
    head.length > 0
      ? head[head.length - 1].coords.at(-1)!
      : [from.latitude, from.longitude];
  const waterEnd: LatLng =
    tail.length > 0 ? tail[0].coords[0] : [to.latitude, to.longitude];

  return {
    kind: "ok",
    parts: [...head, waterLink(waterStart, waterEnd), ...tail],
    distanceM: distanceM > 0 ? distanceM : null,
  };
}

// Abschnitt über eine bekannte Autofähre: Auto zum Hafen, Fähre, Auto weiter
async function knownFerryRoute(from: Station, to: Station): Promise<LegResult | null> {
  for (const ferry of ferryCandidates(from, to)) {
    const toPort = await portRoute(coord(from), ferry.start, "to-port");
    if (!toPort) continue;
    const fromPort = await portRoute(coord(to), ferry.end, "from-port");
    if (!fromPort) continue;
    return {
      kind: "ok",
      parts: [
        ...toPort.parts,
        { mode: "ferry", coords: ferry.path.map(roundLatLng) },
        ...fromPort.parts,
      ],
      distanceM: (toPort.distanceM ?? 0) + (fromPort.distanceM ?? 0) || null,
    };
  }
  return null;
}

// Stationen, die weiter als STATION_SNAP_RADIUS_M von einer Straße entfernt
// liegen. Bei einem Fehler wird angenommen, dass alle an Land liegen.
async function findOffshoreStations(stations: Station[]): Promise<Set<string>> {
  const offshore = new Set<string>();
  if (stations.length === 0) return offshore;
  const snapped = await snapLocations(
    stations.map((s) => [s.longitude, s.latitude]),
    STATION_SNAP_RADIUS_M,
  );
  if (!snapped) return offshore;
  stations.forEach((s, i) => {
    if (snapped[i] === null) offshore.add(String(s.id));
  });
  return offshore;
}

/* ------------------------------------------------------------------------
   OpenRouteService
   ------------------------------------------------------------------------ */

class RateLimitedError extends Error {}

let lastOrsCall = 0;

// Alle Aufrufe mit Abstand, damit das Minutenlimit nicht greift.
// Wirft RateLimitedError, wenn OpenRouteService trotzdem bremst.
async function orsPost(url: string, body: unknown) {
  const wait = lastOrsCall + ORS_SPACING_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastOrsCall = Date.now();

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        // OpenRouteService erwartet den Key ohne "Bearer"
        Authorization: ORS_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/geo+json, application/json",
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error("OpenRouteService nicht erreichbar:", err);
    return null;
  }

  if (response.status === 429) throw new RateLimitedError();
  // deno-lint-ignore no-explicit-any
  const data: any = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}

type DirectionsResult =
  | { kind: "ok"; parts: RoutePart[]; distanceM: number | null }
  | { kind: "no-route" }
  | { kind: "error" };

async function fetchDirections(
  start: number[],
  end: number[],
): Promise<DirectionsResult> {
  const res = await orsPost(DIRECTIONS_URL, {
    coordinates: [start, end],
    radiuses: [STATION_SNAP_RADIUS_M, STATION_SNAP_RADIUS_M],
    extra_info: ["waytype", "waycategory"],
    instructions: false,
  });
  if (!res) return { kind: "error" };

  if (!res.ok) {
    const code = res.data?.error?.code;
    // 2004: Route zu lang, 2009: keine Route (z. B. Insel ohne Autofähre),
    // 2010: kein Straßenpunkt in der Nähe
    if (code === 2004 || code === 2009 || code === 2010) {
      return { kind: "no-route" };
    }
    console.error("OpenRouteService-Fehler:", res.status, res.data);
    return { kind: "error" };
  }

  const feature = res.data?.features?.[0];
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return { kind: "no-route" };
  }

  // Schlüssel je nach Version "waytypes"/"waytype" bzw. "waycategory"
  const extras = feature.properties?.extras ?? {};
  const extra = (prefix: string) =>
    Object.entries(extras).find(([key]) => key.startsWith(prefix))?.[1] as
      | { values?: number[][] }
      | undefined;
  const parts = buildParts(
    coordinates,
    extra("waytype")?.values,
    extra("waycategor")?.values,
  );
  if (parts.length === 0) return { kind: "no-route" };
  return {
    kind: "ok",
    parts,
    distanceM: feature.properties?.summary?.distance ?? null,
  };
}

// Nächster Straßenpunkt je Ort ([lng, lat]) oder null, wenn im Umkreis keine
// Straße liegt. null als Ganzes bei einem Fehler.
async function snapLocations(
  locations: number[][],
  radius: number,
): Promise<(number[] | null)[] | null> {
  const res = await orsPost(SNAP_URL, { locations, radius });
  if (!res || !res.ok || !Array.isArray(res.data?.locations)) {
    if (res) console.error("OpenRouteService-Snap-Fehler:", res.status, res.data);
    return null;
  }
  // deno-lint-ignore no-explicit-any
  return res.data.locations.map((l: any) =>
    l && Array.isArray(l.location) ? l.location : null
  );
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
