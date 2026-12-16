import { describe, expect, it } from "vitest";
import { getContrastRatio, meetsContrastStandard } from "./contrastChecker";
import * as a11y from "./accessibility";

describe("contrast helper", () => {
  it("measures the WCAG ratio of two colours", () => {
    expect(getContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(getContrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  it("reads 3-digit colours as their 6-digit form", () => {
    expect(getContrastRatio("#fff", "#000")).toBeCloseTo(21, 5);
    expect(getContrastRatio("#06c", "#ffffff")).toBeCloseTo(getContrastRatio("#0066cc", "#ffffff"), 10);
  });

  it("applies the AA and AAA minimums, with the large-text exception", () => {
    expect(meetsContrastStandard("#767676", "#ffffff")).toBe(true); // 4.54:1
    expect(meetsContrastStandard("#777777", "#ffffff")).toBe(false); // 4.48:1
    expect(meetsContrastStandard("#777777", "#ffffff", "AA", true)).toBe(true);
    expect(meetsContrastStandard("#595959", "#ffffff", "AAA")).toBe(true); // 7.0:1
  });

  it("is the one implementation (utils/accessibility re-exports it)", () => {
    expect(a11y.getContrastRatio).toBe(getContrastRatio);
    expect(a11y.meetsContrastStandard).toBe(meetsContrastStandard);
  });
});
