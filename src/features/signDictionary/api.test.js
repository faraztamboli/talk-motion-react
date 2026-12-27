import { expect, it, vi } from "vitest";
import { answerPermission, replaceVideo, reviewRecording } from "./api";

const http = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("../../api/http", () => http);

// What the pages' tests cannot see, because they replace this file.
it("another video is sent with the statement about who is in it", () => {
  replaceVideo("r1", 8);
  expect(http.apiFetch).toHaveBeenLastCalledWith("/signs/mine/r1/video", { method: "PUT", body: { video_id: 8, statement: true } });
});

it("an answer is sent with the wording that was on the screen, and a decision with the version that was seen", () => {
  answerPermission("r1", "dictionary", false, "w-1");
  expect(http.apiFetch).toHaveBeenLastCalledWith("/signs/mine/r1/permission", { method: "PUT", body: { permission: "dictionary", granted: false, wording: "w-1" } });
  reviewRecording("r1", 3, "approved");
  expect(http.apiFetch).toHaveBeenLastCalledWith("/signs/recordings/r1/review", { method: "POST", body: { version: 3, decision: "approved", note: "" } });
});
