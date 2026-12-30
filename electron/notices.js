import { Notification } from 'electron';

const TITLES = { done: 'is done', failed: 'could not finish' };
const oneLine = (text, length = 140) => {
  const line = text.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim();
  return line.length > length ? `${line.slice(0, length)}…` : line;
};

/**
 * Tells the user when an agent finishes or needs an answer, unless they are
 * already looking at the island. `open` shows an agent.
 */
export function createNotices({ isWatching, open }) {
  const working = new Set(); // ids of runs that have not ended
  const asked = new Set(); // ids of questions already told about
  const showing = new Map(); // agent -> its notice, kept so that a click still works

  function tell(agent, title, body) {
    if (isWatching() || !Notification.isSupported()) return;
    showing.get(agent)?.close();
    const notice = new Notification({ title: `${agent} ${title}`, body });
    notice.on('click', () => open(agent));
    showing.set(agent, notice);
    notice.show();
  }

  return (run) => {
    for (const { id, tool } of run.questions) {
      if (asked.has(id)) continue;
      asked.add(id);
      tell(run.agent, 'needs your answer', tool === 'AskUserQuestion' ? 'It has a question for you.' : `It wants to use ${tool}.`);
    }
    if (run.status === 'running') return void working.add(run.id);
    // A helper's result goes to the agent that asked, so it is not news for the user.
    if (working.delete(run.id) && !run.parentId && TITLES[run.status]) tell(run.agent, TITLES[run.status], oneLine(run.result));
  };
}
