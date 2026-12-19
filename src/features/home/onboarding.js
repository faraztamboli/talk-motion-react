/**
 * Optional goal-based onboarding (Deaf-first WP5-5, TM-ONB-001): three questions about what the
 * person wants to do, how they want to see the other person's words and what a conversation opens
 * with. Skippable, and every answer can be changed later on Me ("Home and starting a
 * conversation", /me/start).
 *
 * No question asks about hearing, health, identity or diagnosis: the answers are choices about
 * the app. They are stored in the preferences document (onboarding.goals, interests,
 * communication.their_words, communication.start_mode, onboarding.state), which the API checks.
 */

/** Question 1. `goal`: also an onboarding goal (the API's four); every choice is an interest. */
export const USES = [
  { value: "communicate", goal: true, label: "Talk with people", help: "Captions, typing, phrases and signs in a conversation." },
  { value: "learn", goal: true, label: "Learn to sign", help: "Practice signs, join classes, watch signed videos." },
  { value: "create", goal: true, label: "Make captioned videos", help: "Add signing and captions to videos and share them." },
  { value: "teach", goal: true, label: "Teach a class", help: "Run classrooms and courses." },
  { value: "community", goal: false, label: "Help the community", help: "Find signed videos and record signs others asked for." },
];

/** Question 2: communication.their_words. */
export const THEIR_WORDS = [
  { value: "captions", label: "Captions", help: "Their words as text." },
  { value: "avatar", label: "Captions and a signing avatar", help: "Text, plus a computer-generated avatar that signs their words." },
];

/** Question 3: communication.start_mode. "signs" only where sign input is on. */
export const START_WITH = [
  // Never "listening": the microphone starts only from the person's own tap (R-2, D-27).
  { value: "captions", label: "Captions", help: "Opens ready for captions. The microphone starts when you tap Start listening." },
  { value: "type", label: "Typing my reply", help: "The phone can say what you type." },
  { value: "phrases", label: "My saved phrases", help: "Tap a phrase instead of typing it." },
  { value: "signs", label: "Signing to the camera", help: "Your signs become text you check before sending.", needs: "sign_input" },
];

export function startChoices(flags = {}) {
  return START_WITH.filter((c) => !c.needs || flags[c.needs]);
}

/** The form's starting answers, from the preferences document. */
export function answersFrom(prefs) {
  const interests = prefs?.interests || [];
  return {
    uses: USES.map((u) => u.value).filter((v) => interests.includes(v)),
    theirWords: prefs?.communication?.their_words || "captions",
    startWith: prefs?.communication?.start_mode || "captions",
  };
}

/** The preference changes for a set of answers (one setPreferences call). */
export function answersToChanges({ uses = [], theirWords, startWith }, state = "done") {
  const chosen = USES.filter((u) => uses.includes(u.value));
  return {
    interests: chosen.map((u) => u.value),
    "onboarding.goals": chosen.filter((u) => u.goal).map((u) => u.value),
    "communication.their_words": theirWords,
    "communication.start_mode": startWith,
    "onboarding.state": state,
  };
}
