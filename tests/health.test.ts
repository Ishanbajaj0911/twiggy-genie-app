import { expect, it } from "vitest";
import { GET } from "@/app/api/health/route";

it("reports healthy when the database answers", async () => {
  const res = await GET();
  expect([res.status, await res.json()]).toEqual([200, { status: "ok" }]);
});
