// Taking a rewritten line's old words out of a PDF's page, not only covering them (pdfedit.js,
// applyEdits). The page's content stream is read for its text-showing operators; pdf.js, which
// already understands the fonts, says where each of them draws. The operators of the edited line are
// replaced by a move of the same width, so nothing after them shifts. The idea and the scanner come
// from OCTO PDF Editor.
//
// Never worse than covering: a line is only taken out when the operators found for it spell exactly
// the words the person edited, and the page is read again afterwards: unless every other letter is
// where it was, the page is left as it came (and the line is covered, as before).

import { PDFArray, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';

// ---------- the content stream ----------

const isSpace = (c) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelimiter = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;

/** The length in bytes of a string operand, (literal) or <hex>. */
function stringLength(b, start, end) {
  if (b[start] === 60) {
    let digits = 0;
    for (let k = start + 1; k < end - 1; k++) if (!isSpace(b[k])) digits++;
    return Math.ceil(digits / 2);
  }
  let length = 0;
  for (let k = start + 1; k < end - 1; k++) {
    if (b[k] !== 92) {
      length++;
      continue;
    }
    const c = b[++k];
    if (c >= 48 && c <= 55) {
      for (let m = 1; m < 3 && b[k + 1] >= 48 && b[k + 1] <= 55; m++) k++;
      length++;
    } else if (c === 13) {
      if (b[k + 1] === 10) k++;
    } else if (c !== 10) length++;
  }
  return length;
}

/** The text-showing operators (Tj TJ ' ") of a content stream, in order, with where each one stands. */
export function scanTextOps(b) {
  const ops = [];
  const n = b.length;
  let i = 0;
  let start = -1;
  let operands = [];
  while (i < n) {
    const c = b[i];
    if (isSpace(c)) {
      i++;
      continue;
    }
    if (c === 37) {
      while (i < n && b[i] !== 10 && b[i] !== 13) i++;
      continue;
    }
    const from = i;
    let string = false;
    if (c === 40) {
      let depth = 1;
      i++;
      while (i < n && depth) {
        if (b[i] === 92) i++;
        else if (b[i] === 40) depth++;
        else if (b[i] === 41) depth--;
        i++;
      }
      string = true;
    } else if (c === 60) {
      if (b[i + 1] === 60) i += 2;
      else {
        while (i < n && b[i] !== 62) i++;
        i++;
        string = true;
      }
    } else if (c === 62) i += b[i + 1] === 62 ? 2 : 1;
    else if (c === 91 || c === 93 || c === 123 || c === 125) i++;
    else if (c === 47) {
      i++;
      while (i < n && !isSpace(b[i]) && !isDelimiter(b[i])) i++;
    } else {
      while (i < n && !isSpace(b[i]) && !isDelimiter(b[i])) i++;
      if (i === from) {
        i++;
        continue;
      }
      const word = String.fromCharCode(...b.subarray(from, Math.min(i, from + 16)));
      if (!/^[-+.\d]/.test(word) && word !== 'true' && word !== 'false' && word !== 'null') {
        if (word === 'Tj' || word === 'TJ' || word === "'" || word === '"') {
          ops.push({ start: start < 0 ? from : start, end: i, op: word, bytes: operands.reduce((sum, [s, e]) => sum + stringLength(b, s, e), 0) });
        } else if (word === 'ID') {
          // the bytes of a picture set into the stream: skipped up to EI
          i++;
          while (i < n - 2 && !(isSpace(b[i]) && b[i + 1] === 69 && b[i + 2] === 73 && (i + 3 >= n || isSpace(b[i + 3]) || isDelimiter(b[i + 3])))) i++;
          i += 3;
        }
        start = -1;
        operands = [];
        continue;
      }
    }
    if (string) operands.push([from, i]);
    if (start < 0) start = from;
  }
  return ops;
}

// ---------- where each operator draws (pdf.js) ----------

const IDENTITY = [1, 0, 0, 1, 0, 0];
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const apply = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];

/**
 * The text of a page as drawn: one run per text-showing operator of the page's own stream (text
 * inside a form is kept apart, in `others`), with each letter's place in the page's own units.
 * `clips` when some text is also a clipping path: then nothing may be taken out.
 */
