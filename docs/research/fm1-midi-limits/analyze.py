"""Onset analysis of the recordings made by bench2.mjs."""
import json,sys,wave,numpy as np
R=json.load(open('bench2.json'))
def load(f):
    w=wave.open(f); a=np.frombuffer(w.readframes(w.getnframes()),np.int16).reshape(-1,2).astype(float); return a.sum(1)/2,w.getframerate()
def onsets(x,sr,dead):
    d=np.abs(np.diff(x,prepend=0)); n=sr//2000; e=d[:len(d)//n*n].reshape(-1,n).max(1)   # 0.5 ms peak of the high-passed signal
    th=np.percentile(e,99.5)*.35; out=[]; last=-9e9
    for i in np.flatnonzero(e>th):
        if i-last>dead*2: out.append(i/2000)
        if i-last>dead*2: last=i
    return np.array(out)*1000
def grid():
    x,sr=load('grid.wav'); o=onsets(x,sr,70); g=R['grid']; G=g['G']; print('notes sent',g['notes'],'onsets',len(o),'level',np.abs(x).max())
    first=o[0]; off,rate=first,G
    idle=[(a,b) for n,a,b in g['marks'] if n.startswith('idle')]
    for _ in range(4):
        k=np.round((o-off)/rate); r=o-off-k*rate; m=np.zeros(len(o),bool)
        for a,b in idle: m|=(k>a+1)&(k<b-1)
        m&=np.abs(r-np.median(r[m]))<10; rate,off=np.polyfit(k[m],o[m],1)
    k=np.round((o-off)/rate); r=o-off-k*rate
    print('fitted period %.4f ms'%rate)
    for n,a,b in g['marks']:
        z=[i for i in range(len(o)) if a+1<k[i]<b-1]; q=r[z]; miss=int(np.floor(b-1)-np.ceil(a+1)+1)-len(set(k[z]))
        print('%-10s n=%3d missing=%2d offset median %+.2f  p5 %+.2f p95 %+.2f  min %+.2f max %+.2f ms'%(n,len(q),miss,np.median(q),*np.percentile(q,[5,95]),q.min(),q.max()))
def gap(name):
    x,sr=load(name+'.wav'); ref=onsets(x,sr,100)[0]; res={}
    for g,w,t in R[name]:
        a=int((ref+t+30)*sr/1000); b=a+int(.2*sr); s=x[a:b]; res.setdefault((w,g),[]).append(np.sqrt((s**2).mean()))
    gs=sorted({g for _,g in res}); ctl=max(gs)
    print(name,'RMS 30-230 ms after the note, relative to the %d ms gap'%ctl)
    for w in(0,1):
        c=np.median(res[w,ctl]); print('  preset %d (control rms %.0f)'%(w,c),'  '.join('%d:%s'%(g,'/'.join('%.2f'%(v/c) for v in res[w,g])) for g in gs))
grid(); [gap(n) for n in('gap_pc','gap_pc_after_write','gap_engine')]
