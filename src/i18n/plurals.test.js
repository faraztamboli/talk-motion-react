import { describe, it, expect, afterEach } from "vitest";
import i18n from "./config";

// Count labels pass the plural as the default text and the singular as defaultValue_one, e.g.
// t("teach.courses.videos", "{{count}} videos", { count, defaultValue_one: "{{count}} video" }).
// This relies on i18next's v4 plural handling; a config change such as compatibilityJSON "v3"
// would bring back "1 videos".
const label = (count) =>
  i18n.t("teach.courses.videos.pluralTest", "{{count}} videos", { count, defaultValue_one: "{{count}} video" });

describe("count labels", () => {
  afterEach(() => i18n.changeLanguage("en"));

  it("use the singular for one and the plural otherwise", async () => {
    await i18n.changeLanguage("en");
    expect(label(0)).toBe("0 videos");
    expect(label(1)).toBe("1 video");
    expect(label(2)).toBe("2 videos");
  });

  it("still read correctly when another language has no translation for the label", async () => {
    await i18n.changeLanguage("es");
    expect(label(1)).toBe("1 video");
    expect(label(3)).toBe("3 videos");
  });
});
