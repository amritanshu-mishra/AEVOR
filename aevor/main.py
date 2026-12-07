"""Aevor API: authenticated, account-scoped storage and optional MFA."""
import os, time, json, secrets, re, logging
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Request, HTTPException, Response, Depends
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from . import db, security as sec
from .workspace import validate
from .history import enforce_history
from . import mail, firebase_login

ROOT=Path(__file__).resolve().parent.parent
COOKIE='aevor_session'; TTL=7*86400; LIMIT=2_000_000
DUMMY=sec.password_hash('not a real password')
@asynccontextmanager
async def lifespan(app):
    sec.validate_config(); db.init(); yield
app=FastAPI(title='Aevor',version='1.4.0',lifespan=lifespan,docs_url=None,redoc_url=None,openapi_url=None)

@app.middleware('http')
async def protect(request,call_next):
    sec.validate_config()
    if request.method in ('POST','PUT','PATCH','DELETE'):
        if request.headers.get('x-aevor-request')!='1':
            return JSONResponse({'detail':'Invalid request origin'},403)
        try: size=int(request.headers.get('content-length','0'))
        except ValueError: return JSONResponse({'detail':'Invalid length'},400)
        if size>LIMIT or len(await request.body())>LIMIT: return JSONResponse({'detail':'Request too large'},413)
        origin=request.headers.get('origin')
        expected=os.getenv('AEVOR_ORIGIN','').rstrip('/')
        if origin and ((expected and origin!=expected) or (not expected and origin.split('://')[-1]!=request.headers.get('host'))):
            return JSONResponse({'detail':'Invalid request origin'},403)
    response=await call_next(request)
    response.headers['X-Content-Type-Options']='nosniff'
    response.headers['X-Frame-Options']='DENY'
    response.headers['Referrer-Policy']='no-referrer'
    fb=firebase_login.config()
    script="'self'"; connect="'self'"; frame="'none'"
    if fb:
        helper='https://'+fb['authDomain']
        script+=' https://www.gstatic.com https://apis.google.com'
        connect+=' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com '+helper
        frame=helper+' https://accounts.google.com'
        response.headers['Cross-Origin-Opener-Policy']='same-origin-allow-popups'
    response.headers['Content-Security-Policy']=f"default-src 'self'; script-src {script}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src {connect}; frame-src {frame}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    if request.url.path.startswith('/api'): response.headers['Cache-Control']='no-store'
    if (os.getenv('AEVOR_SECURE_COOKIE')=='1' or bool(os.getenv('VERCEL'))): response.headers['Strict-Transport-Security']='max-age=31536000'
    return response

class Credentials(BaseModel):
    email: str=Field(min_length=3,max_length=254)
    password: str=Field(min_length=1,max_length=128)
    name: str=Field(default='',max_length=80)
    code: str=Field(default='',max_length=40)
class Verify(BaseModel):
    code: str=Field(min_length=6,max_length=40)
    password: str=Field(default='',max_length=128)
class State(BaseModel):
    revision: int=Field(ge=0)
    data: dict

def rate(c,key,max_count=8):
    now=int(time.time())
    row=c.execute("""INSERT INTO attempts(key,count,until) VALUES(?,1,?)
        ON CONFLICT(key) DO UPDATE SET
        count=CASE WHEN attempts.until<=? THEN 1 ELSE attempts.count+1 END,
        until=CASE WHEN attempts.until<=? THEN excluded.until ELSE attempts.until END
        RETURNING count""",(key,now+900,now,now)).fetchone()
    if row['count']>max_count: raise HTTPException(429,'Too many attempts. Try again in 15 minutes.')
    c.execute('DELETE FROM attempts WHERE until<=?',(now,))

def identity(request:Request):
    token=request.cookies.get(COOKIE,'')
    if not token: raise HTTPException(401,'Sign in to continue')
    with db.connect() as c:
        u=c.execute('SELECT users.* FROM users JOIN sessions ON users.id=sessions.user_id WHERE token=? AND expires>?',(sec.digest(token),int(time.time()))).fetchone()
    if not u: raise HTTPException(401,'Session expired. Sign in again.')
    return u

def public(u,c=None):
    if c is None:
        with db.connect() as conn: return public(u,conn)
    verified=bool(c.execute('SELECT user_id FROM verified_emails WHERE user_id=?',(u['id'],)).fetchone())
    return {'name':u['name'],'email':u['email'],'mfa':bool(u['totp']),'verified':verified,'email_enabled':mail.configured(),'google_linked':bool(c.execute('SELECT user_id FROM google_identities WHERE user_id=?',(u['id'],)).fetchone())}


