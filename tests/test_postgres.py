"""Opt-in deployment database integration smoke test (requires actual PostgreSQL)."""
import os, uuid, pytest
from fastapi.testclient import TestClient
from aevor.main import app
from aevor import db

@pytest.mark.skipif(not os.getenv('DATABASE_URL'),reason='Postgres URL not configured')
def test_postgres_roundtrip():
    email=f'{uuid.uuid4()}@example.com'; h={'X-Aevor-Request':'1'}; password='unique integration test password'
    try:
        with TestClient(app) as c:
            assert c.post('/api/register',headers=h,json={'email':email,'name':'CI test','password':password}).status_code==201
            data={'version':1,'active':'a','profiles':[{'id':'a','name':'Test','goals':[],'tasks':[],'subjects':[],'sessions':[],'metrics':[],'logs':{},'dailyTargets':{'minutes':20,'pyqs':1}}]}
            assert c.put('/api/state',headers=h,json={'revision':0,'data':data}).status_code==200
            assert c.get('/api/state').json()['data']==data
            assert c.put('/api/state',headers=h,json={'revision':0,'data':data}).status_code==409
            assert c.post('/api/logout',headers=h).status_code==200
            assert c.post('/api/login',headers=h,json={'email':email,'password':password}).status_code==200
    finally:
        with db.connect() as c: c.execute('DELETE FROM users WHERE email=?',(email,))
