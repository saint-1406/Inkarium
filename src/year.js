// "My year": the year's numbers (yearNumbers.js) as a few full-screen slides, one thought each, turned
// with a tap (left third: back), a swipe or the arrow keys. Slides with nothing to say are left out.
// The last one sums the year up and can be saved as a picture to share.

import { h } from './overlays.js';
import { count, currentLocale, formatNumber, t } from './i18n.js';
import { motionOn } from './motion.js';
import { logoMark } from './logo.js';

const monthName = (i, style = 'long') => new Intl.DateTimeFormat(currentLocale(), { month: style }).format(new Date(2026, i, 15));
const monthIn = (i) => t('year.monthsIn')[i];
const dayName = (key) => new Intl.DateTimeFormat(currentLocale(), { day: 'numeric', month: 'long' }).format(new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)));

/** A number that counts up to its value when its slide shows. */
const big = (value, cls = '') => h('span', { class: `year-big ${cls}`.trim(), 'data-to': String(Math.round(value)) }, formatNumber(Math.round(value)));

/** Minutes read as the big number and its unit: hours when there are a few, else minutes. */
function readTime(minutes) {
  if (minutes >= 120) {
    const hours = Math.floor(minutes / 60);
    return { value: hours, unit: count(hours, 'hour').replace(/^[\d\s ,.]+/, ''), rest: minutes % 60 };
  }
  return { value: minutes, unit: count(minutes, 'minute').replace(/^[\d\s ,.]+/, ''), rest: 0 };
}
const unitOf = (n, noun) => count(n, noun).replace(/^[\d\s ,.]+/, '');

function cover(book, cls = 'year-cover') {
  return book.cover ? h('img', { class: cls, src: book.cover, alt: '' }) : h('span', { class: `${cls} year-cover-blank` }, (book.format || '•').toUpperCase());
}

// ---------- the slides ----------

