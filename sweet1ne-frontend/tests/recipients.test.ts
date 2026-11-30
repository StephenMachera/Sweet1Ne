import { describe, expect, it } from "vitest";
import { filterRecipients, withAll } from "@/lib/recipients";

const people = [
  { id: "1", email: "ann@example.com", source: "website", in_audience: false },
  { id: "2", email: "ben@example.com", source: "qr", in_audience: true },
  { id: "3", email: "cat@sweet.test", source: "qr", in_audience: true },
];
const label = (s: string) => (s === "qr" ? "Table QR" : s);

describe("filterRecipients", () => {
  it("returns everyone for a blank search", () => {
    expect(filterRecipients(people, "  ", label)).toHaveLength(3);
  });

  it("matches the email or the readable source, whatever the capitals", () => {
    expect(filterRecipients(people, "ANN@", label).map((p) => p.id)).toEqual(["1"]);
    expect(filterRecipients(people, "table", label).map((p) => p.id)).toEqual(["2", "3"]);
  });
});

describe("withAll", () => {
  it("adds and removes only the given people", () => {
    const some = withAll(new Set(["1"]), people.slice(1), true);
    expect([...some].sort()).toEqual(["1", "2", "3"]);
    expect([...withAll(some, people.slice(1), false)]).toEqual(["1"]);
  });
});
