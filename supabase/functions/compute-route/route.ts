// Reine Hilfsfunktionen (ohne Netzwerk), damit sie sich lokal testen lassen.

export type LatLng = [number, number];
export type RouteMode = "road" | "ferry" | "direct";
export type RoutePart = { mode: RouteMode; coords: LatLng[] };

export type Station = {
  id: string;
  latitude: number;
  longitude: number;
};

export type StoredRoute = {
  from_entry_id: string;
  to_entry_id: string;
  from_lat: number;
  from_lng: number;
  to_lat: number;
  to_lng: number;
  parts?: RoutePart[];
};

// OpenRouteService "waytype" 9 = Fähre
const ORS_WAYTYPE_FERRY = 9;
// OpenRouteService "waycategory": Bit 8 = Fähre
const ORS_WAYCATEGORY_FERRY = 8;

// ~10 m: genug Detail für die Karte, aber deutlich weniger Punkte
const SIMPLIFY_TOLERANCE_DEG = 0.0001;

export function pairKey(fromId: string, toId: string) {
  return `${fromId}>${toId}`;
}

// Ist der gespeicherte Abschnitt noch mit den aktuellen Koordinaten gerechnet?
export function routeMatches(
  route: StoredRoute,
  from: Station,
  to: Station,
): boolean {
  return (
    String(route.from_entry_id) === String(from.id) &&
    String(route.to_entry_id) === String(to.id) &&
    route.from_lat === from.latitude &&
    route.from_lng === from.longitude &&
    route.to_lat === to.latitude &&
    route.to_lng === to.longitude
  );
}

// Teilt die Antwort von OpenRouteService in Straßen- und Fährstücke.
// coordinates: GeoJSON [lng, lat]; waytypes/waycategories: Extra-Infos als
// [[vonIndex, bisIndex, wert], ...]. Fähre = waytype 9 oder Bit 8 in
// waycategory (Fähren haben je nach OSM-Daten nicht immer waytype 9).
export function buildParts(
  coordinates: number[][],
  waytypes: number[][] | undefined,
  waycategories?: number[][] | undefined,
): RoutePart[] {
  const points: LatLng[] = coordinates.map(([lng, lat]) => [lat, lng]);
  if (points.length < 2) return [];

  // ferry[i] gilt für die Strecke von Punkt i nach Punkt i + 1
  const ferry = new Array<boolean>(points.length - 1).fill(false);
  const mark = (values: number[][] | undefined, isFerry: (v: number) => boolean) => {
    for (const [from, to, value] of values ?? []) {
      if (!isFerry(value)) continue;
      for (let i = from; i < to && i < ferry.length; i++) ferry[i] = true;
    }
  };
  mark(waytypes, (v) => v === ORS_WAYTYPE_FERRY);
  mark(waycategories, (v) => (v & ORS_WAYCATEGORY_FERRY) !== 0);

  const ranges: { mode: RouteMode; from: number; to: number }[] = [];
  ferry.forEach((isFerry, i) => {
    const mode: RouteMode = isFerry ? "ferry" : "road";
    const last = ranges[ranges.length - 1];
    if (last && last.mode === mode) last.to = i + 1;
    else ranges.push({ mode, from: i, to: i + 1 });
  });

  return ranges
    .map(({ mode, from, to }) => ({
      mode,
      coords: simplify(points.slice(from, to + 1)).map(roundLatLng),
    }))
    .filter((part) => part.coords.length >= 2);
}

export function directPart(from: Station, to: Station): RoutePart[] {
  return [
    {
      mode: "direct",
      coords: [
        roundLatLng([from.latitude, from.longitude]),
        roundLatLng([to.latitude, to.longitude]),
      ],
    },
  ];
}

export function roundLatLng([lat, lng]: LatLng): LatLng {
  return [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5];
}

// Douglas-Peucker (iterativ, damit lange Routen keinen tiefen Stack brauchen)
export function simplify(
  points: LatLng[],
  tolerance = SIMPLIFY_TOLERANCE_DEG,
): LatLng[] {
  if (points.length <= 2) return points;

  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = segmentDistance(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist > tolerance) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  return points.filter((_, i) => keep[i] === 1);
}

function segmentDistance(p: LatLng, a: LatLng, b: LatLng) {
  const dx = b[1] - a[1];
  const dy = b[0] - a[0];
  if (dx === 0 && dy === 0) return Math.hypot(p[1] - a[1], p[0] - a[0]);
  const t = Math.max(
    0,
    Math.min(1, ((p[1] - a[1]) * dx + (p[0] - a[0]) * dy) / (dx * dx + dy * dy)),
  );
  return Math.hypot(p[1] - (a[1] + t * dx), p[0] - (a[0] + t * dy));
}

// Punkte gleichmäßig auf der Luftlinie zwischen zwei Stationen (ohne die
// Stationen selbst), als [lng, lat] für OpenRouteService.
export function samplesBetween(from: Station, to: Station, count: number) {
  const points: number[][] = [];
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    points.push([
      from.longitude + (to.longitude - from.longitude) * t,
      from.latitude + (to.latitude - from.latitude) * t,
    ]);
  }
  return points;
}

