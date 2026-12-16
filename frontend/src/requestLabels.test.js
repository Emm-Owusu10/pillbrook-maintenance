import { describe, expect, it } from "vitest";

import { LIMITS, PRIORITIES, priorityLabel, statusLabel } from "./requestLabels.js";

describe("request labels", () => {
  it("offers three priorities, lowest first, each with a plain meaning", () => {
    expect(PRIORITIES.map((item) => item.value)).toEqual(["low", "medium", "high"]);
    expect(PRIORITIES.map((item) => item.label)).toEqual(["Low", "Medium", "High"]);
    expect(PRIORITIES.every((item) => item.meaning.length > 0)).toBe(true);
  });

  it("names every status in plain words, and passes an unknown one through", () => {
    expect(["open", "in_progress", "fixed", "completed", "closed"].map(statusLabel)).toEqual([
      "Open",
      "In progress",
      "Fixed",
      "Completed",
      "Closed",
    ]);
    expect(statusLabel("something_new")).toBe("something_new");
  });

  it("names the priorities and holds the same limits as the server", () => {
    expect(priorityLabel("medium")).toBe("Medium");
    expect(priorityLabel("urgent")).toBe("urgent");
    expect(LIMITS).toEqual({ title: 100, description: 2000, location: 100 });
  });
});