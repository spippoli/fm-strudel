// CC bursts, queue clearing, Strudel's onSchedule lead time, and what stock .midi() sends on play.
import fs from 'node:fs'; import {launch,sleep} from './cdp.mjs';
const b=await launch(process.argv[2]); const out={}; const rec=(k,v)=>{out[k]=v;console.log(k,JSON.stringify(v))};
try{ const p=await b.page('https://strudel.cc/'); await sleep(8000); await p.ev(fs.readFileSync('page.js','utf8')); const ev=s=>p.ev(`(async()=>{const F=FB;${s}})()`);
 for(const n of[100,250,500,1000,1500,2000,4000]) rec('cc_burst_'+n,await ev(`await F.sleep(1000);for(let i=0;i<${n};i++)F.O.send([176,10,i%100]);F.O.send([176,72,(${n}/10)%128|0]);const t=F.now();const r=await F.req([25],4000);await F.sleep(1500);return {pingMs:r&&Math.round(r.ms),final:await F.get(0,4),expected:(${n}/10)%128|0}`));
 rec('clear_after',await ev(`const has=typeof F.O.clear;let err=null;const a=[];for(let k=0;k<10;k++){await F.set(0,110,10);F.O.send([240,125,70,76,31,0,110,...F.e14(99),247],F.now()+400);try{F.O.clear()}catch(e){err=''+e};await F.sleep(700);a.push(await F.get(0,110))} return {clear:has,err,valuesAfter:a}`));
 // user gesture for the AudioContext
 for(const type of['mousePressed','mouseReleased']) await p('Input.dispatchMouseEvent',{type,x:600,y:500,button:'left',clickCount:1});
 await ev(`globalThis.LEAD=[];globalThis.SENT=[];const s0=MIDIOutput.prototype.send;MIDIOutput.prototype.send=function(d,t){if(globalThis.CAP)SENT.push([this.name,[...d].map(x=>x.toString(16)).join(' '),Math.round((t||performance.now())-CAP)]);return s0.call(this,d,t)}`);
 const play=async code=>ev(`strudelMirror.setCode(${JSON.stringify(code)});await strudelMirror.evaluate();return 1`);
 const L=`note("c3*16").onSchedule((h,t)=>{const m=getClockBridge().getPerformanceTime(t);LEAD.push(m==null?null:m-performance.now())})`;
 const lead=async(name,ms)=>{await ev(`LEAD.length=0`);await sleep(ms);rec(name,await ev(`const a=LEAD.filter(x=>x!=null).sort((x,y)=>x-y);const q=x=>+a[Math.floor(x*(a.length-1))].toFixed(1);return {n:a.length,nulls:LEAD.length-a.length,min:q(0),p5:q(.05),median:q(.5),max:q(1),late:a.filter(x=>x<0).length,vis:document.visibilityState}`))};
 await play(L); await sleep(3000); await lead('lead_idle',25000);
 await ev(`globalThis.BURN=setInterval(()=>{const t=performance.now();while(performance.now()-t<80);},100)`); await lead('lead_busy_80pct',25000);
 await ev(`clearInterval(BURN);globalThis.BURN=setInterval(()=>{const t=performance.now();while(performance.now()-t<300);},600)`); await lead('lead_300ms_blocks',25000); await ev(`clearInterval(BURN)`);
 const q=await b.page('about:blank'); await b.c('Target.activateTarget',{targetId:q.targetId}); await sleep(3000); await lead('lead_background_tab',40000);
 await b.c('Target.activateTarget',{targetId:p.targetId}); await sleep(500);
 await ev(`strudelMirror.stop()`); await sleep(1500);
 // stock output, twice: first play after load, then replay
 for(const [k,port] of [['stock_play_1','Felucca'],['stock_play_2','Felucca']]){ await ev(`SENT.length=0;globalThis.CAP=performance.now()`); await play(`note("c3*4").midichan(2).velocity(.4).midi('${port}')`); await sleep(2600); await ev(`strudelMirror.stop()`); await sleep(1500); rec(k,await ev(`return SENT.slice(0,14).concat(SENT.slice(-3))`)); }
 rec('transport_lines',await ev(`return SENT.filter(x=>/^f[a-c]/.test(x[1]))`));
}catch(e){console.log('ERR',e)} finally{fs.writeFileSync('bench3.json',JSON.stringify(out));await b.close()} process.exit();
