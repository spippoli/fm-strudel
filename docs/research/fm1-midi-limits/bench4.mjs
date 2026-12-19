// How long a note waits behind a burst of N TRACK_PARAM writes (recorded over the Device's USB audio).
import fs from 'node:fs'; import {spawn} from 'node:child_process'; import {launch,sleep} from './cdp.mjs';
const b=await launch(process.argv[2]); let r;
try{ const p=await b.page('https://strudel.cc/'); await sleep(8000); await p.ev(fs.readFileSync('page.js','utf8'));
 const a=spawn('arecord',['-q','-D','hw:CARD=Felucca','-f','S16_LE','-r','48000','-c','2','burst.wav']); await sleep(1000);
 r=await p.ev(`(async()=>{const F=FB,ev=[];const hit=t=>{F.O.send([147,37,90],t);F.O.send([131,37,0],t+20)};
  for(let k=0;k<2;k++)for(const n of[0,10,40,55,60,65,70,80,100]){const t=F.now()+300;hit(t);await F.sleep(800);const u=F.now();for(let i=0;i<n;i++)F.O.send([240,125,70,76,31,0,110,...F.e14(i%128),247]);hit(u+1);ev.push([n,u+1-t]);await F.sleep(1500+n*95);}
  return ev})()`); a.kill('SIGINT'); await sleep(500); fs.writeFileSync('bench4.json',JSON.stringify(r)); console.log('done',r.length);
}catch(e){console.log('ERR',e)} finally{await b.close()} process.exit();