function slides(y, { name, onBook }) {
  const list = [];
  const slide = (key, ...children) => list.push({ key, node: h('section', { class: `year-slide year-s-${key}` }, ...children) });

  slide(
    'intro',
    h('p', { class: 'year-kicker' }, logoMark('year-logo'), 'Inkarium · by OCTO'),
    h('span', { class: 'year-huge' }, String(y.year)),
    h('h2', { class: 'year-title' }, t('year.introTitle')),
    h('p', { class: 'year-text' }, name?.trim() ? t('year.introHelloName', name.trim()) : t('year.introHello')),
    h('p', { class: 'year-hint' }, t('year.tapHint')),
  );

  if (y.empty) {
    slide('empty', h('p', { class: 'year-kicker' }, t('year.title')), h('h2', { class: 'year-title' }, t('year.emptyTitle')), h('p', { class: 'year-text' }, t('year.emptyText')));
    return list;
  }

  const r = y.reading;
  if (r.minutes > 0) {
    const time = readTime(r.minutes);
    slide(
      'read',
      h('p', { class: 'year-kicker' }, t('year.readKicker')),
      h('p', { class: 'year-lead' }, t('year.readLead')),
      h('p', { class: 'year-number' }, big(time.value), h('span', { class: 'year-unit' }, time.unit)),
      time.rest ? h('p', { class: 'year-text' }, t('year.andMinutes', count(time.rest, 'minute'))) : null,
      h(
        'ul',
        { class: 'year-facts' },
        r.days ? h('li', {}, t('year.readDays', count(r.days, 'day'))) : null,
        r.streak > 1 ? h('li', {}, t('year.readStreak', count(r.streak, 'day'))) : null,
        r.bestMonth !== null ? h('li', {}, t('year.bestMonth', monthIn(r.bestMonth))) : null,
      ),
      r.since ? h('p', { class: 'year-note' }, t('year.readSince', dayName(r.since))) : null,
    );
  }

  const b = y.books;
  if (b.finished.length || b.started) {
    slide(
      'books',
      h('p', { class: 'year-kicker' }, t('year.booksKicker')),
      h('p', { class: 'year-lead' }, t(b.finished.length ? 'year.booksLead' : 'year.booksNone')),
      b.finished.length ? h('p', { class: 'year-number' }, big(b.finished.length), h('span', { class: 'year-unit' }, unitOf(b.finished.length, 'book'))) : null,
      b.finished.length
        ? h(
            'div',
            { class: 'year-covers', style: `--n: ${Math.min(b.finished.length, 9)}` },
            b.finished.slice(0, 9).map((book, i) => h('span', { class: 'year-cover-wrap', style: `--i: ${i}`, title: book.name }, cover(book))),
          )
        : null,
      h(
        'ul',
        { class: 'year-facts' },
        b.started ? h('li', {}, t('year.booksStarted', count(b.started, 'book'))) : null,
        b.added ? h('li', {}, t('year.booksAdded', count(b.added, 'book'))) : null,
      ),
    );
  }

  if (b.paused.length) {
    slide(
      'paused',
      h('p', { class: 'year-kicker' }, t('year.pausedKicker')),
      h('h2', { class: 'year-title' }, t('year.pausedTitle', count(b.paused.length, 'book'))),
      h('p', { class: 'year-text' }, t('year.pausedText')),
      h(
        'ul',
        { class: 'year-paused' },
        b.paused.slice(0, 4).map((book) =>
          h(
            'li',
            {},
            h(
              'button',
              { type: 'button', class: 'year-paused-book', onclick: () => onBook?.(book.id), title: t('year.pausedOpen') },
              cover(book, 'year-paused-cover'),
              h(
                'span',
                { class: 'year-paused-text' },
                h('span', { class: 'year-paused-name' }, book.name),
                book.author ? h('span', { class: 'year-paused-author' }, book.author) : null,
                h('span', { class: 'year-bar' }, h('i', { style: `width: ${Math.round(book.progress * 100)}%` })),
                h('span', { class: 'year-paused-pct' }, t('year.pausedAt', Math.round(book.progress * 100))),
              ),
            ),
          ),
        ),
      ),
    );
  }

  const m = y.marks;
  if (m.highlights || m.bookmarks) {
    slide(
      'marks',
      h('p', { class: 'year-kicker' }, t('year.marksKicker')),
      h('p', { class: 'year-lead' }, t('year.marksLead')),
      h('p', { class: 'year-number' }, big(m.highlights || m.bookmarks), h('span', { class: 'year-unit' }, unitOf(m.highlights || m.bookmarks, m.highlights ? 'highlight' : 'bookmark'))),
      h(
        'ul',
        { class: 'year-facts' },
        m.highlights && m.comments ? h('li', {}, t('year.marksComments', count(m.comments, 'comment'))) : null,
        m.highlights && m.bookmarks ? h('li', {}, t('year.marksBookmarks', count(m.bookmarks, 'bookmark'))) : null,
        m.topBook ? h('li', {}, t('year.marksTop', m.topBook.name)) : null,
      ),
      m.quote ? h('blockquote', { class: 'year-quote' }, h('p', {}, `«${m.quote.text}»`), h('cite', {}, m.quote.book)) : null,
    );
  }

  const n = y.notes;
  const w = y.writing;
  if (n.created || w.chars) {
    const words = n.words || Math.round(w.chars / 6.5);
    slide(
      'notes',
      h('p', { class: 'year-kicker' }, t('year.notesKicker')),
      h('p', { class: 'year-lead' }, t(n.words ? 'year.notesLead' : 'year.notesLeadTyped')),
      h('p', { class: 'year-number' }, big(words), h('span', { class: 'year-unit' }, unitOf(words, 'word'))),
      h(
        'ul',
        { class: 'year-facts' },
        n.created ? h('li', {}, t('year.notesCreated', count(n.created, 'note'))) : null,
        w.chars ? h('li', {}, t('year.notesTyped', formatNumber(w.chars))) : null,
        w.streak > 1 ? h('li', {}, t('year.notesStreak', count(w.streak, 'day'))) : null,
        w.busiest ? h('li', {}, t('year.notesBusiest', dayName(w.busiest.day))) : null,
        n.longest?.words ? h('li', {}, t('year.notesLongest', n.longest.title, count(n.longest.words, 'word'))) : null,
      ),
      w.since && w.chars ? h('p', { class: 'year-note' }, t('year.writeSince', dayName(w.since))) : null,
    );
  }

  const maxRead = Math.max(...y.months.map((x) => x.read));
  const maxWrite = Math.max(...y.months.map((x) => x.write));
  if ((maxRead > 0) + (maxWrite > 0) >= 1 && y.months.filter((x) => x.read || x.write).length >= 2) {
    slide(
      'rhythm',
      h('p', { class: 'year-kicker' }, t('year.rhythmKicker')),
      h('h2', { class: 'year-title' }, t('year.rhythmTitle')),
      h(
        'div',
        { class: 'year-chart', role: 'img', 'aria-label': t('year.rhythmLabel') },
        y.months.map((x, i) =>
          h(
            'span',
            { class: 'year-month', title: monthName(i) },
            h(
              'span',
              { class: 'year-cols' },
              maxRead ? h('i', { class: 'read', style: `--v: ${x.read / maxRead}` }) : null,
              maxWrite ? h('i', { class: 'write', style: `--v: ${x.write / maxWrite}` }) : null,
            ),
            h('span', { class: 'year-month-name' }, monthName(i, 'narrow')),
          ),
        ),
      ),
      h(
        'p',
        { class: 'year-legend' },
        maxRead ? h('span', { class: 'read' }, t('year.rhythmRead')) : null,
        maxWrite ? h('span', { class: 'write' }, t('year.rhythmWrite')) : null,
      ),
      h(
        'ul',
        { class: 'year-facts' },
        r.bestMonth !== null ? h('li', {}, t('year.rhythmBestRead', monthIn(r.bestMonth))) : null,
        w.bestMonth !== null ? h('li', {}, t('year.rhythmBestWrite', monthIn(w.bestMonth))) : null,
      ),
    );
  }
  return list;
}

