"""Opt-in Google Calendar export. OAuth state is bound to an authenticated session.
Only the app-created calendar scope is requested. No personal calendar is read.
"""
import base64, hashlib, json, os, secrets, time
from datetime import date, timedelta, datetime
from urllib.parse import urlencode, quote
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from concurrent.futures import ThreadPoolExecutor
from fastapi import APIRouter, Depends, HTTPException, Request as WebRequest, Response
from fastapi.responses import RedirectResponse
from . import db, security as sec

SCOPE='https://www.googleapis.com/auth/calendar.app.created'
BASE='https://www.googleapis.com/calendar/v3'
TOKEN='https://oauth2.googleapis.com/token'
STATE_COOKIE='aevor_calendar_state'

def configured():
    return all(os.getenv(k) for k in ('AEVOR_ORIGIN','AEVOR_TOTP_KEY','GOOGLE_CALENDAR_CLIENT_ID','GOOGLE_CALENDAR_CLIENT_SECRET'))

def callback_url(): return os.environ['AEVOR_ORIGIN'].rstrip('/')+'/api/calendar/callback'

def request_json(url, method='GET', data=None, token=None, form=False):
    headers={'Accept':'application/json','User-Agent':'Aevor/1.2'}
    if token: headers['Authorization']='Bearer '+token
    if data is not None: headers['Content-Type']='application/x-www-form-urlencoded' if form else 'application/json'
    req=Request(url,data=(urlencode(data).encode() if form else json.dumps(data).encode()) if data is not None else None,headers=headers,method=method)
    try:
        with urlopen(req,timeout=8) as r:
            body=r.read(2_000_000);return r.status,json.loads(body) if body else {}
    except HTTPError as e: return e.code,{}
    except (URLError,TimeoutError,ValueError): return 503,{}

def exchange(data):
    status,body=request_json(TOKEN,'POST',dict(data,client_id=os.environ['GOOGLE_CALENDAR_CLIENT_ID'],client_secret=os.environ['GOOGLE_CALENDAR_CLIENT_SECRET']),form=True)
    if status!=200 or not body.get('access_token'): raise HTTPException(502,'Google authorization failed. Reconnect Calendar.')
    return body

def events_for(profile,today=None):
    today=today or date.today();end=today+timedelta(days=90);rows=[]
    for collection,kind,date_field in [('tasks','Task','due'),('goals','Goal','due'),('topics','Review','review'),('applications','Career','due')]:
        for r in profile.get(collection,[]):
            if r.get('status') in ('Done','Mastered','Rejected','Withdrawn') or not r.get(date_field):continue
            try:d=date.fromisoformat(r[date_field])
            except (ValueError,TypeError):continue
            if not today<=d<=end:continue
            eid=hashlib.sha256((profile['id']+':'+collection+':'+r['id']).encode()).hexdigest()
            rows.append({'id':eid,'summary':kind+': '+r['name'],'start':{'date':d.isoformat()},'end':{'date':(d+timedelta(days=1)).isoformat()},'description':'Synced from Aevor. All-day deadline.'})
    return sorted(rows,key=lambda x:(x['start']['date'],x['id']))

def upsert(calendar,token,event):
    url=BASE+'/calendars/'+quote(calendar,safe='')+'/events'
    status,_=request_json(url,'POST',event,token)
    if status==409:status,_=request_json(url+'/'+event['id'],'PUT',{k:v for k,v in event.items() if k!='id'},token)
    return status in (200,201)

