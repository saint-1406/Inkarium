// "My year": what a person read and wrote in a calendar year, counted from what the app already keeps.
//   reading minutes per day (readYear, kept 400 days: app.js), characters written per day (writeDays,
//   writing.js), the notes (created, updated, text) and the library's cards (opened, progress, finished,
//   marks, bookmarks). Pure: the slides (year.js) only show what this returns.
//
// What the cards cannot say exactly is guessed plainly: a book counts as read this year when it is
// finished (or read to 99 %) and was last opened this year; "put aside" is a book opened this year,
// read past its first pages but not past 90 %, and not opened for a month.

import { STOP_WORDS } from './i18n.js';

const WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const DAY = 24 * 60 * 60 * 1000;
export const PAUSED_AFTER = 30 * DAY;

export const countWords = (text) => String(text ?? '').match(WORD_RE)?.length ?? 0;

/** The year "My year" is about: this one, but the last one all through January. */
export const yearFor = (now = new Date()) => (now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());

/** When the main page invites to it: December and January. */
export const yearSeason = (now = new Date()) => now.getMonth() === 11 || now.getMonth() === 0;

// what is not a book for "My year": notes, web pages and pictures put in the library
const NOT_BOOKS = new Set(['md', 'txt', 'html', 'img']);

// words too common to be anyone's word of the year (i18n.js; shorter than five letters are skipped anyway)
const STOP = new Set(STOP_WORDS.split(/\s+/));
const YO = String.fromCharCode(0x451);
const YE = String.fromCharCode(0x435);

