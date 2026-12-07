"""Google OIDC sign-in, independent of Calendar authorization.
Browser-bound, single-use state + PKCE + nonce; verified stable Google subject.
Existing local accounts require password and existing MFA before first link.
No Google access or refresh token is retained for login.
"""
import base64, hashlib, json, os, re, secrets, time
from urllib.parse import urlencode
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from . import db, security as sec, firebase_login
from .account import verify as reauth
from .calendar_sync import request_json

STATE='aevor_google_state'
PENDING='aevor_google_pending'
PREFIX='/api/google'
TTL=600

def configured():
    return all(os.getenv(k,'').strip() for k in ('AEVOR_ORIGIN','AEVOR_TOTP_KEY','GOOGLE_LOGIN_CLIENT_ID','GOOGLE_LOGIN_CLIENT_SECRET'))

def any_configured(): return configured() or bool(firebase_login.config())

def diagnostics():
    return {'ready':configured(),'missing':[k for k in ('AEVOR_ORIGIN','AEVOR_TOTP_KEY','GOOGLE_LOGIN_CLIENT_ID','GOOGLE_LOGIN_CLIENT_SECRET') if not os.getenv(k,'').strip()]}

def secure_cookie():
    return os.getenv('AEVOR_SECURE_COOKIE')=='1' or bool(os.getenv('VERCEL')) or os.getenv('AEVOR_ORIGIN','').startswith('https://')

def callback_url(): return os.environ['AEVOR_ORIGIN'].rstrip('/')+PREFIX+'/callback'

def verified_claims(id_token, nonce):
    # Official library verifies signature, expiry, issuer and audience against Google keys.
    from google.oauth2.id_token import verify_oauth2_token
    from google.auth.transport.requests import Request as GoogleRequest
    transport=GoogleRequest()
    def bounded_request(*args,**kwargs):
        kwargs['timeout']=8
        return transport(*args,**kwargs)
    claims=verify_oauth2_token(id_token,bounded_request,os.environ['GOOGLE_LOGIN_CLIENT_ID'])
    if not secrets.compare_digest(str(claims.get('nonce','')),nonce): raise ValueError('Invalid nonce')
    if claims.get('azp',os.environ['GOOGLE_LOGIN_CLIENT_ID'])!=os.environ['GOOGLE_LOGIN_CLIENT_ID']: raise ValueError('Invalid authorized party')
    return claims

def normalized(claims):
    sub=claims.get('sub'); email=claims.get('email'); name=claims.get('name')
    if not isinstance(sub,str) or not 1<=len(sub)<=255 or claims.get('email_verified') is not True or not isinstance(email,str): raise ValueError('Verified Google identity required')
    email=email.strip().lower()
    if len(email)>254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email): raise ValueError('Invalid Google email')
    name=(name.strip() if isinstance(name,str) else '')[:80] or email.split('@')[0][:80]
    # Google is authoritative for Gmail and verified Workspace domains, not all external addresses.
    authoritative=email.endswith('@gmail.com') or bool(claims.get('hd'))
    return sub,email,name,int(authoritative)

class FirebaseToken(BaseModel):
    id_token:str=Field(min_length=20,max_length=12000)

class Completion(BaseModel):
    password:str=Field(default='',max_length=128)
    code:str=Field(default='',max_length=40)