def router(identity,rate):
    r=APIRouter(prefix='/api/calendar')
    @r.get('/status')
    def status(u=Depends(identity)):
        with db.connect() as c: row=c.execute('SELECT calendar_id FROM calendar_connections WHERE user_id=?',(u['id'],)).fetchone()
        return {'configured':bool(configured()),'connected':bool(row)}
    @r.post('/connect')
    def connect(request:WebRequest,response:Response,u=Depends(identity)):
        if not configured():raise HTTPException(503,'Google Calendar is not configured. See README.')
        state=secrets.token_urlsafe(32);verifier=secrets.token_urlsafe(48);now=int(time.time())
        with db.connect() as c:
            rate(c,'calendar-connect:'+str(u['id']),5)
            if c.execute('SELECT user_id FROM calendar_connections WHERE user_id=?',(u['id'],)).fetchone():raise HTTPException(409,'Disconnect the existing calendar first.')
            c.execute('DELETE FROM calendar_oauth WHERE expires<=? OR user_id=?',(now,u['id']))
            c.execute('INSERT INTO calendar_oauth VALUES(?,?,?,?,?)',(sec.digest(state),u['id'],sec.digest(request.cookies.get('aevor_session','')),sec.seal(verifier),now+600))
        response.set_cookie(STATE_COOKIE,state,max_age=600,httponly=True,secure=(os.getenv('AEVOR_SECURE_COOKIE')=='1' or bool(os.getenv('VERCEL'))),samesite='lax',path='/api/calendar/callback')
        challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
        return {'url':'https://accounts.google.com/o/oauth2/v2/auth?'+urlencode({'client_id':os.environ['GOOGLE_CALENDAR_CLIENT_ID'],'redirect_uri':callback_url(),'response_type':'code','scope':SCOPE,'state':state,'code_challenge':challenge,'code_challenge_method':'S256','access_type':'offline','prompt':'consent'})}
    @r.get('/callback')
    def callback(request:WebRequest,state:str='',code:str='',error:str=''):
        if not configured():raise HTTPException(503,'Calendar integration disabled')
        def redirect(result):
            resp=RedirectResponse(os.environ['AEVOR_ORIGIN'].rstrip('/')+'/#calendar='+result,status_code=303);resp.delete_cookie(STATE_COOKIE,path='/api/calendar/callback');return resp
        cookie=request.cookies.get(STATE_COOKIE,'')
        if not state or not secrets.compare_digest(state,cookie):return redirect('invalid')
        with db.connect() as c:
            row=c.execute('DELETE FROM calendar_oauth WHERE token=? AND expires>? RETURNING user_id,session_token,verifier',(sec.digest(state),int(time.time()))).fetchone()
            if not row:return redirect('expired')
            session=c.execute('SELECT user_id FROM sessions WHERE token=? AND expires>?',(row['session_token'],int(time.time()))).fetchone()
        if not session or session['user_id']!=row['user_id'] or error or not code:return redirect('cancelled')
        try:
            result=exchange({'code':code,'redirect_uri':callback_url(),'grant_type':'authorization_code','code_verifier':sec.unseal(row['verifier'])})
            if not result.get('refresh_token') or SCOPE not in result.get('scope','').split():return redirect('permission')
            status,cal=request_json(BASE+'/calendars','POST',{'summary':'Aevor deadlines'},result['access_token'])
            if status not in (200,201) or not cal.get('id'):return redirect('failed')
            with db.connect() as c:
                c.execute('INSERT INTO calendar_connections VALUES(?,?,?) ON CONFLICT(user_id) DO NOTHING',(row['user_id'],cal['id'],sec.seal(result['refresh_token'])))
            return redirect('connected')
        except Exception:return redirect('failed')
    @r.post('/sync')
    def sync(u=Depends(identity)):
        if not configured():raise HTTPException(503,'Calendar not configured')
        with db.connect() as c:
            rate(c,'calendar-sync:'+str(u['id']),8)
            row=c.execute('SELECT * FROM calendar_connections WHERE user_id=?',(u['id'],)).fetchone()
            ws=c.execute('SELECT data FROM workspaces WHERE user_id=?',(u['id'],)).fetchone()
        if not row:raise HTTPException(409,'Connect Google Calendar first')
        if not ws or not ws['data']:return {'synced':0,'failed':0,'remaining':0}
        state=json.loads(ws['data']);p=next(p for p in state['profiles'] if p['id']==state['active'])
        from zoneinfo import ZoneInfo
        all_events=events_for(p,datetime.now(ZoneInfo(state.get('timezone','UTC'))).date());events=all_events[:30]
        token=exchange({'refresh_token':sec.unseal(row['refresh_token']),'grant_type':'refresh_token'})['access_token']
        with ThreadPoolExecutor(max_workers=5) as pool: results=list(pool.map(lambda e:upsert(row['calendar_id'],token,e),events))
        return {'synced':sum(results),'failed':len(results)-sum(results),'remaining':max(0,len(all_events)-len(events))}
    @r.post('/disconnect')
    def disconnect(u=Depends(identity)):
        with db.connect() as c:
            row=c.execute('DELETE FROM calendar_connections WHERE user_id=? RETURNING refresh_token',(u['id'],)).fetchone()
            c.execute('DELETE FROM calendar_oauth WHERE user_id=?',(u['id'],))
        if row:request_json('https://oauth2.googleapis.com/revoke','POST',{'token':sec.unseal(row['refresh_token'])},form=True)
        return {'ok':True}
    return r
