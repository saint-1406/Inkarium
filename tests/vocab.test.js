import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEntry, findWord, liveWords, makeEntry, mergeVocab, putEntry, removeEntry, searchWords, sentenceAround, validVocab, vocabCsv, vocabText, yandexLink } from '../src/vocab.js';
import { mergeSettings } from '../src/sync/merge.js';

const T = 1_800_000_000_000;

test('vocabulary: a word is added, changed and removed, and a removal is remembered', () => {
  const a = makeEntry({ word: '  Diviners ', translation: 'прорицатели', context: 'Ahead, a few hooded Diviners came.', book: { id: 'd-1', title: 'Book' } }, T);
  assert.equal(a.word, 'Diviners');
  let list = putEntry([], a, T);
  assert.equal(findWord(list, 'diviners').id, a.id);
  list = putEntry(list, { ...a, note: 'гадалки' }, T + 10);
  assert.equal(liveWords(list)[0].note, 'гадалки');
  assert.equal(liveWords(list)[0].edited, T + 10);
  list = removeEntry(list, a.id, T + 20);
  assert.deepEqual(liveWords(list), []);
  assert.deepEqual(list, [{ id: a.id, created: T, edited: T + 20, trashed: T + 20 }]);
  assert.ok(validVocab(list));
  // half a year later the removal is forgotten
  assert.deepEqual(putEntry(list, makeEntry({ word: 'x' }, T + 200 * 86400000), T + 200 * 86400000).length, 1);
  assert.equal(makeEntry({ word: '   ' }), null);
});

test('vocabulary: two devices merge word by word, the last edit wins, a removal too', () => {
  const w1 = makeEntry({ word: 'one' }, T);
  const w2 = makeEntry({ word: 'two' }, T + 1);
  const here = [w1, { ...w2, translation: 'два', edited: T + 50 }];
  const there = [{ ...w1, edited: T + 40, trashed: T + 40 }, w2, makeEntry({ word: 'three' }, T + 2)];
  const merged = mergeVocab(here, there, T + 100);
  assert.deepEqual(liveWords(merged).map((e) => e.word).sort(), ['three', 'two']);
  assert.equal(merged.find((e) => e.id === w2.id).translation, 'два');
  // the settings merge uses it: the person's words from both sides stay
  const out = mergeSettings({ values: { vocab: here }, at: { vocab: T + 50 } }, { values: { vocab: there }, at: { vocab: T + 60 } });
  assert.equal(liveWords(out.values.vocab).length, 2);
  assert.ok(out.upload);
});

test('vocabulary: what is not an entry is not kept', () => {
  assert.equal(cleanEntry({ id: 'bad', word: 'x', created: T }), null);
  assert.equal(validVocab([{ id: 'w-abcdef1', word: 'x', created: T }]), true);
  assert.equal(validVocab([{ id: 'w-abcdef1', word: '', created: T }]), false);
  assert.equal(validVocab('words'), false);
});

test('vocabulary: the sentence around a selected word', () => {
  const text = 'Of falling onto a bed of coins. Ahead, a few hooded Diviners and their knights came into view. I hastened after them.';
  const at = text.indexOf('Diviners');
  assert.equal(sentenceAround(text, at, at + 8), 'Ahead, a few hooded Diviners and their knights came into view.');
  assert.equal(sentenceAround('“Why would I sell wares ’sides my own?” he said. Next.', 20, 25), '“Why would I sell wares ’sides my own?” he said.');
  const long = `${'word '.repeat(200)}target ${'word '.repeat(200)}`;
  const cut = sentenceAround(long, long.indexOf('target'), long.indexOf('target') + 6, 100);
  assert.ok(cut.includes('target') && cut.startsWith('…') && cut.length <= 102);
});

test('vocabulary: search, text for a message, CSV, Yandex link', () => {
  const list = [makeEntry({ word: 'wares', translation: 'товары', context: 'Why would I sell wares', note: 'мн. ч.', book: { id: 'd', title: 'Book' } }, T), makeEntry({ word: 'skid', translation: 'занести' }, T + 1)];
  assert.deepEqual(searchWords(list, 'ТОВАР').map((e) => e.word), ['wares']);
  assert.deepEqual(searchWords(list, 'book').map((e) => e.word), ['wares']);
  assert.equal(searchWords(list, '').length, 2);
  assert.equal(vocabText([list[0]]), 'wares — товары\n«Why would I sell wares»\nмн. ч.\n(Book)');
  assert.equal(vocabText([makeEntry({ word: 'рынок', context: 'Он сказал: «Пришли на рынок».' })]), 'рынок\n“Он сказал: «Пришли на рынок».”');
  const csv = vocabCsv(list, ['Word', 'Translation', 'Sentence', 'Note', 'Book', 'Date']);
  assert.ok(csv.startsWith('﻿"Word","Translation"'));
  assert.ok(csv.includes('"wares","товары","Why would I sell wares","мн. ч.","Book"'));
  assert.equal(yandexLink('wares'), 'https://translate.yandex.ru/?source_lang=en&target_lang=ru&text=wares');
  assert.equal(yandexLink('товар', 'en'), 'https://translate.yandex.com/?source_lang=ru&target_lang=en&text=%D1%82%D0%BE%D0%B2%D0%B0%D1%80');
});

test('vocabulary: abbreviations and initials do not end a sentence', () => {
  const s = 'Mr. Smith arrived at 5 p.m. with a well-to-do friend… They argued. J. K. Rowling wrote it, e.g. This one. Он пришёл, т. е. вернулся. Пришёл ул. Ленина, д. 5. Конец.';
  const at = (w) => [s.indexOf(w), s.indexOf(w) + w.length];
  assert.equal(sentenceAround(s, ...at('well-to-do')), 'Mr. Smith arrived at 5 p.m. with a well-to-do friend…');
  assert.equal(sentenceAround(s, ...at('Rowling')), 'J. K. Rowling wrote it, e.g. This one.');
  assert.equal(sentenceAround(s, ...at('Ленина')), 'Пришёл ул. Ленина, д. 5.');
  assert.equal(sentenceAround(s, ...at('вернулся')), 'Он пришёл, т. е. вернулся.');
  assert.equal(sentenceAround(s, ...at('Конец')), 'Конец.');
});
