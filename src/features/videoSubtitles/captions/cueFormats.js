/**
 * Caption file formats for the Subtitle Designer.
 *
 * Editor cue: { id, startMs, endMs, text }   (times on the YouTube video's timeline)
 * Server cue: { start_ms, end_ms, text }     (saveRecordingCaptions / getRecordingCaptions)
 *
 * parseCaptionFile() reads WebVTT and SubRip (.srt); cuesToVtt() / cuesToSrt() write them.
 * parsePastedCaptions() also reads a transcript copied from YouTube's "Show transcript" panel.
 */
import { newCueId } from "./cueOps";

const pad = (n, w = 2) => String(n).padStart(w, "0");

/**
 * "01:02:03.004", "02:03.004", "01:02:03,004" (SRT), "2:03" -> milliseconds, or NaN.
 */
export function parseTimestamp(value) {
  if (typeof value !== "string") return NaN;
  const m = value.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!m) return NaN;
  const [, h = "0", min, s, frac = "0"] = m;
  if (Number(min) > 59 || Number(s) > 59) return NaN;
  const ms = Number(frac.padEnd(3, "0"));
  return ((Number(h) * 60 + Number(min)) * 60 + Number(s)) * 1000 + ms;
}

/** 3723004 -> "01:02:03.004" (WebVTT) or "01:02:03,004" (SRT). */
export function formatTimestamp(ms, separator = ".") {
  const total = Math.max(0, Math.round(Number(ms) || 0));
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  const s = Math.floor((total % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(total % 1000, 3)}`;
}

/** 83250 -> "1:23.2" for compact display. */
export function formatClock(ms) {
  const total = Math.max(0, Math.round(Number(ms) || 0));
  const h = Math.floor(total / 3600000);
  const m = Math.floor((total % 3600000) / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const tenth = Math.floor((total % 1000) / 100);
  return h ? `${h}:${pad(m)}:${pad(s)}.${tenth}` : `${m}:${pad(s)}.${tenth}`;
}

const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&nbsp;": " ", "&quot;": '"', "&#39;": "'", "&lrm;": "", "&rlm;": "" };

/** Strip WebVTT/SRT markup (<c>, <v Name>, <i>, inline timestamps, {\an8}) and decode entities. */
export function cleanCueText(text) {
  return String(text || "")
    .replace(/<\d{2}:\d{2}[:.,\d]*>/g, "")
    .replace(/<\/?[^>]+>/g, "")
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/&(amp|lt|gt|nbsp|quot|#39|lrm|rlm);/g, (e) => ENTITIES[e] ?? e)
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

function blocksOf(text) {
  return String(text || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.split("\n").filter((line, i, all) => line.trim() !== "" || i < all.length - 1))
    .filter((lines) => lines.some((l) => l.trim()));
}

function parseTimingLine(line) {
  const m = line.match(/^\s*(\S+)\s+-->\s+(\S+)/);
  if (!m) return null;
  return { startMs: parseTimestamp(m[1]), endMs: parseTimestamp(m[2]) };
}

function parseBlocks(blocks, { skipHeader }) {
  const cues = [];
  const errors = [];
  blocks.forEach((lines, index) => {
    const first = lines[0].trim();
    if (skipHeader && (index === 0 && /^WEBVTT\b/.test(first))) return;
    if (/^(NOTE|STYLE|REGION)\b/.test(first)) return;
    const timingIndex = lines.findIndex((l) => l.includes("-->"));
    if (timingIndex < 0 || timingIndex > 1) {
      errors.push(`Block ${index + 1} has no timing line`);
      return;
    }
    const timing = parseTimingLine(lines[timingIndex]);
    if (!timing || !Number.isFinite(timing.startMs) || !Number.isFinite(timing.endMs)) {
      errors.push(`Block ${index + 1} has an unreadable time`);
      return;
    }
    const text = cleanCueText(lines.slice(timingIndex + 1).join("\n"));
    if (!text) return;
    cues.push({ id: newCueId(), startMs: timing.startMs, endMs: Math.max(timing.endMs, timing.startMs + 1), text });
  });
  return { cues: cues.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs), errors };
}

export function parseVtt(text) {
  return parseBlocks(blocksOf(text), { skipHeader: true });
}

export function parseSrt(text) {
  return parseBlocks(blocksOf(text), { skipHeader: false });
}

/** Detects the format by content (a WEBVTT header, or SRT's comma milliseconds) and name. */
export function detectCaptionFormat(text, filename = "") {
  const head = String(text || "").replace(/^\uFEFF/, "").trimStart();
  if (/^WEBVTT\b/.test(head)) return "vtt";
  if (/\.vtt$/i.test(filename)) return "vtt";
  if (/\.srt$/i.test(filename)) return "srt";
  if (/\d{2}:\d{2}:\d{2},\d{1,3}\s+-->/.test(head)) return "srt";
  if (/-->/.test(head)) return "vtt";
  return null;
}

/** How long a caption shows: about the time it takes to read it. */
export function readingTimeMs(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
  return Math.min(7000, Math.max(1500, 600 + words * 400));
}

// "0:04", "12:31", "1:02:03" at the start of a line: alone, before the words, or glued to them.
const TRANSCRIPT_TIME = /^((?:\d{1,2}:)?\d{1,2}:\d{2})(.*)$/;
// YouTube's spoken label for each time ("4 seconds", "1 minute, 2 seconds"): on a line of its own,
// or (copied from youtube.com) glued between the time and the words: "0:022 seconds[Intro]".
const SPOKEN_TIME = /^(\d+\s+(hours?|minutes?|seconds?),?\s*)+$/i;
const SPOKEN_PREFIX = /^\s*((?:\d+\s*(?:hours?|minutes?|seconds?)\s*,?\s*)+)/i;
const SPOKEN_UNIT_MS = { hour: 3600000, minute: 60000, second: 1000 };

/** The words after a time, without YouTube's spoken label for that same time. */
function wordsAfterTime(rest, startMs) {
  const m = rest.match(SPOKEN_PREFIX);
  if (m) {
    let ms = 0;
    for (const [, n, unit] of m[1].matchAll(/(\d+)\s*(hour|minute|second)s?/gi)) ms += Number(n) * SPOKEN_UNIT_MS[unit.toLowerCase()];
    // Only the label that says this very time is dropped: "0:105 seconds later" keeps its words.
    if (ms === startMs) return rest.slice(m[0].length).trim();
  }
  return rest.trim();
}
// A pause longer than this before the next line ends the caption early, so text doesn't linger over music.
const MAX_TRANSCRIPT_CUE_MS = 10000;

/**
 * Captions from a transcript copied out of YouTube's "Show transcript" panel: a time, then what
 * was said, either on one line ("0:04 hello everyone") or on separate lines. Lines before the
 * first time (the panel's heading) and YouTube's spoken time labels are skipped. Each caption
 * lasts until the next one starts, or about as long as it takes to read when there is a long gap.
 */
export function parseTranscript(text) {
  const lines = String(text || "")
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const raw = [];
  lines.forEach((line) => {
    const m = line.match(TRANSCRIPT_TIME);
    if (m) {
      const startMs = parseTimestamp(m[1]);
      const words = wordsAfterTime(m[2], startMs);
      raw.push({ startMs, parts: words ? [words] : [] });
    } else if (raw.length && !SPOKEN_TIME.test(line)) {
      raw[raw.length - 1].parts.push(line);
    }
  });
  const timed = raw
    .map((r) => ({ startMs: r.startMs, text: cleanCueText(r.parts.join(" ")) }))
    .filter((r) => Number.isFinite(r.startMs) && r.text)
    .sort((a, b) => a.startMs - b.startMs);
  const cues = timed.map((r, i) => {
    const next = timed[i + 1]?.startMs;
    const gap = next === undefined ? Infinity : next - r.startMs;
    const endMs = gap > 0 && gap <= MAX_TRANSCRIPT_CUE_MS ? next : r.startMs + Math.min(readingTimeMs(r.text), gap > 0 ? gap : Infinity);
    return { id: newCueId(), startMs: r.startMs, endMs, text: r.text };
  });
  return { cues, errors: [] };
}

/**
 * { cues, errors, format } from pasted text: a WebVTT or SRT file's contents, or a YouTube
 * transcript ("transcript"). format is null when no times were found.
 */
export function parsePastedCaptions(text) {
  if (detectCaptionFormat(text)) return parseCaptionFile(text);
  const parsed = parseTranscript(text);
  if (!parsed.cues.length) return { cues: [], errors: ["No times were found in the pasted text."], format: null };
  return { ...parsed, format: "transcript" };
}

/** { cues, errors, format } from caption file text. */
export function parseCaptionFile(text, filename = "") {
  const format = detectCaptionFormat(text, filename);
  if (!format) return { cues: [], errors: ["This file isn't a WebVTT (.vtt) or SubRip (.srt) caption file."], format: null };
  const parsed = format === "vtt" ? parseVtt(text) : parseSrt(text);
  return { ...parsed, format };
}

export function cuesToVtt(cues) {
  const blocks = (cues || [])
    .filter((c) => c.text && c.text.trim())
    .map((c) => `${formatTimestamp(c.startMs)} --> ${formatTimestamp(c.endMs)}\n${cleanCueText(c.text)}`);
  return `WEBVTT\n\n${blocks.join("\n\n")}${blocks.length ? "\n" : ""}`;
}

export function cuesToSrt(cues) {
  const blocks = (cues || [])
    .filter((c) => c.text && c.text.trim())
    .map((c, i) => `${i + 1}\n${formatTimestamp(c.startMs, ",")} --> ${formatTimestamp(c.endMs, ",")}\n${cleanCueText(c.text)}`);
  return blocks.join("\n\n") + (blocks.length ? "\n" : "");
}

/** Server cues -> editor cues (with fresh ids). */
export function fromServerCues(serverCues) {
  if (!Array.isArray(serverCues)) return [];
  return serverCues
    .map((c) => ({
      id: newCueId(),
      startMs: Math.round(Number(c?.start_ms ?? c?.startMs)),
      endMs: Math.round(Number(c?.end_ms ?? c?.endMs)),
      text: typeof c?.text === "string" ? c.text : "",
    }))
    .filter((c) => Number.isFinite(c.startMs) && Number.isFinite(c.endMs) && c.text.trim())
    .sort((a, b) => a.startMs - b.startMs);
}

/** Editor cues -> server cues. */
export function toServerCues(cues) {
  return (cues || []).map((c) => ({ start_ms: Math.round(c.startMs), end_ms: Math.round(c.endMs), text: c.text }));
}