export async function pageRuns(page, OPS) {
  const list = await page.getOperatorList({ annotationMode: 0 });
  let ctm = IDENTITY;
  let ts = { font: null, size: 0, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0, tm: IDENTITY, x: 0, y: 0, lx: 0, ly: 0 };
  const stack = [];
  const runs = [];
  const others = [];
  let form = 0;
  let clips = false;
  const fontOf = (id) => {
    try {
      return page.commonObjs.has(id) ? page.commonObjs.get(id) : null;
    } catch {
      return null;
    }
  };
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i];
    const a = list.argsArray[i];
    if (fn === OPS.paintFormXObjectBegin) {
      form++;
      stack.push({ ctm, ts: { ...ts } });
      if (a?.[0]) ctm = mul(Array.from(a[0]), ctm);
    } else if (fn === OPS.paintFormXObjectEnd) {
      form--;
      if (stack.length) ({ ctm, ts } = stack.pop());
    } else if (fn === OPS.save) stack.push({ ctm, ts: { ...ts } });
    else if (fn === OPS.restore) {
      if (stack.length) ({ ctm, ts } = stack.pop());
    } else if (fn === OPS.transform) ctm = mul(a, ctm);
    else if (fn === OPS.beginText) Object.assign(ts, { tm: IDENTITY, x: 0, y: 0, lx: 0, ly: 0 });
    else if (fn === OPS.setFont) Object.assign(ts, { font: a[0], size: a[1] });
    else if (fn === OPS.setCharSpacing) ts.cs = a[0];
    else if (fn === OPS.setWordSpacing) ts.ws = a[0];
    else if (fn === OPS.setHScale) ts.hs = a[0] / 100;
    else if (fn === OPS.setLeading) ts.lead = -a[0];
    else if (fn === OPS.setTextRise) ts.rise = a[0];
    else if (fn === OPS.setTextRenderingMode) clips ||= a[0] >= 4;
    else if (fn === OPS.moveText || fn === OPS.setLeadingMoveText) {
      if (fn === OPS.setLeadingMoveText) ts.lead = a[1];
      ts.lx += a[0];
      ts.ly += a[1];
      ts.x = ts.lx;
      ts.y = ts.ly;
    } else if (fn === OPS.nextLine) {
      ts.ly += ts.lead;
      ts.x = ts.lx;
      ts.y = ts.ly;
    } else if (fn === OPS.setTextMatrix) {
      ts.tm = Array.from(a.length >= 6 ? a : a[0]).slice(0, 6);
      ts.x = ts.y = ts.lx = ts.ly = 0;
    } else if (fn === OPS.showText) {
      const font = fontOf(ts.font);
      const unit = font?.fontMatrix?.[0] ?? 0.001;
      const matrix = mul([1, 0, 0, 1, ts.x, ts.y], mul(ts.tm, ctm));
      const glyphs = [];
      let advance = 0;
      let count = 0;
      for (const g of a[0] ?? []) {
        if (typeof g === 'number') {
          advance -= (g * ts.size) / 1000;
          continue;
        }
        if (!g) continue;
        count++;
        const [x, y] = apply(matrix, advance * ts.hs, ts.rise);
        const width = (g.width ?? 0) * ts.size * unit;
        const [ex, ey] = apply(matrix, (advance + width) * ts.hs, ts.rise);
        glyphs.push({ text: g.unicode ?? '', x, y, ex, ey });
        advance += width + (g.isSpace ? ts.ws : 0) + ts.cs;
      }
      const run = { glyphs, count, advance, size: ts.size, sound: Boolean(font) && !font.vertical && ts.size > 0 && ts.hs > 0, ws: ts.ws, cs: ts.cs };
      (form > 0 ? others : runs).push(run);
      ts.x += advance * ts.hs;
    }
  }
  return { runs, others, clips };
}

// ---------- which operators are the edited line ----------

/** Letters only, the same however they are spaced or composed. */
const squash = (s) => String(s).normalize('NFKC').replace(/\s+/g, '');

/**
 * The runs that make up an edit's line, or null when they cannot be told for certain: every letter of
 * each chosen run lies on the line, and together they spell what the person saw (edit.original).
 * The edit's place is in fractions of the page as shown (viewport).
 */
export function runsOfLine(runs, viewport, edit) {
  const vw = viewport.width;
  const vh = viewport.height;
  const size = edit.size * vw;
  const left = edit.x * vw - size * 0.3;
  const right = (edit.x + edit.w) * vw + size * 0.3;
  const base = edit.base * vh;
  const chosen = [];
  for (let i = 0; i < runs.length; i++) {
    const shown = runs[i].glyphs.filter((g) => squash(g.text));
    if (!shown.length) continue;
    const inside = shown.filter((g) => {
      const [x, y] = viewport.convertToViewportPoint(g.x, g.y);
      const [ex] = viewport.convertToViewportPoint(g.ex, g.ey);
      const middle = (x + ex) / 2;
      return Math.abs(y - base) < size * 0.3 && middle > left && middle < right;
    });
    if (!inside.length) continue;
    // an operator that also draws elsewhere cannot go: its other letters would go with it
    if (inside.length !== shown.length || !runs[i].sound) return null;
    const [x] = viewport.convertToViewportPoint(shown[0].x, shown[0].y);
    chosen.push({ index: i, x });
  }
  if (!chosen.length) return null;
  const words = [...chosen].sort((a, b) => a.x - b.x).map(({ index }) => runs[index].glyphs.map((g) => g.text).join(''));
  return squash(words.join('')) === squash(edit.original) ? chosen.map((c) => c.index) : null;
}

// ---------- the rewrite ----------