def issue(c,u,response,request):
    if request.cookies.get(COOKIE): c.execute('DELETE FROM sessions WHERE token=?',(sec.digest(request.cookies[COOKIE]),))
    token=secrets.token_urlsafe(32)
    c.execute('DELETE FROM sessions WHERE expires<=?',(int(time.time()),))
    c.execute('INSERT INTO sessions VALUES(?,?,?)',(sec.digest(token),u['id'],int(time.time())+TTL))
    response.set_cookie(COOKIE,token,max_age=TTL,httponly=True,secure=(os.getenv('AEVOR_SECURE_COOKIE')=='1' or bool(os.getenv('VERCEL'))),samesite='strict',path='/')
    return public(u,c)

@app.post('/api/register',status_code=201)
def register(body:Credentials,request:Request,response:Response):
    email=body.email.strip().lower(); name=body.name.strip()
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email) or not name or len(body.password)<12:
        raise HTTPException(422,'Enter a name, valid email and a password of at least 12 characters.')
    with db.connect() as c: rate(c,'register:'+str(request.client.host),12)
    pw=sec.password_hash(body.password)
    with db.connect() as c:
        if c.execute('SELECT id FROM users WHERE email=?',(email,)).fetchone(): raise HTTPException(409,'Account already exists. Sign in.')
        inserted=c.execute('INSERT INTO users(email,name,password) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id',(email,name,pw)).fetchone()
        if not inserted: raise HTTPException(409,'Account already exists. Sign in.')
        uid=inserted['id']
        c.execute('INSERT INTO workspaces(user_id) VALUES(?)',(uid,))
        u=c.execute('SELECT * FROM users WHERE id=?',(uid,)).fetchone()
        return issue(c,u,response,request)

@app.post('/api/login')
def login(body:Credentials,request:Request,response:Response):
    email=body.email.strip().lower(); key='login:'+email
    with db.connect() as c:
        rate(c,key); rate(c,'ip:'+str(request.client.host),80)
    with db.connect() as c:
        c.lock()
        u=c.execute(c.for_update('SELECT * FROM users WHERE email=?'),(email,)).fetchone()
        if not sec.password_ok(body.password,u['password'] if u else DUMMY) or not u: raise HTTPException(401,'Incorrect email or password.')
        if u['totp']:
            if not body.code: return {'mfa_required':True}
            code=body.code.strip().upper(); step=sec.verify_totp(sec.unseal(u['totp']),code,u['last_step'])
            recovery=json.loads(u['recovery']); hashed=sec.digest(code)
            if step is not None: c.execute('UPDATE users SET last_step=? WHERE id=?',(step,u['id']))
            elif hashed in recovery:
                recovery.remove(hashed); c.execute('UPDATE users SET recovery=? WHERE id=?',(json.dumps(recovery),u['id']))
            else: raise HTTPException(401,'Invalid or already-used authenticator/recovery code.')
        c.execute('DELETE FROM attempts WHERE key=?',(key,))
        return issue(c,u,response,request)

@app.get('/api/me')
def me(u=Depends(identity)): return public(u)
@app.post('/api/logout')
def logout(request:Request,response:Response):
    with db.connect() as c: c.execute('DELETE FROM sessions WHERE token=?',(sec.digest(request.cookies.get(COOKIE,'')),))
    response.delete_cookie(COOKIE,path='/'); return {'ok':True}

@app.post('/api/mfa/setup')
def mfa_setup(body:Verify|None=None,u=Depends(identity)):
    # Setup alone cannot enable MFA; confirmation requires a valid password + code.
    if u['totp']: raise HTTPException(409,'Authenticator is already enabled.')
    secret=sec.new_totp()
    with db.connect() as c: c.execute('UPDATE users SET pending_totp=? WHERE id=?',(sec.seal(secret),u['id']))
    return {'secret':secret,'issuer':'Aevor','account':u['email']}
