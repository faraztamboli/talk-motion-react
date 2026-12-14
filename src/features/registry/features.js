/**
 * The feature registry (Deaf-first WP4): one list of everything a person can do, in plain words.
 * The launcher and search read it now; the sidebar, tab bar and Home move onto it next, so a
 * feature is described once and every way of finding it agrees.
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
 * intents, hint (optional).
 */

export const DESTINATIONS = [
  { id: "home", name: "Home", route: "/dashboard" },
  { id: "communicate", name: "Communicate", route: "/conversation" },
  { id: "learn", name: "Learn", route: "/classrooms" },
  { id: "community", name: "Community", route: "/video-subtitles/library" },
  { id: "me", name: "Me", route: "/profile" },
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
    intents: ["make captions bigger", "make the captions bigger", "make the text bigger", "bigger text", "i cant read the captions", "captions too small"],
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
    description: "Your voice, your saved phrases and the note that suggestions can quote.",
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
    synonyms: ["letter", "form", "bill", "document", "mail", "explain", "plain english", "read", "photo", "paperwork"],
    intents: ["understand this letter", "what does this letter mean", "explain this form", "help me read this", "i got a letter"],
  },
  {
    id: "translate",
    name: "Translate signs and speech",
    description: "Sign to the camera to hear it, or speak to see it signed.",
    route: "/converter",
    destination: "communicate",
    icon: "translate",
    kind: "feature",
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
    synonyms: ["learn", "practice", "practise", "lesson", "sign for", "how to sign", "family", "words", "vocabulary", "asl"],
    intents: ["learn the sign for", "how do i sign", "teach me signs", "learn to sign", "practice signs"],
  },
  {
    id: "classrooms",
    name: "My classrooms",
    description: "Your classes: join one, start your own, or teach.",
    route: "/classrooms",
    destination: "learn",
    icon: "team",
    kind: "feature",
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
    id: "my-videos",
    name: "My videos",
    description: "Everything you made or that was shared with you.",
    route: "/video-subtitles/mylibrary",
    destination: "community",
    icon: "play",
    kind: "feature",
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
    id: "models",
    name: "My sign models",
    description: "Record signs and train your own sign model.",
    route: "/models",
    destination: "me",
    icon: "model",
    kind: "feature",
    flag: "legacy_models_visible",
    synonyms: ["model", "models", "train", "training", "teach the app"],
    intents: ["teach the app a new sign", "train a sign"],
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

/** The features this person can open, in registry order. The only way anything lists them. */
export function availableFeatures(flags = {}) {
  return FEATURES.filter((f) => isAvailable(f, flags));
}

export function featureById(id) {
  return FEATURES.find((f) => f.id === id) || null;
}