/** The page's content streams as one, and the references that held them. */
function contentOf(pdf, page) {
  const contents = page.node.Contents();
  if (!contents) return null;
  const raw = page.node.get(PDFName.of('Contents'));
  const items = contents instanceof PDFArray ? contents.asArray() : [raw];
  const parts = [];
  for (const item of items) {
    const stream = pdf.context.lookup(item);
    if (!(stream instanceof PDFRawStream)) return null;
    parts.push(decodePDFRawStream(stream).decode(), new Uint8Array([10]));
  }
  const refs = [...items];
  // the array itself may be an object of its own
  if (contents instanceof PDFArray && raw !== contents) refs.push(raw);
  return { bytes: join(parts), refs, raw };
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** The stream with these operators replaced by a move of the same width. */
function without(bytes, ops, runs, gone) {
  const parts = [];
  let at = 0;
  for (const index of [...gone].sort((a, b) => a - b)) {
    const op = ops[index];
    const run = runs[index];
    const shift = ((-run.advance * 1000) / run.size).toFixed(3);
    const before = op.op === "'" ? ' T*' : op.op === '"' ? ` ${run.ws} Tw ${run.cs} Tc T*` : '';
    parts.push(bytes.subarray(at, op.start), ascii(`${before} [${shift}] TJ `));
    at = op.end;
  }
  parts.push(bytes.subarray(at));
  return join(parts);
}

/** Every letter and its place, to tell whether two readings of a page are the same. */
const places = (runs) => runs.flatMap((r) => r.glyphs.filter((g) => squash(g.text)).map((g) => `${g.text}@${Math.round(g.x * 2)},${Math.round(g.y * 2)}`)).sort().join('|');

/**
 * Takes the old words of the edited lines out of `pdf` (pdf-lib), whose pages `shown` (pdf.js, the
 * same file) reads. reopen(bytes) → a pdf.js document, to check the result. Returns the ids of the
 * edits whose words are gone; a page that cannot be changed safely is not touched.
 */
export async function removeOldText({ pdf, shown, edits, OPS, reopen, close }) {
  const pages = pdf.getPages();
  const changed = []; // { index, old, ref, ids, kept }
  const byPage = new Map();
  for (const e of edits) {
    if (!e.original?.trim() || e.text === e.original) continue;
    byPage.set(e.page, [...(byPage.get(e.page) ?? []), e]);
  }
  for (const [number, list] of byPage) {
    try {
      const page = pages[number - 1];
      if (!page) continue;
      const source = await shown.getPage(number);
      const content = contentOf(pdf, page);
      if (!content) continue;
      const ops = scanTextOps(content.bytes);
      const { runs, others, clips } = await pageRuns(source, OPS);
      // the two readings must agree operator by operator: as many, each with the same count of letters
      if (clips || ops.length !== runs.length) continue;
      if (runs.some((r, i) => r.count && ops[i].bytes !== r.count && ops[i].bytes !== r.count * 2)) continue;
      const viewport = source.getViewport({ scale: 1 });
      const gone = new Set();
      const ids = [];
      for (const e of list) {
        const found = runsOfLine(runs, viewport, e);
        if (!found) continue;
        found.forEach((i) => gone.add(i));
        ids.push(e.id);
      }
      if (!ids.length) continue;
      const stream = pdf.context.flateStream(without(content.bytes, ops, runs, gone));
      const ref = pdf.context.register(stream);
      page.node.set(PDFName.of('Contents'), ref);
      changed.push({ index: number - 1, old: content, ref, ids, kept: places(runs.filter((_, i) => !gone.has(i))) + '#' + places(others) });
    } catch (err) {
      console.warn(`page ${number}: the old words stay under the cover`, err);
    }
  }
  if (!changed.length) return new Set();

  // read the changed file again: every letter that was to stay must be where it was
  const done = new Set();
  let check = null;
  try {
    check = await reopen(await pdf.save());
  } catch (err) {
    console.warn('the changed file could not be read back', err);
  }
  for (const c of changed) {
    let same = false;
    try {
      if (check) {
        const { runs, others } = await pageRuns(await check.getPage(c.index + 1), OPS);
        same = places(runs) + '#' + places(others) === c.kept;
      }
    } catch (err) {
      console.warn(err);
    }
    const page = pages[c.index];
    if (same) c.ids.forEach((id) => done.add(id));
    else {
      page.node.set(PDFName.of('Contents'), c.old.raw);
      pdf.context.delete(c.ref);
    }
  }
  if (check) await close(check);

  // the old streams go from the file, or the words taken out would still be in it
  const used = new Set();
  for (const page of pdf.getPages()) {
    const raw = page.node.get(PDFName.of('Contents'));
    if (!raw) continue;
    used.add(String(raw));
    const contents = page.node.Contents();
    if (contents instanceof PDFArray) contents.asArray().forEach((item) => used.add(String(item)));
  }
  for (const c of changed) {
    for (const ref of c.old.refs) if (!used.has(String(ref)) && c.ids.every((id) => done.has(id))) pdf.context.delete(ref);
  }
  return done;
}
