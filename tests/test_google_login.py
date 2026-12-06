from urllib.parse import urlparse, parse_qs
from fastapi.testclient import TestClient
from cryptography.fernet import Fernet
from aevor.main import app
from aevor import google_login as gl, db, security as sec
from test_api import signup,H,PASSWORD
import time


def configure(monkeypatch,tmp_path):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'google.sqlite3'))
    monkeypatch.setenv('AEVOR_ORIGIN','https://aevor.example')
    monkeypatch.setenv('AEVOR_TOTP_KEY',Fernet.generate_key().decode())
    monkeypatch.setenv('GOOGLE_LOGIN_CLIENT_ID','login-client')
    monkeypatch.setenv('GOOGLE_LOGIN_CLIENT_SECRET','test-only')
    monkeypatch.setattr(gl,'request_json',lambda *a,**k:(200,{'id_token':'mock-signed-token'}))
    claims={'sub':'google-sub-1','email':'person@gmail.com','name':'Person','email_verified':True}
    monkeypatch.setattr(gl,'verified_claims',lambda t,n:claims.copy())
    return claims


def begin(c):
    r=c.post('/api/google/start',headers=H);assert r.status_code==200,r.text
    q=parse_qs(urlparse(r.json()['url']).query);assert q['scope']==['openid email profile'] and q['code_challenge_method']==['S256'] and q['nonce']
    return q['state'][0]


def callback(c,state):
    return c.get('/api/google/callback',params={'state':state,'code':'mock-code'},follow_redirects=False)


def finish(c,body={}):return c.post('/api/google/complete',headers=H,json=body)


def test_google_new_and_repeat(tmp_path,monkeypatch):
    claims=configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c:
        assert c.get('/api/config').json()['google_login_enabled']
        st=begin(c);assert callback(c,st).headers['location'].endswith('#google=continue')
        assert c.get('/api/google/pending').json()['mode']=='new'
        assert c.get('/api/me').status_code==401
        assert finish(c).status_code==422
        r=finish(c,{'password':PASSWORD});assert r.status_code==200,r.text
        assert r.json()['verified'] and r.json()['google_linked']
        assert finish(c,{'password':PASSWORD}).status_code==401
        assert c.get('/api/state').status_code==200
        c.post('/api/logout',headers=H)
        claims['email']='changed@gmail.com' # stable subject, not matching email, is identity
        assert callback(c,begin(c)).headers['location'].endswith('#google=continue')
        assert c.get('/api/google/pending').json()['mode']=='linked'
        assert finish(c).json()['email']=='person@gmail.com'
        with db.connect() as conn:assert conn.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n']==1
        assert c.post('/api/account/unlink-google',headers=H,json={'password':PASSWORD}).json()['google_linked'] is False


def test_existing_account_requires_password_and_mfa(tmp_path,monkeypatch):
    configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c:
        signup(c,'person@gmail.com')
        secret=c.post('/api/mfa/setup',headers=H).json()['secret']
        r=c.post('/api/mfa/enable',headers=H,json={'password':PASSWORD,'code':sec.totp_at(secret,int(time.time())//30)})
        codes=r.json()['recovery_codes'];c.post('/api/logout',headers=H)
        callback(c,begin(c));assert c.get('/api/google/pending').json()=={'mode':'link','email':'person@gmail.com','mfa':True}
        assert finish(c,{'password':'wrong','code':codes[0]}).status_code==401
        assert finish(c,{'password':PASSWORD}).status_code==401
        assert c.get('/api/me').status_code==401
        assert finish(c,{'password':PASSWORD,'code':codes[0]}).status_code==200
        c.post('/api/logout',headers=H);callback(c,begin(c))
        assert finish(c,{}).status_code==401
        assert finish(c,{'code':codes[0]}).status_code==401
        assert finish(c,{'code':codes[1]}).status_code==200
        with db.connect() as conn:assert conn.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n']==1


def test_state_and_verified_email(tmp_path,monkeypatch):
    claims=configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c,TestClient(app,base_url='https://aevor.example') as other:
        st=begin(c)
        assert callback(other,st).headers['location'].endswith('#google=invalid')
        claims['email_verified']=False
        assert callback(c,st).headers['location'].endswith('#google=failed')
        assert c.get('/api/google/pending').status_code==401
        claims['email_verified']=True
        assert callback(c,st).headers['location'].endswith('#google=invalid')
        claims['email']='person@example.com'
        callback(c,begin(c));assert finish(c,{'password':PASSWORD}).json()['verified'] is False
