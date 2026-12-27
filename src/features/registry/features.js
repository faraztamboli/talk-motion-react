/**
 * The feature registry (Deaf-first WP4): one list of everything a person can do, in plain words.
 * The launcher, Home's cards, the hub pages and (with the `destinations` flag) the sidebar and
 * phone tab bar all read it, so a feature is described once and every way of finding it agrees.
 * The classic sidebar (flag off) is still its own list, but a test holds it to this registry:
 * it may only link to features listed here, under the same flags.
 *
 * Rules:
 * - Only what exists. A feature that is not built is not listed; one behind a flag is listed
 *   with that flag and never shown while it is off (TM-INV-014: search cannot offer an action
 *   the person cannot open).
 * - `route` opens the feature itself, not a page about it. Where a setting lives inside a feature
 *   (caption size is in the conversation screen), `hint` says where, in words, and the route
 *   opens that feature.
 * - `intents` are whole sentences people say ("someone is talking to me"); `synonyms` are single
 *   words or short names. Both are matched deterministically (match.js), no AI and nothing sent
 *   anywhere.
 *
 * Fields: id, name, description, route, destination (see DESTINATIONS), icon (key in
 * launcher/icons.jsx), kind ("feature" | "setting" | "help"), flag (optional), synonyms,
 * intents, hint (optional), nav (false: not a menu item, e.g. a second way into a page the
 * menu already lists), menu (optional: the name for the narrow desktop menu, the same words with
 * a soft hyphen where a long word may break), home (optional: Home card { order, label, hint, color }), variants
 * (optional: [{ flag, ...fields }], the fields this feature has instead while that flag is on;
 * the first variant whose flag is on wins. See resolveFeature).
 */

/**
 * The five places everything lives. `route` is the destination's own page (a hub, or Home).
 * `tab` is a shorter name for the phone tab bar, where "Communicate" and "Community" do not fit
 * (measured: 82 and 69 px in a 58 px tab at 320 px wide). The short names are the ones today's
 * phone tabs already use (Talk, Videos). Proposed owner decision D-26.
 */
export const DESTINATIONS = [
  { id: "home", name: "Home", route: "/dashboard", icon: "home", description: "Start here." },
  {
    id: "communicate",
    name: "Communicate",
    route: "/communicate",
    tab: "Talk",
    icon: "message",
    description: "Talk with someone, have your words spoken, and understand letters and forms.",
  },
  {
    id: "learn",
    name: "Learn",
    route: "/learning",
    icon: "book",
    description: "Classrooms, courses and signs to practise.",
  },
  {
    id: "community",
    name: "Community",
    route: "/community",
    tab: "Videos",
    icon: "compass",
    description: "Videos people made and shared, and signs the community still needs.",
  },
  { id: "me", name: "Me", route: "/me", icon: "user", description: "Your account, what you pinned, and your settings." },
];

