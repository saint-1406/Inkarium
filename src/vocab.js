// "My vocabulary": words met while reading, each with its translation, the sentence it came in, a
// note of one's own and the book. The list lives in the app's state (`vocab`) and travels with the
// settings: entries are merged one by one (mergeVocab), a removed one stays as a mark of its removal
// for a while so that another device does not bring it back.

import { ABBREVIATION_WORDS } from './i18n.js';

export const VOCAB_MAX = 5000;
export const LIMITS = { word: 200, translation: 1000, context: 1000, note: 2000, title: 300 };
const GONE_KEEP = 180 * 24 * 60 * 60 * 1000; // how long a removal is remembered
const ID_RE = /^w-[a-z0-9]{6,40}$/;

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

export function newId() {
  return `w-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** One entry as it may be kept, or null. A removed one keeps only its id and times. */
export function cleanEntry(e) {
  if (!e || typeof e !== 'object' || !ID_RE.test(e.id)) return null;
  const created = time(e.created);
  const edited = time(e.edited) || created;
  if (!created) return null;
  if (e.trashed) return { id: e.id, created, edited: Math.max(edited, time(e.trashed)), trashed: time(e.trashed) || edited };
  const word = text(e.word, LIMITS.word).trim();
  if (!word) return null;
  const book = e.book && typeof e.book === 'object' && typeof e.book.id === 'string' ? { id: e.book.id.slice(0, 80), title: text(e.book.title, LIMITS.title) } : null;
  return {
    id: e.id,
    word,
    translation: text(e.translation, LIMITS.translation),
    context: text(e.context, LIMITS.context),
    note: text(e.note, LIMITS.note),
    book,
    created,
    edited,
  };
}

/** Is this a list the app's state may keep (server/store.js)? */
export function validVocab(v) {
  return Array.isArray(v) && v.length <= VOCAB_MAX && v.every((e) => cleanEntry(e) !== null) && JSON.stringify(v).length < 6_000_000;
}

/** The entries still in the list, newest first. */
export const liveWords = (list) => (Array.isArray(list) ? list.filter((e) => e && !e.trashed) : []).sort((a, b) => b.created - a.created);

/** A new entry from what was typed; null when there is no word. */
export function makeEntry({ word, translation = '', context = '', note = '', book = null }, now = Date.now()) {
  return cleanEntry({ id: newId(), word, translation, context, note, book, created: now, edited: now });
}

/** The list with one entry put in (new) or changed (same id). */
export function putEntry(list, entry, now = Date.now()) {
  const clean = cleanEntry({ ...entry, edited: now });
  if (!clean) return list;
  const rest = (list ?? []).filter((e) => e.id !== clean.id);
  return trim([...rest, clean], now);
}

/** The list with one entry removed (kept as a removal, so other devices drop it too). */
export function removeEntry(list, id, now = Date.now()) {
  return trim((list ?? []).map((e) => (e.id === id ? { id, created: e.created, edited: now, trashed: now } : e)), now);
}

/** Removals forgotten after a while; the oldest go when the list is full. */
function trim(list, now = Date.now()) {
  const kept = list.filter((e) => !e.trashed || now - e.trashed < GONE_KEEP);
  return kept.length > VOCAB_MAX ? kept.sort((a, b) => b.edited - a.edited).slice(0, VOCAB_MAX) : kept;
}

/** Two devices' lists: by id, the one edited last wins (a removal is an edit too). */
export function mergeVocab(a, b, now = Date.now()) {
  const out = new Map();
  for (const e of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
    const clean = cleanEntry(e);
    if (!clean) continue;
    const had = out.get(clean.id);
    if (!had || clean.edited > had.edited || (clean.edited === had.edited && clean.trashed && !had.trashed)) out.set(clean.id, clean);
  }
  return trim([...out.values()], now).sort((x, y) => x.created - y.created || (x.id < y.id ? -1 : 1));
}

/** Is this word already in the list (any case)? Returns that entry. */
export function findWord(list, word) {
  const key = String(word ?? '').trim().toLocaleLowerCase();
  return liveWords(list).find((e) => e.word.toLocaleLowerCase() === key) ?? null;
}

/** Entries whose word, translation, sentence, note or book has the query in it. */
export function searchWords(list, query) {
  const q = String(query ?? '').trim().toLocaleLowerCase();
  const all = liveWords(list);
  if (!q) return all;
  return all.filter((e) => [e.word, e.translation, e.context, e.note, e.book?.title].some((s) => s?.toLocaleLowerCase().includes(q)));
}

// words cut short with a point that a sentence does not end at (i18n.js: English and Russian)
const ABBREVIATIONS = new Set(ABBREVIATION_WORDS.split(/\s+/));

/**
 * The sentence of `text` around the characters start..end: from the end of the sentence before to the
 * end of this one, at most `max` characters (cut around the word when longer).
 */
export function sentenceAround(text, start, end = start, max = 400) {
  const s = String(text ?? '').replace(/\s+/g, ' ');
  if (!s.trim()) return '';
  // the collapse of spaces moves offsets a little; close enough for finding a sentence
  start = Math.max(0, Math.min(start, s.length));
  end = Math.max(start, Math.min(end, s.length));
  // a sentence ends at . ! ? … (and closing quotes) followed by one that starts with a capital, a digit,
  // an opening quote or a dash: "own?” he said." goes on
  const stop = /[.!?…]["»”’)]*\s+(?=[\p{Lu}\p{N}"«“„‘(—–-])/gu;
  let from = 0;
  let to = s.length;
  for (let m; (m = stop.exec(s)); ) {
    // "Mr. Smith", "J. K. Rowling", "e.g. This": a short word or a letter before the point is no end
    if (s[m.index] === '.') {
      const before = /[\p{L}.]+$/u.exec(s.slice(Math.max(0, m.index - 12), m.index))?.[0] ?? '';
      if (/^\p{L}$/u.test(before) || ABBREVIATIONS.has(before.toLocaleLowerCase())) continue;
    }
    const after = m.index + m[0].length;
    if (after <= start) from = after;
    else if (m.index >= end) {
      to = m.index + m[0].trimEnd().length;
      break;
    }
  }
  let out = s.slice(from, to).trim();
  if (out.length > max) {
    const mid = Math.round((start + end) / 2) - from;
    const a = Math.max(0, mid - Math.floor(max / 2));
    out = `${a > 0 ? '…' : ''}${out.slice(a, a + max).trim()}${a + max < out.length ? '…' : ''}`;
  }
  return out;
}

/** The list as plain text, one word to a paragraph: for a message or a channel. */
export function vocabText(entries) {
  return entries
    .map((e) => {
      const lines = [e.translation ? `${e.word} — ${e.translation}` : e.word];
      // a sentence with «» of its own goes in “”
      if (e.context) lines.push(/[«»]/.test(e.context) ? `“${e.context}”` : `«${e.context}»`);
      if (e.note) lines.push(e.note);
      if (e.book?.title) lines.push(`(${e.book.title})`);
      return lines.join('\n');
    })
    .join('\n\n');
}

/** The list as CSV (word, translation, sentence, note, book, date): for a spreadsheet or flash cards. */
export function vocabCsv(entries, header) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = entries.map((e) => [e.word, e.translation, e.context, e.note, e.book?.title ?? '', new Date(e.created).toISOString().slice(0, 10)].map(cell).join(','));
  return `﻿${[header.map(cell).join(','), ...rows].join('\r\n')}\r\n`;
}

/** A link to Yandex Translate with the word, either way between English and Russian. */
export function yandexLink(word, uiLang = 'ru') {
  const cyrillic = /[Ѐ-ӿ]/.test(word);
  const lang = cyrillic ? 'ru-en' : 'en-ru';
  const host = uiLang === 'ru' ? 'translate.yandex.ru' : 'translate.yandex.com';
  return `https://${host}/?source_lang=${lang.slice(0, 2)}&target_lang=${lang.slice(3)}&text=${encodeURIComponent(word)}`;
}
