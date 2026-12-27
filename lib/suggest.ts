import type { User } from "./auth";
import { searchRestaurants } from "./commerce";
import { AREAS } from "./geo";

type Weather = { temperature_c: number; raining: boolean };
const HOT = 32;
const COLD = 18;

const BY_TIME = {
  breakfast: ["Idli Sambar", "Masala Dosa", "Aloo Paratha", "Rava Upma"],
  lunch: ["Veg Thali", "Veg Dum Biryani", "Paneer Biryani", "Chole Bhature"],
  "evening snack": ["Vada Pav", "Pani Puri", "Bhel Puri", "Dabeli"],
  dinner: ["Paneer Butter Masala", "Butter Chicken", "Dal Makhani", "Veg Hakka Noodles"],
  "late night": ["Millet Khichdi", "Chicken Kathi Roll", "Idli Sambar", "Gulab Jamun"],
};
const BY_WEATHER = {
  "for the rain": ["Vada Pav", "Pav Bhaji", "Veg Manchurian"],
  "for the heat": ["Fruit Custard", "Quinoa Salad", "Bhel Puri"],
  "to warm you up": ["Dal Makhani", "Schezwan Fried Rice", "Gulab Jamun"],
};

export function timeOfDay(now = new Date()): keyof typeof BY_TIME {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(now));
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "evening snack";
  return hour >= 19 && hour < 23 ? "dinner" : "late night";
}

/** Weather ideas come first, then ideas for the time of day. */
export function ideas(time: keyof typeof BY_TIME, w: Weather | null): { dish: string; reason: string }[] {
  const weather = !w ? null : w.raining ? "for the rain" : w.temperature_c >= HOT ? "for the heat" : w.temperature_c <= COLD ? "to warm you up" : null;
  const all = [
    ...(weather ? BY_WEATHER[weather].map((dish) => ({ dish, reason: `Good ${weather}` })) : []),
    ...BY_TIME[time].map((dish) => ({ dish, reason: `Good for ${time === "evening snack" ? "an evening snack" : time}` })),
  ];
  return all.filter((x, i) => all.findIndex((y) => y.dish === x.dish) === i);
}

// Open-Meteo: free, no key. We send only the city centre, never the user's address.
const cache = new Map<string, { at: number; weather: Promise<Weather | null> }>();
function weatherIn(city: string): Promise<Weather | null> {
  const hit = cache.get(city);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.weather;
  const { lat, lng } = Object.values(AREAS[city])[0];
  const weather = fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code`, { signal: AbortSignal.timeout(4000) })
    .then(async (r) => {
      const { temperature_2m: t, weather_code: code } = (await r.json()).current;
      return { temperature_c: Math.round(t), raining: (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95 };
    })
    .catch((e) => { console.error("weather lookup failed:", e.message); cache.delete(city); return null; }); // suggestions still work by time
  cache.set(city, { at: Date.now(), weather });
  return weather;
}

/** Up to four dishes that suit this moment, each available now, safe for the user and within budget. */
export async function suggestDishes(user: User) {
  const time = timeOfDay();
  const weather = await weatherIn(user.city);
  const found = await Promise.all(ideas(time, weather).map(async ({ dish, reason }) => {
    const [r] = (await searchRestaurants(user.id, { query: dish, max_price: user.budget, limit: 1 })).restaurants;
    const d = r?.dishes[0];
    return d ? [{ dish_id: d.id, name: d.name, price: d.price, restaurant: r.name, eta_minutes: d.eta_minutes, reason }] : [];
  }));
  // Strict diets can rule out every idea above, so fill up with the best-rated safe dishes nearby.
  const nearby = (await searchRestaurants(user.id, { max_price: user.budget, limit: 4 })).restaurants.map((r) => ({
    dish_id: r.dishes[0].id, name: r.dishes[0].name, price: r.dishes[0].price, restaurant: r.name, eta_minutes: r.dishes[0].eta_minutes, reason: "Highly rated near you",
  }));
  const all = [...found.flat(), ...nearby].filter((s, i, list) => list.findIndex((x) => x.name === s.name) === i);
  return { city: user.city, time_of_day: time, weather, suggestions: all.slice(0, 4) };
}