export const FEATURES = [
  // ---------------------------------------------------------------- Communicate
  {
    id: "conversation",
    name: "Talk with someone",
    description: "Live captions of what they say; type, tap a phrase or sign, and your words can be spoken.",
    route: "/conversation",
    destination: "communicate",
    icon: "message",
    kind: "feature",
    flag: "conversation_v2",
    home: {
      key: "talk",
      order: 1,
      label: "Talk with someone",
      hint: "Start a live chat. Speech becomes text, and your typing can be spoken out loud.",
      color: "#1677ff",
    },
    synonyms: ["talk", "conversation", "chat", "captions", "caption", "live", "subtitles", "transcribe", "transcript", "hearing", "speech to text"],
    intents: [
      "someone is talking to me",
      "someone is speaking to me",
      "what are they saying",
      "i cant hear them",
      "i can't hear",
      "start a conversation",
      "talk to a hearing person",
      "caption what they say",
      "turn speech into text",
    ],
  },
  {
    id: "caption-size",
    name: "Text size in conversations",
    description: "Make the words in a conversation bigger or smaller.",
    hint: "Start or open a conversation, then use Text size at the top. Your choice is remembered.",
    route: "/conversation",
    destination: "communicate",
    icon: "fontSize",
    kind: "setting",
    flag: "conversation_v2",
    synonyms: ["text size", "font size", "bigger", "larger", "smaller", "zoom", "big", "size"],
    // "make the text bigger" is the whole screen's text size (Accessibility, WP3); captions have their own size.
    intents: ["make captions bigger", "make the captions bigger", "bigger text", "i cant read the captions", "captions too small"],
    // With the Accessibility settings released (flag `preferences`, WP3) the caption size is a
    // setting on that page, for conversations and videos, so the search opens it there
    // (Journey K). Without them it is the control inside a conversation, as above.
    variants: [
      {
        flag: "preferences",
        name: "Caption size",
        description: "How large captions are in conversations and on videos.",
        hint: undefined,
        route: "/me/accessibility#caption-size",
        destination: "me",
      },
    ],
  },
  {
    id: "interpreter",
    name: "Ask for an interpreter",
    description: "Put \"I need an interpreter, please.\" in your reply, ready to show or speak.",
    hint: "In a conversation, tap Ask for an interpreter. TalkMotion does not book interpreters.",
    route: "/conversation",
    destination: "communicate",
    icon: "interpreter",
    kind: "help",
    flag: "conversation_v2",
    synonyms: ["interpreter", "interpreting", "terp", "asl interpreter", "sign language interpreter"],
    intents: ["i need an interpreter", "get an interpreter", "ask for an interpreter", "request an interpreter"],
  },
  {
    id: "speaking-for-me",
    name: "Speaking for me",
    description: "Your voice, your saved phrases and what suggestions know about you.",
    route: "/conversation/speaking",
    destination: "communicate",
    icon: "sound",
    kind: "feature",
    flag: "conversation_v2",
    synonyms: ["voice", "speak", "speech", "say", "text to speech", "tts", "read aloud", "talk for me"],
    intents: ["my phone needs to speak", "speak for me", "say this out loud", "read my words out loud", "type to speak", "i cant speak", "choose my voice"],
  },
  {
    id: "saved-phrases",
    name: "My saved phrases",
    description: "Phrases you use often, one tap to say.",
    hint: "Under Speaking for me.",
    route: "/conversation/speaking",
    destination: "communicate",
    icon: "phrases",
    kind: "feature",
    flag: "conversation_v2",
    nav: false,
    synonyms: ["phrases", "phrase", "quick phrases", "saved", "favorites", "favourites", "shortcuts"],
    intents: ["find my saved phrases", "my phrases", "edit my phrases", "add a phrase"],
  },
  {
    id: "conversation-history",
    name: "Past conversations",
    description: "Read, copy or delete conversations you had.",
    route: "/conversation/history",
    destination: "communicate",
    icon: "history",
    kind: "feature",
    flag: "conversation_v2",
    synonyms: ["history", "past", "previous", "old", "transcripts", "saved conversations", "log"],
    intents: ["what did they say yesterday", "find an old conversation", "my past conversations"],
    // Deaf-first WP13: with the flag the page also searches, and keeps a person's own titles,
    // notes and bookmarks. Search offers those words only while the page can do them.
    variants: [
      {
        flag: "history_privacy",
        description: "Search the conversations you had, give them your own titles and notes, bookmark or delete them.",
        synonyms: [
          "history", "past", "previous", "old", "transcripts", "saved conversations", "log",
          "search conversations", "bookmarks", "bookmarked", "notes", "titles",
        ],
        intents: [
          "what did they say yesterday",
          "find an old conversation",
          "my past conversations",
          "search my conversations",
          "find what someone said",
          "delete my conversations",
        ],
      },
    ],
  },
  {
    id: "explain",
    name: "Understand a letter or form",
    description: "Take a photo of a letter, bill or form and read it in plain English, with what to do and by when.",
    route: "/explain",
    destination: "communicate",
    icon: "document",
    kind: "feature",
    flag: "conversation_v2",
    home: {
      order: 3,
      label: "Understand a letter or form",
      hint: "Take a photo of a letter, bill or form and read it in plain English, with what to do and by when.",
      color: "#2f54eb",
    },
    synonyms: ["letter", "form", "bill", "document", "mail", "explain", "plain english", "read", "photo", "paperwork"],
    intents: ["understand this letter", "what does this letter mean", "explain this form", "help me read this", "i got a letter"],
    // Deaf-first WP14: with the flag the page takes several pages or a PDF, shows the original
    // beside the explanation and marks details that are not in the document. Search offers "pdf"
    // and "pages" only while the page can do them.
    variants: [
      {
        flag: "document_check",
        name: "Understand a document",
        description:
          "Photos, a PDF or pasted text of a letter, bill or form, explained in plain English beside the original, with a mark on dates, times and amounts that are not found in it.",
        home: {
          order: 3,
          label: "Understand a document",
          hint: "Photos, a PDF or pasted text of a letter, bill or form, explained in plain English beside the original.",
          color: "#2f54eb",
        },
        synonyms: [
          "letter", "form", "bill", "document", "mail", "explain", "plain english", "read", "photo", "paperwork",
          "pdf", "pages", "scan", "contract", "notice",
        ],
        intents: [
          "understand this letter",
          "what does this letter mean",
          "explain this form",
          "help me read this",
          "i got a letter",
          "understand a document",
          "explain this pdf",
          "a letter with several pages",
        ],
      },
    ],
  },
  {
    id: "show-text",
    name: "Show text",
    description: "Type your words and show them large on this screen to the person in front of you. Nothing is sent, saved or spoken.",
    route: "/show",
    destination: "communicate",
    icon: "fontSize",
    kind: "feature",
    flag: "show_text",
    synonyms: ["show", "show text", "large text", "big letters", "write", "display", "full screen", "flash card"],
    intents: [
      "show my words to someone",
      "show text on my screen",
      "write something to show",
      "type and show",
      "hold up my phone",
      "show this to the driver",
      "show it large",
    ],
  },
  {
    id: "phrase-board",
    name: "Phrase board",
    description: "Your phrases as large tiles. Tap one to show it large to the person in front of you. Nothing is sent or spoken.",
    route: "/phrases",
    destination: "communicate",
    icon: "phrases",
    kind: "feature",
    flag: "phrase_board",
    synonyms: ["phrase board", "board", "tiles", "cards", "ready phrases", "quick requests"],
    intents: [
      "open my phrase board",
      "show a phrase to someone",
      "tap a phrase to show it",
      "phrases without a conversation",
      "ask someone to write it down",
    ],
  },
  {
    id: "communication-pass",
    name: "Communication Pass",
    // "Communication" is a few px wider than the menu's column; where the browser has no
    // hyphenation of its own the word broke as "Communicatio" + "n" (seen in journey Q).
    menu: "Communi\u00adcation Pass",
    description: "A card that tells someone how to communicate with you. Show it large, copy it or save it as a picture.",
    route: "/pass",
    destination: "communicate",
    icon: "pass",
    kind: "feature",
    flag: "communication_pass",
    synonyms: ["pass", "communication pass", "communication card", "card", "badge", "id card", "about me card"],
    intents: [
      "show how to communicate with me",
      "tell someone how to talk to me",
      "my communication card",
      "make a card to show people",
      "explain how i communicate",
    ],
  },
  {
    id: "translate",
    name: "Translate signs and speech",
    description: "Sign to the camera to hear it, or speak to see it signed.",
    route: "/converter",
    destination: "communicate",
    icon: "translate",
    kind: "feature",
    home: {
      order: 2,
      label: "Translate signs and speech",
      hint: "Sign to the camera to hear it, or speak to see it signed.",
      color: "#fa8c16",
    },
    synonyms: ["translate", "translator", "sign to speech", "speech to sign", "camera", "avatar", "recognise", "recognize"],
    intents: ["translate my signs", "turn my signs into speech", "show speech in sign", "sign to the camera"],
  },

  // ---------------------------------------------------------------- Learn
  {
    id: "learn",
    name: "Learn signs at home",
    description: "Everyday signs in short sets, a few minutes a day. There is no sign search yet.",
    route: "/learn",
    destination: "learn",
    icon: "heart",
    kind: "feature",
    flag: "conversation_v2",
    home: {
      order: 8,
      label: "Learn to sign with your family",
      hint: "Practice everyday signs like milk, more and all done, a few minutes a day.",
      color: "#f5222d",
    },
    synonyms: ["learn", "practice", "practise", "lesson", "sign for", "how to sign", "family", "words", "vocabulary", "asl"],
    intents: ["learn the sign for", "how do i sign", "teach me signs", "learn to sign", "practice signs"],
    // WP17: there is a sign search now, on its own page.
    variants: [{ flag: "sign_dictionary", description: "Everyday signs in short sets, a few minutes a day." }],
  },
  {
    id: "sign-dictionary",
    name: "Sign dictionary",
    description: "Find a word, its meanings, and the ways to sign it.",
    route: "/learn/dictionary",
    destination: "learn",
    icon: "book",
    kind: "feature",
    flag: "sign_dictionary",
    synonyms: ["dictionary", "sign search", "look up", "meaning", "variant", "region", "sign for"],
    intents: ["find a sign", "look up a sign", "what is the sign for", "what does this sign mean"],
  },
  {
    id: "my-sign-recordings",
    name: "My sign recordings",
    description: "Videos of you that you offered to the sign dictionary, and what you allow.",
    route: "/learn/dictionary/mine",
    destination: "learn",
    icon: "record",
    kind: "feature",
    flag: "sign_dictionary",
    nav: false,
    synonyms: ["consent", "permission", "my recordings", "take back", "contribute"],
    intents: ["take back my recording", "who can use my recordings", "stop using my video"],
  },
  {
    id: "games",
    name: "Sign games",
    description: "Guess a sign, or read a word that is spelled. No clock and no score.",
    route: "/learn/games",
    destination: "learn",
    icon: "play",
    kind: "feature",
    flag: "games",
    synonyms: ["game", "games", "play", "quiz", "guess", "fingerspelling", "fingerspell", "alphabet", "letters"],
    intents: ["play a game", "guess the sign", "practice fingerspelling", "read fingerspelling", "learn the alphabet"],
  },
  {
    id: "classrooms",
    name: "My classrooms",
    description: "Your classes: join one, start your own, or teach.",
    route: "/classrooms",
    destination: "learn",
    icon: "team",
    kind: "feature",
    home: { order: 6, label: "Go to my classrooms", hint: "See your classes, join one, or start your own.", color: "#52c41a" },
    synonyms: ["classroom", "classrooms", "class", "classes", "school", "teacher", "students", "teach"],
    intents: ["go to my class", "my classes", "start a classroom", "teach a class"],
  },
  {
    id: "join-classroom",
    name: "Join a classroom",
    description: "Find a classroom and ask to join, or enter a join code.",
    route: "/classrooms/find",
    destination: "learn",
    icon: "join",
    kind: "feature",
    synonyms: ["join", "enrol", "enroll", "sign up for a class", "code"],
    intents: ["join a classroom", "join a class", "find a class", "i have a class code"],
  },
  {
    id: "courses",
    name: "My courses",
    description: "Lessons organised in folders, ready to learn or teach.",
    route: "/courses",
    destination: "learn",
    icon: "book",
    kind: "feature",
    home: { order: 7, label: "Open my courses", hint: "Lessons organised in folders, ready to learn or teach.", color: "#13a8a8" },
    synonyms: ["course", "courses", "lessons", "folders", "curriculum"],
    intents: ["open my courses", "my lessons"],
  },

  // ---------------------------------------------------------------- Community
  {
    id: "find-videos",
    name: "Find videos",
    description: "Videos shared by others. Look for \"Signed in the video\" for ones with a signer.",
    route: "/video-subtitles/library",
    destination: "community",
    icon: "compass",
    kind: "feature",
    synonyms: ["videos", "video", "watch", "library", "browse", "signed", "signer", "asl video"],
    intents: ["find a signed video", "find a video", "watch something signed", "videos with a signer"],
  },
  {
    id: "community-posts",
    name: "Community posts",
    description: "Write or sign to other people, and answer them. For people of 18 or older.",
    route: "/community/posts",
    destination: "community",
    icon: "team",
    kind: "feature",
    flag: "community",
    synonyms: ["posts", "post", "forum", "people", "discussion", "talk to others", "report someone", "block someone"],
    intents: ["write a post", "ask other people", "talk with other deaf people", "block a person", "report a person"],
  },
  {
    id: "my-videos",
    name: "My videos",
    description: "Everything you made or that was shared with you.",
    route: "/video-subtitles/mylibrary",
    destination: "community",
    icon: "play",
    kind: "feature",
    home: { key: "videos", order: 5, label: "Watch my videos", hint: "Everything you made or that was shared with you.", color: "#722ed1" },
    synonyms: ["my videos", "uploads", "recordings", "shared with me"],
    intents: ["watch my videos", "videos shared with me"],
  },
  {
    id: "make-video",
    name: "Make a captioned video",
    description: "Pick a YouTube video, add your signing and captions, and share it.",
    route: "/video-subtitles/designer",
    destination: "community",
    icon: "camera",
    kind: "feature",
    home: {
      order: 4,
      label: "Make a captioned video",
      hint: "Pick a YouTube video, add your signing and captions, and share it.",
      color: "#eb2f96",
    },
    synonyms: ["make", "create", "record", "studio", "caption a video", "subtitle", "youtube", "edit video"],
    intents: ["make a video", "caption a youtube video", "add signing to a video", "record myself signing"],
  },
  {
    id: "signs-to-record",
    name: "Signs to record",
    description: "Signs the community still needs; record one or check others' recordings.",
    route: "/signs-to-record",
    destination: "community",
    icon: "record",
    kind: "feature",
    flag: "sign_board",
    synonyms: ["record signs", "contribute", "sign board", "help", "volunteer", "missing signs"],
    intents: ["help record signs", "which signs are missing"],
  },

  {
    id: "store-models",
    name: "Find sign models",
    description: "Sign models other people made and shared.",
    route: "/store/models",
    destination: "community",
    icon: "compass",
    kind: "feature",
    flag: "legacy_models_visible",
    synonyms: ["store", "shop", "sign models", "marketplace"],
    intents: ["find a sign model", "browse sign models"],
  },

  // ---------------------------------------------------------------- Me
  {
    id: "account",
    name: "My account",
    description: "Your name, picture, password and sign-in.",
    route: "/profile",
    destination: "me",
    icon: "user",
    kind: "feature",
    synonyms: ["account", "profile", "password", "email", "name", "picture", "settings", "log out", "sign out"],
    intents: ["change my password", "edit my profile", "my account"],
  },
  {
    id: "accessibility",
    name: "Accessibility",
    description: "Text size, caption size, colours and contrast, motion, the signer window and how long notices stay.",
    route: "/me/accessibility",
    destination: "me",
    icon: "accessibility",
    kind: "feature",
    flag: "preferences",
    synonyms: [
      "accessibility", "a11y", "settings", "preferences", "text size", "font size", "bigger", "larger",
      "caption size", "contrast", "high contrast", "dark mode", "dark", "colours", "colors", "theme",
      "line spacing", "motion", "animation", "signer size", "signer window", "notices", "vibrate", "vibration", "flash",
    ],
    intents: [
      "make the text bigger",
      "make everything bigger",
      "make the captions bigger",
      "change the colours",
      "change the colors",
      "turn on dark mode",
      "turn on high contrast",
      "make the signer bigger",
      "move the signer",
      "stop the animations",
      "keep messages on screen",
      "accessibility settings",
    ],
  },
  {
    // Deaf-first WP13: what is kept and for how long, a copy of the person's data, and asking
    // for the account to be deleted. The flag comes with an API session.
    id: "privacy",
    name: "Privacy and my data",
    description: "How long your conversations are kept, a copy of your data, and asking to delete your account.",
    route: "/me/privacy",
    destination: "me",
    icon: "privacy",
    kind: "feature",
    flag: "history_privacy",
    synonyms: [
      "privacy", "my data", "data", "retention", "backups", "backup", "export", "download my data",
      "delete account", "delete my account", "close account",
    ],
    intents: [
      "how long are my conversations kept",
      "delete my account",
      "download my data",
      "get a copy of my data",
      "what do you keep about me",
      "stop keeping my conversations",
    ],
  },
  {
    // Deaf-first WP5-5: the onboarding answers, editable later (TM-ONB-001).
    id: "home-setup",
    name: "Home and starting a conversation",
    description: "What Home shows, how the other person's words appear and what a conversation starts with.",
    route: "/me/start",
    destination: "me",
    icon: "home",
    kind: "feature",
    flag: "destinations",
    synonyms: ["home", "start", "onboarding", "questions", "goals", "interests", "setup", "set up"],
    intents: ["change what home shows", "change how a conversation starts", "answer the questions again"],
  },
  {
    // Review finding P3-12: the theme choice (WP2, #69/#76) had no entry, so search could not
    // find it. It is listed only while theme_choice is on, like the switch itself.
    id: "screen-colours",
    name: "Screen colours",
    description: "Light, dark or high contrast, or follow your device.",
    hint: "Open the menu under your name and choose Screen colours. On a phone it is in More.",
    route: "/me",
    destination: "me",
    icon: "colours",
    kind: "setting",
    flag: "theme_choice",
    synonyms: ["dark mode", "dark", "night mode", "light mode", "high contrast", "contrast", "colours", "colors", "theme"],
    intents: ["turn on dark mode", "make the screen dark", "change the colours", "change the colors", "more contrast"],
  },
  {
    id: "models",
    name: "My sign models",
    description: "Record signs and train your own sign model.",
    route: "/models",
    destination: "me",
    icon: "model",
    kind: "feature",
    flag: "legacy_models_visible",
    home: {
      order: 9,
      label: "Teach the app a new sign",
      hint: "Record a sign a few times and train your own sign model.",
      color: "#d46b08",
    },
    synonyms: ["model", "models", "train", "training", "teach the app"],
    intents: ["teach the app a new sign", "train a sign"],
  },
  {
    id: "models-trainable",
    name: "Models I can train",
    description: "Sign models other people let you add signs to.",
    route: "/models?show=trainable",
    destination: "me",
    icon: "model",
    kind: "feature",
    flag: "legacy_models_visible",
    synonyms: ["trainable", "shared models", "help train"],
    intents: ["models i can train", "help train a model"],
  },
  {
    id: "cart",
    name: "Cart",
    description: "Sign models you chose to buy.",
    route: "/store/cart",
    destination: "me",
    icon: "cart",
    kind: "feature",
    flag: "legacy_models_visible",
    synonyms: ["cart", "basket", "checkout", "buy"],
    intents: ["my cart"],
  },
  {
    id: "locations",
    name: "Locations",
    description: "The places you run TalkMotion for, their staff and settings.",
    route: "/locations",
    destination: "me",
    icon: "shop",
    kind: "feature",
    flag: "has_locations",
    synonyms: ["location", "locations", "venue", "store", "branch", "staff", "workplace"],
    intents: ["manage my location", "add staff"],
  },
  {
    id: "site-analytics",
    name: "Site analytics",
    description: "How TalkMotion is used across the site.",
    route: "/admin/analytics",
    destination: "me",
    icon: "chart",
    kind: "feature",
    flag: "platform_admin",
    synonyms: ["analytics", "stats", "statistics", "usage", "admin", "dashboard"],
    intents: ["site usage"],
  },
  {
    id: "contact",
    name: "Contact us",
    description: "Write to the TalkMotion team.",
    route: "/contact-us",
    destination: "me",
    icon: "mail",
    kind: "help",
    synonyms: ["contact", "support", "help", "feedback", "bug", "problem", "email us"],
    intents: ["something is broken", "report a problem", "talk to support"],
  },
];

