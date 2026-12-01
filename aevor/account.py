"""Account security actions. Destructive actions require password and MFA when enabled."""
import json, time
from fastapi import HTTPException
from pydantic import BaseModel, Field
from . import security as sec

class Reauth(BaseModel):
    password:str=Field(min_length=1,max_length=128)
    code:str=Field(default='',max_length=40)
    new_password:str=Field(default='',max_length=128)


def verify(c,u,body):
    if not sec.password_ok(body.password,u['password']):
        raise HTTPException(401,'Incorrect password.')
    if not u['totp']: return
    code=body.code.strip().upper()
    step=sec.verify_totp(sec.unseal(u['totp']),code,u['last_step'])
    recovery=json.loads(u['recovery']); hashed=sec.digest(code)
    if step is not None:
        c.execute('UPDATE users SET last_step=? WHERE id=?',(step,u['id']))
    elif hashed in recovery:
        recovery.remove(hashed)
        c.execute('UPDATE users SET recovery=? WHERE id=?',(json.dumps(recovery),u['id']))
    else: raise HTTPException(401,'Enter a fresh authenticator code or unused recovery code.')
