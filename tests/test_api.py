import time
from fastapi.testclient import TestClient
from aevor.main import app
from aevor.security import totp_at

H={'X-Aevor-Request':'1'}
PASSWORD='a strong test password'
def signup(c,email):
    r=c.post('/api/register',headers=H,json={'email':email,'name':'Tester','password':PASSWORD})
    assert r.status_code==201,r.text

def test_accounts_and_conflicts(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'db.sqlite3'))
    with TestClient(app) as a, TestClient(app) as b:
        assert a.get('/api/state').status_code==401
        assert a.post('/api/register',json={}).status_code==403
        signup(a,'a@example.com'); signup(b,'b@example.com')
        p={'id':'one','name':'Private','goals':[],'tasks':[],'subjects':[],'sessions':[],'metrics':[],'logs':{},'dailyTargets':{'minutes':120,'pyqs':20}}
        state={'version':1,'active':'one','profiles':[p]}
        r=a.put('/api/state',headers=H,json={'revision':0,'data':state});assert r.status_code==200,r.text
        assert a.get('/api/state').json()['data']==state
        assert b.get('/api/state').json()['data'] is None
        assert a.put('/api/state',headers=H,json={'revision':0,'data':state}).status_code==409
        assert a.post('/api/logout',headers=H).status_code==200
        assert a.get('/api/state').status_code==401
        assert a.post('/api/login',headers=H,json={'email':'a@example.com','password':PASSWORD}).status_code==200
        assert a.get('/api/state').json()['data']==state

def test_mfa_recovery(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'db.sqlite3'))
    with TestClient(app) as c:
        signup(c,'mfa@example.com')
        secret=c.post('/api/mfa/setup',headers=H).json()['secret']; code=totp_at(secret,int(time.time())//30)
        enabled=c.post('/api/mfa/enable',headers=H,json={'password':PASSWORD,'code':code});assert enabled.status_code==200,enabled.text
        recovery=enabled.json()['recovery_codes'][0]
        c.post('/api/logout',headers=H)
        body={'email':'mfa@example.com','password':PASSWORD}
        assert c.post('/api/login',headers=H,json=body).json()['mfa_required']
        assert c.get('/api/me').status_code==401
        assert c.post('/api/login',headers=H,json={**body,'code':code}).status_code==401 # replay
        assert c.post('/api/login',headers=H,json={**body,'code':recovery}).status_code==200
        c.post('/api/logout',headers=H)
        assert c.post('/api/login',headers=H,json={**body,'code':recovery}).status_code==401

def test_password_and_origin(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'db.sqlite3'))
    with TestClient(app) as c:
        assert c.post('/api/register',headers={**H,'Origin':'https://wrong.example'},json={}).status_code==403
        signup(c,'rate@example.com');c.post('/api/logout',headers=H)
        for _ in range(8): assert c.post('/api/login',headers=H,json={'email':'rate@example.com','password':'wrong'}).status_code==401
        assert c.post('/api/login',headers=H,json={'email':'rate@example.com','password':'wrong'}).status_code==429

def test_finance_validation_and_persistence(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'finance.sqlite3'))
    with TestClient(app) as c:
        signup(c,'finance@example.com')
        p={'id':'one','name':'Private','goals':[],'tasks':[],'subjects':[],'sessions':[],'metrics':[],'logs':{},'dailyTargets':{'minutes':120,'pyqs':20},'finance':{'currency':'INR','categories':[{'id':'rent','name':'Rent','kind':'expense'}],'entries':[{'id':'x','date':'2027-01-01','category':'rent','kind':'expense','amount':12005,'note':''}],'budgets':[{'id':'b','month':'2027-01','category':'rent','amount':14000}]}}
        data={'version':1,'active':'one','profiles':[p]}
        assert c.put('/api/state',headers=H,json={'revision':0,'data':data}).status_code==200
        assert c.get('/api/state').json()['data']==data
        p['finance']['entries'][0]['amount']=1.5
        assert c.put('/api/state',headers=H,json={'revision':1,'data':data}).status_code==422
        p['finance']['entries'][0]['amount']=10
        p['finance']['entries'][0]['category']='nonexistent'
        assert c.put('/api/state',headers=H,json={'revision':1,'data':data}).status_code==422
        assert c.get('/api/state').json()['revision']==1

def test_encrypted_totp(tmp_path,monkeypatch):
    from cryptography.fernet import Fernet
    from aevor import db
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'encrypted.sqlite3'))
    monkeypatch.setenv('AEVOR_TOTP_KEY',Fernet.generate_key().decode())
    with TestClient(app) as c:
        signup(c,'encrypted@example.com')
        secret=c.post('/api/mfa/setup',headers=H).json()['secret']
        with db.connect() as conn:
            saved=conn.execute('SELECT pending_totp FROM users WHERE email=?',('encrypted@example.com',)).fetchone()['pending_totp']
        assert saved.startswith('enc:') and secret not in saved
        code=totp_at(secret,int(time.time())//30)
        assert c.post('/api/mfa/enable',headers=H,json={'password':PASSWORD,'code':code}).status_code==200
