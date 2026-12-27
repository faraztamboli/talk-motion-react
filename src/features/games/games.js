import { signRounds, spellRounds } from "./rounds";

/** The games there are. `rounds(sets)` makes new ones each time; what is shown is GamePage's. */
export const GAMES = [
  {
    id: "guess-the-sign",
    name: (t) => t("games.guess", "Guess the sign"),
    about: (t) => t("games.guessAbout", "Watch a sign and choose its word. The videos come from TalkMotion's library; no sign reviewer has checked them."),
    question: (t) => t("games.guessQuestion", "Which sign is this?"),
    rounds: signRounds,
  },
  {
    id: "read-the-spelling",
    name: (t) => t("games.spelling", "Read the spelling"),
    about: (t) => t("games.spellingAbout", "The avatar spells a word with its hand, and you choose which one it was. The avatar is computer-made and may make mistakes."),
    question: (t) => t("games.spellingQuestion", "Which word is spelled here?"),
    rounds: spellRounds,
  },
];

export const gameById = (id) => GAMES.find((g) => g.id === id) || null;
