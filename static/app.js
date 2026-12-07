import {preferences,effectiveTheme,studyDay,duration} from './preferences.js';
import {ambience,stopAmbience,setVolume,currentSound,chime,armAudio,wakeScreen} from './sound.js';
import {reportView,periodBounds,shiftPeriod,aggregate} from './study-reports.js';
import {preferenceView} from './settings-ui.js';
import { createProductViews } from './product-ui.js';
import { materialize } from './planning.js';
import { createAnalyticsViews } from './analytics-ui.js';
import { api } from './api.js';
import { newTimer, elapsed, pause, splitSegments, streakStats, clock } from './timer.js';
const $ = id => document.getElementById(id);
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => {const zone=db?.timezone; if(!zone)return dateKey();const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=k=>parts.find(p=>p.type===k).value;return `${get('year')}-${get('month')}-${get('day')}`;};
const dateShift = (n, base = today()) => { let d = new Date(base + 'T12:00:00'); d.setDate(d.getDate() + n); return dateKey(d); };
const num = v => Number(v) || 0;
const fmt = n => Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
const pretty = d => d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'No deadline';
const pct = (a, b) => b > 0 ? Math.min(100, Math.max(0, Math.round(a / b * 100))) : 0;
const field = (label, html) => {const id=html.match(/\bid="([^"]+)"/)?.[1]||'field-'+uid();return `<div class="field"><label for="${id}">${label}</label>${html.replace(/<(input|select|textarea)(?![^>]*\bid=)/,`<$1 id="${id}"`)}</div>`;};
const input = (name, val = '', type = 'text', extra = '') => `<input name="${name}" type="${type}" value="${esc(val)}" ${extra}>`;
const select = (name, values, value = '') => `<select name="${name}">${values.map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(value) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
const btn = (label, action, id = '', cls = '') => `<button type="button" class="btn sm ${cls}" data-action="${action}" data-id="${esc(id)}">${label}</button>`;
const empty = s => `<div class="empty">${s}</div>`;
const bar = p => `<div class="bar"><i style="width:${Math.min(100, Math.max(0, p))}%"></i></div>`;
function fresh(name) { return { id: uid(), name, goals: [], tasks: [], subjects: [], sessions: [], metrics: [['Sleep', 'hours', 'number', 8, 'atleast'], ['Wake-up', 'time', 'time', '', 'none'], ['Bedtime', 'time', 'time', '', 'none'], ['Weight', 'kg', 'number', '', 'none'], ['Productivity', '/10', 'number', 7, 'atleast'], ['Exercise', 'minutes', 'number', 30, 'atleast'], ['Screen time', 'hours', 'number', '', 'none'], ['Water', 'litres', 'number', '', 'none'], ['Mood', '/10', 'number', '', 'none']].map(([name, unit, type, target, direction]) => ({ id: uid(), name, unit, type, target, direction })), logs: {}, dailyTargets: { minutes: 120, pyqs: 20 } }; }
let db = null, account = null, revision = 0, dirty = false, blocked = false, saving = false, pendingSave = Promise.resolve();
let tab = 'Dashboard', day = today(), taskFilter = 'open', range = 7;
let recordDate=today(), recordPeriod='day', soundVolume=.3, emailEnabled=false;
const prefs=()=>preferences(db?P():null);
const focusDay=()=>studyDay(Date.now(),prefs().rollover);
function applyTheme(){document.documentElement.dataset.theme=effectiveTheme(prefs());}
function closeMenu(){document.body.classList.remove('menu-open');$('mobileMenu').setAttribute('aria-expanded','false');$('navBackdrop').hidden=true;}
$('mobileMenu').onclick=()=>{const open=document.body.classList.toggle('menu-open');$('mobileMenu').setAttribute('aria-expanded',String(open));$('navBackdrop').hidden=!open;};$('navBackdrop').onclick=closeMenu;
window.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu();});
let friendList=[],friendReady=false,seenFriends=new Set(),friendNotices=new Map(),presenceKey='',lastPresence=0,socialBusy=false;
function friendsView(){const visible=prefs().nightStatus||new Date().getHours()>=6&&new Date().getHours()<22;return `<div class="toolbar"><div><p class="eyebrow">CONNECTIONS</p><h1>Study friends</h1><p class="muted">Invite people you know. No public directory or personal records are shared.</p></div></div><div class="card"><h2>Connect with a friend</h2><p>Generate a private, single-use invitation valid for 1 hour. Share it only with the person you wish to connect with. Accepting an invitation shares your account display name.</p><div class="actions">${btn('Create invite','friendInvite','','primary')}${btn('Accept invite','friendAccept')}${btn('Refresh','friendRefresh')}</div></div><div class="card section-gap"><h2>Friends</h2>${friendList.map(f=>`<div class="item"><div class="body"><strong>${esc(f.name)}</strong><div class="muted small">${visible&&f.studying?'Studying'+(f.subject?' · '+esc(f.subject):''):'No shared active session'}</div></div>${btn('Remove','friendRemove',f.id,'danger')}</div>`).join('')||empty(friendReady?'No friends yet. Create or accept an invitation.':'Use Refresh to load friends.')}</div>`;}
async function refreshFriends(){if(!account)return;const owner=account;try{const r=await api('/social/friends');if(account!==owner)return;const next=new Set(r.friends.filter(f=>f.studying).map(f=>f.id));if(friendReady&&prefs().friendAlerts&&(prefs().nightStatus||new Date().getHours()>=6&&new Date().getHours()<22))for(const f of r.friends)if(f.studying&&!seenFriends.has(f.id)&&Date.now()-(friendNotices.get(f.id)||0)>=21600000){friendNotices.set(f.id,Date.now());toast(f.name+' started a focus session.');}seenFriends=next;friendReady=true;friendList=r.friends;if(tab==='Friends'&&!$('modal').open)render();}catch(e){if(tab==='Friends')toast(e.message);}}
async function syncPresence(){if(!account||!db||socialBusy)return;const t=T(),p=prefs(),active=p.sharePresence&&t.started!==null,subject=active&&p.shareSubject?labelFor(P().subjects,t.subject):'',key=JSON.stringify([active,subject]);if(key===presenceKey&&(!active||Date.now()-lastPresence<60000))return;socialBusy=true;try{await api('/social/presence','POST',{active,subject});presenceKey=key;lastPresence=Date.now();}catch{}finally{socialBusy=false;}}
setInterval(()=>{if(account&&(tab==='Friends'||prefs().friendAlerts))refreshFriends();},60000);
function reports(){return reportView({profile:P(),date:recordDate,period:recordPeriod,prefs:prefs(),esc,btn,labelFor});}
async function shareText(text){if(navigator.share){try{await navigator.share({text});return}catch(e){if(e.name==='AbortError')return}}if(navigator.clipboard){try{await navigator.clipboard.writeText(text);toast('Copied to clipboard.');return}catch{}}const el=document.createElement('textarea');el.value=text;document.body.append(el);el.select();let ok=false;try{ok=document.execCommand('copy')}catch{}el.remove();if(ok)toast('Copied to clipboard.');else {const dialog=$('modal');if(dialog.open)dialog.close();dialog.innerHTML=`<h2>Share</h2><p>Copy this text or link manually.</p><textarea readonly rows="4">${esc(text)}</textarea><button class="btn" id="shareClose">Close</button>`;dialog.showModal();$('shareClose').onclick=()=>dialog.close();}}

const tabs = ['Dashboard', 'Calendar', 'Tasks', 'Goals', 'Study & focus', 'Learning', 'Habits', 'Daily log', 'Journal', 'Metrics', 'Finances', 'Career', 'Resources', 'Analytics', 'Study records', 'Friends', 'Settings'];
const P = () => db.profiles.find(x => x.id === db.active) || db.profiles[0];
const T = () => P().timer ||= newTimer();
function status(text, error = false) { $('syncStatus').textContent = text; $('syncStatus').classList.toggle('error', error); }
function save() {
    dirty = true;
    if (saving || blocked)
        return pendingSave;
    saving = true;
    status('Saving…');
    pendingSave = (async () => { while (dirty && !blocked) {
        dirty = false;
        const snapshot = structuredClone(db);
        try {
            const r = await api('/state', 'PUT', { revision, data: snapshot });
            revision = r.revision;
        }
        catch (e) {
            dirty = true;
            blocked = true;
            status('Unsaved • see Settings', true);
            toast(e.message);
            break;
        }
    } if (!blocked)
        status('Saved'); })().finally(() => { saving = false; });
    return pendingSave;
}
window.addEventListener('beforeunload', e => { if (dirty || saving) {
    e.preventDefault();
    e.returnValue = '';
} });
function toast(s) { $('toast').textContent = s; $('toast').hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').hidden = true, 3200); }
function update() { save(); render(); }
function labelFor(arr, id) { return arr.find(x => x.id === id)?.name || 'Unassigned'; }
function totals(d) { let s = P().sessions.filter(x => x.date === d); return { minutes: s.reduce((a, x) => a + num(x.minutes), 0), pyqs: s.reduce((a, x) => a + num(x.questions), 0), questions: s.reduce((a, x) => a + num(x.questions), 0), correct: s.reduce((a, x) => a + num(x.correct), 0) }; }
function getLog(d) { return P().logs[d] || { values: {}, notes: '' }; }
function goalProgress(g) { let t = P().tasks.filter(t => t.goal === g.id); return g.mode === 'tasks' ? pct(t.filter(x => x.status === 'Done').length, t.length) : pct(num(g.current), num(g.target)); }
function taskStatus(t) { return t.status === 'Done' ? '<span class="pill good">Done</span>' : t.due && t.due < today() ? '<span class="pill bad">Overdue</span>' : `<span class="pill">${esc(t.status)}</span>`; }
function taskItem(t) { return `<div class="item"><input type="checkbox" aria-label="Complete task" data-action="toggleTask" data-id="${esc(t.id)}" ${t.status === 'Done' ? 'checked' : ''}><div class="body"><strong>${esc(t.name)}</strong><div>${taskStatus(t)} <span class="pill">${esc(t.priority)}</span> <span class="muted small">${pretty(t.due)}${t.goal ? ' · ' + esc(labelFor(P().goals, t.goal)) : ''}</span></div>${t.notes ? `<div class="small muted">${esc(t.notes)}</div>` : ''}</div><div class="actions">${btn('Edit', 'editTask', t.id)}${btn('Delete', 'delTask', t.id, 'danger')}</div></div>`; }
function chart(days,fn,unit){const vals=days.map(d=>Math.max(0,fn(d))),max=Math.max(1,...vals),w=Math.max(320,days.length*19),h=166,step=(w-46)/days.length;return `<div class="trend-scroll"><svg class="trend-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(days.map((d,i)=>d+': '+fmt(vals[i])+' '+unit).join(', '))}">${[0,.25,.5,.75,1].map(f=>`<line x1="36" y1="${132-112*f}" x2="${w-8}" y2="${132-112*f}" stroke="var(--line)"/><text x="30" y="${136-112*f}" text-anchor="end" fill="var(--muted)" font-size="10">${fmt(max*f)}</text>`).join('')}${vals.map((v,i)=>`<rect x="${38+i*step}" y="${132-(v>0?Math.max(1.5,v/max*112):0)}" width="${Math.max(2,step*.67)}" height="${v>0?Math.max(1.5,v/max*112):0}" rx="2" fill="var(--accent)"><title>${days[i]}: ${fmt(v)} ${esc(unit)}</title></rect>${(i%Math.max(1,Math.ceil(days.length/7))===0||i===days.length-1)?`<text x="${38+i*step}" y="151" fill="var(--muted)" font-size="10">${days[i].slice(5)}</text>`:''}`).join('')}</svg></div>`;}
function dashboard() {
    const p=P(), t=totals(day), open=p.tasks.filter(x=>x.status!=='Done'), overdue=open.filter(x=>x.due&&x.due<today()), due=open.filter(x=>x.due&&x.due<=dateShift(7)).sort((a,b)=>a.due.localeCompare(b.due)), days=Array.from({length:7},(_,i)=>dateShift(i-6,day)), week=days.reduce((a,d)=>a+totals(d).minutes,0), log=getLog(day), recorded=p.metrics.filter(m=>log.values[m.id]!==undefined&&log.values[m.id]!=='');
    return `<div class="dashboard-hero"><div><p class="eyebrow">YOUR DAY / ${esc(pretty(day))}</p><h1>Purpose over noise.</h1><p>Choose what matters. Make a little progress today.</p>${prefs().quote?'<p class="reflection">Small, deliberate steps are enough for today.</p>':''}<div class="actions">${btn('Start focus','nav','Study & focus','primary')}${btn('+ Task','addTask')}${btn('Daily check-in','goDaily')}</div></div><div class="dashboard-date"><label for="day">Overview date</label><input id="day" type="date" value="${esc(day)}"></div></div>
    <div class="grid four">${[[day===focusDay()?'Focus today':'Focus on selected day',duration(t.minutes,false),`Target: ${fmt(p.dailyTargets.minutes/60)}h`],['Questions attempted',fmt(t.questions),`Target: ${p.dailyTargets.pyqs}`],['Open tasks',open.length,`${overdue.length} overdue`],['Focus · 7 days',duration(week,false),`${recorded.length} daily metrics logged`]].map(([a,b,c])=>`<div class="card kpi-card"><span class="muted small">${a}</span><div class="kpi">${b}</div><span class="small muted">${c}</span></div>`).join('')}</div>
    <div class="grid">${subjectReport(day)}${prefs().caring?'':streakCard()}<div class="card"><h2>Next up</h2>${due.slice(0,3).map(taskItem).join('')||empty('No deadlines in the next seven days.')} ${btn('View all tasks','nav','Tasks')}</div><div class="card"><h2>Daily targets</h2><div class="subject-label"><strong>Focus</strong><span>${pct(t.minutes,p.dailyTargets.minutes)}%</span></div>${bar(pct(t.minutes,p.dailyTargets.minutes))}<div class="subject-label"><strong>Questions</strong><span>${pct(t.questions,p.dailyTargets.pyqs)}%</span></div>${bar(pct(t.questions,p.dailyTargets.pyqs))}<p class="small muted">Accuracy: ${t.questions?fmt(t.correct/t.questions*100)+'%':'No question data'}</p>${btn('Log questions','addSession','','primary')}${btn('Open study records','nav','Study records')}</div></div>
    <details class="card dashboard-details"><summary>More progress insights</summary><div class="grid"><div><h2>Seven-day study trend</h2>${chart(days,d=>totals(d).minutes/60,'hours')}</div><div><h2>Goals</h2>${p.goals.slice(0,5).map(g=>`<div class="item"><div class="body"><strong>${esc(g.name)}</strong>${bar(goalProgress(g))}<small>${goalProgress(g)}%</small></div></div>`).join('')||empty('No goals yet.')}${btn('View goals','nav','Goals')}</div><div><h2>Daily metrics</h2>${recorded.map(m=>`<div class="item"><span>${esc(m.name)}</span><strong>${esc(log.values[m.id])} ${esc(m.unit)}</strong></div>`).join('')||empty('No metrics logged for this day.')}${btn('Daily check-in','goDaily')}</div></div></details>`;
}
function tasks() { let p = P(), list = p.tasks.filter(t => taskFilter === 'all' || (taskFilter === 'open' ? t.status !== 'Done' : taskFilter === 'overdue' ? t.status !== 'Done' && t.due && t.due < today() : taskFilter === 'today' ? t.due === today() && t.status !== 'Done' : t.status === 'Done')).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')); return `<div class="toolbar"><div><h1>Tasks & deadlines</h1><p class="muted">Create anything: exams, applications, assignments, chores.</p></div>${btn('+ New task', 'addTask', '', 'primary')}</div><div class="card"><div class="toolbar"><div class="actions">${['open', 'today', 'overdue', 'done', 'all'].map(f => `<button class="btn sm ${taskFilter === f ? 'primary' : ''}" data-action="filter" data-id="${f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('')}</div><span class="muted">${list.length} tasks</span></div>${list.map(taskItem).join('') || empty('No matching tasks.')}</div>`; }
function goals() { let p = P(); return `<div class="toolbar"><div><h1>Goals & milestones</h1><p class="muted">Track a qualification, career move, health goal or personal project.</p></div>${btn('+ New goal', 'addGoal', '', 'primary')}</div><div class="grid">${p.goals.map(g => `<div class="card"><div class="toolbar"><span class="pill">${esc(g.category || 'General')}</span><span class="muted small">${pretty(g.due)}</span></div><h2>${esc(g.name)}</h2><div class="kpi">${goalProgress(g)}%</div>${bar(goalProgress(g))}<p class="muted small">${g.mode === 'tasks' ? `${p.tasks.filter(t => t.goal === g.id && t.status === 'Done').length} / ${p.tasks.filter(t => t.goal === g.id).length} linked tasks` : `${fmt(num(g.current))} / ${fmt(num(g.target))} ${esc(g.unit || '')}`}</p><p>${esc(g.notes || '')}</p><div class="actions">${(g.mode==='manual'?btn('Update progress','goalProgress',g.id,'primary'):btn('View linked tasks','goalProgress',g.id,'primary'))+btn('Edit goal', 'editGoal', g.id)}${btn('+ Linked task', 'addTask', g.id)}${btn('Delete', 'delGoal', g.id, 'danger')}</div></div>`).join('') || empty('No goals yet. Create your first goal.')}</div>`; }
function study() { let p = P(), s = p.sessions.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)); return `<div class="toolbar"><div><h1>Study & focus</h1><p class="muted">Track subjects, topics, Questions, accuracy, time and study sessions.</p></div><div class="actions">${btn('+ Subject', 'addSubject')}${btn('+ Log questions / session', 'addSession', '', 'primary')}</div></div><div class="grid">${timerCard()}<div class="card"><h2>Subjects / activities</h2>${p.subjects.map(x => { let ss = p.sessions.filter(s => s.subject === x.id); return `<div class="item"><div class="body"><strong>${esc(x.name)}</strong><p class="small muted">${fmt(ss.reduce((a, s) => a + num(s.minutes), 0) / 60)} h · ${ss.reduce((a, s) => a + num(s.questions), 0)} Questions</p></div><div class="actions">${btn('Edit', 'editSubject', x.id)}${btn('Delete', 'delSubject', x.id, 'danger')}</div></div>`; }).join('') || empty('Add any subject, course or activity.')}</div></div><div class="grid">${subjectReport(day, true)}${prefs().caring?'':streakCard()}</div><div class="card"><h2>Session history</h2>${s.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Subject / topic</th><th>Minutes</th><th>Questions</th><th>Correct</th><th>Notes</th><th></th></tr></thead><tbody>${s.map(x => `<tr><td>${pretty(x.date)}</td><td>${esc(labelFor(p.subjects, x.subject))} / ${esc(x.topic || '—')}</td><td>${fmt(num(x.minutes))}</td><td>${num(x.questions)}</td><td>${num(x.correct)}</td><td style="white-space:normal;min-width:110px">${esc(x.notes || '')}</td><td>${btn('Edit', 'editSession', x.id)} ${btn('Delete', 'delSession', x.id, 'danger')}</td></tr>`).join('')}</tbody></table></div>` : empty('No study sessions recorded.')}</div>`; }
function metricInput(m, v) { return m.type === 'boolean' ? select('m_' + m.id, [['', 'Not recorded'], ['yes', 'Yes'], ['no', 'No']], v) : input('m_' + m.id, v, m.type === 'number' ? 'number' : m.type === 'time' ? 'time' : 'text', m.type === 'number' ? 'step="any"' : ''); }
function daily() { let p = P(), l = getLog(day), t = totals(day); return `<div class="toolbar"><div><h1>Daily check-in</h1><p class="muted">Track your own health, routines, productivity and reflections.</p></div><div style="max-width:180px"><label>Log date</label><input id="day" type="date" value="${day}"></div></div><div class="notice">Study recorded: <strong>${fmt(t.minutes / 60)} h</strong> · Questions: <strong>${t.questions}</strong>. Add sessions separately to keep totals accurate.</div><form id="dailyForm" class="card">${day!==today()?'<p class="notice">Read-only: only today’s metrics can be edited.</p>':''}<fieldset ${day!==today()?'disabled':''}><div class="toolbar"><h2>Custom metrics</h2>${btn('+ Add metric', 'addMetric')}${btn('Record steps','stepsManual')}</div><div class="metricgrid">${p.metrics.map(m => `<div class="metric"><label>${esc(m.name)} ${m.unit ? '(' + esc(m.unit) + ')' : ''}</label>${metricInput(m, l.values[m.id] ?? '')}${m.target !== '' && m.direction !== 'none' ? `<p class="small muted">Target: ${m.direction === 'atmost' ? '≤' : '≥'} ${esc(m.target)} ${esc(m.unit)}</p>` : ''}</div>`).join('')}</div><div class="field" style="margin-top:16px"><label>Daily reflection / journal</label><textarea name="notes" placeholder="Wins, challenges, tomorrow's priorities...">${esc(l.notes || '')}</textarea></div><button class="btn primary" type="submit">Save daily log</button></fieldset></form><div class="card" style="margin-top:16px"><h2>Recent check-ins</h2>${Object.keys(p.logs).sort().reverse().slice(0, 14).map(d => `<div class="item"><div class="body"><strong>${pretty(d)}</strong><div class="small muted">${Object.values(p.logs[d].values).filter(v => v !== '').length} metrics · ${esc((p.logs[d].notes || '').slice(0, 100))}</div></div>${btn('Open', 'openDay', d)}${d===today()?btn('Delete', 'delLog', d, 'danger'):''}</div>`).join('') || empty('Nothing logged yet.')}</div>`; }
function metrics() { let p = P(), days = Array.from({ length: range }, (_, i) => dateShift(i - range + 1, day)); return `<div class="toolbar"><div><h1>Metric builder & trends</h1><p class="muted">Create any habit or measurement, in your own units.</p></div>${btn('+ Custom metric', 'addMetric', '', 'primary')}</div><div class="toolbar"><div class="actions">${[7, 14, 30].map(n => btn(n + ' days', 'range', String(n), range === n ? 'primary' : '')).join('')}</div><div style="max-width:180px"><input id="day" aria-label="Trend end date" type="date" value="${day}"></div></div><div class="grid">${p.metrics.map(m => { let a = days.map(d => getLog(d).values[m.id]).filter(v => v !== '' && v !== undefined), last = a.at(-1), numeric = m.type === 'number', avg = numeric && a.length ? fmt(a.reduce((s, v) => s + num(v), 0) / a.length) : '—'; let hit = numeric && m.target !== '' && m.direction !== 'none' ? a.filter(v => m.direction === 'atleast' ? num(v) >= num(m.target) : num(v) <= num(m.target)).length : null; return `<div class="card"><div class="toolbar"><h2>${esc(m.name)}</h2><div class="actions">${btn('Edit', 'editMetric', m.id)}${btn('Delete', 'delMetric', m.id, 'danger')}</div></div><div class="kpi">${last === undefined ? '—' : m.type === 'boolean' ? (last === 'yes' ? 'Yes' : 'No') : esc(last)} <span class="muted small">${esc(m.unit)}</span></div><div class="muted small">${a.length}/${range} days logged${numeric ? ' · average ' + avg : ''}${hit !== null ? ' · target met ' + hit + '/' + a.length + ' recorded days' : ''}${m.type === 'boolean' ? ' · yes ' + a.filter(x => x === 'yes').length + ' days' : ''}</div>${numeric && range <= 14 ? chart(days, d => Math.max(0, num(getLog(d).values[m.id])), m.unit || m.name) : ''}${numeric && range > 14 ? '<p class="small muted">Switch to 7 or 14 days for daily bar view.</p>' : ''}</div>`; }).join('') || empty('Add a metric to get started.')}</div><p class="small muted">Missing values show as zero-height bars; averages exclude missing entries. Negative measurements are not represented in the bar view.</p>`; }
function settings() { let p = P(); return `<div class="toolbar"><div><p class="eyebrow">YOUR WORKSPACE</p><h1>Settings</h1><p class="muted">Targets, security and control of your data.</p></div></div><div class="grid">${preferenceView(p,{field,input,select,esc,btn})}${avatarPanel()}${calendarPanel()}<div class="card"><h2>Steps</h2><p>Google Fit is retiring. Health Connect requires a native Android app. Use manual entry from your device.</p>${btn("Record steps","stepsManual")}</div><div class="card"><h2>Daily targets & streak rules</h2><form id="targetsForm">${field('Study minutes per day', input('minutes', p.dailyTargets.minutes, 'number', 'min="0" step="1" required'))}${field('Questions per day', input('pyqs', p.dailyTargets.pyqs, 'number', 'min="0" step="1" required'))}${field('Minutes required for a study streak day', input('streak', p.dailyTargets.streak ?? 25, 'number', 'min="1" max="1440" step="1" required'))}<p class="small muted">Changing the streak threshold recalculates all past days. Rest days are not penalised by scores; a missed day ends the current study streak.</p><button class="btn primary">Save targets</button></form></div><div class="card"><h2>Account security</h2><p>${esc(account.email)}</p><p>Authenticator app (TOTP): <strong>${account.mfa ? 'Enabled' : 'Not enabled'}</strong></p>${account.mfa ? '<p class="small muted">Use your authenticator or one of your recovery codes when signing in.</p>' : btn('Enable authenticator', 'mfaSetup', '', 'primary')}<p class="small muted">Store your recovery codes offline. Email: ${account.verified?'Verified':'Not verified'}. ${account.email_enabled?'Password recovery uses an emailed single-use token.':'Email delivery is not configured by this deployment.'}</p>${account.email_enabled&&!account.verified?btn('Verify email','verifyEmail','','primary'):''}<div class="actions">${btn('Change password','accountSecurity','password')}${account.google_linked?btn('Unlink Google login','accountSecurity','unlink-google'):''}${btn('Sign out other devices','accountSecurity','revoke-sessions')}${account.mfa?btn('Disable MFA','accountSecurity','disable-mfa','danger'):''}${btn('Delete account','accountSecurity','delete','danger')}</div></div><div class="card"><h2>Personal workspace</h2><p>One workspace per account. ${db.profiles.length>1?'Legacy secondary workspaces are retained in backups, read-only.':''}</p>${field('Workspace name', `<input id="rename" value="${esc(p.name)}">`)}${btn('Rename','renameProfile')}</div><div class="card"><h2>Backup & restore</h2><p>Export your workspace and any legacy archives. Restore is limited to the same workspace and cannot change closed-day metrics.</p><div class="actions">${btn('Export JSON', 'export', '', 'primary')}${btn('Import JSON', 'import')}${btn('Export study CSV', 'csv')}${btn('Retry save', 'retrySave')}${btn('Reload server copy', 'reloadState')}</div><input id="fileInput" type="file" accept="application/json,.json" hidden></div><div class="card"><h2>Data & privacy</h2><p>Data is stored in your account on the server. Your device timezone is used for daily study summaries. Do not change timezone during an active session.</p><p class="small muted">Health Connect requires a native Android bridge. Record steps manually for now. No background push notifications. Export backups regularly.</p></div></div>`; }
const navIcons = { Friends:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M17 7a3 3 0 0 1 0 6M17 15a5 5 0 0 1 4 5"/>', 'Study records':'<path d="M3 3v18h18M7 15v-4M12 15V7M17 15v-6"/>', Calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M7 3v4M17 3v4"/>', Learning:'<path d="M3 5h8v15H3zM13 5h8v15h-8z"/>', Habits:'<path d="M4 12l5 5L20 6"/>', Career:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V3h8v4M3 13h18"/>', Resources:'<path d="M4 3h12l4 4v14H4zM8 12h8M8 16h8"/>', Finances: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>', Analytics: '<path d="M3 3v18h18M6 16l5-6 4 3 5-7"/>', Dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', Tasks: '<path d="M9 6h12M9 12h12M9 18h12M3 6l1 1 2-3M3 12l1 1 2-3M3 18l1 1 2-3"/>', Goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>', 'Study & focus': '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6M12 2v3"/>', 'Daily log': '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>', Metrics: '<path d="M4 19V5M4 19h16M8 15v-4M12 15V7M16 15V9M20 15V4"/>', Settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>' };
function render() { if (!db)
    return; let p = P(); applyTheme(); $('accountName').textContent=prefs().nickname||account.name; $('avatar').textContent=prefs().avatar||account.name.slice(0,1).toUpperCase();if(prefs().avatarImage){const img=document.createElement('img');img.src=prefs().avatarImage;img.alt='Profile avatar';$('avatar').replaceChildren(img);} $('themeToggle').textContent=effectiveTheme(prefs())==='midnight'?'Light mode':'Dark mode'; $('mobileNav').innerHTML=['Dashboard','Tasks','Study & focus','Study records','Settings'].map((x,i)=>`<button data-action="nav" data-id="${x}" ${tab===x?'aria-current="page" class="active"':''}><svg viewBox="0 0 24 24">${navIcons[x]||navIcons['Daily log']}</svg><span>${['Home','Tasks','Focus','Records','Settings'][i]}</span></button>`).join(''); $('workspaceName').textContent=p.name; $('nav').innerHTML = tabs.map(x => ` ${({Dashboard:'OVERVIEW',Calendar:'PLAN','Study & focus':'FOCUS & LEARN',Habits:'LIFE',Finances:'MONEY & CAREER',Analytics:'REVIEW',Friends:'ACCOUNT'}[x])?`<span class="nav-group">${({Dashboard:'OVERVIEW',Calendar:'PLAN','Study & focus':'FOCUS & LEARN',Habits:'LIFE',Finances:'MONEY & CAREER',Analytics:'REVIEW',Friends:'ACCOUNT'}[x])}</span>`:''}<button data-action="nav" data-id="${esc(x)}" class="${x === tab ? 'active' : ''}" ${x === tab ? 'aria-current="page"' : ''}><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${navIcons[x]||navIcons['Daily log']}</svg></span>${x}</button>`).join(''); $('currentTab').textContent = tab; $('main').innerHTML = ({ Dashboard: dashboard, Tasks: tasks, Goals: goals, 'Study & focus': study, 'Daily log': daily, Journal:journalView, Metrics: metrics, Finances: ()=>financeView()+product.savings(), Calendar:()=>product.calendar()+calendarPanel(), Learning:product.learning, Habits:product.habits, Career:product.career, Resources:product.resources, Analytics: analyticsView, 'Study records':reports, Friends:friendsView, Settings: settings }[tab])() + `<div class="footer">Aevor · Purpose over noise · ${esc(p.name)} · v1.2</div>`; tick(); }
function modal(title, body, fn) { let el = $('modal'); if(el.open)el.close(); el.innerHTML = `<div class="toolbar"><h2>${title}</h2><button class="btn sm" type="button" id="closeModal">Close</button></div><form id="modalForm">${body}<div class="actions"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" id="cancelModal">Cancel</button></div></form>`; el.showModal(); $('closeModal').onclick = $('cancelModal').onclick = () => el.close(); $('modalForm').onsubmit = e => { e.preventDefault(); let data = Object.fromEntries(new FormData(e.target)); if (fn(data) !== false) {
    el.close();
    update();
} }; }
function editTask(id, goal = '') { let p = P(), t = p.tasks.find(x => x.id === id) || { name: '', due: '', priority: 'Medium', status: 'To do', goal, notes: '' }; modal(id ? 'Edit task' : 'New task', field('Task name', input('name', t.name, 'text', 'required maxlength="160"')) + `<div class="formgrid">${field('Deadline', input('due', t.due, 'date'))}${field('Priority', select('priority', ['Low', 'Medium', 'High', 'Critical'].map(x => [x, x]), t.priority))}${field('Status', select('status', ['To do', 'In progress', 'Done'].map(x => [x, x]), t.status))}${field('Linked goal', select('goal', [['', 'None'], ...p.goals.map(x => [x.id, x.name])], t.goal))}</div>` + field('Notes', `<textarea name="notes">${esc(t.notes)}</textarea>`), d => { if (!d.name.trim())
    return false; Object.assign(t, d, { name: d.name.trim(), id: id || uid(), completed: d.status === 'Done' ? (t.completed || today()) : '' }); if (!id)
    p.tasks.push(t); }); }
