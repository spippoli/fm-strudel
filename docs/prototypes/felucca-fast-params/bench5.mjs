// NRPN (fork): final values at several rates, agreement with TRACK_PARAM, and note timing under load.
import fs from 'node:fs'; import {spawn} from 'node:child_process'; import {launch,sleep} from './cdp.mjs';
const b=await launch(process.argv[2]); const out={}; const rec=(k,v)=>{out[k]=v;console.log(k,JSON.stringify(v))};
try{ const p=await b.page('https://strudel.cc/'); await sleep(8000); await p.ev(fs.readFileSync('page.js','utf8')); const ev=s=>p.ev(`(async()=>{const F=FB;const nr=(c,id,v)=>{F.O.send([176+c,99,0]);F.O.send([176+c,98,id]);F.O.send([176+c,6,v])};${s}})()`);
 rec('tag',await ev(`const r=await F.req([1]);const d=r.d;for(let i=0;i<d.length-2;i++)if(d[i]===0x5A&&d[i+1]===1)return d[i+2];return null`));
 rec('exact',await ev(`let bad=[];for(const [id,mn,mx] of [[3,0,127],[5,-64,63],[10,0,4],[97,0,127],[110,0,127]])for(const v of [0,1,37,mx-mn]){if(v>mx-mn)continue;nr(0,id,v);await F.sleep(15);const g=await F.get(0,id);if(g!==mn+v)bad.push([id,v,g])}return bad`));
 const ids=`[[3,0,127],[33,0,127],[95,0,127],[98,0,127],[99,0,127],[12,0,127]]`;
 for(const rate of [200,500,1000,1300]) rec('nrpn_rate_'+rate,await ev(`const ids=${ids},n=${rate}*2,t0=F.now();let i=0;const last={};
  while(i<n){const due=Math.min(n,(F.now()-t0)*${rate}/1000);while(i<due){const c=i%4,j=(i>>2)%6,v=(i*7+3)%128;nr(c,ids[j][0],v);last[c+','+j]=v;i++}await F.sleep(2)}
  const r=await F.req([25]);const ms=F.now()-t0;await F.sleep(100);let bad=0,tot=0;for(const k in last){const [c,j]=k.split(',').map(Number);tot++;if(await F.get(c,ids[j][0])!==last[k])bad++}return {n,ms:Math.round(ms),checked:tot,wrong:bad}`));
 const r=spawn('arecord',['-q','-D','hw:CARD=Felucca','-f','S16_LE','-r','48000','-c','2','grid.wav']); await sleep(1000);
 rec('grid',await ev(`const G=150,t0=F.now()+500;let k=0;const marks=[];let run=true;
  const feeder=(async()=>{while(run){while(t0+k*G<F.now()+300){F.O.send([147,37,70],t0+k*G);F.O.send([131,37,0],t0+k*G+20);k++}await F.sleep(40)}})();
  const seg=async(name,ms,load)=>{const a=F.now();let on=true;const l=load&&load(()=>on);await F.sleep(ms);const z=F.now();on=false;marks.push([name,(a-t0)/G,(z-t0)/G]);if(l)await l;};
  const N=r=>async on=>{const s=F.now();let i=0;while(on()){const due=(F.now()-s)*r/1000;while(i<due){nr(i%3,[3,95,98,12][(i>>2)%4],(i*7)%128);i++}await F.sleep(2)}};
  await seg('idle1',8000);await seg('nrpn200',8000,N(200));await seg('idle2',5000);await seg('nrpn600',8000,N(600));await seg('idle3',8000);
  run=false;await feeder;await F.sleep(500);return {G,notes:k,marks}`)); r.kill('SIGINT'); await sleep(500);
}catch(e){console.log('ERR',e)} finally{fs.writeFileSync('bench5.json',JSON.stringify(out));await b.close()} process.exit();
