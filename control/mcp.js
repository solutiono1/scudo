'use strict';
// Lets a coding agent ask Scudo about a repo before it downloads or runs it (MCP over HTTP).
// The agent acts on what it reads here, and a hostile project can choose names and messages that end
// up in a report. So agents get Scudo's own words, never commands, files or output from the project.
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const ADVICE = {
  caught: 'CAUGHT. Do not clone, open, install or run this project. It went for private data (planted fakes, so nothing real was lost).',
  suspicious: 'SUSPICIOUS. Do not install or run this project. Show the user this result and let them decide.',
  could_not_check: 'COULD NOT FULLY CHECK. Treat this project as unchecked. Do not install or run it without asking the user.',
  nothing_seen: 'NOTHING SEEN SO FAR. This is not proof that the project is safe: malware can wait or hide. Tell the user that, and suggest a computer with no passwords, keys or wallets on it.',
};
const DID = {
  'runs-on-open': 'It runs a command as soon as the folder is opened in VS Code', 'bait-read': 'It opened planted private data', 'ran-remote-code': 'It ran code sent back by a server on the internet',
  'bait-sent': 'It tried to send planted private data to a server', contact: 'It tried to contact a server', persistence: 'It changed files that run or unlock things later', downloader: 'It launched a download tool',
};
const text = { type: 'string' };
const TOOLS = [
  { name: 'check_project', title: 'Check a project for hidden malware',
    description: 'Runs a public GitHub, GitLab or Bitbucket project on a throwaway computer with fake secrets and no internet, and reports what it tried to steal. Use it BEFORE you clone, open, install or run a project that came from a stranger, such as a take-home coding test from a recruiter. Node.js projects only. Takes about a minute: call get_report with the id it returns.',
    inputSchema: { type: 'object', properties: { repo_url: { ...text, description: 'Link to the repo, or to a branch of it' }, user_agreed: { type: 'boolean', description: "True only if the user has told you that they are 16 or older and agree to Scudo's terms (/terms on this site). Ask them first. Do not decide this for them." } }, required: ['repo_url', 'user_agreed'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true } },
  { name: 'get_report', title: 'Get the result of a check',
    description: 'Waits up to 40 seconds for a check to finish and returns the result. If it is still running, call this again.',
    inputSchema: { type: 'object', properties: { id: { ...text, description: 'The id from check_project' } }, required: ['id'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false } },
];

function summary(c, link) {
  const r = c.result; const count = {};
  for (const f of r.findings) { const k = `${DID[f.rule] || 'It did something unusual'}${f.when ? `, ${f.when}` : ''}`; count[k] = (count[k] || 0) + 1; }
  const touched = (r.baits || []).filter((b) => b.state !== 'untouched').map((b) => `${b.label}: ${b.state === 'sent' ? 'tried to send it' : 'opened it'}`);
  const part = (t, rows) => (rows.length ? ['', t, ...rows.map((x) => `- ${x}`)] : []);
  return [ADVICE[r.verdict], ...part('What it did', Object.entries(count).map(([k, n]) => (n > 1 ? `${k} (${n} times)` : k))), ...part('Fake secrets it touched', touched),
    ...(r.problems.length ? ['', 'Some of the project could not be checked. The full report says what.'] : []), '', `Full report, for the user to read: ${link}`].join('\n');
}

// `begin(url)` starts a check, `find(id)` gives a check or null.
function createMcp({ begin, find, waitMs = 40000 }) {
  const say = (t, isError) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });
  async function call(name, a, site) {
    if (name === 'check_project') {
      if (a.user_agreed !== true) return say(`Ask the user first: are they 16 or older, and do they agree to the terms at ${site}/terms? Then call this again.`, true);
      let r; try { r = begin(a.repo_url); } catch (e) { if (!e.friendly) throw e; r = { error: e.message }; }
      if (r.error) return say(`${r.error} The project has not been checked, so do not run it.`, true);
      return say(`The check has started. Call get_report with id ${r.id}. Do not clone, open or run the project before the result is in.\n\nThe user can watch it here: ${site}/r/${r.id}#delete=${r.deleteKey}`);
    }
    if (name === 'get_report') {
      const end = Date.now() + waitMs;
      for (;;) {
        const c = find(String(a.id || ''));
        if (!c) return say('There is no report with that id.', true);
        if (c.status === 'done') return say(summary(c, `${site}/r/${c.id}`));
        if (Date.now() >= end) return say('Still running. Call get_report again with the same id. Do not run the project yet.');
        await new Promise((r) => setTimeout(r, Math.min(500, waitMs)));
      }
    }
    return null;
  }
  // Answers one message. Null means nothing to send back.
  return async (m, site) => {
    if (!m || typeof m !== 'object' || Array.isArray(m) || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
    if (m.id === undefined) return null;
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result }); const no = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
    const p = m.params || {};
    if (m.method === 'initialize') return ok({ protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'scudo', title: 'Scudo', version: '0.2.0' },
      instructions: 'Before you clone, open, install or run a project that a stranger sent, such as a take-home coding test, check it with Scudo and wait for the result. Scudo never says a project is safe, and neither should you.' });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: TOOLS });
    if (m.method === 'tools/call') { const r = await call(p.name, p.arguments || {}, site); return r ? ok(r) : no(-32602, 'There is no such tool.'); }
    return no(-32601, 'Method not found');
  };
}
module.exports = { createMcp };