/** The words a text is made of, lower-cased, five letters or more, without links, code and numbers. */
export function wordsOf(text) {
  const clean = String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[`*_#>\[\]()|~]/g, ' ');
  // yo and ye are one letter here
  return (clean.match(/\p{L}{5,}/gu) ?? []).map((w) => w.toLowerCase().replaceAll(YO, YE)).filter((w) => !STOP.has(w));
}

const live = (list) => (Array.isArray(list) ? list.filter((item) => item && !item.trashed) : []);

/** The days of `year` in a { 'YYYY-MM-DD': n } log, oldest first, with what is in them. */
function daysOf(log, year) {
  const prefix = `${year}-`;
  return Object.entries(log ?? {})
    .filter(([day, n]) => day.startsWith(prefix) && Number.isFinite(n) && n > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1));
}

/** The longest run of days in a row among sorted 'YYYY-MM-DD' keys. */
export function longestRun(days) {
  let best = 0;
  let run = 0;
  let prev = null;
  for (const day of days) {
    const at = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
    run = prev !== null && at - prev === DAY ? run + 1 : 1;
    best = Math.max(best, run);
    prev = at;
  }
  return best;
}

/** The first day a log knows of, when it begins after the first week of the year: counted since then. */
function since(log, year) {
  const first = Object.keys(log ?? {}).sort()[0];
  return first && first > `${year}-01-07` && first.startsWith(`${year}-`) ? first : null;
}

const monthOf = (day) => +day.slice(5, 7) - 1;

/**
 * year; notes: [{ title, content, created, updated }]; docs: library cards on the shelf;
 * readDays, writeDays: the day logs; now: for "not opened for a month".
 */
export function yearNumbers({ year, notes = [], docs = [], readDays = {}, writeDays = {}, now = Date.now() }) {
  const inYear = (ms) => Number.isFinite(ms) && ms > 0 && new Date(ms).getFullYear() === year;
  const months = Array.from({ length: 12 }, () => ({ read: 0, write: 0 }));

  // reading time
  const read = daysOf(readDays, year);
  for (const [day, minutes] of read) months[monthOf(day)].read += minutes;
  const readMinutes = Math.round(read.reduce((sum, [, m]) => sum + m, 0));
  const readDaysWith = read.filter(([, m]) => m >= 1).map(([day]) => day);
  const record = read.reduce((best, [day, m]) => (m > (best?.minutes ?? 0) ? { day, minutes: Math.round(m) } : best), null);
  // the day of the week read most on: 0 Monday … 6 Sunday
  const byWeekday = Array(7).fill(0);
  for (const [day, m] of read) byWeekday[(new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)).getDay() + 6) % 7] += m;
  const weekday = byWeekday.some((m) => m > 0) ? byWeekday.indexOf(Math.max(...byWeekday)) : null;

  // writing
  const written = daysOf(writeDays, year);
  for (const [day, chars] of written) months[monthOf(day)].write += chars;
  const writtenChars = written.reduce((sum, [, n]) => sum + n, 0);
  const busiest = written.reduce((best, [day, n]) => (n > (best?.chars ?? 0) ? { day, chars: n } : best), null);

  // notes
  const created = notes.filter((n) => inYear(n.created));
  const sized = created.map((n) => ({ title: n.title, words: countWords(n.content) }));
  const longest = sized.reduce((best, n) => (n.words > (best?.words ?? 0) ? n : best), null);
  // the word of the year: the one written most in the notes touched this year
  const tally = new Map();
  for (const n of notes) if (inYear(n.updated) || inYear(n.created)) for (const w of wordsOf(n.content)) tally.set(w, (tally.get(w) ?? 0) + 1);
  const topWords = [...tally]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 7)
    .map(([word, times]) => ({ word, times }));

  // books
  const brief = (d) => ({ id: d.id, name: d.title || d.name || '', author: d.author || '', cover: d.cover || null, format: d.format || '', progress: d.progress || 0 });
  const shelf = live(docs);
  const books = shelf.filter((d) => !NOT_BOOKS.has(d.format));
  const opened = books.filter((d) => inYear(d.opened));
  const isRead = (d) => Boolean(d.finished) || (d.progress || 0) >= 0.99;
  const finished = opened.filter(isRead).sort((a, b) => b.opened - a.opened);
  const started = opened.filter((d) => !isRead(d));
  const paused = started
    .filter((d) => (d.progress || 0) >= 0.01 && (d.progress || 0) < 0.9 && now - d.opened > PAUSED_AFTER)
    .sort((a, b) => (b.progress || 0) - (a.progress || 0));

  // marks and bookmarks
  let highlights = 0;
  let comments = 0;
  let bookmarks = 0;
  let topBook = null;
  const quotes = [];
  const colors = {};
  for (const doc of shelf) {
    const marks = live(doc.marks).filter((m) => inYear(m.created));
    highlights += marks.length;
    for (const m of marks) if (typeof m.color === 'string') colors[m.color] = (colors[m.color] ?? 0) + 1;
    comments += marks.filter((m) => String(m.note ?? '').trim()).length;
    bookmarks += live(doc.bookmarks).filter((b) => inYear(b.created)).length;
    if (marks.length && marks.length > (topBook?.marks ?? 0)) topBook = { ...brief(doc), marks: marks.length };
    for (const m of marks) {
      const text = String(m.text ?? '').replace(/\s+/g, ' ').trim();
      if (text.length >= 30 && text.length <= 240) quotes.push({ text, book: doc.title || doc.name || '', created: m.created });
    }
  }
  quotes.sort((a, b) => a.created - b.created);
  // one of the year's passages, the same one every time the year is opened
  const quote = quotes.length ? quotes[(year * 7 + quotes.length * 13) % quotes.length] : null;

  const best = (key) => {
    const i = months.reduce((at, m, k) => (m[key] > months[at][key] ? k : at), 0);
    return months[i][key] > 0 ? i : null;
  };

  const numbers = {
    year,
    reading: {
      minutes: readMinutes,
      days: readDaysWith.length,
      streak: longestRun(readDaysWith),
      bestMonth: best('read'),
      since: since(readDays, year),
      record,
      weekday,
      // minutes of each day of the year, for its calendar
      daily: Object.fromEntries(read),
    },
    books: {
      finished: finished.map(brief),
      started: started.length,
      paused: paused.map(brief),
      added: books.filter((d) => inYear(d.added)).length,
    },
    marks: { highlights, comments, bookmarks, topBook, quote, colors },
    notes: {
      created: created.length,
      words: sized.reduce((sum, n) => sum + n.words, 0),
      edited: notes.filter((n) => inYear(n.updated)).length,
      longest,
      topWords,
    },
    writing: {
      chars: writtenChars,
      days: written.length,
      streak: longestRun(written.map(([day]) => day)),
      busiest,
      bestMonth: best('write'),
      since: since(writeDays, year),
    },
    months,
  };
  numbers.persona = personaOf(numbers);
  numbers.empty = !readMinutes && !opened.length && !highlights && !bookmarks && !created.length && !writtenChars;
  return numbers;
}

/**
 * Who the year made of the person, from what they did most: 'reader', 'writer', 'collector' (marks),
 * 'explorer' (many books begun) or 'beginner' (hardly anything yet).
 */
export function personaOf({ reading, books, marks, notes, writing }) {
  const scores = {
    reader: reading.minutes / 60 + books.finished.length * 3,
    writer: writing.chars / 3000 + notes.created * 0.5,
    collector: (marks.highlights + marks.bookmarks) / 8 + marks.comments / 4,
    explorer: books.started * 1.2 + books.added * 0.3,
  };
  const [top, score] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  return score >= 2 ? top : 'beginner';
}
