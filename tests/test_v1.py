import time
from fastapi.testclient import TestClient
from aevor.main import app
from aevor import mail,db
from aevor.security import totp_at
from test_api import signup,H,PASSWORD

def test_account_lifecycle(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'v1.sqlite3'))
    with TestClient(app) as a,TestClient(app) as b:
        signup(a,'a@example.org')
        assert b.post('/api/login',headers=H,json={'email':'a@example.org','password':PASSWORD}).status_code==200
        assert a.post('/api/account/password',headers=H,json={'password':'wrong','new_password':'another test password'}).status_code==401
        assert a.post('/api/account/password',headers=H,json={'password':PASSWORD,'new_password':'another test password'}).status_code==200
        assert b.get('/api/me').status_code==401
        assert a.get('/api/me').status_code==200
        assert a.post('/api/account/delete',headers=H,json={'password':'another test password'}).status_code==200
        assert a.get('/api/me').status_code==401
        with db.connect() as c: assert c.execute('SELECT COUNT(*) AS n FROM workspaces').fetchone()['n']==0

def test_email_lifecycle(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'email.sqlite3'))
    monkeypatch.setattr(mail,'configured',lambda:True)
    received=[]
    monkeypatch.setattr(mail,'deliver',lambda e,s,b:received.append(b.split('\n\n')[1]))
    with TestClient(app) as c:
        signup(c,'email@example.org')
        assert c.post('/api/email/verify/request',headers=H).status_code==200
        assert c.post('/api/email/verify/confirm',headers=H,json={'token':received[-1]}).json()['verified']
        assert c.post('/api/email/verify/confirm',headers=H,json={'token':received[-1]}).status_code==400
        c.post('/api/logout',headers=H)
        assert c.post('/api/email/reset/request',headers=H,json={'email':'email@example.org'}).status_code==200
        token=received[-1]
        assert c.post('/api/email/reset/confirm',headers=H,json={'token':token,'password':'another test password'}).status_code==200
        assert c.post('/api/email/reset/confirm',headers=H,json={'token':token,'password':'another test password'}).status_code==400
        assert c.post('/api/login',headers=H,json={'email':'email@example.org','password':'another test password'}).status_code==200

def test_v1_data_integrity(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'work.sqlite3'))
    with TestClient(app) as c:
        signup(c,'data@example.org')
        p={'id':'p','name':'Personal','goals':[],'tasks':[],'subjects':[{'id':'s','name':'Statistics'}],'sessions':[],'metrics':[],'logs':{},'dailyTargets':{'minutes':120,'pyqs':20},'topics':[{'id':'t','name':'Regression','subject':'s','status':'Learning','review':'2027-01-01'}],'habits':[{'id':'h','name':'Read','days':['2027-01-01']}],'resources':[{'id':'r','name':'Course','url':'https://example.com'}],'savings':[{'id':'g','name':'Exam','current':0,'target':10000,'due':''}]}
        data={'version':1,'active':'p','profiles':[p]}
        assert c.put('/api/state',headers=H,json={'revision':0,'data':data}).status_code==200
        assert c.get('/api/state').json()['data']==data
        p['topics'][0]['subject']='unknown'
        assert c.put('/api/state',headers=H,json={'revision':1,'data':data}).status_code==422
        p['topics'][0]['subject']='s';p['resources'][0]['url']='javascript:alert(1)'
        assert c.put('/api/state',headers=H,json={'revision':1,'data':data}).status_code==422
        assert c.get('/api/state').json()['revision']==1

def test_mfa_protects_account_deletion(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'mfa.sqlite3'))
    with TestClient(app) as c:
        signup(c,'mfa@example.org');secret=c.post('/api/mfa/setup',headers=H).json()['secret']
        result=c.post('/api/mfa/enable',headers=H,json={'password':PASSWORD,'code':totp_at(secret,int(time.time())//30)}).json()
        assert c.post('/api/account/delete',headers=H,json={'password':PASSWORD}).status_code==401
        assert c.post('/api/account/delete',headers=H,json={'password':PASSWORD,'code':result['recovery_codes'][0]}).status_code==200
