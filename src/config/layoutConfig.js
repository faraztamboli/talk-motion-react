// Enter the pathname of the pages in which you want header and siderbar (LOWERCASE)
const noAuthLayoutPages = [
  "", // home route
  "dashboard",
  "converter",
  "trainer",
  "trainer/collect",
  "trainer/train",
  "trainer/upload",
  "models",
  "profile",
  "my-models",
  "setting",
  "my-subscriptions",
  "uploadvideo",
  "video-subtitles",
  "store",
  "courses",
  "classrooms",
  "classroom",
  "staff-rooms",
  // TalkMotion 2.0 Conversation Mode (signed-in owner). Guest pages (/join, /c) render
  // without app chrome on purpose: the person joining may have no account.
  "conversation",
  // Doc 14 pages, and account pages linked from the sidebar. navigation.test.jsx checks
  // that every sidebar link and Home card lands on a page listed here.
  "explain",
  "learn",
  "locations",
  "admin",
  // Sign experts record the words the avatar spells.
  "signs-to-record",
];

// First path segments of pages that work without the RemotePy socket (they use the
// TalkMotion 2.0 API instead).
// explain, learn, locations and admin only call the API; before they were listed here they
// showed a spinner (or "server unavailable") whenever the classic socket was slow or down.
const remotePyOptionalPages = ["conversation", "join", "c", "explain", "learn", "locations", "admin"];

function isRemotePyOptionalPath(pathname = "") {
  const first = (pathname.split("/")[1] || "").toLowerCase();
  return remotePyOptionalPages.includes(first);
}

export { remotePyOptionalPages, isRemotePyOptionalPath };

export { noAuthLayoutPages };
