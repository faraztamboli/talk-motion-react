/**
 * What the privacy page asks the server for, and what it reports about the copy of my data
 * (Deaf-first WP13). The page's own tests stand in for this file (REVIEW-R63, R63-T2: a copy that
 * never said older conversations were left out was not seen by them).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadMyData, fetchMyData, getPrivacy, requestAccountDeletion, setKeepDays, withdrawAccountDeletion } from "./api";

const http = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("../../api/http", () => http);

let saved;
let click;
const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

beforeEach(() => {
  http.apiFetch.mockReset();
  saved = [];
  URL.createObjectURL = vi.fn((blob) => {
    saved.push(blob);
    return "blob:copy";
  });
  URL.revokeObjectURL = vi.fn();
  click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function clicked() {
    saved.push({ href: this.href, name: this.download });
  });
});
afterEach(() => {
  click.mockRestore();
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

const text = (blob) =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(blob);
  });

describe("the copy of my data", () => {
  it("is asked for once, with time to build it, and saved on this device as the server gave it", async () => {
    const copy = { made_at: "2026-12-26T10:00:00Z", conversations: [{ id: "c1" }, { id: "c2" }] };
    http.apiFetch.mockResolvedValueOnce(copy);
    const out = await downloadMyData();
    expect(http.apiFetch).toHaveBeenCalledTimes(1);
    expect(http.apiFetch).toHaveBeenCalledWith("/me/privacy/export", { timeoutMs: 60000 });
    expect(out).toEqual({ conversations: 2, leftOut: false });
    const [blob, link] = saved;
    expect(blob.type).toBe("application/json");
    expect(JSON.parse(await text(blob))).toEqual(copy);
    expect(link.href).toBe("blob:copy");
    expect(link.name).toMatch(/^talkmotion-my-data-\d{4}-\d{2}-\d{2}\.json$/);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:copy");
  });

  it("says when the server left older conversations out, and only then", async () => {
    http.apiFetch.mockResolvedValueOnce({ conversations: [{ id: "c1" }], conversations_left_out_because_there_are_too_many: true });
    expect(await downloadMyData()).toEqual({ conversations: 1, leftOut: true });
    http.apiFetch.mockResolvedValueOnce({ conversations: [{ id: "c1" }], conversations_left_out_because_there_are_too_many: false });
    expect(await downloadMyData()).toEqual({ conversations: 1, leftOut: false });
    http.apiFetch.mockResolvedValueOnce({ conversations: [] });
    expect(await downloadMyData()).toEqual({ conversations: 0, leftOut: false });
    http.apiFetch.mockResolvedValueOnce({});
    expect(await downloadMyData()).toEqual({ conversations: 0, leftOut: false });
  });

  it("saves nothing when the server refuses", async () => {
    http.apiFetch.mockRejectedValueOnce(new Error("Too many copies in an hour, try again later"));
    await expect(downloadMyData()).rejects.toThrow("Too many copies");
    expect(saved).toEqual([]);
  });

  it("fetchMyData gives the copy itself", async () => {
    http.apiFetch.mockResolvedValueOnce({ conversations: [] });
    expect(await fetchMyData()).toEqual({ conversations: [] });
  });
});

describe("the other requests of the privacy page", () => {
  it("each goes to its own place with its own method", async () => {
    http.apiFetch.mockResolvedValue({});
    await getPrivacy();
    expect(http.apiFetch).toHaveBeenLastCalledWith("/me/privacy");
    await setKeepDays(90);
    expect(http.apiFetch).toHaveBeenLastCalledWith("/me/privacy", { method: "PUT", body: { keep_conversations_days: 90 } });
    await setKeepDays(null);
    expect(http.apiFetch).toHaveBeenLastCalledWith("/me/privacy", { method: "PUT", body: { keep_conversations_days: null } });
    await requestAccountDeletion();
    expect(http.apiFetch).toHaveBeenLastCalledWith("/me/privacy/deletion-request", { method: "POST" });
    await withdrawAccountDeletion();
    expect(http.apiFetch).toHaveBeenLastCalledWith("/me/privacy/deletion-request", { method: "DELETE" });
  });
});
