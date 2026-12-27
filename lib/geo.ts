type Point = { lat: number; lng: number };

/** Delivery areas we can locate without a geocoder. Locations are approximate. The first area in each city is the default. */
export const AREAS: Record<string, Record<string, Point>> = {
  Bengaluru: { "MG Road": { lat: 12.9755, lng: 77.6068 }, Koramangala: { lat: 12.9352, lng: 77.6245 }, Malleshwaram: { lat: 13.0031, lng: 77.5643 },
    Indiranagar: { lat: 12.9784, lng: 77.6408 }, "HSR Layout": { lat: 12.9116, lng: 77.6389 }, Jayanagar: { lat: 12.9299, lng: 77.5826 }, "JP Nagar": { lat: 12.9063, lng: 77.5857 }, "BTM Layout": { lat: 12.9166, lng: 77.6101 }, Whitefield: { lat: 12.9698, lng: 77.7500 }, Marathahalli: { lat: 12.9569, lng: 77.7011 }, "Electronic City": { lat: 12.8452, lng: 77.6602 }, Hebbal: { lat: 13.0358, lng: 77.5970 },
  },
  Mumbai: { "Bandra East": { lat: 19.0607, lng: 72.8636 }, "Andheri East": { lat: 19.1136, lng: 72.8697 }, Powai: { lat: 19.1176, lng: 72.906 },
    "Bandra West": { lat: 19.0596, lng: 72.8295 }, "Andheri West": { lat: 19.1364, lng: 72.8296 }, Juhu: { lat: 19.1075, lng: 72.8263 }, Dadar: { lat: 19.0178, lng: 72.8478 }, "Lower Parel": { lat: 18.9953, lng: 72.8300 }, Colaba: { lat: 18.9067, lng: 72.8147 }, Goregaon: { lat: 19.1663, lng: 72.8526 }, Borivali: { lat: 19.2307, lng: 72.8567 }, Chembur: { lat: 19.0522, lng: 72.9005 },
  },
  Delhi: { "Connaught Place": { lat: 28.6315, lng: 77.2167 }, "Karol Bagh": { lat: 28.6519, lng: 77.1909 }, "Lajpat Nagar": { lat: 28.5677, lng: 77.2433 },
    "Hauz Khas": { lat: 28.5494, lng: 77.2001 }, Saket: { lat: 28.5245, lng: 77.2066 }, "Greater Kailash": { lat: 28.5482, lng: 77.2380 }, "Vasant Kunj": { lat: 28.52, lng: 77.1587 }, Dwarka: { lat: 28.5921, lng: 77.0460 }, Rohini: { lat: 28.7495, lng: 77.0565 }, Pitampura: { lat: 28.699, lng: 77.1384 }, Janakpuri: { lat: 28.6219, lng: 77.0878 }, "Mayur Vihar": { lat: 28.609, lng: 77.2950 },
  },
  Hyderabad: { "Banjara Hills": { lat: 17.4156, lng: 78.4347 }, Begumpet: { lat: 17.4447, lng: 78.4664 }, Charminar: { lat: 17.3616, lng: 78.4747 },
    "Jubilee Hills": { lat: 17.4326, lng: 78.4071 }, Madhapur: { lat: 17.4483, lng: 78.3915 }, Gachibowli: { lat: 17.4401, lng: 78.3489 }, Kondapur: { lat: 17.4699, lng: 78.3578 }, Kukatpally: { lat: 17.4948, lng: 78.3996 }, Ameerpet: { lat: 17.4375, lng: 78.4483 }, Secunderabad: { lat: 17.4399, lng: 78.4983 }, Dilsukhnagar: { lat: 17.3688, lng: 78.5247 }, Uppal: { lat: 17.4058, lng: 78.5591 },
  },
  Chennai: { Nungambakkam: { lat: 13.0569, lng: 80.2425 }, Adyar: { lat: 13.0067, lng: 80.2572 }, "Anna Nagar": { lat: 13.085, lng: 80.2101 },
    "T Nagar": { lat: 13.0418, lng: 80.2341 }, Mylapore: { lat: 13.0368, lng: 80.2676 }, Velachery: { lat: 12.9815, lng: 80.2180 }, Guindy: { lat: 13.0067, lng: 80.2206 }, Porur: { lat: 13.0382, lng: 80.1565 }, Kodambakkam: { lat: 13.0521, lng: 80.2255 }, Thiruvanmiyur: { lat: 12.983, lng: 80.2594 }, Sholinganallur: { lat: 12.901, lng: 80.2279 }, Tambaram: { lat: 12.9249, lng: 80.1000 },
  },
  Pune: { "Shivajinagar": { lat: 18.5308, lng: 73.8475 }, "Koregaon Park": { lat: 18.5362, lng: 73.894 }, Kothrud: { lat: 18.5074, lng: 73.8077 },
    "Viman Nagar": { lat: 18.5679, lng: 73.9143 }, "Kalyani Nagar": { lat: 18.5463, lng: 73.9033 }, Kharadi: { lat: 18.5515, lng: 73.9348 }, Hadapsar: { lat: 18.5089, lng: 73.9260 }, Baner: { lat: 18.559, lng: 73.7868 }, Aundh: { lat: 18.558, lng: 73.8075 }, Wakad: { lat: 18.5987, lng: 73.7688 }, Hinjewadi: { lat: 18.5913, lng: 73.7389 }, Camp: { lat: 18.5122, lng: 73.8797 },
  },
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
