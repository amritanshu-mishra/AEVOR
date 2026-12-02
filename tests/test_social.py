from fastapi.testclient import TestClient
from aevor.main import app

def test_private_invitation_presence_and_removal(tmp_path,monkeypatch):
    monkeypatch.setenv('AEVOR_DB',str(tmp_path/'social.sqlite3'))
    monkeypatch.delenv('DATABASE_URL',raising=False)
    def register(client,email,name):
        r=client.post('/api/register',json={'email':email,'name':name,'password':'very long demo password'},headers={'X-Aevor-Request':'1'})
        assert r.status_code==201,r.text
    def post(client,path,data=None):return client.post('/api/social/'+path,json=data,headers={'X-Aevor-Request':'1'})
    a,b,c=[TestClient(app) for _ in range(3)]
    register(a,'alice@example.org','Alice');register(b,'bob@example.org','Bob');register(c,'c@example.org','Charlie')
    code=post(a,'invite').json()['code'];assert post(a,'accept',{'code':code}).status_code==400
    assert post(b,'accept',{'code':code}).status_code==200
    assert post(c,'accept',{'code':code}).status_code==400
    assert post(a,'presence',{'active':True,'subject':'Math'}).status_code==200
    assert c.get('/api/social/friends').json()=={'friends':[]}
    f=b.get('/api/social/friends').json()['friends'][0];assert f['name']=='Alice' and f['subject']=='Math' and f['studying'] and 'email' not in f
    assert post(a,'presence',{'active':False}).status_code==200
    assert not b.get('/api/social/friends').json()['friends'][0]['studying']
    assert post(b,'remove',{'friend_id':f['id']}).status_code==200
    assert a.get('/api/social/friends').json()=={'friends':[]}
