// Note timing through the Device's USB audio, and engine / preset changes.
import fs from 'node:fs'; import {spawn} from 'node:child_process'; import {launch,sleep} from './cdp.mjs';
const b=await launch(process.argv[2]); const out={}; const rec=(k,v)=>{out[k]=v;console.log(k,JSON.stringify(v))};
const record=f=>{const r=spawn('arecord',['-q','-D','hw:CARD=Felucca','-f','S16_LE','-r','48000','-c','2',f],{stdio:['ignore','inherit','inherit']}); return async()=>{r.kill('SIGINT');await sleep(500)}};
try{ const p=await b.page('https://strudel.cc/'); await sleep(8000); await p.ev(fs.readFileSync('page.js','utf8')); const ev=s=>p.ev(`(async()=>{const F=FB;${s}})()`);
 // ---- timing grid: one rim hit every 150 ms for the whole run, load switched on and off around it
 let stop=record('grid.wav'); await sleep(1000);
 rec('grid',await ev(`
  const G=150,t0=F.now()+500; let k=0; const marks=[]; let run=true;
  const feeder=(async()=>{while(run){while(t0+k*G<F.now()+300){F.O.send([147,37,70],t0+k*G);F.O.send([131,37,0],t0+k*G+20);k++}await F.sleep(40)}})();
  const seg=async(name,ms,load)=>{const a=F.now();let on=true;const l=load&&load(()=>on);await F.sleep(ms);const z=F.now();on=false;marks.push([name,(a-t0)/G,(z-t0)/G]);if(l)await l;};
  const cc=r=>async on=>{const s=F.now();let i=0;while(on()){const due=(F.now()-s)*r/1000;while(i<due){F.O.send([176+i%3,[10,73,75,72][(i>>2)%4],(i*7)%128]);i++}await F.sleep(2)}};
  const sx=w=>async on=>{await Promise.all(Array.from({length:w},async(_, j)=>{let i=j;while(on()){await F.set(0,110,(i+=w)%128,60000)}}))};
  await seg('idle1',9000);
  await seg('cc500',9000,cc(500)); await seg('idle2',5000);
  await seg('cc2000',9000,cc(2000)); await seg('idle3',5000);
  await seg('sysex_w1',9000,sx(1)); await seg('idle4',5000);
  await seg('sysex_w16',9000,sx(16)); await seg('idle5',5000);
  await seg('sysex_w80',12000,sx(80)); await F.sleep(3000); await seg('idle6',8000);
  run=false;await feeder;await F.sleep(500);return {G,notes:k,marks}`)); await stop();
 // ---- engine, preset, track selection on Track 1
 rec('track_select_same',await ev(`return F.rtt(30,()=>F.req([27,0]))`));
 for(const [n,s] of [['preset_same_engine','F.req([8,0,i%6])'],['preset_change_engine','F.req([8,i%2?0:3,0])']])
  rec(n,await ev(`const a=[];for(let i=0;i<30;i++){a.push((await ${s}).ms);await F.sleep(250)}return F.stat(a)`));
 rec('preset_back_to_back',await ev(`return F.rtt(20,i=>F.req([8,0,i%6]))`));
 await ev(`await F.req([8,0,0]);await F.sleep(300)`);
 rec('program_change_applied',await ev(`const a=[];let miss=0;for(let i=1;i<=30;i++){const want=i%6;const t=F.now();F.O.send([192,want]);let ok=false;while(F.now()-t<1500){const r=await F.req([27]);if(r&&r.d[3]===want){ok=true;break}}ok?a.push(F.now()-t):miss++;await F.sleep(250)}return {...F.stat(a),miss}`));
 // ---- gap: change at t, note at t+gap
 const gap=async(name,list,change,reps=6)=>{const s=record(name+'.wav'); await sleep(1000);
  rec(name,await ev(`const ev=[];let t=F.now()+600;F.O.send([147,37,90],t);F.O.send([131,37,0],t+20);const t0=t;t+=700;let i=0;
   for(let r=0;r<${reps};r++)for(const g of ${JSON.stringify(list)}){for(const w of[0,1]){while(F.now()<t-120)await F.sleep(10);const q=w;${change};F.O.send([144,60,80],t+g);F.O.send([128,60,0],t+g+250);ev.push([g,w,t+g-t0]);t+=900;}}
   await F.sleep(1500);return ev`)); await s();};
 const G=[0,2,5,10,20,40,80,120,400];
 await gap('gap_pc',G,`F.O.send([192,q],t)`);
 await gap('gap_pc_after_write',[0,20,60,100,140,400],`F.O.send([240,125,70,76,31,1,39,...F.e14(q),247],t-8);F.O.send([192,q],t)`);
 await gap('gap_engine',[0,5,20,60,100,400],`F.O.send([240,125,70,76,8,q?3:0,0,247],t)`);
}catch(e){console.log('ERR',e)} finally{fs.writeFileSync('bench2.json',JSON.stringify(out));await b.close()} process.exit();
