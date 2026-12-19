// Runs inside the strudel.cc page. Raw Web MIDI, so Strudel's own scheduling is not part of these numbers.
(async()=>{
const A=await navigator.requestMIDIAccess({sysex:true}), f=m=>[...m.values()].find(x=>/Felucca/.test(x.name));
const I=f(A.inputs), O=f(A.outputs); let wait=[];
I.onmidimessage=e=>{const d=e.data; if(d[0]!==240||d[1]!==125) return; const k=wait.findIndex(w=>w.cmd===d[4]); if(k>=0){const [w]=wait.splice(k,1); clearTimeout(w.to); w.r({ms:performance.now()-w.t,d:[...d.slice(5,-1)]});}};
const req=(a,tmo=3000)=>new Promise(r=>{const w={cmd:a[0],r,t:performance.now()}; w.to=setTimeout(()=>{wait=wait.filter(x=>x!==w); r(null)},tmo); wait.push(w); O.send([240,125,70,76,...a,247]);});
const e14=v=>[(v+8192)&127,(v+8192)>>7], get=async(t,id)=>{const r=await req([31,t,id]); return r&&(r.d[2]|r.d[3]<<7)-8192}, set=(t,id,v,tmo)=>req([31,t,id,...e14(v)],tmo);
const sleep=ms=>new Promise(r=>setTimeout(r,ms)), now=()=>performance.now();
const stat=a=>{a=[...a].sort((x,y)=>x-y); const q=p=>+a[Math.min(a.length-1,Math.floor(p*a.length))].toFixed(2); return {n:a.length,median:q(.5),p95:q(.95),p99:q(.99),max:+a.at(-1).toFixed(2)}};
const N={36:1};
// four busy Tracks: 16ths at 120 BPM on channels 1-4, scheduled ahead with timestamps
let busyOn=false; const busy=async()=>{busyOn=true; let t=now()+100; while(busyOn){ while(t<now()+200){ [48,60,64,42].forEach((n,c)=>{O.send([144+c,n,45],t);O.send([128+c,n,0],t+90)}); t+=125;} await sleep(25);} await sleep(400); for(let c=0;c<4;c++)O.send([176+c,123,0]);};
const rtt=async(n,fn)=>{const a=[];let lost=0; for(let i=0;i<n;i++){const r=await fn(i); r?a.push(r.ms):lost++;} return {...stat(a),lost}};
// keep `win` writes in flight; n=total. Returns rate and losses.
const ahead=async(n,win,id=110,t=0)=>{const t0=now(); let sent=0,got=0,lost=0; const one=async()=>{while(sent<n){const i=sent++; const r=await set(t,id,i%128,60000); r?got++:lost++;}}; await Promise.all(Array.from({length:win},one)); const s=(now()-t0)/1000; return {n,win,got,lost,perSec:Math.round(got/s)}};
// timed notes on DRUM rim for audio onset detection
const ticks=(n,gap,t0)=>{for(let i=0;i<n;i++){O.send([147,37,70],t0+i*gap);O.send([131,37,0],t0+i*gap+20);}};
globalThis.FB={A,I,O,req,get,set,e14,sleep,now,stat,rtt,ahead,ticks,busy,stopBusy:()=>{busyOn=false}}; return I.name;
})()
