import copy,time
from datetime import datetime,timedelta,date,timezone
from fastapi.testclient import TestClient
from aevor.main import app
from aevor import db,mail,calendar_sync
from test_api import signup,H,PASSWORD


def profile():
    return {'id':'p','name':'Personal','goals':[],'tasks':[],'subjects':[],'sessions':[],'metrics':[{'id':'m','name':'Sleep','unit':'hours','type':'number'}],'logs':{},'dailyTargets':{'minutes':120,'pyqs':20}}


def test_closed_days_and_single_workspace(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'history.sqlite3'))
    p=profile(); today=datetime.now(timezone.utc).date(); past=(today-timedelta(days=1)).isoformat()
    p['logs'][past]={'values':{'m':'7'},'notes':'Original'}
    d={'version':1,'active':'p','timezone':'UTC','profiles':[p]}
    with TestClient(app) as c:
        signup(c,'history@example.org')
        def put(revision,data):return c.put('/api/state',headers=H,json={'revision':revision,'data':data})
        assert put(0,d).status_code==200
        for mutate in [lambda x:x['profiles'][0]['logs'][past]['values'].update(m='9'),lambda x:x['profiles'][0]['logs'].pop(past),lambda x:x['profiles'][0]['metrics'][0].update(unit='minutes'),lambda x:x['profiles'].append(dict(profile(),id='second')),lambda x:x.update(timezone='Asia/Kolkata')]:
            changed=copy.deepcopy(d);mutate(changed);assert put(1,changed).status_code==422
        p['logs'][today.isoformat()]={'values':{'m':'8'},'notes':''};assert put(1,d).status_code==200
        p['logs'][today.isoformat()]['values']['m']='8.5';assert put(2,d).status_code==200
        assert c.get('/api/state').json()['data']['profiles'][0]['logs'][past]['values']['m']=='7'


def test_invite_qr_and_hour_expiry(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'invite.sqlite3'))
    with TestClient(app) as a,TestClient(app) as b:
        signup(a,'a@example.org');signup(b,'b@example.org')
        r=a.post('/api/social/invite',headers=H).json();assert 3590<=r['expires']-time.time()<=3600
        q=a.post('/api/social/qr',headers=H,json={'code':r['code']});assert q.status_code==200 and q.json()['qr'].startswith('data:image/svg+xml;base64,') and q.json()['link'].endswith('#invite='+r['code'])
        assert b.post('/api/social/qr',headers=H,json={'code':r['code']}).status_code==400
        assert b.post('/api/social/accept',headers=H,json={'code':r['code']}).status_code==200
        assert b.post('/api/social/accept',headers=H,json={'code':r['code']}).status_code==400


def test_recovery_link_for_unverified_account(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'reset.sqlite3'));monkeypatch.setenv('AEVOR_ORIGIN','https://example.org')
    monkeypatch.setattr(mail,'configured',lambda:True);messages=[];monkeypatch.setattr(mail,'deliver',lambda e,s,b:messages.append(b))
    with TestClient(app) as c:
        signup(c,'recover@example.org');c.post('/api/logout',headers=H)
        assert c.post('/api/email/reset/request',headers=H,json={'email':'recover@example.org'}).status_code==200
        token=messages[-1].split('\n\n')[1];assert '#reset='+token in messages[-1]
        assert c.post('/api/email/reset/confirm',headers=H,json={'token':token,'password':'new strong password 123'}).status_code==200
        assert c.post('/api/login',headers=H,json={'email':'recover@example.org','password':'new strong password 123'}).json()['verified']


def test_calendar_export_and_idempotence(monkeypatch):
    p=profile();p['tasks']=[{'id':'t','name':'Exam','due':'2027-01-02','status':'To do'},{'id':'x','name':'Finished','due':'2027-01-03','status':'Done'}]
    ev=calendar_sync.events_for(p,date(2027,1,1));assert len(ev)==1 and ev[0]['end']['date']=='2027-01-03'
    p['tasks'][0]['due']='2027-01-05';changed=calendar_sync.events_for(p,date(2027,1,1))[0];assert changed['id']==ev[0]['id']
    calls=[]
    def request(url,method,data,token):calls.append((url,method));return (409,{}) if method=='POST' else (200,{})
    monkeypatch.setattr(calendar_sync,'request_json',request);assert calendar_sync.upsert('test','token',changed);assert [c[1] for c in calls]==['POST','PUT']