function editGoal(id) { let p = P(), g = p.goals.find(x => x.id === id) || { name: '', category: '', due: '', mode: 'tasks', target: 100, current: 0, unit: '%', notes: '' }; modal(id ? 'Edit goal' : 'New goal', field('Goal name', input('name', g.name, 'text', 'required maxlength="160"')) + `<div class="formgrid">${field('Category', input('category', g.category, 'text', 'placeholder="Career, health, education..."'))}${field('Deadline', input('due', g.due, 'date'))}${field('Progress method', select('mode', [['tasks', 'Completed linked tasks'], ['manual', 'Numeric progress']], g.mode))}${field('Unit (numeric mode)', input('unit', g.unit))}${field('Current value', input('current', g.current, 'number', 'min="0" step="any"'))}${field('Target value', input('target', g.target, 'number', 'min="0.01" step="any"'))}</div>` + field('Description', `<textarea name="notes">${esc(g.notes)}</textarea>`), d => { if (!d.name.trim())
    return false; Object.assign(g, d, { name: d.name.trim(), id: id || uid() }); if (!id)
    p.goals.push(g); }); }
function editSubject(id) { let p = P(), s = p.subjects.find(x => x.id === id) || { name: '', category: '' }; modal(id ? 'Edit subject' : 'New subject', field('Subject / activity name', input('name', s.name, 'text', 'required')) + field('Category', input('category', s.category)), d => { if (!d.name.trim())
    return false; Object.assign(s, d, { id: id || uid(), name: d.name.trim() }); if (!id)
    p.subjects.push(s); }); }
