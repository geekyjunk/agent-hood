import { readJsonFile, writeJsonFile, writeJsonFileNow } from './files.js';

const CLOSED = 'Agent Hood closed before this run finished. Anything it had already changed is still there.';

/** A run from an earlier session. One that was cut off can't carry on, so it is shown as stopped. */
function restore(run) {
  const asks = run.asks.map((ask) => (ask.status === 'waiting' ? { ...ask, status: 'stopped', reply: '' } : ask));
  const past = { ...run, asks, dropped: run.dropped ?? 0, questions: [], past: true };
  return run.status === 'running' ? { ...past, status: 'stopped', result: CLOSED, endedAt: null } : past;
}

/** Keeps runs in a file, so they are still there the next time. */
export function createHistory(file, list) {
  let timer = null;
  let writing = Promise.resolve();
  let closed = false;

  return {
    load: async () => (await readJsonFile(file, [])).map(restore),

    /** Saves soon, so a burst of changes is written once. */
    save() {
      if (timer || closed) return;
      timer = setTimeout(() => {
        timer = null;
        writing = writing.then(() => !closed && writeJsonFile(file, list())).catch((error) => console.error(`Could not save the runs: ${error.message}`));
      }, 300);
    },

    close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      writeJsonFileNow(file, list());
    },
  };
}
