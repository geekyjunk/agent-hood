import { el, markdown } from './util.js';

const OUTCOMES = { waiting: 'is working on it', done: 'answered', failed: 'could not finish', stopped: 'was stopped' };

/** What an agent asked its neighbours during a run, and what they said. */
export function createTalk(runs, onOpenRun) {
  const root = el('div', 'talk');
  const cards = new Map(); // ask id -> its card, kept so an answer you opened stays open

  function render(card, ask) {
    card.dataset.status = ask.status;
    const open = el('button', 'link', `See ${ask.to}'s run`);
    open.type = 'button';
    open.addEventListener('click', () => onOpenRun(runs.get(ask.id)));
    open.hidden = !runs.get(ask.id);

    const outcome = `${ask.to} ${OUTCOMES[ask.status]}`;
    let answer = el('p', 'now', outcome);
    if (ask.status !== 'waiting') {
      answer = el('details');
      const reply = el('div', 'result');
      reply.append(markdown(ask.reply));
      answer.append(el('summary', '', outcome), reply);
    }
    card.replaceChildren(el('h4', '', `Asked ${ask.to}`), el('p', 'brief', ask.request), answer, open);
  }

  return {
    root,
    update(run) {
      const ids = new Set(run.asks.map((ask) => ask.id));
      for (const [id, card] of cards) {
        if (ids.has(id)) continue;
        card.remove();
        cards.delete(id);
      }
      for (const ask of run.asks) {
        const card = cards.get(ask.id) ?? el('article');
        if (card.dataset.status !== ask.status) render(card, ask);
        if (!cards.has(ask.id)) root.append(card);
        cards.set(ask.id, card);
      }
      root.hidden = !cards.size;
    },
  };
}
