"""Consent-based friend links. No public directory, email exposure, or workspace access."""
import time, secrets, os, io, base64
import qrcode
from qrcode.image.svg import SvgPathImage
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from . import db, security

class Code(BaseModel):
    code: str=Field(min_length=16,max_length=128)
class Presence(BaseModel):
    active: bool=False
    subject: str=Field(default='',max_length=200)
class Remove(BaseModel):
    friend_id: int=Field(gt=0)

def router(identity,rate):
    r=APIRouter(prefix='/api/social')
    @r.get('/friends')
    def friends(u=Depends(identity)):
        with db.connect() as c:
            rows=c.execute('''SELECT users.id, users.name, presence.subject, presence.expires FROM friendships
                JOIN users ON users.id=CASE WHEN friendships.a=? THEN friendships.b ELSE friendships.a END
                LEFT JOIN presence ON presence.user_id=users.id WHERE friendships.a=? OR friendships.b=? ORDER BY users.name''',(u['id'],u['id'],u['id'])).fetchall()
        now=int(time.time());return {'friends':[{'id':x['id'],'name':x['name'],'studying':bool(x['expires'] and x['expires']>now),'subject':x['subject'] if x['expires'] and x['expires']>now else ''} for x in rows]}
    @r.post('/invite')
    def invite(u=Depends(identity)):
        with db.connect() as c: rate(c,'social-invite:'+str(u['id']),10)
        token=secrets.token_urlsafe(24);now=int(time.time())
        with db.connect() as c:
            c.execute('DELETE FROM friend_invites WHERE expires<=? OR user_id=?',(now,u['id']))
            c.execute('INSERT INTO friend_invites VALUES(?,?,?)',(security.digest(token),u['id'],now+3600))
        return {'code':token,'expires':now+3600}
    @r.post('/qr')
    def qr(body:Code,u=Depends(identity)):
        from urllib.parse import urlsplit
        with db.connect() as c:
            row=c.execute('SELECT user_id FROM friend_invites WHERE token=? AND expires>?',(security.digest(body.code),int(time.time()))).fetchone()
        if not row or row['user_id']!=u['id']: raise HTTPException(400,'Invalid invitation')
        # The canonical deployment origin is trusted configuration, never an arbitrary URL.
        origin=os.getenv('AEVOR_ORIGIN','http://127.0.0.1:8000').rstrip('/')
        link=origin+'/#invite='+body.code
        img=qrcode.make(link,image_factory=SvgPathImage,box_size=6,border=4)
        buf=io.BytesIO(); img.save(buf)
        return {'link':link,'qr':'data:image/svg+xml;base64,'+base64.b64encode(buf.getvalue()).decode()}
    @r.post('/accept')
    def accept(body:Code,u=Depends(identity)):
        with db.connect() as c: rate(c,'social-accept:'+str(u['id']),12)
        with db.connect() as c:
            row=c.execute('DELETE FROM friend_invites WHERE token=? AND expires>? AND user_id<>? RETURNING user_id',(security.digest(body.code.strip()),int(time.time()),u['id'])).fetchone()
            if not row: raise HTTPException(400,'Invalid, expired or own invitation.')
            a,b=sorted((u['id'],row['user_id']));c.execute('INSERT INTO friendships VALUES(?,?) ON CONFLICT(a,b) DO NOTHING',(a,b))
        return {'ok':True}
    @r.post('/remove')
    def remove(body:Remove,u=Depends(identity)):
        a,b=sorted((u['id'],body.friend_id))
        with db.connect() as c: c.execute('DELETE FROM friendships WHERE a=? AND b=?',(a,b))
        return {'ok':True}
    @r.post('/presence')
    def presence(body:Presence,u=Depends(identity)):
        with db.connect() as c:
            if body.active: c.execute('INSERT INTO presence VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET subject=excluded.subject,expires=excluded.expires',(u['id'],body.subject,int(time.time())+120))
            else: c.execute('DELETE FROM presence WHERE user_id=?',(u['id'],))
        return {'ok':True}
    return r
