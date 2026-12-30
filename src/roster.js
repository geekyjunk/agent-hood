const response = await fetch('/api/agents').catch(() => null);
if (!response?.ok) {
  document.querySelector('#count').textContent = "Agent Hood's server is not answering. Start it, then reload this page.";
  throw new Error('No agents to show.');
}

/** Everyone in the colony: agents.js first, then those made with the New agent form. */
export const agents = await response.json();
