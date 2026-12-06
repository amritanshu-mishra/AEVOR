"""Validate persisted workspace documents, including v1 optional collections.
Original v0.3 documents remain readable and writable. No client-provided owner IDs.
"""
from datetime import date
from math import isfinite
import base64, binascii
from .finance import Finance

class InvalidWorkspace(ValueError): pass

def check(ok, message):
    if not ok: raise InvalidWorkspace(message)

def text(x, limit=2000, required=False):
    return isinstance(x,str) and len(x)<=limit and (not required or bool(x.strip()))

def day(x, optional=False):
    if optional and x=='': return True
    try: return isinstance(x,str) and date.fromisoformat(x).isoformat()==x
    except (ValueError,TypeError): return False

def number(x, low=0, high=1e9):
    if isinstance(x,bool): return False
    try: n=float(x); return isfinite(n) and low<=n<=high
    except (TypeError,ValueError,OverflowError): return False

def collection(p,key,optional=False):
    rows=p.get(key,[] if optional else None)
    check(isinstance(rows,list) and len(rows)<=20000, f'Invalid {key} collection')
    check(all(isinstance(r,dict) and text(r.get('id'),100,True) for r in rows),f'Invalid {key} ID')
    check(len({r['id'] for r in rows})==len(rows),f'Duplicate {key} ID')
    return rows