/** The four numbers the year comes down to (the last slide and the picture). */
function summary(y) {
  const minutes = y.reading.minutes;
  const hours = minutes >= 120;
  const words = y.notes.words || Math.round(y.writing.chars / 6.5);
  return [
    { value: hours ? Math.floor(minutes / 60) : minutes, label: t(hours ? 'year.tileHours' : 'year.tileMinutes') },
    { value: y.books.finished.length, label: t('year.tileBooks') },
    { value: y.marks.highlights, label: t('year.tileMarks') },
    { value: words, label: t('year.tileWords') },
  ];
}

function finale(y, { onSave, onAgain }) {
  return {
    key: 'finale',
    node: h(
      'section',
      { class: 'year-slide year-s-finale' },
      h('p', { class: 'year-kicker' }, t('year.finaleKicker', y.year)),
      h('h2', { class: 'year-persona' }, t(`year.persona.${y.persona}.title`)),
      h('p', { class: 'year-text' }, t(`year.persona.${y.persona}.about`)),
      h(
        'div',
        { class: 'year-tiles' },
        summary(y).map((s) => h('div', { class: 'year-tile' }, big(s.value, 'year-tile-n'), h('span', { class: 'year-tile-label' }, s.label))),
      ),
      h(
        'div',
        { class: 'year-actions' },
        h('button', { type: 'button', class: 'year-btn primary', onclick: onSave }, t('year.save')),
        h('button', { type: 'button', class: 'year-btn', onclick: onAgain }, t('year.again')),
      ),
    ),
  };
}

// ---------- the picture ----------

