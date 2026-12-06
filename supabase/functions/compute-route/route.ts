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
};

// OpenRouteService "waytype" 9 = Fähre
const ORS_WAYTYPE_FERRY = 9;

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
// coordinates: GeoJSON [lng, lat]; waytypes: [[vonIndex, bisIndex, typ], ...]
export function buildParts(
  coordinates: number[][],
  waytypes: number[][] | undefined,
): RoutePart[] {
  const points: LatLng[] = coordinates.map(([lng, lat]) => [lat, lng]);
  if (points.length < 2) return [];

  const ranges: { mode: RouteMode; from: number; to: number }[] = [];
  for (const [from, to, type] of waytypes ?? []) {
    const mode: RouteMode = type === ORS_WAYTYPE_FERRY ? "ferry" : "road";
    const last = ranges[ranges.length - 1];
    if (last && last.mode === mode && last.to === from) {
      last.to = to;
    } else {
      ranges.push({ mode, from, to });
    }
  }
  if (ranges.length === 0) {
    ranges.push({ mode: "road", from: 0, to: points.length - 1 });
  }

  return ranges
    .map(({ mode, from, to }) => ({
      mode,
      coords: simplify(points.slice(from, to + 1)).map(round),
    }))
    .filter((part) => part.coords.length >= 2);
}

export function directPart(from: Station, to: Station): RoutePart[] {
  return [
    {
      mode: "direct",
      coords: [
        round([from.latitude, from.longitude]),
        round([to.latitude, to.longitude]),
      ],
    },
  ];
}

function round([lat, lng]: LatLng): LatLng {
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