def validate(data):
    check(isinstance(data,dict) and data.get('version')==1,'Invalid workspace version')
    profiles=collection(data,'profiles');check(1<=len(profiles)<=30,'Invalid workspace count')
    check(data.get('active') in {p['id'] for p in profiles},'Invalid active workspace')
    for p in profiles:
        check(text(p.get('name'),160,True),'Invalid workspace name')
        goals=collection(p,'goals'); tasks=collection(p,'tasks'); subjects=collection(p,'subjects'); sessions=collection(p,'sessions'); metrics=collection(p,'metrics')
        gids={x['id'] for x in goals}; sids={x['id'] for x in subjects}; mids={x['id'] for x in metrics}
        for r in goals+tasks+subjects+metrics:
            check(text(r.get('name'),200,True),'Invalid item name')
        for g in goals:
            check(day(g.get('due',''),True) and g.get('mode','tasks') in ('tasks','manual'),'Invalid goal')
            check(number(g.get('target',100),0.01) and number(g.get('current',0)),'Invalid goal progress')
        for t in tasks:
            check(day(t.get('due',''),True) and t.get('status') in ('To do','In progress','Done') and t.get('priority') in ('Low','Medium','High','Critical'),'Invalid task')
            check(t.get('goal','') in gids|{''},'Invalid task goal')
        for s in sessions:
            check(day(s.get('date')) and s.get('subject','') in sids|{''},'Invalid study date or subject')
            check(number(s.get('minutes'),0,1500),'Invalid study duration')
            for k in ('pyqs','questions','correct'):
                check(number(s.get(k,0),0,1000000) and float(s.get(k,0)).is_integer(),'Invalid question count')
            check(float(s.get('pyqs',0))<=float(s.get('questions',0)) and float(s.get('correct',0))<=float(s.get('questions',0)),'Invalid question totals')
        for m in metrics:
            check(m.get('type') in ('number','time','boolean','text'),'Invalid metric type')
        logs=p.get('logs'); targets=p.get('dailyTargets')
        check(isinstance(logs,dict) and isinstance(targets,dict),'Invalid daily records')
        for d,l in logs.items():
            check(day(d) and isinstance(l,dict) and isinstance(l.get('values'),dict) and text(l.get('notes',''),20000),'Invalid daily log')
            check(set(l['values'])<=mids,'Unknown daily metric')
        for k in ('minutes','pyqs','streak'):
            if k in targets: check(number(targets[k],1 if k=='streak' else 0,1440 if k!='pyqs' else 1000000),'Invalid daily target')
        if 'preferences' in p:
            v=p['preferences'];check(isinstance(v,dict),'Invalid preferences')
            check(v.get('theme','forest') in ('forest','ocean','lavender','sand','midnight','system'),'Invalid theme')
            check(v.get('timerStyle','digital') in ('digital','minimal','ring'),'Invalid timer style')
            check(type(v.get('maxMinutes',480)) is int and 1<=v.get('maxMinutes',480)<=480,'Invalid timer limit')
            check(type(v.get('rollover',0)) is int and 0<=v.get('rollover',0)<=6,'Invalid day rollover')
            check(v.get('weekStart','monday') in ('monday','sunday') and v.get('endSound','chime') in ('chime','silent'),'Invalid preference')
            check(text(v.get('nickname',''),40) and text(v.get('avatar',''),3),'Invalid display profile')
            avatar=v.get('avatarImage','')
            check(isinstance(avatar,str) and len(avatar)<=180000,'Invalid avatar size')
            if avatar:
                check(avatar.startswith('data:image/jpeg;base64,'),'Invalid avatar format')
                try: raw=base64.b64decode(avatar.split(',',1)[1],validate=True)
                except (ValueError,binascii.Error): raise InvalidWorkspace('Invalid avatar encoding')
                check(raw.startswith(b'\xff\xd8') and raw.endswith(b'\xff\xd9'),'Invalid JPEG avatar')
            for k in ('seconds','awake','soundEffects','quote','caring','garden','sharePresence','shareSubject','nightStatus','friendAlerts'): check(type(v.get(k,False)) is bool,'Invalid setting')
        for r in collection(p,'journal',True):
            check(day(r.get('date')) and text(r.get('title'),200,True) and text(r.get('body'),20000,True),'Invalid journal entry')
        if 'finance' in p: Finance.model_validate(p['finance'])
        if 'timer' in p:
            t=p['timer'];check(isinstance(t,dict) and t.get('mode') in ('stopwatch','countdown') and number(t.get('duration'),60000,28800000),'Invalid timer')
            check(t.get('subject','') in sids|{''},'Unknown timer subject')
            check(t.get('started') is None or number(t['started'],0,4e12),'Invalid timer start')
            seg=t.get('segments');check(isinstance(seg,list) and len(seg)<=10000,'Invalid timer segments')
            previous=0
            for v in seg:
                check(isinstance(v,list) and len(v)==2 and all(number(n,0,4e12) for n in v) and previous<=v[0]<=v[1],'Invalid timer interval');previous=v[1]
            check(t.get('started') is None or t['started']>=previous,'Invalid timer order')
        for key in ('habits','topics','applications','resources','routines','savings'):
            for r in collection(p,key,True):
                check(text(r.get('name'),200,True),'Invalid '+key+' name')
                if key=='habits':
                    check(isinstance(r.get('days'),list) and len(r['days'])<=10000 and all(day(x) for x in r['days']) and len(set(r['days']))==len(r['days']),'Invalid habit history')
                elif key=='topics':
                    check(r.get('subject') in sids and r.get('status') in ('Not started','Learning','Revising','Mastered') and day(r.get('review',''),True),'Invalid syllabus topic')
                elif key=='applications':
                    check(r.get('status') in ('Saved','Applied','Interview','Offer','Rejected','Withdrawn') and day(r.get('due',''),True),'Invalid application')
                elif key=='resources':
                    check(text(r.get('url',''),2000) and (not r.get('url') or r['url'].startswith(('https://','http://'))),'Invalid resource URL')
                elif key=='routines':
                    check(r.get('frequency') in ('daily','weekly') and day(r.get('start')) and day(r.get('end',''),True),'Invalid routine')
                elif key=='savings':
                    check(number(r.get('target'),1,1e11) and number(r.get('current'),0,1e11) and all(type(r[k]) is int for k in ('target','current')) and day(r.get('due',''),True),'Invalid savings goal')
