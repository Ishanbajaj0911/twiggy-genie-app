type Point = { lat: number; lng: number };

/** Delivery areas we can locate without a geocoder. The first area in each city is the default. */
export const AREAS: Record<string, Record<string, Point>> = {
  Bengaluru: { "MG Road": { lat: 12.9755, lng: 77.6068 }, Koramangala: { lat: 12.9352, lng: 77.6245 }, Malleshwaram: { lat: 13.0031, lng: 77.5643 } },
  Mumbai: { "Bandra East": { lat: 19.0607, lng: 72.8636 }, "Andheri East": { lat: 19.1136, lng: 72.8697 }, Powai: { lat: 19.1176, lng: 72.906 } },
  Delhi: { "Connaught Place": { lat: 28.6315, lng: 77.2167 }, "Karol Bagh": { lat: 28.6519, lng: 77.1909 }, "Lajpat Nagar": { lat: 28.5677, lng: 77.2433 } },
  Hyderabad: { "Banjara Hills": { lat: 17.4156, lng: 78.4347 }, Begumpet: { lat: 17.4447, lng: 78.4664 }, Charminar: { lat: 17.3616, lng: 78.4747 } },
  Chennai: { Nungambakkam: { lat: 13.0569, lng: 80.2425 }, Adyar: { lat: 13.0067, lng: 80.2572 }, "Anna Nagar": { lat: 13.085, lng: 80.2101 } },
  Pune: { "Shivajinagar": { lat: 18.5308, lng: 73.8475 }, "Koregaon Park": { lat: 18.5362, lng: 73.894 }, Kothrud: { lat: 18.5074, lng: 73.8077 } },
};
export const CITIES = Object.keys(AREAS);

const ALIASES: Record<string, string> = { bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai", poona: "Pune" };

export function resolveCity(input: string): string | undefined {
  const key = input.trim().toLowerCase();
  return ALIASES[key] ?? CITIES.find((c) => c.toLowerCase() === key);
}

export function resolveArea(city: string, area?: string) {
  const areas = AREAS[city];
  const name = area && areas[area] ? area : Object.keys(areas)[0];
  return { area: name, ...areas[name] };
}

const ROAD_FACTOR = 1.3; // roads are longer than a straight line
const SPEED_KMH = 25; // average scooter speed in city traffic

export function travelMinutes(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(h));
  return Math.max(1, Math.ceil(((km * ROAD_FACTOR) / SPEED_KMH) * 60));
}
