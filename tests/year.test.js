import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, longestRun, personaOf, wordsOf, yearFor, yearNumbers, yearSeason } from '../src/yearNumbers.js';

const at = (s) => new Date(s).getTime();
const NOW = at('2026-12-10T12:00:00');

test('my year: the year shown is this one, and the last one all through January', () => {
  assert.equal(yearFor(new Date('2026-12-10T12:00:00')), 2026);
  assert.equal(yearFor(new Date('2027-01-20T12:00:00')), 2026);
  assert.equal(yearFor(new Date('2027-02-01T12:00:00')), 2027);
  assert.equal(yearSeason(new Date('2026-12-01T12:00:00')), true);
  assert.equal(yearSeason(new Date('2027-01-31T12:00:00')), true);
  assert.equal(yearSeason(new Date('2026-06-01T12:00:00')), false);
});

test('my year: words and days in a row', () => {
  assert.equal(countWords('# Заголовок\n\nДва слова, и ещё — three words; e-mail'), 8);
  assert.equal(countWords(''), 0);
  assert.equal(longestRun(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-03', '2026-12-30', '2026-12-31']), 3);
  assert.equal(longestRun([]), 0);
});

test('my year: reading, books put aside, marks and notes of that year only', () => {
  const docs = [
    { id: 'a', title: 'Read', opened: at('2026-05-02T10:00'), progress: 0.4, finished: true, marks: [{ created: at('2026-05-01T10:00'), text: 'A passage long enough to be quoted back to its reader.', note: 'yes' }, { created: at('2025-05-01T10:00'), text: 'old' }] },
    { id: 'b', title: 'To the end', opened: at('2026-11-30T10:00'), progress: 0.995 },
    { id: 'c', title: 'Aside', opened: at('2026-03-01T10:00'), progress: 0.35, bookmarks: [{ created: at('2026-03-01T10:00') }, { created: at('2026-03-02T10:00'), trashed: at('2026-03-03T10:00') }] },
    { id: 'd', title: 'Reading now', opened: at('2026-12-09T10:00'), progress: 0.5, added: at('2026-12-01T10:00') },
    { id: 'e', title: 'Last year', opened: at('2025-12-01T10:00'), progress: 1, finished: true },
    { id: 'f', title: 'Trashed', opened: at('2026-04-01T10:00'), finished: true, trashed: at('2026-04-02T10:00') },
  ];
  const notes = [
    { title: 'One', content: 'one two three', created: at('2026-01-05T10:00'), updated: at('2026-01-05T10:00') },
    { title: 'Long', content: 'a b c d e f', created: at('2026-07-05T10:00'), updated: at('2026-12-05T10:00') },
    { title: 'Old', content: 'x y', created: at('2025-07-05T10:00'), updated: at('2026-02-05T10:00') },
  ];
  const y = yearNumbers({
    year: 2026,
    docs,
    notes,
    readDays: { '2025-12-31': 50, '2026-03-01': 20, '2026-03-02': 0.5, '2026-03-03': 10, '2026-03-04': 15, '2026-11-01': 40 },
    writeDays: { '2026-07-05': 900, '2026-07-06': 100, '2026-07-07': 0 },
    now: NOW,
  });
  assert.equal(y.reading.minutes, 86);
  assert.equal(y.reading.days, 4); // half a minute is not a day of reading
  assert.equal(y.reading.streak, 2);
  assert.equal(y.reading.bestMonth, 2); // March: 45.5 minutes, November 40
  assert.equal(y.reading.since, null); // the log goes back past the year's first week
  assert.deepEqual(y.books.finished.map((b) => b.id), ['b', 'a']);
  assert.equal(y.books.started, 2);
  assert.deepEqual(y.books.paused.map((b) => b.id), ['c']); // d was opened yesterday
  assert.equal(y.books.added, 1);
  assert.equal(y.marks.highlights, 1);
  assert.equal(y.marks.comments, 1);
  assert.equal(y.marks.bookmarks, 1);
  assert.equal(y.marks.topBook.id, 'a');
  assert.match(y.marks.quote.text, /^A passage/);
  assert.equal(y.notes.created, 2);
  assert.equal(y.notes.words, 9);
  assert.equal(y.notes.edited, 3);
  assert.equal(y.notes.longest.title, 'Long');
  assert.equal(y.writing.chars, 1000);
  assert.equal(y.writing.days, 2);
  assert.equal(y.writing.streak, 2);
  assert.deepEqual(y.writing.busiest, { day: '2026-07-05', chars: 900 });
  assert.equal(y.months[6].write, 1000);
  assert.equal(y.empty, false);
});

test('my year: a log that began late says since when; an empty year is empty', () => {
  const y = yearNumbers({ year: 2026, readDays: { '2026-11-20': 30 }, writeDays: { '2026-10-01': 5 }, now: NOW });
  assert.equal(y.reading.since, '2026-11-20');
  assert.equal(y.writing.since, '2026-10-01');
  const none = yearNumbers({ year: 2026, now: NOW });
  assert.equal(none.empty, true);
  assert.equal(none.persona, 'beginner');
  assert.equal(none.marks.quote, null);
});

test('my year: the persona follows what was done most', () => {
  const base = { reading: { minutes: 0 }, books: { finished: [], started: 0, added: 0 }, marks: { highlights: 0, bookmarks: 0, comments: 0 }, notes: { created: 0 }, writing: { chars: 0 } };
  assert.equal(personaOf({ ...base, reading: { minutes: 1200 } }), 'reader');
  assert.equal(personaOf({ ...base, writing: { chars: 60000 }, notes: { created: 10 } }), 'writer');
  assert.equal(personaOf({ ...base, marks: { highlights: 80, bookmarks: 10, comments: 5 } }), 'collector');
  assert.equal(personaOf({ ...base, books: { finished: [], started: 9, added: 12 } }), 'explorer');
  assert.equal(personaOf(base), 'beginner');
});

test('my year: the record day, the weekday, the colours and the word of the year', () => {
  const y = yearNumbers({
    year: 2026,
    // 2026-03-01 is a Sunday, 2026-03-02 a Monday
    readDays: { '2026-03-01': 90, '2026-03-02': 20, '2026-03-08': 40 },
    docs: [
      { id: 'a', title: 'A', format: 'epub', marks: [{ color: 'green', created: at('2026-03-01T10:00') }, { color: 'green', created: at('2026-03-02T10:00') }, { color: 'pink', created: at('2026-03-03T10:00') }] },
      { id: 'n', title: 'Ticket', format: 'html', opened: at('2026-03-01T10:00'), finished: true },
      { id: 't', title: 'Notes', format: 'txt', opened: at('2026-03-01T10:00'), progress: 0.5 },
    ],
    notes: [{ title: 'Garden', content: 'Пионы, пионы и ещё пионы. Который раз пишу про сад: сад, сад. https://example.com/garden\n```\nconsole.log(garden)\n```', created: at('2026-05-01T10:00'), updated: at('2026-05-01T10:00') }],
    now: NOW,
  });
  assert.deepEqual(y.reading.record, { day: '2026-03-01', minutes: 90 });
  assert.equal(y.reading.weekday, 6); // Sunday: 90 + 40
  assert.equal(y.reading.daily['2026-03-02'], 20);
  assert.deepEqual(y.marks.colors, { green: 2, pink: 1 });
  assert.deepEqual(y.books.finished, []); // a web page is not a book
  assert.equal(y.books.started, 0);
  assert.deepEqual(y.notes.topWords, [{ word: 'пионы', times: 3 }]); // «сад» is too short, links and code are left out
  assert.deepEqual(wordsOf('Ёжики и ЁЖИКИ, который'), ['ежики', 'ежики']);
});
