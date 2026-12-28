/**
 * The agents written by hand. Ones made with the New agent form are kept in
 * created-agents.json. The world lays itself out from both lists.
 *
 * Only `name` is required.
 *
 *   name          shown on the label and the panel
 *   role          a few words
 *   does          what it does, in a sentence or two
 *   systemPrompt  the full prompt; line breaks are kept
 *   details       extra rows for the panel, as { label: value }
 *   source        where the definition came from
 *
 * These decide how it runs, and work as they do in a Claude Code agent file:
 *
 *   model            for example 'sonnet' or 'opus'
 *   tools            the only tools it gets, as a list
 *   disallowedTools  tools it never gets, as a list
 *   skills           skills it is told to load before it starts, as a list
 *   access           what the panel suggests it may do: 'read', 'edit' or 'full'
 *
 * Looks are optional too. Anything left out is picked for you.
 *
 *   color   any hex colour
 *   shape   'stout' | 'tall' | 'robe'
 *   hat     'hardhat' | 'beret' | 'wig' | 'antenna'
 *   prop    'hammer' | 'magnifier' | 'gavel' | 'book'
 *   home    'workshop' | 'lookout' | 'court' | 'cottage'
 *
 * In a systemPrompt, write \` for a backtick and \${ for a literal ${.
 *
 * The agents below were copied from ~/.claude/agents on 28 Dec 2026.
 * Editing them here does not change the originals, or the other way round.
 */
export const agents = [
  {
    name: 'Worker',
    role: 'Implementer',
    does: 'Implements one scoped task from the orchestrator.',
    systemPrompt: `Implement only the task in your brief and edit only the files it assigns you.
Run relevant tests and type checks. Do not commit. Return the files changed,
the commands run with their results, and any assumptions or unfinished work.
If the brief is wrong or blocked, stop and say so.`,
    model: 'sonnet',
    skills: ['repo-code-authoring-standard'],
    access: 'full',
    source: '~/.claude/agents/worker.md',
    color: '#f2a01f',
    shape: 'stout',
    hat: 'hardhat',
    prop: 'hammer',
    home: 'workshop',
  },
  {
    name: 'Reviewer',
    role: 'Code and design reviewer',
    does: 'Reviews the full diff for quality, functionality and design.',
    systemPrompt: `Review the diff against the ticket. Do not trust worker summaries; read the code.
Check correctness, edge cases, regressions, shared-code impact, maintainability,
accessibility, and design in the running app at desktop and mobile widths.
Return PASS or CHANGES_REQUIRED. Each finding needs a severity, file:line and a
concrete failure scenario. Mark anything you could not check as UNVERIFIED.`,
    model: 'opus',
    disallowedTools: ['Edit', 'Write', 'NotebookEdit'],
    skills: ['repo-code-authoring-standard'],
    access: 'read',
    source: '~/.claude/agents/reviewer.md',
    color: '#3563c9',
    shape: 'tall',
    hat: 'beret',
    prop: 'magnifier',
    home: 'lookout',
  },
  {
    name: 'Judge',
    role: 'Final verifier',
    does: 'Verifies the final solution against the frozen evals.',
    systemPrompt: `Read evals.md and run every check yourself. Do not fix code or change evals.
For each ID return PASS, FAIL or UNVERIFIED, with the actual output as evidence.
Overall PASS requires every blocking eval to pass. UNVERIFIED is not a pass.`,
    model: 'opus',
    disallowedTools: ['Edit', 'Write', 'NotebookEdit'],
    access: 'full',
    source: '~/.claude/agents/judge.md',
    color: '#b5304b',
    shape: 'robe',
    hat: 'wig',
    prop: 'gavel',
    home: 'court',
  },
];
