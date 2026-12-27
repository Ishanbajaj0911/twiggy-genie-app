import { expect, it } from "vitest";
import { AREAS, resolveArea, travelMinutes } from "@/lib/geo";

it("places every area inside its own city", () => {
  for (const [city, areas] of Object.entries(AREAS)) {
    const [centre, ...rest] = Object.values(areas);
    expect(new Set([centre, ...rest].map((p) => `${p.lat},${p.lng}`)).size, city).toBe(rest.length + 1);
    for (const [name, point] of Object.entries(areas)) expect(travelMinutes(centre, point), `${name}, ${city}`).toBeLessThan(80); // about 25 km
  }
  expect(resolveArea("Bengaluru").area).toBe("MG Road"); // the default must not move
  expect(resolveArea("Bengaluru", "Indiranagar").area).toBe("Indiranagar");
});
