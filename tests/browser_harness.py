import os,re,time,base64,json
from pathlib import Path
os.environ['AEVOR_DB']='/tmp/aevor_harness_'+str(time.time_ns())+'.sqlite3'
from fastapi.testclient import TestClient
from aevor.main import app
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]/'static'
output=Path(os.getenv('AEVOR_SCREENSHOTS','test-results'));output.mkdir(parents=True,exist_ok=True)
def module(name):
 s=(root/name).read_text();s=re.sub(r"(from\s+['\"])\./([^'\"]+)(['\"])",lambda m:m[1]+module(m[2])+m[3],s)
 return 'data:text/javascript;base64,'+base64.b64encode(s.encode()).decode()
with TestClient(app) as client,sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.getenv('AEVOR_CHROMIUM') or None,args=['--no-sandbox','--disable-dev-shm-usage']);page=browser.new_page(viewport={'width':1440,'height':1050});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def request(path,method,body):
  r=client.request(method,path,headers={'X-Aevor-Request':'1'},content=body);return {'status':r.status_code,'body':r.json()}
 page.expose_function('bridge',request)
 html=(root/'index.html').read_text();html=re.sub(r'<link[^>]+>', '',html);html=html.replace('</head>','<style>'+ (root/'styles.css').read_text()+'</style></head>');html=html.replace('<script type="module" src="/static/app.js?v=12"></script>', '<script>window.fetch=async (url,opts={})=>{const r=await window.bridge(url,opts.method||"GET",opts.body||null);return {ok:r.status>=200&&r.status<300,status:r.status,json:async()=>r.body}};</script><script type="module" src="'+module('app.js')+'"></script>')
 page.set_content(html);page.locator('#forgotPassword').wait_for(state='visible');page.locator('#forgotPassword').click();assert page.get_by_text('Email recovery is not configured',exact=False).count()==1;page.locator('#resetClose').click();page.locator('#authSwitch').click(timeout=5000);page.locator('#authName').fill('Demo User');page.locator('#email').fill('demo@example.org');page.locator('#password').fill('a demo test password');page.locator('#authSubmit').click();page.locator('#app').wait_for(state='visible');page.wait_for_timeout(500)
 def nav(n):page.locator('#nav').get_by_role('button',name=n,exact=True).click()
 def click(a):page.locator('#main [data-action="'+a+'"]').first.click()
 def form(d):
  for k,v in d.items():
   el=page.locator('#modalForm [name="'+k+'"]');el.fill(v) if el.evaluate('(e)=>e.tagName')!='SELECT' else el.select_option(v)
  page.locator('#modalForm button[type="submit"]').click();page.locator('#modal').wait_for(state='hidden');page.wait_for_timeout(350)
 nav('Study & focus');click('addSubject');form({'name':'Statistics','category':'Learning'});page.locator('#timerSubject').select_option(label='Statistics');click('timerToggle');page.wait_for_timeout(1200);click('timerSave');page.locator('#closeModal').click();page.wait_for_timeout(500)
 nav('Learning');click('editTopic');form({'name':'Regression','status':'Learning'});nav('Calendar');click('editRoutine');form({'name':'Review notes'});click('generateRoutines');nav('Tasks');assert page.get_by_text('Review notes',exact=True).count()==1
 nav('Habits');click('editHabit');form({'name':'Read daily'});click('toggleHabit');assert page.get_by_text('1 day streak',exact=False).count()>0
 nav('Career');click('editApplication');form({'name':'Risk analyst internship','company':'Example company','status':'Applied'});assert page.get_by_text('Risk analyst internship',exact=True).count()==1
 nav('Resources');click('editResource');form({'name':'Probability course','url':'https://example.com'});nav('Finances');click('editSaving');form({'name':'Exam fees','target':'10000','current':'2500'});assert page.get_by_text('Exam fees',exact=True).count()==1
 page.wait_for_timeout(500);assert page.locator('#syncStatus').inner_text()=='Saved',page.locator('#syncStatus').inner_text();page.screenshot(path=str(output/'finances.png'),full_page=True)
 nav('Calendar');page.screenshot(path=str(output/'calendar.png'),full_page=True)
 nav('Dashboard');page.wait_for_timeout(3400);page.screenshot(path=str(output/'dashboard.png'),full_page=True)
 assert client.get('/api/state').json()['data']['profiles'][0]['applications'][0]['name']=='Risk analyst internship'
 assert not errors,errors
 nav('Study records');page.locator('[data-action=recordPeriod][data-id=week]').click();assert page.locator('.report-bars').count()==1;page.screenshot(path=str(output/'records.png'),full_page=True)
 nav('Settings');page.locator('#prefsForm [name=theme]').select_option('midnight');page.locator('#prefsForm button[type=submit],#prefsForm button.btn.primary').first.click();assert page.locator('html').get_attribute('data-theme')=='midnight';page.wait_for_timeout(350);page.screenshot(path=str(output/'settings.png'),full_page=True)
 page.locator('#prefsForm [name=theme]').select_option('forest');page.locator('#prefsForm button.btn.primary').click();page.wait_for_timeout(350);nav('Dashboard');page.set_viewport_size({'width':390,'height':844});page.locator('#mobileNav').wait_for(state='visible');page.locator('#mobileNav').get_by_role('button',name='Focus',exact=True).click();assert page.locator('#ambientSound').count()==1;page.screenshot(path=str(output/'mobile.png'),full_page=True);assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth');page.locator('#mobileMenu').click();page.locator('#nav').get_by_role('button',name='Friends',exact=True).click();assert page.locator('#navBackdrop').is_hidden();page.wait_for_timeout(400);assert not errors,errors
 print('Browser harness passed: signup, timer, learning, routine, habit, career, resources, savings, persistence, mobile render.');browser.close()
