import fs from 'node:fs'; import {launch,sleep} from './cdp.mjs';
const b=await launch(process.argv[2]); const out={}; const rec=(k,v)=>{out[k]=v;console.log(k,JSON.stringify(v))};
try{ const p=await b.page('https://strudel.cc/'); await sleep(8000); await p.ev(fs.readFileSync('page.js','utf8')); const ev=s=>p.ev(`(async()=>{const F=FB;${s}})()`);
 rec('info',await ev(`const r=await F.req([1]);return String.fromCharCode(...r.d.slice(0,14))`));
 rec('rtt_ping_idle',await ev(`return F.rtt(300,()=>F.req([25]))`));
 rec('rtt_get_idle',await ev(`return F.rtt(300,()=>F.req([31,0,110]))`));
 rec('rtt_write_idle',await ev(`return F.rtt(200,i=>F.set(0,110,i%128))`));
 rec('rtt_write_same_value',await ev(`return F.rtt(100,()=>F.set(0,110,64))`));
 rec('rtt_write_unselected_track',await ev(`return F.rtt(100,i=>F.set(1,39,i%40-20))`));
 rec('rtt_write_spaced_50ms',await ev(`const a=[];for(let i=0;i<60;i++){a.push((await F.set(0,110,i%128)).ms);await F.sleep(50)} return F.stat(a)`));
 for(const g of[100,150]) rec('rtt_write_spaced_'+g+'ms_plus',await ev(`const a=[];for(let i=0;i<50;i++){a.push((await F.set(0,110,i%128)).ms);await F.sleep(${g}+i%7*3)} return F.stat(a)`));
 rec('rtt_get_while_busy',await ev(`const q=F.busy();await F.sleep(500);const r=await F.rtt(200,()=>F.req([31,0,110]));F.stopBusy();await q;return r`));
 rec('rtt_write_busy',await ev(`const q=F.busy();await F.sleep(500);const r=await F.rtt(200,i=>F.set(0,110,i%128));F.stopBusy();await q;return r`));
 for(const w of[1,4,16,48]) rec('ahead_idle_w'+w,await ev(`return F.ahead(150,${w})`));
 rec('ahead_burst500',await ev(`const r=await F.ahead(300,300);r.final=await F.get(0,110);r.expected=299%128;return r`));
 for(const w of[1,16]) rec('ahead_busy_w'+w,await ev(`const q=F.busy();await F.sleep(500);const r=await F.ahead(150,${w});F.stopBusy();await q;return r`));
 // dense CC: 4 channels x CC 7,10,72,73,74,75 ; last value of each must arrive
 for(const rate of[500,1000,2000,4000,0]) rec('cc_rate_'+(rate||'burst'),await ev(`
   const cc=[[10,39],[72,4],[73,1],[75,2],[91,36],[93,34]],n=${rate}?${rate}*2:4000; const t0=F.now(); let i=0; const last={};
   const snd=()=>{const c=i%4,[k]=cc[(i>>2)%6],v=(i*7+3)%128;F.O.send([176+c,k,v]);last[c+','+((i>>2)%6)]=v;i++};
   if(${rate}){while(i<n){const due=Math.min(n,(F.now()-t0)*${rate}/1000);while(i<due)snd();await F.sleep(2)}} else while(i<n)snd();
   const ts=F.now()-t0; const r0=await F.req([25]); const drained=F.now()-t0; await F.sleep(100); let bad=0,tot=0; 
   for(const k in last){const [c,j]=k.split(',').map(Number);const id=cc[j][1];const g=await F.get(c,id);const mn=id===39?-64:0,mx=id===39?63:127;const exp=mn+Math.trunc((last[k]*(mx-mn)+63)/127);tot++;if(g!==exp)bad++}
   return {n,sendMs:Math.round(ts),pingReplyAtMs:Math.round(drained),finalChecked:tot,finalWrong:bad}`));
 rec('clear_control',await ev(`await F.set(0,110,10);F.O.send([240,125,70,76,31,0,110,...F.e14(99),247],F.now()+400);await F.sleep(800);return F.get(0,110)`));
 rec('clear_after',await ev(`await F.set(0,110,10);const has=typeof F.O.clear;let err=null;const a=[];for(let k=0;k<10;k++){await F.set(0,110,10);F.O.send([240,125,70,76,31,0,110,...F.e14(99),247],F.now()+400);try{F.O.clear()}catch(e){err=''+e};await F.sleep(700);a.push(await F.get(0,110))} return {has,err,a}`));
}catch(e){console.log('ERR',e)} finally{fs.writeFileSync('bench1.json',JSON.stringify(out,null,1));await b.close()} process.exit();