async function picture(root, y) {
  await document.fonts?.ready;
  const css = getComputedStyle(root);
  const color = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const bg = color('--bg', '#141414');
  const ink = color('--ink', '#eeeeee');
  const dim = color('--ink-dim', '#888888');
  const accent = color('--accent', '#c5f24c');
  const display = color('--font-display', 'Georgia, serif');
  const ui = color('--font-ui', 'system-ui, sans-serif');

  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // the year's ring, as on the slides
  g.globalAlpha = 0.18;
  g.fillStyle = accent;
  g.beginPath();
  g.arc(W * 0.86, H * 0.16, 360, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
  g.strokeStyle = accent;
  g.lineWidth = 6;
  g.beginPath();
  g.arc(W * 0.86, H * 0.16, 250, 0, Math.PI * 2);
  g.stroke();

  g.textBaseline = 'alphabetic';
  g.fillStyle = dim;
  g.font = `600 30px ${ui}`;
  g.fillText('INKARIUM · BY OCTO', 90, 140);
  g.fillStyle = ink;
  g.font = `600 220px ${display}`;
  g.fillText(String(y.year), 80, 380);
  g.fillStyle = accent;
  g.font = `600 76px ${display}`;
  g.fillText(t(`year.persona.${y.persona}.title`), 90, 500);

  const tiles = summary(y);
  tiles.forEach((s, i) => {
    // two columns of 445 px, 30 apart, centred
    const left = 80 + (i % 2) * 475;
    const x = left + 20;
    const top = 600 + Math.floor(i / 2) * 290;
    g.fillStyle = ink;
    g.globalAlpha = 0.06;
    g.beginPath();
    g.roundRect(left, top, 445, 250, 36);
    g.fill();
    g.globalAlpha = 1;
    g.fillStyle = ink;
    g.font = `600 110px ${display}`;
    g.fillText(formatNumber(Math.round(s.value)), x + 16, top + 140);
    g.fillStyle = dim;
    g.font = `500 34px ${ui}`;
    g.fillText(s.label, x + 20, top + 200, 390);
  });
  g.fillStyle = dim;
  g.font = `500 30px ${ui}`;
  g.fillText(t('year.pictureFoot'), 90, H - 80, W - 180);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

// ---------- the overlay ----------

function countUp(slide) {
  const items = slide.querySelectorAll('[data-to]');
  if (!motionOn()) return;
  const start = performance.now();
  const span = 900;
  for (const el of items) el.textContent = formatNumber(0);
  const step = (now) => {
    const k = Math.min(1, (now - start) / span);
    const eased = 1 - (1 - k) ** 3;
    for (const el of items) el.textContent = formatNumber(Math.round(Number(el.dataset.to) * eased));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Opens the year over everything. numbers: yearNumbers(); name: the person's name; onBook(id): a put
 * aside book was picked (the year closes first); download(name, bytes, type): saves the picture.
 */
export function openYear(numbers, { name = '', onBook, download, onClose } = {}) {
  const before = document.activeElement;
  let at = 0;
  let list = [];
  const bars = h('div', { class: 'year-bars', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'year-stage', 'aria-live': 'polite' });
  const closeBtn = h('button', { type: 'button', class: 'year-close', title: t('year.close'), 'aria-label': t('year.close'), onclick: () => close() }, '✕');
  const prevBtn = h('button', { type: 'button', class: 'year-arrow prev', title: t('year.prev'), 'aria-label': t('year.prev'), onclick: () => go(at - 1) }, '‹');
  const nextBtn = h('button', { type: 'button', class: 'year-arrow next', title: t('year.next'), 'aria-label': t('year.next'), onclick: () => go(at + 1) }, '›');
  const root = h('div', { class: 'year', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('year.title'), tabindex: '-1' }, bars, closeBtn, stage, prevBtn, nextBtn);

  const save = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      download?.(t('year.fileName', numbers.year), await picture(root, numbers), 'image/png');
    } catch (err) {
      console.error(err);
    } finally {
      button.disabled = false;
    }
  };
  list = slides(numbers, { name, onBook: (id) => close(() => onBook?.(id)) });
  if (!numbers.empty) list.push(finale(numbers, { onSave: save, onAgain: () => go(0) }));
  bars.replaceChildren(...list.map(() => h('i', {}, h('b'))));

  function go(i) {
    if (i < 0 || i >= list.length) return;
    const dir = i >= at ? 'fwd' : 'back';
    at = i;
    const { key, node } = list[at];
    root.dataset.slide = key;
    node.classList.remove('in-fwd', 'in-back');
    if (motionOn()) node.classList.add(`in-${dir}`);
    stage.replaceChildren(node);
    [...bars.children].forEach((bar, k) => bar.classList.toggle('done', k <= at));
    prevBtn.disabled = at === 0;
    nextBtn.disabled = at === list.length - 1;
    countUp(node);
  }

  // a tap turns the page: the left third goes back; a swipe does the same; buttons inside do their own thing
  let down = null;
  stage.addEventListener('pointerdown', (e) => {
    down = e.target.closest('button, a, input') ? null : { x: e.clientX, y: e.clientY };
  });
  stage.addEventListener('pointerup', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(at + (dx < 0 ? 1 : -1));
    else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) go(e.clientX < root.clientWidth / 3 ? at - 1 : at + 1);
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.target.closest('button'))) go(at + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(at - 1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  function close(then) {
    root.classList.add('closing');
    const done = () => {
      root.remove();
      onClose?.();
      if (then) then();
      else before?.focus?.({ preventScroll: true });
    };
    if (motionOn()) setTimeout(done, 180);
    else done();
  }

  document.body.append(root);
  go(0);
  root.focus({ preventScroll: true });
  return { close };
}