/** True when a feature can be opened with these flags (feature flags plus accountFlags). */
export function isAvailable(feature, flags = {}) {
  return !feature.flag || Boolean(flags[feature.flag]);
}

// Each variant as a finished feature, built once: the search keeps an index per feature object.
const VARIANTS = new Map(
  FEATURES.filter((f) => f.variants).map((f) => [
    f.id,
    f.variants.map(({ flag, ...fields }) => ({ flag, feature: { ...f, ...fields, variants: undefined } })),
  ])
);

/** Every form a feature can take: itself and its variants. For tests and audits. */
export function featureForms(feature) {
  return [feature, ...(VARIANTS.get(feature.id) || []).map((v) => v.feature)];
}

/** The feature as this person gets it: its first variant whose flag is on, or the feature itself. */
export function resolveFeature(feature, flags = {}) {
  const variant = VARIANTS.get(feature.id)?.find((v) => flags[v.flag]);
  return variant ? variant.feature : feature;
}

/** The features this person can open, in registry order. The only way anything lists them. */
export function availableFeatures(flags = {}) {
  return FEATURES.filter((f) => isAvailable(f, flags)).map((f) => resolveFeature(f, flags));
}

/** A feature by id. With `flags`, as this person gets it (name and address can depend on them). */
export function featureById(id, flags) {
  const feature = FEATURES.find((f) => f.id === id) || null;
  return feature && flags && typeof flags === "object" ? resolveFeature(feature, flags) : feature;
}

