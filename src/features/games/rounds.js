/**
 * What the games ask (Deaf-first WP20, flag games). Rounds are made here and kept nowhere: no clock,
 * no score, no streak.
 */
import { playableWords } from "../learn/schedule";

export const ROUNDS = 8;
export const CHOICES = 4;

export function shuffled(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const urls = (w) => w.videos.map((v) => v.url);
const round = (answer, others, random) => ({ ...answer, choices: shuffled([answer.word, ...others.slice(0, CHOICES - 1).map((w) => w.word)], random) });

/** Guess the sign: a video, and words of which one is its name. */
export function signRounds(sets, random = Math.random) {
  const words = (sets || []).flatMap(playableWords);
  return shuffled(words, random)
    .map((answer) => {
      // Two words may share a video ("bed" and "sleep"): then both would be right. (This leaves the
      // word itself out too.)
      const others = words.filter((w) => !urls(w).some((u) => urls(answer).includes(u)));
      return round({ word: answer.word, url: answer.videos[0].url }, shuffled(others, random), random);
    })
    .filter((r) => r.choices.length > 1)
    .slice(0, ROUNDS);
}

/**
 * Words the avatar can spell: three to six letters, without the same letter twice in a row, because
 * the avatar shows "ll" as one long "l".
 */
export const canBeSpelled = (word) => /^[a-z]{3,6}$/.test(word) && !/(.)\1/.test(word);

/** Read the spelling: words of the same length come first, so that counting letters is not enough. */
export function spellRounds(sets, random = Math.random) {
  const words = (sets || []).flatMap((s) => s.words).filter((w) => canBeSpelled(w.word)).map(({ word }) => ({ word }));
  return shuffled(words, random)
    .map((answer) => {
      const others = shuffled(words.filter((w) => w.word !== answer.word), random);
      const far = (w) => Math.abs(w.word.length - answer.word.length);
      return round(answer, others.sort((a, b) => far(a) - far(b)), random);
    })
    .filter((r) => r.choices.length > 1)
    .slice(0, ROUNDS);
}

/** The avatar's movements for the letters of a word, or null when a letter is not there. */
export function letterMoves(book, word) {
  const items = [...word].map((letter) => {
    const pose = book?.poses?.[letter];
    return pose?.frames?.length ? { word, concept: letter, frames: pose.frames, fps: pose.fps || 15, mirrored: Boolean(pose.mirrored), fingerspelled: true } : null;
  });
  return items.length && items.every(Boolean) ? items : null;
}