@app.post('/api/mfa/enable')
def mfa_enable(body:Verify,request:Request,u=Depends(identity)):
    with db.connect() as c: rate(c,'mfa:'+str(u['id']))
    if not sec.password_ok(body.password,u['password']): raise HTTPException(401,'Password incorrect.')
    with db.connect() as c:
        c.lock(); current=c.execute(c.for_update('SELECT * FROM users WHERE id=?'),(u['id'],)).fetchone()
        if current['totp'] or not current['pending_totp']: raise HTTPException(409,'Restart authenticator setup.')
        step=sec.verify_totp(sec.unseal(current['pending_totp']),body.code.strip())
        if step is None: raise HTTPException(422,'Incorrect authenticator code.')
        codes=[secrets.token_hex(8).upper() for _ in range(8)]
        c.execute('UPDATE users SET totp=pending_totp,pending_totp=NULL,last_step=?,recovery=? WHERE id=?',(step,json.dumps([sec.digest(v) for v in codes]),u['id']))
        c.execute('DELETE FROM sessions WHERE user_id=? AND token<>?',(u['id'],sec.digest(request.cookies.get(COOKIE,''))))
    return {'recovery_codes':codes}

from .account import Reauth, verify as reauth

@app.post('/api/account/{action}')
def account_action(action:str,body:Reauth,request:Request,response:Response,u=Depends(identity)):
    if action not in ('password','disable-mfa','revoke-sessions','delete','unlink-google'): raise HTTPException(404,'Unknown account action')
    if action=='password' and len(body.new_password)<12: raise HTTPException(422,'New password must have at least 12 characters.')
    with db.connect() as c: rate(c,'account:'+str(u['id']))
    with db.connect() as c:
        c.lock()
        current=c.execute(c.for_update('SELECT * FROM users WHERE id=?'),(u['id'],)).fetchone()
        if not current: raise HTTPException(401,'Account no longer exists')
        reauth(c,current,body)
        if action=='delete':
            c.execute('DELETE FROM users WHERE id=?',(u['id'],))
            response.delete_cookie(COOKIE,path='/')
            return {'ok':True}
        if action=='unlink-google':
            c.execute('DELETE FROM google_identities WHERE user_id=?',(u['id'],))
            c.execute('DELETE FROM google_pending WHERE user_id=?',(u['id'],))
        if action=='password': c.execute('UPDATE users SET password=? WHERE id=?',(sec.password_hash(body.new_password),u['id']))
        if action=='disable-mfa': c.execute("UPDATE users SET totp=NULL,pending_totp=NULL,last_step=-1,recovery='[]' WHERE id=?",(u['id'],))
        c.execute('DELETE FROM sessions WHERE user_id=?',(u['id'],))
        current=c.execute('SELECT * FROM users WHERE id=?',(u['id'],)).fetchone()
        return issue(c,current,response,request)

class EmailRequest(BaseModel):
    email:str=Field(default='',max_length=254)
    token:str=Field(default='',max_length=128)
    password:str=Field(default='',max_length=128)

@app.get('/api/config')
def config():
    fb=firebase_login.config()
    return {'email_enabled':mail.configured(),'google_login_enabled':google_login.any_configured(),'google_login_provider':'firebase' if fb else 'oauth' if google_login.configured() else None,'firebase':fb,'version':'1.4.0'}

@app.get('/api/config/diagnostics')
def config_diagnostics():
    return {'version':'1.4.0','firebase':firebase_login.diagnostics(),'google_oauth':google_login.diagnostics(),'email':mail.diagnostics()}


def send_token(u,purpose):
    token=secrets.token_urlsafe(32); now=int(time.time())
    with db.connect() as c:
        c.lock()
        c.execute(c.for_update('SELECT id FROM users WHERE id=?'),(u['id'],)).fetchone()
        c.execute('DELETE FROM email_tokens WHERE expires<=? OR (user_id=? AND purpose=?)',(now,u['id'],purpose))
        c.execute('INSERT INTO email_tokens VALUES(?,?,?,?)',(sec.digest(token),u['id'],purpose,now+1800))
    try: mail.deliver(u['email'],'Aevor: '+('verify email' if purpose=='verify' else 'reset password'), 'Copy this single-use token into Aevor. It expires in 30 minutes. If you did not request it, ignore this email.\n\n'+token+'\n\n'+os.environ.get('AEVOR_ORIGIN','')+('/#reset='+token if purpose=='reset' else ''))
    except Exception as exc:
        logging.getLogger('aevor.mail').warning('Email delivery failed: %s (HTTP %s)', type(exc).__name__, getattr(exc,'code','n/a'))
        with db.connect() as c: c.execute('DELETE FROM email_tokens WHERE token=?',(sec.digest(token),))
        raise HTTPException(503,'Email delivery failed. Try again later.')

@app.post('/api/email/verify/request')
def verify_request(u=Depends(identity)):
    if not mail.configured(): raise HTTPException(503,'Email delivery is not configured')
    with db.connect() as c: rate(c,'verify:'+str(u['id']),3)
    send_token(u,'verify'); return {'ok':True}

