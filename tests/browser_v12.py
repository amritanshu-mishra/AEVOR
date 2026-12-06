"""Browser smoke tests with embedded modules; API requests go to TestClient."""
import os, time
from pathlib import Path
os.environ['AEVOR_DB']='/tmp/aevor_v12_browser_'+str(time.time_ns())+'.sqlite3'
from fastapi.testclient import TestClient
from aevor.main import app
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'static'
out=Path(os.getenv('AEVOR_SCREENSHOTS','test-results/v12'));out.mkdir(parents=True,exist_ok=True)
with TestClient(app) as client,sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('AEVOR_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage']);page=browser.new_page(viewport={'width':1440,'height':960});page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    import re,base64
    def module(name):
        s=(root/name).read_text();s=re.sub(r"(from\s+['\"])\./([^'\"]+)(['\"])",lambda m:m[1]+module(m[2])+m[3],s)
        return 'data:text/javascript;base64,'+base64.b64encode(s.encode()).decode()
    def request(path,method,body):
        res=client.request(method,path,headers={'X-Aevor-Request':'1'},content=body);return {'status':res.status_code,'body':res.json()}
    page.expose_function('bridge',request)
    html=(root/'index.html').read_text();html=re.sub(r'<link[^>]+>', '',html);html=html.replace('</head>','<style>'+ (root/'styles.css').read_text()+'</style></head>');html=html.replace('<script type="module" src="/static/app.js?v=13"></script>','<script>window.fetch=async (url,opts={})=>{const r=await window.bridge(url,opts.method||"GET",opts.body||null);return {ok:r.status>=200&&r.status<300,status:r.status,json:async()=>r.body}};</script><script type="module" src="'+module('app.js')+'"></script>')
    page.set_content(html);page.locator('#auth').wait_for(state='visible');page.screenshot(path=str(out/'login.png'))
    page.locator('#password').fill('test secret');page.locator('#password + .password-toggle').click();assert page.locator('#password').get_attribute('type')=='text';page.locator('#password + .password-toggle').click()
    page.locator('#forgotPassword').click();page.get_by_text('Email recovery is not configured',exact=False).wait_for();page.locator('#resetClose').click()
    page.locator('#authSwitch').click();page.locator('#authName').fill('Demo User');page.locator('#email').fill('demo@example.org');page.locator('#password').fill('a demo test password');page.locator('#authSubmit').click();page.locator('#app').wait_for();page.wait_for_timeout(350)
    def nav(n):page.locator('#nav').get_by_role('button',name=n,exact=True).click()
    def click(a):page.locator('#main [data-action="'+a+'"]').first.click()
    def form(d):
        for k,v in d.items():
            el=page.locator('#modalForm [name="'+k+'"]');el.fill(v) if el.evaluate('(e)=>e.tagName')!='SELECT' else el.select_option(v)
        page.locator('#modalForm button[type="submit"]').click();page.locator('#modal').wait_for(state='hidden');page.wait_for_timeout(250)
    assert page.locator('#newProfile').count()==0
    nav('Study & focus');click('addSubject');form({'name':'Statistics','category':'Learning'});page.locator('#timerSubject').select_option(label='Statistics');click('timerToggle');page.wait_for_timeout(1200);click('timerSave');form({'questions':'12','correct':'9'});assert page.get_by_text('12',exact=True).count()>=1
    nav('Journal');click('journalAdd');form({'title':'Today','body':'A useful reflection.'});assert page.get_by_text('A useful reflection.').count()==1
    nav('Goals');click('addGoal');form({'name':'Finish course','mode':'manual','target':'50','current':'0'});click('goalProgress');form({'current':'20'});assert page.get_by_text('40%',exact=True).count()>=1
    nav('Finances');click('addEntry');form({'category':'__new__','newCategory':'Books','newKind':'expense','amount':'15','note':'Course'});assert page.get_by_text('Books',exact=True).count()>=1
    nav('Daily log');page.locator('#dailyForm button[type=submit]').click();page.wait_for_timeout(300);page.locator('#day').fill('2020-01-01');page.locator('#day').dispatch_event('change');assert page.locator('#dailyForm fieldset').get_attribute('disabled') is not None;assert page.locator('#dailyForm button[type=submit]').is_disabled()
    nav('Friends');click('friendInvite');page.locator('.invite-qr').wait_for();assert 'invite=' in page.locator('#modal input').input_value();page.locator('#closeInvite').click()
    nav('Analytics');page.screenshot(path=str(out/'analytics.png'),full_page=True);nav('Dashboard');page.screenshot(path=str(out/'dashboard.png'),full_page=True)
    page.locator('#themeToggle').click();assert page.locator('html').get_attribute('data-theme')=='midnight';page.screenshot(path=str(out/'dark.png'),full_page=True)
    page.locator('#themeToggle').click();page.set_viewport_size({'width':390,'height':844});page.locator('#mobileNav').get_by_role('button',name='Focus',exact=True).click();assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth');page.screenshot(path=str(out/'mobile.png'),full_page=True)
    assert not errors,errors
    print('Browser v1.2 smoke passed: password visibility, recovery configuration, single workspace, question entry, journal, goal progress, inline category, locked past date, invite QR, dark mode, mobile layout.')
    browser.close()