// land[i] = Stichprobe i (auf der Luftlinie von der Start- zur Zielstation)
// liegt an einer Straße. Liefert mögliche Küstenpunkte für die Überfahrt:
// - fromCandidates: letzte Straße vor einem Wasserstück, das Wasserstück
//   direkt vor dem Ziel zuerst (Anreise zu einer Insel: möglichst weit
//   fahren, erst kurz vor der Insel übersetzen)
// - toCandidates: erste Straße nach einem Wasserstück, das Wasserstück direkt
//   hinter dem Start zuerst (Abreise von einer Insel: auf kürzestem Weg
//   zurück ans Festland, dann fahren)
// Welche davon per Auto erreichbar sind, prüft die Edge Function.
// null = kein Wasser gefunden.
export function findCoasts(
  land: boolean[],
): { fromCandidates: number[]; toCandidates: number[] } | null {
  if (!land.includes(false)) return null;

  const fromCandidates: number[] = [];
  const toCandidates: number[] = [];
  for (let i = 1; i < land.length; i++) {
    // Beginn eines Wasserstücks: davor liegt Land
    if (!land[i] && land[i - 1]) fromCandidates.unshift(i - 1);
    // Ende eines Wasserstücks: danach liegt Land
    if (land[i] && !land[i - 1]) toCandidates.push(i);
  }
  return { fromCandidates, toCandidates };
}

// Bekannte Autofähren, die OpenRouteService nicht routet. ports: [lat, lng]
// der Terminals, path: ungefährer Kurs von ports[0] nach ports[1].
export type KnownFerry = { name: string; ports: [LatLng, LatLng]; path: LatLng[] };

export const KNOWN_FERRIES: KnownFerry[] = [
  {
    // Interislander/Bluebridge: Wellington - Picton (durch den Tory Channel)
    name: "Cook Strait",
    ports: [
      [-41.2615, 174.789],
      [-41.2845, 174.006],
    ],
    path: [
      [-41.2615, 174.789],
      [-41.29, 174.815],
      [-41.33, 174.835],
      [-41.365, 174.835],
      [-41.385, 174.75],
      [-41.36, 174.6],
      [-41.31, 174.47],
      [-41.208, 174.325],
      [-41.218, 174.27],
      [-41.225, 174.21],
      [-41.215, 174.16],
      [-41.205, 174.125],
      [-41.235, 174.075],
      [-41.265, 174.03],
      [-41.2845, 174.006],
    ],
  },
  {
    // South Sea Cruises u. a.: Port Denarau - Malolo Lailai (Musket Cove)
    name: "Denarau - Malolo Lailai",
    ports: [
      [-17.7735, 177.383],
      [-17.768, 177.188],
    ],
    path: [
      [-17.7735, 177.383],
      [-17.768, 177.36],
      [-17.76, 177.33],
      [-17.752, 177.27],
      [-17.755, 177.225],
      [-17.758, 177.205],
      [-17.768, 177.188],
    ],
  },
];

// Passende bekannte Fähre für einen Abschnitt: der eine Hafen liegt näher an
// der Startstation, der andere näher am Ziel (Fahrtrichtung beachtet).
export function ferryCandidates(from: Station, to: Station) {
  const a: LatLng = [from.latitude, from.longitude];
  const b: LatLng = [to.latitude, to.longitude];
  const result: { start: LatLng; end: LatLng; path: LatLng[]; cost: number }[] = [];
  for (const ferry of KNOWN_FERRIES) {
    const [p0, p1] = ferry.ports;
    const forward = distanceM(a, p0) + distanceM(p1, b);
    const backward = distanceM(a, p1) + distanceM(p0, b);
    const direct = distanceM(a, b);
    const isForward = forward <= backward;
    const cost = Math.min(forward, backward);
    // Fähre nur, wenn sie kein großer Umweg ist und beide Häfen jeweils
    // näher an "ihrer" Station liegen als die Stationen beieinander
    const [start, end] = isForward ? [p0, p1] : [p1, p0];
    if (cost > direct * 1.5 + 50_000) continue;
    if (distanceM(a, start) >= direct || distanceM(end, b) >= direct) continue;
    result.push(
      isForward
        ? { start: p0, end: p1, path: ferry.path, cost }
        : { start: p1, end: p0, path: [...ferry.path].reverse(), cost },
    );
  }
  return result.sort((x, y) => x.cost - y.cost);
}

export function distanceM(a: LatLng, b: LatLng) {
  const k = Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
  return Math.hypot(b[0] - a[0], (b[1] - a[1]) * k) * 111_320;
}

// Kürzester Abstand (Meter, Näherung) eines Punktes zu einer Route und die
// Stelle, an der die Route dort geteilt wird.
export function splitRouteAt(
  parts: RoutePart[],
  point: LatLng,
): { before: RoutePart[]; after: RoutePart[]; at: LatLng; distanceM: number } | null {
  let best: { p: number; i: number; q: LatLng; d: number } | null = null;
  parts.forEach((part, p) => {
    for (let i = 0; i < part.coords.length - 1; i++) {
      const { q, d } = projectMeters(point, part.coords[i], part.coords[i + 1]);
      if (!best || d < best.d) best = { p, i, q, d };
    }
  });
  if (!best) return null;
  const { p, i, q, d } = best as { p: number; i: number; q: LatLng; d: number };
  const at = roundLatLng(q);
  const part = parts[p];
  const before: RoutePart[] = [
    ...parts.slice(0, p),
    { mode: part.mode, coords: [...part.coords.slice(0, i + 1), at] },
  ].filter((x) => x.coords.length >= 2);
  const after: RoutePart[] = [
    { mode: part.mode, coords: [at, ...part.coords.slice(i + 1)] },
    ...parts.slice(p + 1),
  ].filter((x) => x.coords.length >= 2);
  return { before, after, at, distanceM: d };
}

function projectMeters(p: LatLng, a: LatLng, b: LatLng): { q: LatLng; d: number } {
  const k = Math.cos((p[0] * Math.PI) / 180);
  const ax = a[1] * k, ay = a[0], bx = b[1] * k, by = b[0], px = p[1] * k, py = p[0];
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  const qx = ax + t * dx, qy = ay + t * dy;
  const d = Math.hypot(px - qx, py - qy) * 111_320;
  return { q: [qy, qx / k], d };
}
