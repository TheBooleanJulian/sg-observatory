import { describe, expect, it } from "vitest";
import { segments, yDomain } from "./HistoryChart";

describe("history chart", () => {
  it("breaks the line where readings are missing", () => {
    expect(segments([[0, 1], [5, 2], [60, 3]], 30)).toEqual([[[0, 1], [5, 2]], [[60, 3]]]);
  });
  it("frames values on round limits and never collapses", () => {
    expect(yDomain([26.4, 31.2], false)).toEqual([26, 32]);
    expect(yDomain([0, 0], true)).toEqual([0, 1]);
    expect(yDomain([22, 48], true)).toEqual([0, 50]);
  });
});
