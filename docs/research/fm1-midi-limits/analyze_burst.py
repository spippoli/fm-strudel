"""Delay of the note sent right behind a burst of N writes (bench4.mjs)."""
import json,wave,numpy as np
w=wave.open('burst.wav'); sr=w.getframerate(); x=np.frombuffer(w.readframes(w.getnframes()),np.int16).reshape(-1,2).astype(float).sum(1)/2
d=np.abs(np.diff(x,prepend=0)); n=sr//2000; e=d[:len(d)//n*n].reshape(-1,n).max(1); e[:400]=0
print('peak',e.max(),'noise p50/p99',np.percentile(e,[50,99]))
th=e.max()*.4; o=[]
for i in np.flatnonzero(e>th):
    if not o or i/2-o[-1]>120: o.append(i/2)
ev=json.load(open('bench4.json')); print(len(o),'onsets for',2*len(ev),'notes')
if len(o)==2*len(ev):
    z=[o[2*j+1]-o[2*j]-dt for j,(n,dt) in enumerate(ev)]
    for j,(n,_) in enumerate(ev): print('burst %3d: note delayed %+.1f ms'%(n,z[j]))
else: print([round(v) for v in o])
