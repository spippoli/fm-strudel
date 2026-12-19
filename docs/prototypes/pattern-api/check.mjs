// PROTOTYPE check: runs the examples in a private Chrome on strudel.cc with the real Device, reads Parameters back.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { launch, sleep } from './cdp.mjs'; import { examples } from './examples.mjs';
const URL_ = process.argv[2] ?? 'http://localhost:4777/bridge.js';
const srv = http.createServer((q, r) => { try { const b = fs.readFileSync('.' + q.url.split('?')[0]); r.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*', 'cross-origin-resource-policy': 'cross-origin' }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(4777);
const dir = fs.mkdtempSync(path.join(os.homedir(), '.cache/fm1proto-')); const b = await launch(dir, undefined, ['--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessForWorkers']);
try {
  await b.c('Browser.grantPermissions', { origin: 'https://strudel.cc', permissions: ['midi', 'midiSysex', 'localNetworkAccess'] }).catch((e) => console.log('perm', e.message));
  const p = await b.page('https://strudel.cc/'); await p('Log.enable');
  b.c.on((m) => { if (m.method === 'Runtime.consoleAPICalled') { const t = m.params.args.map((a) => a.value ?? a.description).join(' '); if (/fm-1|rror/.test(t)) console.log('   ', t.replace(/%c|background.*$/g, '').slice(0, 170)); } if (m.method === 'Runtime.exceptionThrown') console.log('EXC', m.params.exceptionDetails.exception?.description?.slice(0, 300)); });
  await sleep(8000); console.log('globals', await p.ev(`JSON.stringify({m:typeof strudelMirror,ep:typeof ensureMinimalOutput,cb:typeof getClockBridge,n:typeof noteToMidi,reify:typeof reify,log:typeof logger})`));
  await p('Page.bringToFront'); for (const type of ['mousePressed', 'mouseReleased']) await p('Input.dispatchMouseEvent', { type, x: 500, y: 500, button: 'left', clickCount: 1 }); // Strudel waits for a click before audio
  await sleep(1000);
  for (const [name, code] of examples(URL_)) {
    console.log('\n==', name); await p.ev(`(async()=>{strudelMirror.setCode(${JSON.stringify(code)});strudelMirror.evaluate()})()`); await sleep(4500);
    console.log('   engines', await p.ev(`JSON.stringify(globalThis.__fm1proto?.tracks.map(t=>t.engine+':'+t.preset))`));
  }
  console.log('\n== read back');
  await p.ev(`strudelMirror.setCode(${JSON.stringify(examples(URL_)[6][1])});strudelMirror.evaluate();1`); const seen = [];
  for (let i = 0; i < 24; i++) { await sleep(250); seen.push(await p.ev(`__fm1proto.req(31,0,110).then(d=>d&&(d[2]|d[3]<<7)-8192)`)); } console.log('   CUT every 250 ms:', seen.join(' '));
  await p.ev('strudelMirror.stop()'); await sleep(800);
} catch (e) { console.log('ERR', e); } finally { await b.close(); srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
process.exit();
