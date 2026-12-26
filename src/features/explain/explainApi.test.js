/**
 * What "Understand a document" asks the server for (Deaf-first WP14). The page's own tests stand
 * in for this file, so a request sent to the wrong place was not seen by them (REVIEW-R65,
 * R65-T2: a page that is only to be read was sent to be explained).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { askAboutDocument, explainPhoto, explainText, getExplainInfo, readPage } from "./api";

const http = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("../../api/http", () => http);

const sent = () => {
  const [path, options] = http.apiFetch.mock.calls.at(-1);
  const form = options?.body instanceof FormData ? options.body : null;
  return { path, method: options?.method, timeoutMs: options?.timeoutMs, form, fields: form ? [...form.keys()] : null, body: form ? null : options?.body };
};
const photo = (name) => new File(["x"], name, { type: "image/jpeg" });

beforeEach(() => {
  http.apiFetch.mockReset();
  http.apiFetch.mockResolvedValue({});
});

describe("what is asked of the server", () => {
  it("who a document is sent to is asked without sending anything", async () => {
    await getExplainInfo();
    expect(http.apiFetch).toHaveBeenCalledTimes(1);
    expect(http.apiFetch).toHaveBeenCalledWith("/language/explain/info");
  });

  it("a page that is only to be read goes to the reading place, as a picture, and nowhere else", async () => {
    const page = photo("page-2.jpg");
    await readPage(page);
    const asked = sent();
    expect(asked).toMatchObject({ path: "/language/explain/read", method: "POST", timeoutMs: 60000 });
    expect(asked.fields).toEqual(["image"]);
    expect(asked.form.get("image").name).toBe("page-2.jpg");
    expect(http.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("one photo to explain goes to the explaining place, as a picture and no text", async () => {
    await explainPhoto(photo("letter.jpg"));
    const asked = sent();
    expect(asked).toMatchObject({ path: "/language/explain", method: "POST", timeoutMs: 60000 });
    expect(asked.fields).toEqual(["image"]);
    expect(asked.form.get("image").name).toBe("letter.jpg");
  });

  it("a picture without a name is sent with one, so the server takes it as a file", async () => {
    await explainPhoto(new Blob(["x"], { type: "image/jpeg" }));
    expect(sent().form.get("image").name).toBe("document.jpg");
    await readPage(new Blob(["x"], { type: "image/jpeg" }));
    expect(sent().form.get("image").name).toBe("document.jpg");
  });

  it("text to explain goes to the explaining place, as text and no picture, exactly as given", async () => {
    await explainText("Your balance of $42.10\nis due December 5.");
    const asked = sent();
    expect(asked).toMatchObject({ path: "/language/explain", method: "POST", timeoutMs: 60000 });
    expect(asked.fields).toEqual(["text"]);
    expect(asked.form.get("text")).toBe("Your balance of $42.10\nis due December 5.");
  });

  it("a question goes with the document's text, so the server has to keep nothing", async () => {
    await askAboutDocument("Your balance is due.", "When?");
    expect(sent()).toMatchObject({
      path: "/language/explain/ask",
      method: "POST",
      timeoutMs: 60000,
      body: { document_text: "Your balance is due.", question: "When?" },
    });
  });

  it("each gives back what the server answered", async () => {
    http.apiFetch.mockResolvedValueOnce({ text: "Dear Dana", unreadable: null, model: "m" });
    expect(await readPage(photo("p.jpg"))).toEqual({ text: "Dear Dana", unreadable: null, model: "m" });
    http.apiFetch.mockResolvedValueOnce({ answer: "Friday", check_state: "compared" });
    expect(await askAboutDocument("t", "q")).toEqual({ answer: "Friday", check_state: "compared" });
  });
});