def router(issue,rate):
    r=APIRouter(prefix=PREFIX)
    def create_pending(request,response,identity):
        sub,email,name,authoritative=identity
        token=secrets.token_urlsafe(32);now=int(time.time())
        with db.connect() as c:
            c.execute('DELETE FROM google_pending WHERE expires<=? OR token=?',(now,sec.digest(request.cookies.get(PENDING,''))))
            linked=c.execute('SELECT user_id FROM google_identities WHERE subject=?',(sub,)).fetchone()
            existing=c.execute('SELECT id FROM users WHERE email=?',(email,)).fetchone() if not linked else None
            mode='linked' if linked else ('link' if existing else 'new')
            uid=linked['user_id'] if linked else existing['id'] if existing else None
            c.execute('INSERT INTO google_pending VALUES(?,?,?,?,?,?,?,?)',(sec.digest(token),sub,email,name,authoritative,mode,uid,now+TTL))
        response.set_cookie(PENDING,token,max_age=TTL,httponly=True,secure=secure_cookie(),samesite='strict',path=PREFIX)

    @r.post('/firebase')
    def firebase_exchange(body:FirebaseToken,request:Request,response:Response):
        if not firebase_login.config():raise HTTPException(503,'Firebase Google sign-in is not configured.')
        with db.connect() as c: rate(c,'firebase-login:'+str(request.client.host),30)
        try:
            ident=normalized(firebase_login.google_identity(firebase_login.verified_claims(body.id_token)))
        except Exception:
            raise HTTPException(401,'Firebase Google identity could not be verified. Sign in again.') from None
        create_pending(request,response,ident)
        return {'ok':True}

    @r.post('/start')
    def start(request:Request,response:Response):
        if not configured():raise HTTPException(503,'Google sign-in is not configured.')
        state=secrets.token_urlsafe(32);nonce=secrets.token_urlsafe(32);verifier=secrets.token_urlsafe(48);now=int(time.time())
        with db.connect() as c:
            rate(c,'google-start:'+str(request.client.host),20)
            c.execute('DELETE FROM google_oauth WHERE expires<=? OR token=?',(now,sec.digest(request.cookies.get(STATE,''))))
            c.execute('DELETE FROM google_pending WHERE expires<=? OR token=?',(now,sec.digest(request.cookies.get(PENDING,''))))
            c.execute('INSERT INTO google_oauth VALUES(?,?,?,?)',(sec.digest(state),sec.seal(verifier),nonce,now+TTL))
        response.set_cookie(STATE,state,max_age=TTL,httponly=True,secure=secure_cookie(),samesite='lax',path=PREFIX)
        response.delete_cookie(PENDING,path=PREFIX)
        challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
        return {'url':'https://accounts.google.com/o/oauth2/v2/auth?'+urlencode({'client_id':os.environ['GOOGLE_LOGIN_CLIENT_ID'],'redirect_uri':callback_url(),'response_type':'code','scope':'openid email profile','state':state,'nonce':nonce,'code_challenge':challenge,'code_challenge_method':'S256','prompt':'select_account'})}
    @r.get('/callback')
    def callback(request:Request,state:str='',code:str='',error:str=''):
        if not configured():raise HTTPException(503,'Google sign-in is not configured.')
        def redirect(result):
            resp=RedirectResponse(os.environ['AEVOR_ORIGIN'].rstrip('/')+'/#google='+result,status_code=303)
            resp.delete_cookie(STATE,path=PREFIX);resp.delete_cookie(PENDING,path=PREFIX)
            return resp
        if not re.fullmatch(r'[A-Za-z0-9_-]{43}',state) or not secrets.compare_digest(state,request.cookies.get(STATE,'')):return redirect('invalid')
        with db.connect() as c:
            row=c.execute('DELETE FROM google_oauth WHERE token=? AND expires>? RETURNING verifier,nonce',(sec.digest(state),int(time.time()))).fetchone()
        if not row:return redirect('expired')
        if error or not code:return redirect('cancelled')
        try:
            status,data=request_json('https://oauth2.googleapis.com/token','POST',{'code':code,'client_id':os.environ['GOOGLE_LOGIN_CLIENT_ID'],'client_secret':os.environ['GOOGLE_LOGIN_CLIENT_SECRET'],'redirect_uri':callback_url(),'grant_type':'authorization_code','code_verifier':sec.unseal(row['verifier'])},form=True)
            if status!=200 or not data.get('id_token'):return redirect('failed')
            sub,email,name,authoritative=normalized(verified_claims(data['id_token'],row['nonce']))
        except Exception:return redirect('failed')
        resp=redirect('continue')
        create_pending(request,resp,(sub,email,name,authoritative))
        return resp
    def pending(c,request,lock=False):
        sql='SELECT * FROM google_pending WHERE token=? AND expires>?'
        row=c.execute(c.for_update(sql) if lock else sql,(sec.digest(request.cookies.get(PENDING,'')),int(time.time()))).fetchone()
        if not row:raise HTTPException(401,'Google sign-in expired. Start again.')
        return row
    @r.get('/pending')
    def status(request:Request):
        if not any_configured():raise HTTPException(503,'Google sign-in is not configured.')
        with db.connect() as c:
            p=pending(c,request);u=c.execute('SELECT totp,email FROM users WHERE id=?',(p['user_id'],)).fetchone() if p['user_id'] else None
        return {'mode':p['mode'],'email':u['email'] if u else p['email'],'mfa':bool(u and u['totp'])}
    @r.post('/cancel')
    def cancel(request:Request,response:Response):
        with db.connect() as c:c.execute('DELETE FROM google_pending WHERE token=?',(sec.digest(request.cookies.get(PENDING,'')),))
        response.delete_cookie(PENDING,path=PREFIX);return {'ok':True}
    @r.post('/complete')
    def complete(body:Completion,request:Request,response:Response):
        if not any_configured():raise HTTPException(503,'Google sign-in is not configured.')
        key=sec.digest(request.cookies.get(PENDING,''))
        with db.connect() as c:
            rate(c,'google-complete:'+key,8);rate(c,'google-complete-ip:'+str(request.client.host),40)
        with db.connect() as c:
            c.lock();p=pending(c,request,True)
            if p['mode']=='new':
                if len(body.password)<12:raise HTTPException(422,'Create a password of at least 12 characters for account recovery and security settings.')
                created=c.execute('INSERT INTO users(email,name,password) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id',(p['email'],p['name'],sec.password_hash(body.password))).fetchone()
                if not created:raise HTTPException(409,'An account now exists. Start Google sign-in again to link it.')
                uid=created['id'];c.execute('INSERT INTO workspaces(user_id) VALUES(?)',(uid,))
                u=c.execute('SELECT * FROM users WHERE id=?',(uid,)).fetchone()
            else:
                u=c.execute(c.for_update('SELECT * FROM users WHERE id=?'),(p['user_id'],)).fetchone()
                if not u:raise HTTPException(401,'Account no longer exists.')
                uid=u['id']
                if p['mode']=='link':
                    if u['email']!=p['email']:raise HTTPException(409,'Account email changed. Start again.')
                    reauth(c,u,body)
                else:
                    linked=c.execute('SELECT user_id FROM google_identities WHERE subject=?',(p['subject'],)).fetchone()
                    if not linked or linked['user_id']!=uid:raise HTTPException(409,'Google identity changed. Start again.')
                    if u['totp']:
                        code=body.code.strip().upper();step=sec.verify_totp(sec.unseal(u['totp']),code,u['last_step'])
                        recovery=json.loads(u['recovery']);hashed=sec.digest(code)
                        if step is not None:c.execute('UPDATE users SET last_step=? WHERE id=?',(step,uid))
                        elif hashed in recovery:
                            recovery.remove(hashed);c.execute('UPDATE users SET recovery=? WHERE id=?',(json.dumps(recovery),uid))
                        else:raise HTTPException(401,'Enter a fresh authenticator or unused recovery code.')
            if p['mode']!='linked':
                inserted=c.execute('INSERT INTO google_identities(subject,user_id) VALUES(?,?) ON CONFLICT DO NOTHING RETURNING user_id',(p['subject'],uid)).fetchone()
                if not inserted:raise HTTPException(409,'This Google identity or Aevor account is already linked. Start again.')
            if p['authoritative'] and u['email']==p['email']:
                c.execute('INSERT INTO verified_emails VALUES(?,?) ON CONFLICT(user_id) DO NOTHING',(uid,int(time.time())))
            c.execute('DELETE FROM google_pending WHERE token=?',(key,))
            result=issue(c,u,response,request)
        response.delete_cookie(PENDING,path=PREFIX)
        return result
    return r
