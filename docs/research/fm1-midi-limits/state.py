"""Save, compare and restore the Device's live state (RAM only, TRACK_PARAM / SET / PRESET / TRACK)."""
import json,sys,time,mido
def ports():
    n=[x for x in mido.get_input_names() if 'Felucca' in x][0]
    return mido.open_input(n),mido.open_output(n)
class Dev:
    def __init__(s): s.i,s.o=ports(); time.sleep(.6)
    def req(s,cmd,*a,t=2.0):
        for _ in s.i.iter_pending(): pass
        s.o.send(mido.Message('sysex',data=[0x7D,0x46,0x4C,cmd,*a])); e=time.monotonic()+t
        while time.monotonic()<e:
            for m in s.i.iter_pending():
                if m.type=='sysex' and tuple(m.data)[:4]==(0x7D,0x46,0x4C,cmd): return list(m.data)[4:]
            time.sleep(.0005)
        raise SystemExit('no reply to command %d'%cmd)
v=lambda a,b:(a|b<<7)-8192
e=lambda x:((x+8192)&127,(x+8192)>>7)
def snap(d):
    info=d.req(1); z=info.index(0); st={'version':bytes(info[:z]).decode(),'gc':info[z+3],'tracks':[]}
    st['selected']=d.req(27)[0]
    for t in range(4):
        r=d.req(29,t); st['tracks'].append({'engine':r[1],'preset':r[2],'p':[v(r[3+2*k],r[4+2*k]) for k in range((len(r)-3)//2)]})
    st['globals']=[]
    for g in range(st['gc']):
        r=d.req(2,1,g); st['globals'].append(v(r[2],r[3]))
    return st
def diff(a,b):
    out=[]
    for k in('version','selected'):
        if a[k]!=b[k]: out.append((k,a[k],b[k]))
    for t in range(4):
        x,y=a['tracks'][t],b['tracks'][t]
        for k in('engine','preset'):
            if x[k]!=y[k]: out.append(('T%d'%(t+1),k,x[k],y[k]))
        out+=[('T%d'%(t+1),'id%d'%i,p,q) for i,(p,q) in enumerate(zip(x['p'],y['p'])) if p!=q]
    out+=[('global',i,p,q) for i,(p,q) in enumerate(zip(a['globals'],b['globals'])) if p!=q]
    return out
if __name__=='__main__':
    d=Dev(); cur=snap(d)
    if sys.argv[1]=='save': json.dump(cur,open(sys.argv[2],'x')); print('saved',cur['version'],'selected',cur['selected'],[(t['engine'],t['preset']) for t in cur['tracks']],'globals',cur['globals'])
    else:
        ref=json.load(open(sys.argv[2])); print('diff (saved, now):',diff(ref,cur))
        if sys.argv[1]=='restore':
            for t in range(4):
                a,b=ref['tracks'][t],cur['tracks'][t]
                if (a['engine'],a['preset'])!=(b['engine'],b['preset']):
                    d.req(27,t); d.req(8,a['engine'],a['preset']); time.sleep(.2)
            d.req(27,ref['selected']); cur=snap(d)
            for t in range(4):
                for i,(p,q) in enumerate(zip(ref['tracks'][t]['p'],cur['tracks'][t]['p'])):
                    if p!=q: d.req(31,t,i,*e(p))
            for c in range(4): d.o.send(mido.Message('control_change',channel=c,control=123,value=0))
            print('after restore:',diff(ref,snap(d)))
