// "My vocabulary" on screen: the card where a word is written down (from the reader's selection bar,
// or by hand), and the list of all words with a search, copy and export. The data: vocab.js.

import { h, openDialog, showMenu, toast } from './overlays.js';
import { count, currentLang, currentLocale, t } from './i18n.js';
import { LIMITS, searchWords, liveWords, yandexLink } from './vocab.js';
import { stagger } from './motion.js';

/**
 * The card of one word. entry: an existing one to change, or the start of a new one ({ word, context,
 * book }). translator: translateCard.js (its translateText), or null. openLink(url): Yandex Translate.
 * onSave(fields) → resolves once kept; onDelete(): the entry goes (only for an existing one).
 * existing: the same word already in the list, if any (said on the card, so it is not written twice).
 */
export function openWordCard({ entry = {}, isNew = true, existing = null, translator = null, openLink, onSave, onDelete = null }) {
  openDialog(
    (box, close) => {
      const field = (tag, key, attrs = {}) => {
        const node = h(tag, { class: `field vocab-field vocab-${key}`, maxlength: String(LIMITS[key]), 'aria-label': t(`vocab.field.${key}`), placeholder: t(`vocab.placeholder.${key}`), ...attrs });
        node.value = entry[key] ?? '';
        return node;
      };
      const word = field('input', 'word', { type: 'text', spellcheck: 'false', autocapitalize: 'off' });
      const translation = field('textarea', 'translation', { rows: '2', 'data-autofocus': true });
      const context = field('textarea', 'context', { rows: '3' });
      const note = field('textarea', 'note', { rows: '2' });
      const status = h('p', { class: 'vocab-status', 'aria-live': 'polite' });

      const yandex = h('button', { type: 'button', class: 'btn vocab-yandex', onclick: () => word.value.trim() && openLink(yandexLink(word.value.trim(), currentLang())) }, t('vocab.yandex'));
      const machine = translator?.translateText
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn',
              onclick: async (e) => {
                const button = e.currentTarget;
                const text = word.value.trim();
                if (!text) return;
                button.disabled = true;
                status.textContent = t('translate.working');
                try {
                  const result = await translator.translateText(text);
                  if (!box.isConnected) return;
                  translation.value = translation.value.trim() ? `${translation.value.trim()}; ${result}` : result;
                  status.textContent = '';
                } catch (err) {
                  status.textContent = err?.message || t('vocab.translateFailed');
                } finally {
                  button.disabled = false;
                }
              },
            },
            t('vocab.translate'),
          )
        : null;

      const save = async () => {
        if (!word.value.trim()) {
          word.focus();
          status.textContent = t('vocab.noWord');
          return;
        }
        await onSave({ word: word.value.trim(), translation: translation.value.trim(), context: context.value.trim(), note: note.value.trim() });
        close(true);
      };
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          save();
        }
      });
      word.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          translation.focus();
        }
      });

      // (Element.append would write a null as the word "null")
      box.append(
        ...[
        h('div', { class: 'modal-kicker' }, t('vocab.title')),
        h('h2', { class: 'modal-title' }, t(isNew ? 'vocab.addTitle' : 'vocab.editTitle')),
        existing && isNew ? h('p', { class: 'vocab-already' }, t('vocab.already', existing.translation || '—')) : null,
        h('label', { class: 'vocab-label' }, t('vocab.field.word'), word),
        h('label', { class: 'vocab-label' }, t('vocab.field.translation'), translation),
        h('div', { class: 'vocab-tools' }, yandex, machine),
        h('label', { class: 'vocab-label' }, t('vocab.field.context'), context),
        h('label', { class: 'vocab-label' }, t('vocab.field.note'), note),
        entry.book?.title ? h('p', { class: 'vocab-book' }, t('vocab.from', entry.book.title)) : null,
        status,
        h(
          'div',
          { class: 'modal-actions' },
          onDelete && !isNew ? h('button', { type: 'button', class: 'btn danger vocab-delete', onclick: () => (close(false), onDelete()) }, t('vocab.delete')) : null,
          h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, t('dialog.cancel')),
          h('button', { type: 'button', class: 'btn primary', onclick: save }, t('vocab.save')),
        ),
        ].filter(Boolean),
      );
      // a new word: its translation is what is missing; a word to change: as it was
      if (!isNew) translation.removeAttribute('data-autofocus');
    },
    { className: 'vocab-modal' },
  );
}

/**
 * The vocabulary screen. getList(): the stored list; onAdd(); onEdit(entry); onCopy(text);
 * onExport(entries); onBack().
 */