export function destinationById(id) {
  return DESTINATIONS.find((d) => d.id === id) || null;
}

/** Features that are menu items: real pages, each listed once (not settings or help). */
export function navFeatures(flags = {}) {
  return availableFeatures(flags).filter((f) => f.kind === "feature" && f.nav !== false);
}

// Pages that belong to a destination without sitting under one of its features' addresses.
const PATH_ALIASES = [
  [/^\/classroom\//, "learn"],
  [/^\/video-subtitles(\/|$)/, "community"],
  [/^\/store(\/|$)/, "community"],
  [/^\/profile(\/|$)/, "me"],
];

/**
 * The destination a page belongs to: "home", "communicate", ... or null for a page outside all
 * five (sign-up, a guest conversation, an error page). The longest feature address the page
 * sits under wins, so /store/cart is Me while /store/models/3 is Community.
 */
export function destinationForPath(pathname = "") {
  const path = pathname.split(/[?#]/)[0] || "/";
  if (path === "/" || path === "/dashboard" || path.startsWith("/dashboard/")) return "home";
  let best = null;
  let bestLength = -1;
  const consider = (route, destination) => {
    const base = route.split(/[?#]/)[0];
    const under = path === base || path.startsWith(base + "/");
    if (under && base.length > bestLength) {
      best = destination;
      bestLength = base.length;
    }
  };
  DESTINATIONS.forEach((d) => consider(d.route, d.id));
  FEATURES.forEach((f) => consider(f.route, f.destination));
  if (best) return best;
  const alias = PATH_ALIASES.find(([pattern]) => pattern.test(path));
  return alias ? alias[1] : null;
}

/** Home's cards, in their order: features with a `home` entry that this person can open. */
export function homeTasks(flags = {}) {
  return availableFeatures(flags)
    .filter((f) => f.home)
    .sort((a, b) => a.home.order - b.home.order)
    .map((f) => ({
      key: f.home.key || f.id,
      label: f.home.label,
      hint: f.home.hint,
      path: f.route,
      icon: f.icon,
      color: f.home.color,
      flag: f.flag,
    }));
}