function editSession(id, preset = {}) { let p = P(), s = p.sessions.find(x => x.id === id) || { date: focusDay(), subject: '', topic: '', minutes: 0, pyqs: 0, questions: 0, correct: 0, notes: '', ...preset }; modal(id ? 'Edit session' : 'Log study session', `<div class="formgrid">${field('Date', input('date', s.date, 'date', 'required'))}${field('Subject', select('subject', [['', 'General'], ...p.subjects.map(x => [x.id, x.name])], s.subject))}${field('Topic', input('topic', s.topic))}${field('Study minutes', input('minutes', s.minutes, 'number', 'min="0" step="any" required'))}${field('Questions attempted', input('questions', s.questions, 'number', 'min="0" step="1" required'))}${field('Correct answers', input('correct', s.correct, 'number', 'min="0" step="1" required'))}</div>` + field('Notes / mistakes', `<textarea name="notes">${esc(s.notes)}</textarea>`), d => { if (num(d.correct) > num(d.questions) ) {
    toast('Correct answers cannot exceed questions attempted.');
    return false;
} Object.assign(s, d, { id: id || uid(), minutes: num(d.minutes), pyqs: Math.min(num(s.pyqs),num(d.questions)), questions: num(d.questions), correct: num(d.correct) }); if (!id)
    p.sessions.push(s); }); }