export function createVocabScreen({ getList, onAdd, onEdit, onCopy, onExport, onBack }) {
  let query = '';
  const backButton = h('button', { type: 'button', class: 'tb-btn icon notes-back', onclick: () => onBack() }, '←');
  const heading = h('span', { class: 'notes-heading-text' });
  const counter = h('span', { class: 'notes-count' });
  const moreButton = h('button', { type: 'button', class: 'tb-btn icon vocab-more', 'aria-haspopup': 'menu' }, '⋯');
  const search = h('input', { class: 'field notes-search', type: 'search', spellcheck: 'false' });
  const list = h('ol', { class: 'notes-list vocab-list' });
  const empty = h('div', { class: 'notes-empty', hidden: true });
  const fab = h('button', { type: 'button', class: 'notes-fab', onclick: () => onAdd() }, h('span', { 'aria-hidden': 'true' }, '+'));
  const node = h(
    'section',
    { class: 'notes-screen vocab-screen', hidden: true },
    h('header', { class: 'notes-head' }, backButton, h('h2', { class: 'notes-heading' }, heading, counter), moreButton),
    h('div', { class: 'notes-body' }, search, list, empty),
    fab,
  );

  const shown = () => searchWords(getList(), query);
  moreButton.addEventListener('click', () => {
    const r = moreButton.getBoundingClientRect();
    const entries = shown();
    showMenu(r.right, r.bottom + 6, [
      { icon: '⧉', text: query ? t('vocab.copyFound', entries.length) : t('vocab.copyAll'), disabled: !entries.length, run: () => onCopy(entries) },
      { icon: '⇩', text: t('vocab.export'), disabled: !entries.length, run: () => onExport(entries) },
    ]);
  });
  search.addEventListener('input', () => {
    query = search.value;
    draw();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) {
      e.stopPropagation();
      search.value = '';
      query = '';
      draw();
    }
  });

  function render() {
    heading.textContent = t('vocab.title');
    backButton.title = t('notesScreen.back');
    backButton.setAttribute('aria-label', t('notesScreen.back'));
    moreButton.title = t('vocab.more');
    moreButton.setAttribute('aria-label', t('vocab.more'));
    search.placeholder = t('vocab.search');
    search.setAttribute('aria-label', t('vocab.search'));
    fab.title = t('vocab.add');
    fab.setAttribute('aria-label', t('vocab.add'));
    draw();
  }

  function draw() {
    const all = liveWords(getList());
    const entries = searchWords(all, query);
    counter.textContent = count(all.length, 'word');
    list.replaceChildren(...entries.map((e) => h('li', {}, card(e))));
    empty.hidden = entries.length > 0;
    if (!entries.length) {
      empty.replaceChildren(
        h('span', { class: 'notes-empty-art', 'aria-hidden': 'true' }, query ? '⌕' : 'Aa'),
        h('p', {}, query ? t('vocab.nothingFound') : t('vocab.empty')),
        query ? null : h('p', { class: 'vocab-empty-hint' }, t('vocab.emptyHint')),
      );
    }
  }

  function card(e) {
    const button = h(
      'button',
      { type: 'button', class: 'notes-card vocab-card', 'data-id': e.id, onclick: () => onEdit(e) },
      h('span', { class: 'vocab-card-head' }, h('span', { class: 'vocab-card-word' }, e.word), e.translation ? h('span', { class: 'vocab-card-tr' }, e.translation) : h('span', { class: 'vocab-card-tr none' }, t('vocab.noTranslation'))),
      e.context ? h('span', { class: 'vocab-card-context' }, highlight(e.context, e.word)) : null,
      e.note ? h('span', { class: 'vocab-card-note' }, e.note) : null,
      h('span', { class: 'notes-card-foot' }, h('span', { class: 'notes-card-when' }, when(e.created)), e.book?.title ? h('span', { class: 'notes-card-folder' }, e.book.title) : null),
    );
    button.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      showMenu(ev.clientX, ev.clientY, [
        { header: e.word },
        { icon: '✎', text: t('vocab.editTitle'), run: () => onEdit(e) },
        { icon: '⧉', text: t('vocab.copyOne'), run: () => onCopy([e]) },
      ]);
    });
    return button;
  }

  return {
    node,
    isOpen: () => !node.hidden,
    show({ focus = true } = {}) {
      render();
      node.hidden = false;
      stagger(list, 'open', { step: 40 });
      if (focus) search.focus({ preventScroll: true });
    },
    hide() {
      node.hidden = true;
    },
    refresh() {
      if (!node.hidden) render();
    },
  };
}

/** The sentence with the word in it marked (any case, the first time it comes). */
function highlight(sentence, word) {
  const at = sentence.toLocaleLowerCase().indexOf(word.toLocaleLowerCase());
  if (at < 0 || !word) return sentence;
  const frag = document.createDocumentFragment();
  frag.append(sentence.slice(0, at), h('mark', {}, sentence.slice(at, at + word.length)), sentence.slice(at + word.length));
  return frag;
}

function when(time) {
  if (!time) return '';
  const d = new Date(time);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(currentLocale(), { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(d);
}
