import { describe, expect, it } from "vitest";
import { isRemotePyOptionalPath } from "./layoutConfig";

describe("pages that never wait for the classic socket", () => {
  it.each(["/conversation", "/join", "/c/ABC123", "/explain", "/learn", "/locations/7", "/admin/analytics", "/community/posts", "/community/posts/p1", "/community/moderate"])(
    "%s renders without RemotePy",
    (path) => expect(isRemotePyOptionalPath(path)).toBe(true)
  );

  it.each(["/", "/dashboard", "/converter", "/classrooms", "/video-subtitles/mylibrary", "/models", "/community"])(
    "%s still waits for RemotePy",
    (path) => expect(isRemotePyOptionalPath(path)).toBe(false)
  );
});
