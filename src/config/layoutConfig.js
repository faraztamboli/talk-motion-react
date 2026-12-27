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
  // Deaf-first WP4: the destination hub pages (flag `destinations`).
  "communicate",
  "learning",
  "community",
  "me",
  // Deaf-first WP8: Show text (flag `show_text`).
  "show",
  // Deaf-first WP9: the phrase board's own page (flag `phrase_board`).
  "phrases",
  // Deaf-first WP10: the Communication Pass (flag `communication_pass`).
  "pass",
];

// Pages that work without the RemotePy socket (they use the TalkMotion 2.0 API, or only this
// device): a first path segment, or a longer path ("me/accessibility") for that page and below.
// explain, learn, locations and admin only call the API; before they were listed here they
// showed a spinner (or "server unavailable") whenever the classic socket was slow or down.
const remotePyOptionalPages = [
  "conversation",
  "join",
  "c",
  "explain",
  "learn",
  "locations",
  "admin",
  "me/accessibility",
  // Show text asks the server for nothing itself (the app around it still opens its usual
  // connection once when there is a network: R43-W2).
  "show",
  // The phrase board asks the API only.
  "phrases",
  // The Communication Pass asks the API only.
  "pass",
  // Deaf-first WP13: the privacy page asks the API only.
  "me/privacy",
  // Deaf-first WP22: the community asks the API only (the list of a person's own videos is left out
  // while the classic connection is not there).
  "community/posts",
  "community/moderate",
];

function isRemotePyOptionalPath(pathname = "") {
  const path = pathname.replace(/^\/+/, "").toLowerCase();
  const first = path.split("/")[0] || "";
  return remotePyOptionalPages.some((page) =>
    page.includes("/") ? path === page || path.startsWith(`${page}/`) : first === page
  );
}

export { remotePyOptionalPages, isRemotePyOptionalPath };

export { noAuthLayoutPages };