@app.post('/api/email/verify/confirm')
def verify_confirm(body:EmailRequest,u=Depends(identity)):
    with db.connect() as c:
        rate(c,'verify-confirm:'+str(u['id']),10)
    with db.connect() as c:
        row=c.execute('DELETE FROM email_tokens WHERE token=? AND user_id=? AND purpose=? AND expires>? RETURNING user_id',(sec.digest(body.token.strip()),u['id'],'verify',int(time.time()))).fetchone()
        if not row: raise HTTPException(400,'Invalid or expired token')
        c.execute('INSERT INTO verified_emails VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET verified_at=excluded.verified_at',(u['id'],int(time.time())))
        return public(u,c)

@app.post('/api/email/reset/request')
def reset_request(body:EmailRequest,request:Request):
    if not mail.configured(): raise HTTPException(503,'Email delivery is not configured')
    email=body.email.strip().lower()
    with db.connect() as c:
        rate(c,'reset:'+email,3);rate(c,'reset-ip:'+str(request.client.host),20)
        u=c.execute('SELECT users.* FROM users WHERE email=?',(email,)).fetchone()
    if u:
        try: send_token(u,'reset')
        except HTTPException: pass # identical response for unknown accounts and delivery failures
    return {'ok':True}

@app.post('/api/email/reset/confirm')
def reset_confirm(body:EmailRequest,request:Request):
    if len(body.password)<12: raise HTTPException(422,'Password must have at least 12 characters.')
    with db.connect() as c: rate(c,'reset-confirm:'+str(request.client.host),20)
    with db.connect() as c:
        row=c.execute('DELETE FROM email_tokens WHERE token=? AND purpose=? AND expires>? RETURNING user_id',(sec.digest(body.token.strip()),'reset',int(time.time()))).fetchone()
        if not row: raise HTTPException(400,'Invalid or expired token')
        c.execute('UPDATE users SET password=? WHERE id=?',(sec.password_hash(body.password),row['user_id']))
        c.execute('INSERT INTO verified_emails VALUES(?,?) ON CONFLICT(user_id) DO NOTHING',(row['user_id'],int(time.time())))
        c.execute('DELETE FROM sessions WHERE user_id=?',(row['user_id'],))
        c.execute('DELETE FROM email_tokens WHERE user_id=? AND purpose=?',(row['user_id'],'reset'))
    return {'ok':True} # Existing MFA remains enabled.

from .social import router as social_router
app.include_router(social_router(identity,rate))
from .calendar_sync import router as calendar_router
app.include_router(calendar_router(identity,rate))
from . import google_login
app.include_router(google_login.router(issue,rate))

@app.get('/api/state')
def read_state(u=Depends(identity)):
    with db.connect() as c: row=c.execute('SELECT * FROM workspaces WHERE user_id=?',(u['id'],)).fetchone()
    return {'revision':row['revision'],'data':json.loads(row['data']) if row['data'] else None}

@app.put('/api/state')
def write_state(body:State,u=Depends(identity)):
    data=body.data
    try: validate(data)
    except (ValueError,TypeError,KeyError) as exc: raise HTTPException(422,str(exc)[:300])
    try: payload=json.dumps(data,allow_nan=False,separators=(',',':'))
    except ValueError: raise HTTPException(422,'Invalid numeric value')
    if len(payload.encode())>LIMIT-1000: raise HTTPException(413,'Workspace storage limit reached; export and archive data.')
    with db.connect() as c:
        c.lock()
        row=c.execute(c.for_update('SELECT * FROM workspaces WHERE user_id=?'),(u['id'],)).fetchone()
        if row['revision']!=body.revision: raise HTTPException(409,'Another device saved changes. Reload before continuing.')
        try: enforce_history(json.loads(row['data']) if row['data'] else None,data)
        except (ValueError,TypeError,KeyError) as exc: raise HTTPException(422,str(exc)[:300])
        changed=c.execute('UPDATE workspaces SET data=?, revision=revision+1 WHERE user_id=? AND revision=?',(payload,u['id'],body.revision)).rowcount
        if not changed: raise HTTPException(409,'Another tab or device saved changes. Export your unsaved work and reload before continuing.')
    return {'revision':body.revision+1}

@app.get('/healthz')
def health():
    with db.connect() as c: c.execute('SELECT 1').fetchone()
    return {'status':'ok'}
@app.get('/')
def index(): return FileResponse(ROOT/'static/index.html',headers={'Cache-Control':'no-cache'})
app.mount('/static',StaticFiles(directory=ROOT/'static'),name='static')
