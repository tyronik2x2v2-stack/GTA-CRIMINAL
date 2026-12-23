import fs from 'node:fs';
const D = '/tmp/shots/', post = async (name, text) => { const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/check-runs`, { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, body: JSON.stringify({ name, head_sha: process.env.GITHUB_SHA, status: 'completed', conclusion: 'neutral', output: { title: name, summary: 'снимок', text } }) }); console.log(name, r.status, text.length); };
const l = fs.existsSync(D) ? fs.readdirSync(D) : [];
await post(process.env.NAME + ':log', l.includes('log.txt') ? fs.readFileSync(D + 'log.txt', 'utf8').slice(0, 60000) : 'нет журнала: ' + l);
for (const f of l) if (f.endsWith('.jpg')) await post(process.env.NAME + ':' + f, fs.readFileSync(D + f).toString('base64').slice(0, 65000));
