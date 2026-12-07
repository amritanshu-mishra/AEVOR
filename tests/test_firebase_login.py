import time
from fastapi.testclient import TestClient
from cryptography.fernet import Fernet
from aevor.main import app
from aevor import firebase_login as fb, db, security as sec
from test_api import signup,H,PASSWORD


def configure(monkeypatch,tmp_path):
    monkeypatch.delenv('DATABASE_URL',raising=False)
    for key in (*fb.FIELDS.values(),'GOOGLE_LOGIN_CLIENT_ID','GOOGLE_LOGIN_CLIENT_SECRET','AEVOR_RESEND_KEY','AEVOR_RESEND_FROM','RESEND_API_KEY','RESEND_FROM','AEVOR_SMTP_HOST','AEVOR_SMTP_FROM'):
        monkeypatch.delenv(key,raising=False)
    for k,v in {'AEVOR_DB':str(tmp_path/'firebase.sqlite3'),'AEVOR_ORIGIN':'https://aevor.example','AEVOR_TOTP_KEY':Fernet.generate_key().decode(),'FIREBASE_API_KEY':'web-config','FIREBASE_PROJECT_ID':'test-project','FIREBASE_AUTH_DOMAIN':'test-project.firebaseapp.com','FIREBASE_APP_ID':'1:123:web:test'}.items():monkeypatch.setenv(k,v)
    claims={'sub':'firebase-uid','auth_time':int(time.time()),'email':'person@gmail.com','email_verified':True,'name':'Person','firebase':{'sign_in_provider':'google.com','identities':{'google.com':['stable-google-sub']}}}
    monkeypatch.setattr(fb,'verified_claims',lambda t:claims.copy())
    return claims


def exchange(c):return c.post('/api/google/firebase',headers=H,json={'id_token':'mock-firebase-token-not-real'})
def finish(c,body=None):return c.post('/api/google/complete',headers=H,json=body or {})


def test_configuration_and_new_repeat(tmp_path,monkeypatch):
    configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c:
        config=c.get('/api/config').json();assert config['google_login_provider']=='firebase' and config['version']=='1.4.0'
        assert config['firebase']['projectId']=='test-project'
        assert 'test-project.firebaseapp.com' in c.get('/').headers['Content-Security-Policy']
        assert exchange(c).status_code==200
        assert c.get('/api/me').status_code==401
        assert c.get('/api/google/pending').json()['mode']=='new'
        assert finish(c).status_code==422
        assert finish(c,{'password':PASSWORD}).json()['google_linked']
        assert finish(c).status_code==401
        c.post('/api/logout',headers=H)
        assert exchange(c).status_code==200
        assert c.get('/api/google/pending').json()['mode']=='linked'
        assert finish(c).status_code==200
        with db.connect() as conn:
            assert conn.execute('SELECT subject FROM google_identities').fetchone()['subject']=='stable-google-sub'
            assert conn.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n']==1


def test_existing_account_and_mfa(tmp_path,monkeypatch):
    configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c:
        signup(c,'person@gmail.com')
        secret=c.post('/api/mfa/setup',headers=H).json()['secret']
        codes=c.post('/api/mfa/enable',headers=H,json={'password':PASSWORD,'code':sec.totp_at(secret,int(time.time())//30)}).json()['recovery_codes']
        c.post('/api/logout',headers=H)
        assert exchange(c).status_code==200
        assert c.get('/api/google/pending').json()['mode']=='link'
        assert finish(c,{'password':PASSWORD}).status_code==401
        assert finish(c,{'password':'wrong','code':codes[0]}).status_code==401
        assert finish(c,{'password':PASSWORD,'code':codes[0]}).status_code==200
        c.post('/api/logout',headers=H)
        exchange(c);assert finish(c).status_code==401
        assert finish(c,{'code':codes[0]}).status_code==401
        assert finish(c,{'code':codes[1]}).status_code==200


def test_invalid_claims_and_cross_origin(tmp_path,monkeypatch):
    claims=configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c:
        assert c.post('/api/google/firebase',json={'id_token':'mock-firebase-token-not-real'}).status_code==403
        assert c.post('/api/google/firebase',headers={**H,'Origin':'https://other.example'},json={'id_token':'mock-firebase-token-not-real'}).status_code==403
        claims['email_verified']=False;assert exchange(c).status_code==401
        claims['email_verified']=True;claims['auth_time']=int(time.time())-601;assert exchange(c).status_code==401
        claims['auth_time']=int(time.time());claims['firebase']['sign_in_provider']='password';assert exchange(c).status_code==401
        claims['firebase']['sign_in_provider']='google.com';claims['firebase']['identities']={};assert exchange(c).status_code==401
        assert c.get('/api/google/pending').status_code==401
        monkeypatch.setattr(fb,'verified_claims',lambda t: (_ for _ in ()).throw(ValueError('invalid signature')))
        assert exchange(c).status_code==401


def test_existing_oauth_identity_reused(tmp_path,monkeypatch):
    configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c:
        signup(c,'person@gmail.com')
        with db.connect() as conn:
            uid=conn.execute('SELECT id FROM users').fetchone()['id']
            conn.execute('INSERT INTO google_identities VALUES(?,?)',('stable-google-sub',uid))
        c.post('/api/logout',headers=H)
        exchange(c);assert c.get('/api/google/pending').json()['mode']=='linked'
        assert finish(c).status_code==200


def test_diagnostics_and_mail_aliases(tmp_path,monkeypatch):
    configure(monkeypatch,tmp_path)
    with TestClient(app,base_url='https://aevor.example') as c:
        assert c.get('/api/config/diagnostics').json()['email']['missing']==['AEVOR_RESEND_KEY','AEVOR_RESEND_FROM']
        monkeypatch.setenv('RESEND_API_KEY','re_test-secret');monkeypatch.setenv('RESEND_FROM','Aevor <onboarding@resend.dev>')
        d=c.get('/api/config/diagnostics');assert d.json()['email']['ready'] and d.json()['email']['testing_sender']
        assert 're_test-secret' not in d.text and 'web-config' not in d.text
        monkeypatch.setenv('FIREBASE_AUTH_DOMAIN','evil.example');assert not c.get('/api/config').json()['google_login_enabled']
        assert c.get('/api/config/diagnostics').json()['firebase']['invalid_config']
        assert 'evil.example' not in c.get('/').headers['Content-Security-Policy']
        assert exchange(c).status_code==503
        monkeypatch.setenv('GOOGLE_LOGIN_CLIENT_ID','test');monkeypatch.setenv('GOOGLE_LOGIN_CLIENT_SECRET','test-secret')
        assert c.get('/api/config').json()['google_login_provider']=='oauth'
