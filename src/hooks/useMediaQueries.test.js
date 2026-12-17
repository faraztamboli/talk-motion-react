import { describe, expect, it } from "vitest";
import { sidebarWidth } from "./useMediaQueries";

describe("sidebarWidth (T-1: the sidebar grows with the text)", () => {
  it("is 200 px at the default 16 px text, and never narrower", () => {
    expect(sidebarWidth(16)).toBe(200);
    expect(sidebarWidth(14.4)).toBe(200);
  });
  it("grows with larger text: Extra large (20.8 px) and a 24 px browser font", () => {
    expect(sidebarWidth(20.8)).toBe(260);
    expect(sidebarWidth(24)).toBe(300);
  });
  it("stops at 320 px so the page keeps its room", () => {
    expect(sidebarWidth(32)).toBe(320);
  });
});