function editMetric(id) { let p = P(), m = p.metrics.find(x => x.id === id) || { name: '', unit: '', type: 'number', target: '', direction: 'none' }; modal(id ? 'Edit metric' : 'New custom metric', field('Metric name', input('name', m.name, 'text', 'required')) + `<div class="formgrid">${field('Measurement type', select('type', [['number', 'Number'], ['time', 'Clock time'], ['boolean', 'Yes / no habit'], ['text', 'Text']], m.type))}${field('Unit', input('unit', m.unit, 'text', 'placeholder="kg, minutes, pages..."'))}${field('Numeric target (optional)', input('target', m.target, 'number', 'step="any"'))}${field('Target direction', select('direction', [['none', 'No target'], ['atleast', 'At least'], ['atmost', 'At most']], m.direction))}</div><p class="muted small">Changing a metric type with existing entries is disabled. Create another metric instead.</p>`, d => { if (!d.name.trim())
    return false; if(id&&Object.entries(p.logs).some(([d,l])=>d!==today()&&l.values[id]!==undefined&&l.values[id]!=='')&&['name','unit','type'].some(k=>d[k]!==m[k])){toast('Historical metric names, units and types are locked.');return false;} if (id && d.type !== m.type && Object.values(p.logs).some(l => l.values[id] !== undefined)) {
    toast('Create a new metric to change the measurement type.');
    return false;
} Object.assign(m, d, { id: id || uid(), name: d.name.trim() }); if (!id)
    p.metrics.push(m); }); }
