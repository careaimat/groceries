#!/usr/bin/env node
// Copies the kitchen out of the sheet, or back into an empty one.
// Reads data/cloud.json, which never leaves this computer: { "apiUrl": "...", "apiToken": "..." }
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export async function call(conf, body, get = fetch) {
  const res = await get(conf.apiUrl, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, apiToken: conf.apiToken }) });
  const reply = await res.json();
  if (!reply.ok) throw new Error(reply.error || 'The sheet did not accept that');
  return reply;
}

async function main([command, file]) {
  if (!['ping', 'export', 'restore'].includes(command)) { console.log('ping | export <copy.json> | restore <copy.json>'); return; }
  const conf = JSON.parse(fs.readFileSync(new URL('../data/cloud.json', import.meta.url), 'utf8'));
  if (command === 'ping') console.log(await call(conf, { action: 'ping' }));
  if (command === 'export') { fs.writeFileSync(file, JSON.stringify((await call(conf, { action: 'export' })).copy, null, 1)); console.log(`Saved ${file}`); }
  if (command === 'restore') console.log((await call(conf, { action: 'restore', copy: JSON.parse(fs.readFileSync(file, 'utf8')) })).counts);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
