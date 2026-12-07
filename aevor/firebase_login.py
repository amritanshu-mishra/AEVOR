"""Firebase web configuration and verification; no service account key needed."""
import os, re, time

FIELDS={'apiKey':'FIREBASE_API_KEY','authDomain':'FIREBASE_AUTH_DOMAIN','projectId':'FIREBASE_PROJECT_ID','appId':'FIREBASE_APP_ID','storageBucket':'FIREBASE_STORAGE_BUCKET','messagingSenderId':'FIREBASE_MESSAGING_SENDER_ID'}
REQUIRED=('apiKey','authDomain','projectId','appId')

def value(key): return os.getenv(key,'').strip()

def config():
    data={k:value(v) for k,v in FIELDS.items()}
    if not all(data[k] for k in REQUIRED): return None
    # Only allow the standard Firebase hosted auth helper domains in the CSP.
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,62}',data['projectId']): return None
    if data['authDomain'] not in (data['projectId']+'.firebaseapp.com',data['projectId']+'.web.app'): return None
    if not value('AEVOR_ORIGIN') or not value('AEVOR_TOTP_KEY'): return None
    return {k:v for k,v in data.items() if v}

def diagnostics():
    missing=[FIELDS[k] for k in REQUIRED if not value(FIELDS[k])]
    missing += [k for k in ('AEVOR_ORIGIN','AEVOR_TOTP_KEY') if not value(k)]
    return {'ready':bool(config()),'missing':missing,'invalid_config':not missing and not bool(config())}

def verified_claims(token):
    from google.oauth2.id_token import verify_firebase_token
    from google.auth.transport.requests import Request
    transport=Request()
    def bounded(*args,**kwargs):
        kwargs['timeout']=8
        return transport(*args,**kwargs)
    project=config()['projectId']
    claims=verify_firebase_token(token,bounded,audience=project)
    if claims.get('iss')!='https://securetoken.google.com/'+project: raise ValueError('Invalid issuer')
    return claims

def google_identity(claims,now=None):
    # Only accept a recent Google-provider login; Firebase UID is NOT the Google subject.
    now=time.time() if now is None else now
    uid=claims.get('sub'); auth_time=claims.get('auth_time'); fb=claims.get('firebase')
    if not isinstance(uid,str) or not 1<=len(uid)<=128: raise ValueError('Invalid Firebase UID')
    if type(auth_time) not in (int,float) or not now-600<=auth_time<=now+30: raise ValueError('Fresh login required')
    if not isinstance(fb,dict) or fb.get('sign_in_provider')!='google.com' or fb.get('tenant'): raise ValueError('Google provider required')
    identities=fb.get('identities')
    ids=identities.get('google.com') if isinstance(identities,dict) else None
    if not isinstance(ids,list) or len(ids)!=1 or not isinstance(ids[0],str): raise ValueError('Google subject required')
    # Do not infer Workspace authority from Firebase email alone. Gmail is authoritative.
    return {'sub':ids[0],'email':claims.get('email'),'email_verified':claims.get('email_verified'),'name':claims.get('name')}