function download(name, data, type) { let u = URL.createObjectURL(new Blob([data], { type })), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
function remove(arr, id) { let idx = arr.findIndex(x => x.id === id); if (idx >= 0)
    arr.splice(idx, 1); }
function newProfile() { if (timerActive()) {
    toast('Finish or discard the active focus session first.');
    return;
} modal('Create workspace', field('Workspace name', input('name', '', 'text', 'required maxlength="80"')), d => { if (!d.name.trim())
    return false; let p = fresh(d.name.trim()); db.profiles.push(p); db.active = p.id; tab = 'Dashboard'; }); }
function validImport(x) { return x && x.version === 1 && Array.isArray(x.profiles) && x.profiles.length > 0 && x.profiles.every(p => p && typeof p.id === 'string' && typeof p.name === 'string' && ['goals', 'tasks', 'subjects', 'sessions', 'metrics'].every(k => Array.isArray(p[k]) && p[k].every(v => v && typeof v.id === 'string')) && p.logs && typeof p.logs === 'object' && Object.values(p.logs).every(l => l && typeof l.values === 'object' && l.values !== null) && p.dailyTargets && Number.isFinite(Number(p.dailyTargets.minutes)) && Number.isFinite(Number(p.dailyTargets.pyqs))); }
function handle(action, id) { let p = P(); captureTimer(); if(product.action(action,id))return; if(action==='verifyEmail'){verifyEmail();return} if(action==='accountSecurity'){accountDialog(id);return} if(action==='analyticsRange'){setRange(Number(id));return} if (['financeMonth','financeCategories','financeCurrency','addEntry','editEntry','delEntry','addBudget','editBudget','delBudget','renameCategory','delCategory','financeCsv'].includes(action)&&financeAction(action,id))return; switch (action) {
    case 'friendRefresh':refreshFriends();break;
    case 'friendInvite':(async()=>{try{const r=await api('/social/invite','POST');const q=await api('/social/qr','POST',{code:r.code});const el=$('modal');el.innerHTML=`<h2>Invite a friend</h2><p>Single use · Expires in one hour</p><img class="invite-qr" src="${esc(q.qr)}" alt="Invitation QR code"><label>Invitation link</label><input readonly value="${esc(q.link)}"><div class="actions"><button class="btn primary" id="shareInvite">Share link</button><button class="btn" id="closeInvite">Close</button></div>`;el.showModal();$('shareInvite').onclick=()=>shareText(q.link);$('closeInvite').onclick=()=>el.close();}catch(e){toast(e.message);}})();break;
    case 'friendAccept':openInvite();break;
    case 'journalAdd':case 'journalEdit':journalEdit(id);break;
    case 'journalDelete':if(confirm('Delete this journal entry?')){remove(p.journal,id);update();}break;
    case 'avatarRemove':p.preferences={...prefs(),avatarImage:''};update();break;
    case 'calendarConnect':case 'calendarSync':case 'calendarDisconnect':case 'calendarStatus':calendarAction(action);break;
    case 'stepsManual':{let m=p.metrics.find(m=>m.name.toLowerCase()==='steps'&&m.type==='number');modal('Record today’s steps',field('Steps from your device',input('steps',m?getLog(today()).values[m.id]||'':'','number','min="0" max="1000000" step="1" required')),d=>{if(!m){m={id:uid(),name:'Steps',type:'number',unit:'steps',target:'',direction:'none'};p.metrics.push(m)}const l=getLog(today());l.values[m.id]=d.steps;p.logs[today()]=l});break;}
    case 'friendRemove':if(confirm('Remove this friend?'))api('/social/remove','POST',{friend_id:Number(id)}).then(refreshFriends).catch(e=>toast(e.message));break;
    case 'recordPeriod':recordPeriod=id;render();break;
    case 'recordShift':recordDate=shiftPeriod(recordDate,recordPeriod,Number(id));render();break;
    case 'recordToday':recordDate=focusDay();render();break;
    case 'shareApp':shareText(location.origin+'/');break;
    case 'shareRecord':{const [a,b]=periodBounds(recordDate,recordPeriod,prefs().weekStart);const r=aggregate(p.sessions,a,b);shareText(`Aevor focus summary ${a} to ${b}\n${r.rows.map(([id,m])=>labelFor(p.subjects,id)+': '+fmt(m)+' min').join('\n')}\nTotal: ${fmt(r.total)} min`);break;}
    case 'signout':$('logout').click();break;
    case 'help':{const el=$('modal');el.innerHTML='<h2>Get started with Aevor</h2><ol class="help-steps"><li>Create a subject in Study &amp; focus.</li><li>Start a timer, finish it and enter questions attempted and correct answers.</li><li>Use Daily log for today’s metrics and Journal for reflections.</li><li>Track goals, tasks, finance and deadlines in their own pages.</li><li>Connect Google Calendar in Calendar, if configured.</li><li>Save preferences and export a backup in Settings.</li></ol><button class="btn" id="helpClose">Close</button>';el.showModal();$('helpClose').onclick=()=>el.close();break;}
    case 'starter':{if(id==='blank'){toast('Your workspace is already fully editable.');break;}const config={student:[['Mathematics','Reading','Revision'],['Complete a course','Build a study routine']],professional:[['Project work','Professional learning'],['Deliver a project','Develop a career skill']],wellness:[['Mindful reading','Personal learning'],['Build a sustainable routine']]}[id];if(!config||!confirm('Add editable starter items without replacing your data?'))break;for(const name of config[0])if(!p.subjects.some(x=>x.name===name))p.subjects.push({id:uid(),name,category:'Starter'});for(const name of config[1])if(!p.goals.some(x=>x.name===name))p.goals.push({id:uid(),name,category:'Starter',due:'',mode:'tasks',target:100,current:0,unit:'%',notes:''});p.preferences={...prefs(),template:id};update();break;}
    case 'nav':
        closeMenu();
        if(!tabs.includes(id))break;
        tab = id;if(tab==='Study & focus'||tab==='Dashboard')day=focusDay();if(tab==='Daily log')day=today();
        render();if(tab==='Friends')refreshFriends();
        window.scrollTo(0,0);
        break;
    case 'filter':
        taskFilter = id;
        render();
        break;
    case 'goDaily':
        tab = 'Daily log';day=today();
        render();
        break;
    case 'addTask':
        editTask('', id);
        break;
    case 'editTask':
        editTask(id);
        break;
    case 'toggleTask': {
        let t = p.tasks.find(t => t.id === id);if($('modal').open)$('modal').close();
        t.status = t.status === 'Done' ? 'To do' : 'Done';
        t.completed = t.status === 'Done' ? today() : '';
        update();
        break;
    }
    case 'delTask':
        if (confirm('Delete this task?')) {
            remove(p.tasks, id);
            update();
        }
        break;
    case 'addGoal':
        editGoal();
        break;
    case 'goalProgress':{const g=p.goals.find(x=>x.id===id);if(!g)break;if(g.mode==='tasks'){const el=$('modal');el.innerHTML=`<h2>${esc(g.name)}</h2><p>Complete linked tasks to update progress.</p>${p.tasks.filter(t=>t.goal===id).map(taskItem).join('')||empty('No linked tasks yet.')}${btn('Add linked task','addTask',id)}<button class="btn" id="goalClose">Close</button>`;el.showModal();$('goalClose').onclick=()=>el.close();break;}modal('Update progress',`<p>${esc(g.name)} · Target ${esc(g.target)} ${esc(g.unit)}</p>${field('Current total',input('current',g.current,'number','min="0" step="any" required'))}`,d=>{g.current=num(d.current)});break;}
    case 'editGoal':
        editGoal(id);
        break;
    case 'delGoal':
        if (confirm('Delete goal? Linked tasks will be kept.')) {
            remove(p.goals, id);
            p.tasks.forEach(t => { if (t.goal === id)
                t.goal = ''; });
            update();
        }
        break;
    case 'addSubject':
        editSubject();
        break;
    case 'editSubject':
        editSubject(id);
        break;
    case 'delSubject':
        if (timerActive() && T().subject === id) {
            toast('Finish the active session before deleting this subject.');
            break;
        }
        if (confirm('Delete subject? Study sessions will be kept as unassigned.')) {
            remove(p.subjects, id);
            if(T().subject===id) T().subject='';
            p.topics=(p.topics||[]).filter(t=>t.subject!==id);
            p.sessions.forEach(s => { if (s.subject === id)
                s.subject = ''; });
            update();
        }
        break;
    case 'addSession':
        editSession();
        break;
    case 'editSession':
        editSession(id);
        break;
    case 'delSession':
        if (confirm('Delete study session?')) {
            remove(p.sessions, id);
            update();
        }
        break;
    case 'addMetric':
        editMetric();
        break;
    case 'editMetric':
        editMetric(id);
        break;
    case 'delMetric':
        if(Object.entries(p.logs).some(([d,l])=>d!==today()&&l.values[id]!==undefined)){toast('This metric has historical records and cannot be deleted.');break;}if (confirm('Delete this metric?')) {
            remove(p.metrics, id);
            Object.values(p.logs).forEach(l => delete l.values[id]);
            update();
        }
        break;
    case 'openDay':
        day = id;
        tab = 'Daily log';
        render();
        break;
    case 'delLog':
        if(id!==today()){toast('Past records are locked.');break;}
        if (confirm('Delete this daily log?')) {
            delete p.logs[id];
            update();
        }
        break;
    case 'range':
        range = num(id);
        render();
        break;
    case 'timerToggle':
        toggleTimer();
        break;
    case 'timerReset':
        if (!timerActive() || confirm('Discard this unsaved focus session?')) {
            p.timer = newTimer();stopAmbience();wakeScreen(false);
            update();
        }
        break;
    case 'timerSave':
        finishTimer();
        break;
    case 'mfaSetup':
        setupMfa();
        break;
    case 'retrySave':
        if (blocked) {
            blocked = false;
            save();
        }
        break;
    case 'reloadState':
        if (confirm('Reload the last saved server copy? Unsaved local changes will be lost.'))
            location.reload();
        break;
    case 'newProfile':toast('One workspace per account.');break;
    case 'renameProfile': {
        let n = $('rename').value.trim();
        if (n) {
            p.name = n;
            update();
            toast('Profile renamed');
        }
        break;
    }
    case 'deleteProfile':
        if (db.profiles.length === 1) {
            toast('Keep at least one profile.');
            break;
        }
        if (timerActive()) {
            toast('Save or reset your timer first.');
            break;
        }
        if (confirm('Delete this profile and its entire history?')) {
            remove(db.profiles, p.id);
            db.active = db.profiles[0].id;
            update();
        }
        break;
    case 'export':
        download('aevor-backup-' + today() + '.json', JSON.stringify(db, null, 2), 'application/json');
        break;
    case 'import':
        $('fileInput').click();
        break;
    case 'csv': {
        let q = v => '"' + String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""') + '"';
        download('aevor-study-' + today() + '.csv', [['Date', 'Subject', 'Topic', 'Minutes', 'Questions', 'Correct', 'Notes'], ...p.sessions.map(s => [s.date, labelFor(p.subjects, s.subject), s.topic, s.minutes, s.questions, s.correct, s.notes])].map(r => r.map(q).join(',')).join('\n'), 'text/csv');
        break;
    }
    case 'template':
        if (confirm('Add editable study and career starter goals and subjects?')) {
            ['Degree', 'CFA', 'FRM', 'NISM', 'GRE / GMAT / CAT', 'Quant research', 'International job search', 'Language learning', 'Personal development'].forEach(n => { if (!p.goals.some(g => g.name === n))
                p.goals.push({ id: uid(), name: n, category: 'Personal plan', due: '', mode: 'tasks', target: 100, current: 0, unit: '%', notes: '' }); });
            ['Mathematics', 'Statistics', 'Python', 'C++', 'SQL', 'Finance', 'CFA', 'FRM', 'GRE', 'GMAT', 'CAT', 'French'].forEach(n => { if (!p.subjects.some(s => s.name === n))
                p.subjects.push({ id: uid(), name: n, category: 'Study' }); });
            update();
            toast('Template added');
        }
        break;
} }
document.addEventListener('click', e => { let b = e.target.closest('[data-action]'); if (b && b.type !== 'checkbox')
    handle(b.dataset.action, b.dataset.id || ''); });
document.addEventListener('change', async (e) => { let t = e.target; if(t.id==='ambientSound'){try{await ambience(t.value,soundVolume);}catch(err){toast(err.message);t.value='off';}return;}if(t.id==='ambientVolume'){soundVolume=Number(t.value)/100;setVolume(soundVolume);return;} if(t.id==='financeMonth'&&t.value){setMonth(t.value);return} if (['timerSubject', 'timerTopic', 'timerMode', 'timerDuration'].includes(t.id)) {
    captureTimer();
    if (t.id === 'timerMode')
        render();
    return;
} if (t.dataset.action === 'toggleTask')
    handle('toggleTask', t.dataset.id); if (t.id === 'day' && t.value) {
    day = t.value;
    render();
} if (t.id === 'fileInput' && t.files[0]) {
    try {
        let x = JSON.parse(await t.files[0].text());
        if (!validImport(x))
            throw Error('Invalid backup');
        if (timerActive()) {
            toast('Save or reset your timer first.');
            return;
        }
        if (confirm('Restore this backup? Closed-day metrics and archived workspaces must match the server.')) {
            await pendingSave; if(dirty)throw Error('Resolve unsaved changes before importing');
            x.profiles.forEach(p => p.timer = newTimer());if(!x.timezone)x.timezone=db.timezone;
            const r=await api('/state','PUT',{revision,data:x});
            revision=r.revision; db=x; blocked=false; status('Saved'); render();
            toast('Backup imported');
        }
    }
    catch(err) {
        toast(err.message||'Invalid or unsupported backup file.');
    }
    t.value = '';
} });
document.addEventListener('submit', e => { if(e.target.id==='prefsForm'){e.preventDefault();const d=Object.fromEntries(new FormData(e.target));if(timerActive()&&(Number(d.rollover)!==prefs().rollover||Number(d.maxMinutes)!==prefs().maxMinutes)){toast('Finish your focus session before changing rollover or maximum duration.');return;}const next={...prefs(),...d,maxMinutes:Number(d.maxMinutes),rollover:Number(d.rollover)};for(const k of ['seconds','awake','soundEffects','quote','caring','garden','sharePresence','shareSubject','nightStatus','friendAlerts'])next[k]=d[k]==='on';P().preferences=next;update();toast('Preferences saved.');return;} if (e.target.id === 'dailyForm') {
    e.preventDefault();
    let d = Object.fromEntries(new FormData(e.target));
    if(day!==today()){toast('Only today’s records can be edited.');return;}
    let l = getLog(day);
    P().metrics.forEach(m => { l.values[m.id] = d['m_' + m.id] ?? ''; });
    l.notes = d.notes;
    P().logs[day] = l;
    update();
    toast('Daily log saved');
}
else if (e.target.id === 'targetsForm') {
    e.preventDefault();
    let d = Object.fromEntries(new FormData(e.target));
    P().dailyTargets = { minutes: num(d.minutes), pyqs: num(d.pyqs), streak: num(d.streak) || 25 };
    update();
    toast('Targets saved');
} });
// Focus workflow. Active sessions persist across reloads.
function timerActive() { const t = T(); return t.started !== null || t.segments.length > 0; }
function captureTimer() { if (!db || timerActive() || !$('timerSubject'))
    return; const t = T(); t.subject = $('timerSubject').value; t.topic = $('timerTopic').value; t.mode = $('timerMode').value; t.duration = Math.max(1, Math.min(prefs().maxMinutes, Number($('timerDuration').value) || 25)) * 60000; }
function timerCard() { const t = T(), active = timerActive(), locked = active ? 'disabled' : '', remaining = t.mode === 'countdown' ? Math.max(0, t.duration - elapsed(t)) : elapsed(t); return `<div class="card timer-card"><div class="toolbar"><h2>Focus session</h2><span class="timer-state">${t.started !== null ? 'Running' : active ? 'Paused' : 'Ready'}</span></div><div class="timer timer-${prefs().timerStyle}" id="clock" role="timer">${clock(remaining)}</div><div class="formgrid">${field('Timer mode', `<select id="timerMode" ${locked}><option value="stopwatch" ${t.mode === 'stopwatch' ? 'selected' : ''}>Stopwatch</option><option value="countdown" ${t.mode === 'countdown' ? 'selected' : ''}>Countdown</option></select>`)}<div ${t.mode === 'countdown' ? '' : 'hidden'}>${field('Duration (minutes)', `<input id="timerDuration" type="number" min="1" max="${prefs().maxMinutes}" value="${Math.min(t.duration / 60000,prefs().maxMinutes)}" ${locked}>`)}</div></div>${field('Subject', `<select id="timerSubject" ${locked}><option value="">Choose subject</option>${P().subjects.map(x => `<option value="${esc(x.id)}" ${x.id === t.subject ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)}${field('Topic (optional)', `<input id="timerTopic" maxlength="200" value="${esc(t.topic)}" ${locked} placeholder="e.g. Probability distributions">`)}<div class="actions">${btn(t.started !== null ? 'Pause' : active ? 'Resume' : 'Start focus', 'timerToggle', '', 'primary')}${btn('Finish & log', 'timerSave')}${btn('Discard', 'timerReset', '', 'danger')}</div><div class="ambience"><h3>Focus sounds</h3><label for="ambientSound">Original ambient audio</label><select id="ambientSound">${[['off','Off'],['rain','Soft rain'],['ocean','Ocean hush'],['brown','Brown noise'],['white','White noise']].map(([k,n])=>`<option value="${k}" ${currentSound()===k?'selected':''}>${n}</option>`).join('')}</select><label for="ambientVolume">Volume</label><input type="range" id="ambientVolume" min="0" max="100" value="${soundVolume*100}"></div><p class="small muted">Paused time is excluded. Finish to add the exact time to your daily subject totals. Countdown sessions finish automatically while open or on your next visit.</p></div>`; }
function toggleTimer() { const t = T(); if (t.started !== null) {
    pause(t,t.mode==='stopwatch'?Math.min(Date.now(),t.started+Math.max(0,prefs().maxMinutes*60000-elapsed({...t,started:null}))):Date.now());
    update();
    return;
} if (!t.subject || !P().subjects.some(s => s.id === t.subject)) {
    toast('Create or select a subject first.');
    return;
} if(prefs().soundEffects)armAudio(); t.started = Date.now(); update(); }
function finishTimer(automatic = false) { const t = T(); if (!timerActive()) {
    toast('Start a focus session first.');
    return;
} pause(t,t.started!==null&&t.mode==='stopwatch'?Math.min(Date.now(),t.started+Math.max(0,prefs().maxMinutes*60000-elapsed({...t,started:null}))):Date.now()); const days = splitSegments(t.segments,prefs().rollover); stopAmbience(); wakeScreen(false); if(automatic&&prefs().soundEffects&&prefs().endSound==='chime')chime().catch(()=>{}); if (!Object.keys(days).length) {
    toast('No elapsed study time yet.');
    P().timer = newTimer();
    update();
    return;
} let lastSession;for (const [date, ms] of Object.entries(days)) {
    lastSession=uid();P().sessions.push({ id: lastSession, date, subject: t.subject, topic: t.topic, minutes: ms / 60000, pyqs: 0, questions: 0, correct: 0, notes: '', source: t.mode });
} const total = Object.values(days).reduce((a, b) => a + b, 0); P().timer = { ...newTimer(), subject: t.subject, mode: t.mode, duration: t.duration }; save(); if (!automatic || (['Dashboard', 'Study & focus'].includes(tab) && !$('modal').open))
    render(); toast(`Focus saved · ${clock(total)}`);if(!automatic&&lastSession&&!$('modal').open)editSession(lastSession); }
let lastRoutineDay='';
function tick() { if (!db || !account)
    return; if(lastRoutineDay!==today()){lastRoutineDay=today();if(materialize(P(),today()))save();} const t = T(), ms = elapsed(t); wakeScreen(prefs().awake&&t.started!==null);syncPresence(); if (t.started !== null && ms >= (t.mode==='countdown'?t.duration:prefs().maxMinutes*60000)) {
    finishTimer(true);
    return;
} const display = t.mode === 'countdown' ? Math.max(0, t.duration - ms) : ms; const el = $('clock'); if (el)
    el.textContent = clock(display); const mini = $('miniTimer'); mini.hidden = !timerActive(); mini.textContent = (t.started === null ? 'Paused · ' : 'Focus · ') + clock(display); }
setInterval(tick, 250);
function subjectReport(d, withDate = false) { const by = new Map(); for (const s of P().sessions.filter(s => s.date === d)) {
    const k = s.subject || '';
    const row = by.get(k) || { minutes: 0, pyqs: 0 };
    row.minutes += num(s.minutes);
    row.pyqs += num(s.questions);
    by.set(k, row);
} const total = [...by.values()].reduce((a, b) => a + b.minutes, 0); const rows = [...by].sort((a, b) => b[1].minutes - a[1].minutes); return `<div class="card"><div class="toolbar"><div><p class="eyebrow">DAILY BREAKDOWN</p><h2>Time by subject</h2></div>${withDate ? `<input id="day" aria-label="Report date" type="date" value="${esc(d)}" style="width:145px">` : `<span class="small muted">${pretty(d)}</span>`}</div><div class="kpi">${duration(total,prefs().seconds)}</div><p class="muted small">Total recorded study time</p>${rows.map(([id, r]) => `<div class="subject-row"><div class="subject-label"><strong>${esc(labelFor(P().subjects, id))}</strong><span>${duration(r.minutes,prefs().seconds)} · ${r.pyqs} Questions</span></div>${bar(pct(r.minutes, total))}</div>`).join('') || empty('Your finished focus sessions will appear here.')}${btn('Start focus', 'nav', 'Study & focus', 'primary')}</div>`; }
function streakCard() { const daily = {}; for (const s of P().sessions)
    daily[s.date] = (daily[s.date] || 0) + num(s.minutes); const threshold = num(P().dailyTargets.streak) || 25; const stats = streakStats(daily, threshold, focusDay()); const days = Array.from({ length: 28 }, (_, i) => dateShift(i - 27,focusDay())); return `<div class="card streak-card"><div><p class="eyebrow">CONSISTENCY</p><h2>Study streak</h2><div class="streak-number">${stats.current} <span class="muted" style="font-size:16px;letter-spacing:0">${stats.current === 1 ? 'day' : 'days'}</span></div><p class="small muted">Best: ${stats.best} days · ${threshold} min/day to qualify</p></div><div class="heatmap" aria-label="Last 28 days of study, chronological order">${days.slice(0,7).map(d=>`<span class="heat-label">${new Date(d+'T12:00:00').toLocaleDateString(undefined,{weekday:'short'})}</span>`).join('')}${days.map(d => `<div class="heat-cell ${daily[d] >= threshold ? 'met' : daily[d]>0?'partial':''} ${d===focusDay()?'current':''}" title="${d}: ${fmt(daily[d] || 0)} min">${d.slice(5)}<small>${daily[d]>0&&daily[d]<1?'&lt;1':Math.round(daily[d]||0)}m</small></div>`).join('')}</div><div class="heat-legend small muted"><span>○ No focus</span><span>◐ Partial</span><span>● Target met</span></div><p class="small muted">${stats.qualifiedToday ? 'Today qualifies. Well done.' : 'Today: ' + fmt(daily[focusDay()] || 0) + ' / ' + threshold + ' min'}. A streak remains active until a full day is missed.</p>${btn('Edit streak rule', 'nav', 'Settings')}</div>`; }
async function setupMfa() { try {
    const setup = await api('/mfa/setup', 'POST');
    const el = $('modal');
    el.innerHTML = `<div class="toolbar"><h2>Set up your authenticator</h2><button type="button" class="btn sm" id="mfaClose">Close</button></div><p>In Google Authenticator, Microsoft Authenticator or another TOTP app, add an account manually. Choose time-based codes, issuer Aevor and account ${esc(setup.account)}.</p><div class="secret">${esc(setup.secret)}</div><form id="mfaForm"><div class="field"><label for="mfaPassword">Current password</label><input id="mfaPassword" name="password" type="password" required autocomplete="current-password"></div><div class="field"><label for="mfaCode">Six-digit code</label><input id="mfaCode" name="code" required inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code"></div><p class="error" id="mfaError" role="alert"></p><button class="btn primary">Enable authenticator</button></form>`;
    el.showModal();
    $('mfaClose').onclick = () => el.close();
    $('mfaForm').onsubmit = async (e) => { e.preventDefault(); const form = e.target, button = form.querySelector('button'); button.disabled = true; try {
        const result = await api('/mfa/enable', 'POST', Object.fromEntries(new FormData(form)));
        account.mfa = true;
        el.innerHTML = `<h2>Save your recovery codes</h2><p>Each code works once. Save them in a secure offline location now; they will not be shown again.</p><pre class="secret">${result.recovery_codes.map(esc).join('\n')}</pre><div class="actions"><button class="btn primary" id="saveCodes">Download codes</button><button class="btn" id="doneCodes">I have saved them</button></div>`;
        $('saveCodes').onclick = () => download('aevor-recovery-codes.txt', result.recovery_codes.join('\n'), 'text/plain');
        $('doneCodes').onclick = () => { el.close(); render(); };
    }
    catch (err) {
        $('mfaError').textContent = err.message;
        button.disabled = false;
    } };
}
catch (err) {
    toast(err.message);
} }
async function verifyEmail(){
 const el=$('modal');el.innerHTML=`<div class="toolbar"><h2>Verify your email</h2><button class="btn sm" id="emailClose">Close</button></div><p>Request a single-use token sent to ${esc(account.email)}. Copy it here within 30 minutes.</p><button class="btn" id="emailSend">Send token</button><form id="emailVerifyForm" class="section-gap">${field('Verification token',input('token',typeof prefill==='string'?prefill:'','text','required maxlength="128"'))}<p id="emailStatus" role="status" class="muted"></p><button class="btn primary">Verify</button></form>`;el.showModal();$('emailClose').onclick=()=>el.close();$('emailSend').onclick=async()=>{const b=$('emailSend');b.disabled=true;try{await api('/email/verify/request','POST');$('emailStatus').textContent='Token sent. Check your inbox.'}catch(e){$('emailStatus').textContent=e.message}finally{b.disabled=false}};$('emailVerifyForm').onsubmit=async e=>{e.preventDefault();try{account=await api('/email/verify/confirm','POST',Object.fromEntries(new FormData(e.target)));el.close();render();toast('Email verified.')}catch(e){$('emailStatus').textContent=e.message}};
}
async function resetDialog(prefill=''){const el=$('modal');try{emailEnabled=(await api('/config')).email_enabled}catch(e){toast(e.message);return;}if(!emailEnabled&&!prefill){el.innerHTML='<h2>Forgot your password?</h2><p>Email recovery is not configured for this deployment. The administrator must enable email delivery. After delivery is enabled, request a new reset link.</p><p><a href="/api/config/diagnostics" target="_blank" rel="noopener noreferrer">Check deployment configuration</a></p><button class="btn" id="resetClose">Close</button>';el.showModal();$('resetClose').onclick=()=>el.close();return;}el.innerHTML=`<div class="toolbar"><h2>Reset password</h2><button class="btn sm" id="resetClose">Close</button></div><p>Receive a single-use email link or paste its token here. Authenticator protection stays enabled.</p><form id="resetRequest">${field('Email',input('email',$('email').value,'email','required'))}<button class="btn">Send reset token</button></form><form id="resetConfirm" class="section-gap">${field('Reset token',input('token',typeof prefill==='string'?prefill:'','text','required maxlength="128"'))}${field('New password',input('password','','password','required minlength="12" autocomplete="new-password"'))}<button class="btn primary">Reset password</button></form><p id="resetStatus" role="status" class="muted"></p>`;el.showModal();$('resetClose').onclick=()=>el.close();$('resetRequest').onsubmit=async e=>{e.preventDefault();try{await api('/email/reset/request','POST',Object.fromEntries(new FormData(e.target)));$('resetStatus').textContent='If an account exists, a reset email will be sent. Check spam and the sender configuration.'}catch(e){$('resetStatus').textContent=e.message}};$('resetConfirm').onsubmit=async e=>{e.preventDefault();try{await api('/email/reset/confirm','POST',Object.fromEntries(new FormData(e.target)));el.close();showAuth();toast('Password reset. Sign in with your new password.')}catch(e){$('resetStatus').textContent=e.message}}}
$('forgotPassword').onclick=()=>resetDialog();

async function accountDialog(action){
    if(action==='delete'&&!confirm('Permanently delete your account and all workspaces? Export a backup first.'))return;
    const el=$('modal');const title={password:'Change password','revoke-sessions':'Sign out other devices','disable-mfa':'Disable authenticator','unlink-google':'Unlink Google login',delete:'Delete account'}[action];
    el.innerHTML=`<div class="toolbar"><h2>${title}</h2><button class="btn sm" id="accountClose">Close</button></div><form id="accountAction"><p class="muted">Confirm your identity. This action revokes other sessions.</p>${field('Current password',input('password','','password','required autocomplete="current-password"'))}${account.mfa?field('Fresh authenticator or recovery code',input('code','','text','required autocomplete="one-time-code"')):''}${action==='password'?field('New password',input('new_password','','password','required minlength="12" autocomplete="new-password"')):''}<p role="alert" class="error" id="accountError"></p><button class="btn ${action==='delete'?'danger':'primary'}">Confirm</button></form>`;
    el.showModal();$('accountClose').onclick=()=>el.close();$('accountAction').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{await pendingSave;if(dirty)throw Error('Save or export unsaved changes first.');const r=await api('/account/'+action,'POST',Object.fromEntries(new FormData(e.target)));el.close();if(action==='delete'){showAuth();toast('Account deleted.');}else{account=r;render();toast('Account updated.')}}catch(err){$('accountError').textContent=err.message;b.disabled=false}};
}
let registering = false;
function authMode() { $('forgotPassword').hidden=registering; $('authTitle').textContent = registering ? 'Create your workspace' : 'Welcome back'; $('authSubtitle').textContent = registering ? 'Start with a private account.' : 'Sign in to continue to Aevor.'; $('nameField').hidden = !registering; $('authName').required = registering; $('password').minLength = registering ? 12 : 1; $('password').autocomplete = registering ? 'new-password' : 'current-password'; $('authSubmit').textContent = registering ? 'Create account' : 'Sign in'; $('authSwitch').textContent = registering ? 'Already have an account? Sign in' : 'New to Aevor? Create an account'; $('authError').textContent = ''; $('codeField').hidden = true; $('authCode').value = ''; }
$('authSwitch').onclick = () => { registering = !registering; authMode(); };
async function enter(user) { const state = await api('/state'); account = user; presenceKey=''; revision = state.revision; blocked = false; dirty = false; tab = 'Dashboard'; day = today(); db = state.data; if (!db) {
    const p = fresh(user.name + '’s workspace');
    db = { version: 1, timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC', active: p.id, profiles: [p] };
    save();
} if(!db.timezone){db.timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';save();} day=today();recordDate=focusDay();if(materialize(P(),today())) save(); $('loading').hidden=true; $('auth').hidden = true; $('app').hidden = false; $('accountName').textContent = user.name; $('accountEmail').textContent = user.email; $('avatar').textContent = user.name.slice(0, 1).toUpperCase(); render(); if(calendarResult){tab='Calendar';render();toast(calendarResult==='connected'?'Google Calendar connected. Sync deadlines when ready.':'Calendar connection did not complete. Try again.');} if(pendingInvite){tab='Friends';render();openInvite(pendingInvite);pendingInvite='';inviteStorage.clear();} }
function showAuth() { friendList=[];friendReady=false;seenFriends=new Set();friendNotices=new Map();presenceKey='';lastPresence=0;stopAmbience();wakeScreen(false);closeMenu();document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'midnight':'forest'; $('loading').hidden=true; account = null; db = null; $('app').hidden = true; $('auth').hidden = false; registering = false; $('authForm').reset();$('password').type='password';const toggle=$('password').nextElementSibling;if(toggle?.classList.contains('password-toggle')){toggle.textContent='Show';toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-label','Show password');} authMode(); refreshGoogleLogin(); }
$('authForm').onsubmit = async (e) => { e.preventDefault(); if($('authSubmit').disabled||$('googleLogin').disabled)return; $('authSubmit').disabled = true; $('authSwitch').disabled=true; $('googleLogin').disabled=true; $('authError').textContent = ''; try {
    const result = await api(registering ? '/register' : '/login', 'POST', Object.fromEntries(new FormData(e.target)));
    if (result.mfa_required) {
        $('codeField').hidden = false;
        $('authCode').focus();
        $('authError').textContent = 'Enter your authenticator code to continue.';
    }
    else {
        await enter(result);
        e.target.reset();
    }
}
catch (err) {
    $('authError').textContent = err.message;
}
finally {
    $('authSubmit').disabled = false; $('authSwitch').disabled=false; $('googleLogin').disabled=false;
} };
$('logout').onclick = async () => { try {
    await pendingSave;
    if (dirty) {
        toast('Export or retry unsaved changes before signing out.');
        return;
    }
    await api('/social/presence','POST',{active:false,subject:''}).catch(()=>{});await api('/logout', 'POST');
    showAuth();
}
catch (e) {
    toast(e.message);
} };
const inviteStorage={get(){try{return sessionStorage.getItem('aevorInvite')||''}catch{return ''}},set(value){try{sessionStorage.setItem('aevorInvite',value)}catch{}},clear(){try{sessionStorage.removeItem('aevorInvite')}catch{}}};let pendingInvite=inviteStorage.get();
const hashParams=new URLSearchParams(location.hash.slice(1));const calendarResult=hashParams.get('calendar');const googleResult=hashParams.get('google');const resetToken=hashParams.get('reset');if(hashParams.get('invite')){pendingInvite=hashParams.get('invite');inviteStorage.set(pendingInvite)}if(resetToken||calendarResult||googleResult||hashParams.has('invite'))history.replaceState(null,'',location.pathname+location.search);
function openInvite(code=''){const el=$('modal');if(el.open)el.close();el.innerHTML=`<h2>Accept invitation</h2><p>Only connect with someone you know.</p><form id="friendForm">${field('Code or invitation link',input('code',code,'text','required maxlength="2048"'))}<div class="actions"><button class="btn primary">Connect</button><button type="button" class="btn" id="friendCancel">Cancel</button></div></form>`;el.showModal();$('friendCancel').onclick=()=>el.close();$('friendForm').onsubmit=async e=>{e.preventDefault();let v=new FormData(e.target).get('code').trim();try{if(v.startsWith('https://')||v.startsWith('http://')){v=new URLSearchParams(new URL(v).hash.slice(1)).get('invite')||'';}await api('/social/accept','POST',{code:v});el.close();await refreshFriends();toast('Friend connected.')}catch(err){toast(err.message)}}}
function calendarPanel(){return `<section class="card section-gap"><h2>Google Calendar</h2><p>Connect a dedicated Aevor calendar, then publish upcoming deadlines. Only tasks, goals, reviews and career dates are sent. No health or finance data.</p><div class="actions">${btn('Connection status','calendarStatus')}${btn('Connect Google','calendarConnect')}${btn('Sync deadlines','calendarSync','','primary')}${btn('Disconnect','calendarDisconnect')}</div><p class="small muted">Manual one-way sync, next 30 deadlines within 90 days; edited events are updated. Deleted/completed events must be removed in Google Calendar. No Google login required.</p><a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer">Open Google Calendar ↗</a></section>`;}
async function calendarAction(action){try{if(action==='calendarStatus'){const r=await api('/calendar/status');toast(r.connected?'Calendar connected':r.configured?'Ready to connect':'Calendar OAuth not configured by administrator.');}else if(action==='calendarConnect'){const r=await api('/calendar/connect','POST');location.assign(r.url);}else if(action==='calendarSync'){await pendingSave;if(dirty)throw Error('Save your workspace first.');if(!confirm('Publish the next 30 upcoming deadlines to your Google Calendar?'))return;const r=await api('/calendar/sync','POST');toast(`${r.synced} synced · ${r.failed} failed · ${r.remaining} beyond limit`);}else if(confirm('Disconnect Google Calendar? Previously exported events remain.')){await api('/calendar/disconnect','POST');toast('Calendar disconnected.');}}catch(e){toast(e.message);}}
function avatarPanel(){return `<div class="card"><h2>Profile photo</h2><p>Choose a photo from your device. Aevor resizes it before saving.</p><input type="file" id="avatarFile" accept="image/png,image/jpeg,image/webp">${btn('Remove photo','avatarRemove')}</div>`;}
async function avatarUpload(file){if(!file||file.size>8*1024*1024)throw Error('Choose an image smaller than 8 MB.');const img=await createImageBitmap(file);const c=document.createElement('canvas');c.width=c.height=192;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,192,192);const size=Math.min(img.width,img.height);ctx.drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,192,192);img.close();P().preferences={...prefs(),avatarImage:c.toDataURL('image/jpeg',.8)};update();}
document.addEventListener('change',e=>{if(e.target.id==='avatarFile'&&e.target.files[0])avatarUpload(e.target.files[0]).catch(e=>toast(e.message))});
function journalView(){const rows=[...(P().journal||[])].sort((a,b)=>b.date.localeCompare(a.date));return `<div class="toolbar"><div><h1>Journal</h1><p class="muted">Private reflections, ideas and lessons learned.</p></div>${btn('+ New entry','journalAdd','','primary')}</div><div class="grid">${rows.map(r=>`<article class="card"><p class="eyebrow">${pretty(r.date)}</p><h2>${esc(r.title)}</h2><p class="journal-body">${esc(r.body)}</p><div class="actions">${btn('Edit','journalEdit',r.id)}${btn('Delete','journalDelete',r.id,'danger')}</div></article>`).join('')||empty('Your journal is empty. Add your first reflection.')}</div>`;}
function journalEdit(id){const a=P().journal||=([]),r=a.find(x=>x.id===id);modal(r?'Edit journal entry':'New journal entry',field('Date',input('date',r?.date||today(),'date','required'))+field('Title',input('title',r?.title||'','text','required maxlength="200"'))+field('Reflection',`<textarea name="body" required maxlength="20000" rows="8">${esc(r?.body||'')}</textarea>`),d=>{if(!d.title.trim()||!d.body.trim())return false;if(r)Object.assign(r,d);else a.push({...d,id:uid()})})}
$('themeToggle').onclick=()=>{P().preferences={...prefs(),theme:effectiveTheme(prefs())==='midnight'?'forest':'midnight'};update();};
function addPasswordToggles(){for(const el of document.querySelectorAll('input[type=password]')){if(el.dataset.toggle)continue;el.dataset.toggle='1';const b=document.createElement('button');b.type='button';b.className='password-toggle btn sm';b.textContent='Show';b.setAttribute('aria-label','Show password');b.setAttribute('aria-pressed','false');el.after(b);b.onclick=()=>{const show=el.type==='password';el.type=show?'text':'password';b.textContent=show?'Hide':'Show';b.setAttribute('aria-label',show?'Hide password':'Show password');b.setAttribute('aria-pressed',String(show));};}}
new MutationObserver(addPasswordToggles).observe(document.body,{childList:true,subtree:true});addPasswordToggles();
const {financeView,analyticsView,financeAction,setMonth,setRange}=createAnalyticsViews({P,today,uid,esc,fmt,num,pct,field,input,select,btn,empty,bar,chart,dateShift,totals,getLog,labelFor,streakCard,modal,toast,update,render,remove,download,$});
const product=createProductViews({P,today,uid,esc,field,input,select,btn,empty,bar,pct,modal,toast,update,render,remove,labelFor,dateShift});
let googleConfig=null,firebaseSignIn=null,firebaseLoad=null,googleConfigGeneration=0;
async function refreshGoogleLogin(){
    const generation=++googleConfigGeneration;
    try{
        const config=await api('/config');if(generation!==googleConfigGeneration)return;
        googleConfig=config;const area=$('googleLoginArea'),hint=$('googleLoginHint');
        area.hidden=false;hint.textContent='';$('googleLogin').hidden=!config.google_login_enabled;
        if(!config.google_login_enabled){hint.textContent='Google sign-in is not configured. You can still use your Aevor password.';return;}
        if(config.google_login_provider==='firebase'&&!firebaseSignIn){
            hint.textContent='Preparing Google sign-in…';$('googleLogin').hidden=true;
            try{
                if(!firebaseLoad)firebaseLoad=import('./firebase-login.js?v=14').then(m=>m.prepareFirebase(config.firebase));
                firebaseSignIn=await firebaseLoad;
                if(generation!==googleConfigGeneration)return;
                hint.textContent='';$('googleLogin').hidden=false;
            }catch(e){firebaseLoad=null;if(generation!==googleConfigGeneration)return;hint.textContent='Google sign-in could not load. Check your connection and reload this page.';}
        }
    }catch(e){if(generation!==googleConfigGeneration)return;googleConfig=null;$('googleLoginArea').hidden=false;$('googleLogin').hidden=true;$('googleLoginHint').textContent='Unable to check Google sign-in. Reload or use your Aevor password.';}
}
$('googleLogin').onclick=async()=>{
    const b=$('googleLogin');if(b.disabled||$('authSubmit').disabled||!googleConfig?.google_login_enabled)return;
    b.disabled=true;$('authSubmit').disabled=true;$('authSwitch').disabled=true;$('authError').textContent='';
    let redirecting=false;
    try{
        if(googleConfig.google_login_provider==='firebase'){
            if(!firebaseSignIn)throw Error('Google sign-in is still loading. Try again.');
            await firebaseSignIn(id_token=>api('/google/firebase','POST',{id_token}));
            await googleContinuation();
        }else{
            const r=await api('/google/start','POST');location.assign(r.url);redirecting=true;
        }
    }catch(e){const m=await import('./firebase-login.js?v=14');$('authError').textContent=m.firebaseError(e);}
    finally{if(!redirecting){b.disabled=false;$('authSubmit').disabled=false;$('authSwitch').disabled=false;}}
};
window.addEventListener('pageshow',e=>{if(e.persisted&&!$('auth').hidden){$('googleLogin').disabled=false;$('authSubmit').disabled=false;$('authSwitch').disabled=false;refreshGoogleLogin();}});
async function googleContinuation(){
    const p=await api('/google/pending');
    if(p.mode==='linked'&&!p.mfa){const u=await api('/google/complete','POST',{});await enter(u);return;}
    showAuth();const el=$('modal');if(el.open)el.close();
    const create=p.mode==='new',link=p.mode==='link';
    const title=create?'Create your Aevor account':link?'Link your existing Aevor account':'Confirm your authenticator';
    const description=create?'Create a separate Aevor password once for recovery and account security. Never enter your Google password here.':link?'To preserve your existing data, confirm your current Aevor password before linking Google.':'Google verified your identity. Aevor still requires your enabled second factor.';
    el.innerHTML=`<h2>${title}</h2><p class="muted">${esc(p.email)}</p><p>${description}</p><form id="googleComplete">${create||link?field(create?'Create Aevor password':'Current Aevor password',input('password','','password',create?'required minlength="12" maxlength="128" autocomplete="new-password"':'required maxlength="128" autocomplete="current-password"')):''}${p.mfa?field('Authenticator or recovery code',input('code','','text','required maxlength="40" autocomplete="one-time-code"')):''}<p class="error" role="alert" id="googleError"></p><div class="actions"><button class="btn primary" type="submit">${create?'Create account':link?'Link and sign in':'Sign in'}</button><button type="button" class="btn" id="googleCancel">Cancel</button></div></form>`;
    el.showModal();$('googleCancel').onclick=()=>el.close();el.onclose=()=>{el.onclose=null;if(!account)api('/google/cancel','POST').catch(()=>{});};
    $('googleComplete').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button[type=submit]');if(b.disabled)return;b.disabled=true;$('googleCancel').disabled=true;try{const u=await api('/google/complete','POST',Object.fromEntries(new FormData(e.target)));el.onclose=null;el.close();await enter(u);}catch(err){$('googleError').textContent=err.message;}finally{b.disabled=false;const cancel=$('googleCancel');if(cancel)cancel.disabled=false;}};
}
(async () => { try {
    if(googleResult==='continue'){await googleContinuation();return;}
    const user = await api('/me');
    await enter(user);if(resetToken)resetDialog(resetToken);
}
catch (e) {
    showAuth();if(resetToken)resetDialog(resetToken);
    if (googleResult && googleResult!=='continue') $('authError').textContent='Google sign-in did not complete. Try again.';
    else if (e.status !== 401 || googleResult==='continue') $('authError').textContent = e.message;
} })();
