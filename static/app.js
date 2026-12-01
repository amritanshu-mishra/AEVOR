import { createProductViews } from './product-ui.js';
import { materialize } from './planning.js';
import { createAnalyticsViews } from './analytics-ui.js';
import { api } from './api.js';
import { newTimer, elapsed, pause, splitSegments, streakStats, clock } from './timer.js';
const $ = id => document.getElementById(id);
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => dateKey();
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
const tabs = ['Dashboard', 'Calendar', 'Tasks', 'Goals', 'Study & focus', 'Learning', 'Habits', 'Daily log', 'Metrics', 'Finances', 'Career', 'Resources', 'Analytics', 'Settings'];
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
function totals(d) { let s = P().sessions.filter(x => x.date === d); return { minutes: s.reduce((a, x) => a + num(x.minutes), 0), pyqs: s.reduce((a, x) => a + num(x.pyqs), 0), questions: s.reduce((a, x) => a + num(x.questions), 0), correct: s.reduce((a, x) => a + num(x.correct), 0) }; }
function getLog(d) { return P().logs[d] || { values: {}, notes: '' }; }
function goalProgress(g) { let t = P().tasks.filter(t => t.goal === g.id); return g.mode === 'tasks' ? pct(t.filter(x => x.status === 'Done').length, t.length) : pct(num(g.current), num(g.target)); }
function taskStatus(t) { return t.status === 'Done' ? '<span class="pill good">Done</span>' : t.due && t.due < today() ? '<span class="pill bad">Overdue</span>' : `<span class="pill">${esc(t.status)}</span>`; }
function taskItem(t) { return `<div class="item"><input type="checkbox" aria-label="Complete task" data-action="toggleTask" data-id="${esc(t.id)}" ${t.status === 'Done' ? 'checked' : ''}><div class="body"><strong>${esc(t.name)}</strong><div>${taskStatus(t)} <span class="pill">${esc(t.priority)}</span> <span class="muted small">${pretty(t.due)}${t.goal ? ' · ' + esc(labelFor(P().goals, t.goal)) : ''}</span></div>${t.notes ? `<div class="small muted">${esc(t.notes)}</div>` : ''}</div><div class="actions">${btn('Edit', 'editTask', t.id)}${btn('Delete', 'delTask', t.id, 'danger')}</div></div>`; }
function chart(days, fn, unit) { let values = days.map(d => fn(d)); let max = Math.max(1, ...values); return `<div class="chart" role="img" aria-label="Daily ${esc(unit)}: ${days.map((d, i) => d + ' ' + fmt(values[i])).join(', ')}">${days.map((d, i) => `<div class="chartcol"><span>${fmt(values[i])}</span><i style="height:${values[i] / max * 78}%"></i><span>${d.slice(5)}</span></div>`).join('')}</div>`; }
function dashboard() { let p = P(), t = totals(day), open = p.tasks.filter(t => t.status !== 'Done'), over = open.filter(t => t.due && t.due < today()), due = open.filter(t => t.due && t.due <= dateShift(7)), days = Array.from({ length: 7 }, (_, i) => dateShift(i - 6, day)), week = days.reduce((a, d) => a + totals(d).minutes, 0); let logs = getLog(day); let metrics = p.metrics.filter(m => logs.values[m.id] !== undefined && logs.values[m.id] !== ''); return `<div class="toolbar"><div><p class="eyebrow">PERSONAL OVERVIEW</p><h1>Make today count.</h1><p class="muted">Your goals, focus and daily progress in one place.</p></div><div style="max-width:180px"><label>Dashboard date</label><input id="day" type="date" value="${day}"></div></div><div class="grid four">${[['Study hours', fmt(t.minutes / 60) + ' h', `Daily target ${fmt(p.dailyTargets.minutes / 60)} h`], ['PYQs solved', fmt(t.pyqs), `Daily target ${p.dailyTargets.pyqs}`], ['Open tasks', open.length, `${over.length} overdue`], ['7-day study', fmt(week / 60) + ' h', `${metrics.length} daily metrics recorded`]].map(([a, b, c]) => `<div class="card"><div class="muted">${a}</div><div class="kpi">${b}</div><div class="small muted">${c}</div></div>`).join('')}</div><div class="grid">${subjectReport(day)}${streakCard()}<div class="card"><h2>Daily targets</h2><strong>Study</strong> <span class="muted">${pct(t.minutes, p.dailyTargets.minutes)}%</span>${bar(pct(t.minutes, p.dailyTargets.minutes))}<strong>Previous-year questions</strong> <span class="muted">${pct(t.pyqs, p.dailyTargets.pyqs)}%</span>${bar(pct(t.pyqs, p.dailyTargets.pyqs))}<p class="small muted">Accuracy: ${t.questions ? fmt(t.correct / t.questions * 100) + '%' : 'No question data'}</p>${btn('Log a study session', 'addSession', '', 'primary')} ${btn('Daily check-in', 'goDaily')}</div><div class="card"><h2>Study hours · last 7 days</h2>${chart(days, d => Math.round(totals(d).minutes / 6) / 10, 'hours')}</div><div class="card"><h2>Upcoming & overdue</h2>${due.sort((a, b) => a.due.localeCompare(b.due)).slice(0, 5).map(taskItem).join('') || empty('No deadlines in the next seven days.')} ${btn('+ Task', 'addTask')}</div><div class="card"><h2>Goal progress</h2>${p.goals.slice(0, 6).map(g => `<div class="item"><div class="body"><strong>${esc(g.name)}</strong> <span class="muted small">${goalProgress(g)}%</span>${bar(goalProgress(g))}<span class="small muted">${pretty(g.due)}</span></div></div>`).join('') || empty('Create a goal to track a milestone.')} ${btn('+ Goal', 'addGoal')}</div><div class="card"><h2>Daily metrics</h2>${metrics.map(m => `<div class="item"><span>${esc(m.name)}</span><strong>${m.type === 'boolean' ? (logs.values[m.id] === 'yes' ? 'Yes' : 'No') : esc(logs.values[m.id])} ${esc(m.unit)}</strong></div>`).join('') || empty('No check-in for this date.')} ${btn('Record metrics', 'goDaily')}</div><div class="card"><h2>Next action</h2><p>Set a goal, add its deadline, break it into tasks, then log work and review your progress weekly.</p><div class="actions">${btn('New goal', 'addGoal')}${btn('New task', 'addTask')}${btn('New subject', 'addSubject')}</div></div></div>`; }
function tasks() { let p = P(), list = p.tasks.filter(t => taskFilter === 'all' || (taskFilter === 'open' ? t.status !== 'Done' : taskFilter === 'overdue' ? t.status !== 'Done' && t.due && t.due < today() : taskFilter === 'today' ? t.due === today() && t.status !== 'Done' : t.status === 'Done')).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')); return `<div class="toolbar"><div><h1>Tasks & deadlines</h1><p class="muted">Create anything: exams, applications, assignments, chores.</p></div>${btn('+ New task', 'addTask', '', 'primary')}</div><div class="card"><div class="toolbar"><div class="actions">${['open', 'today', 'overdue', 'done', 'all'].map(f => `<button class="btn sm ${taskFilter === f ? 'primary' : ''}" data-action="filter" data-id="${f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('')}</div><span class="muted">${list.length} tasks</span></div>${list.map(taskItem).join('') || empty('No matching tasks.')}</div>`; }
function goals() { let p = P(); return `<div class="toolbar"><div><h1>Goals & milestones</h1><p class="muted">Track a qualification, career move, health goal or personal project.</p></div>${btn('+ New goal', 'addGoal', '', 'primary')}</div><div class="grid">${p.goals.map(g => `<div class="card"><div class="toolbar"><span class="pill">${esc(g.category || 'General')}</span><span class="muted small">${pretty(g.due)}</span></div><h2>${esc(g.name)}</h2><div class="kpi">${goalProgress(g)}%</div>${bar(goalProgress(g))}<p class="muted small">${g.mode === 'tasks' ? `${p.tasks.filter(t => t.goal === g.id && t.status === 'Done').length} / ${p.tasks.filter(t => t.goal === g.id).length} linked tasks` : `${fmt(num(g.current))} / ${fmt(num(g.target))} ${esc(g.unit || '')}`}</p><p>${esc(g.notes || '')}</p><div class="actions">${btn('Edit / update', 'editGoal', g.id)}${btn('+ Linked task', 'addTask', g.id)}${btn('Delete', 'delGoal', g.id, 'danger')}</div></div>`).join('') || empty('No goals yet. Create your first goal.')}</div>`; }
function study() { let p = P(), s = p.sessions.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)); return `<div class="toolbar"><div><h1>Study & focus</h1><p class="muted">Track subjects, topics, PYQs, accuracy, time and study sessions.</p></div><div class="actions">${btn('+ Subject', 'addSubject')}${btn('+ Session', 'addSession', '', 'primary')}</div></div><div class="grid">${timerCard()}<div class="card"><h2>Subjects / activities</h2>${p.subjects.map(x => { let ss = p.sessions.filter(s => s.subject === x.id); return `<div class="item"><div class="body"><strong>${esc(x.name)}</strong><p class="small muted">${fmt(ss.reduce((a, s) => a + num(s.minutes), 0) / 60)} h · ${ss.reduce((a, s) => a + num(s.pyqs), 0)} PYQs</p></div><div class="actions">${btn('Edit', 'editSubject', x.id)}${btn('Delete', 'delSubject', x.id, 'danger')}</div></div>`; }).join('') || empty('Add any subject, course or activity.')}</div></div><div class="grid">${subjectReport(day, true)}${streakCard()}</div><div class="card"><h2>Session history</h2>${s.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Subject / topic</th><th>Minutes</th><th>PYQs</th><th>Correct / total</th><th>Notes</th><th></th></tr></thead><tbody>${s.map(x => `<tr><td>${pretty(x.date)}</td><td>${esc(labelFor(p.subjects, x.subject))} / ${esc(x.topic || '—')}</td><td>${fmt(num(x.minutes))}</td><td>${num(x.pyqs)}</td><td>${num(x.correct)} / ${num(x.questions)}</td><td style="white-space:normal;min-width:110px">${esc(x.notes || '')}</td><td>${btn('Edit', 'editSession', x.id)} ${btn('Delete', 'delSession', x.id, 'danger')}</td></tr>`).join('')}</tbody></table></div>` : empty('No study sessions recorded.')}</div>`; }
function metricInput(m, v) { return m.type === 'boolean' ? select('m_' + m.id, [['', 'Not recorded'], ['yes', 'Yes'], ['no', 'No']], v) : input('m_' + m.id, v, m.type === 'number' ? 'number' : m.type === 'time' ? 'time' : 'text', m.type === 'number' ? 'step="any"' : ''); }
function daily() { let p = P(), l = getLog(day), t = totals(day); return `<div class="toolbar"><div><h1>Daily check-in</h1><p class="muted">Track your own health, routines, productivity and reflections.</p></div><div style="max-width:180px"><label>Log date</label><input id="day" type="date" value="${day}"></div></div><div class="notice">Study recorded: <strong>${fmt(t.minutes / 60)} h</strong> · PYQs: <strong>${t.pyqs}</strong>. Add sessions separately to keep totals accurate.</div><form id="dailyForm" class="card"><div class="toolbar"><h2>Custom metrics</h2>${btn('+ Add metric', 'addMetric')}</div><div class="metricgrid">${p.metrics.map(m => `<div class="metric"><label>${esc(m.name)} ${m.unit ? '(' + esc(m.unit) + ')' : ''}</label>${metricInput(m, l.values[m.id] ?? '')}${m.target !== '' && m.direction !== 'none' ? `<p class="small muted">Target: ${m.direction === 'atmost' ? '≤' : '≥'} ${esc(m.target)} ${esc(m.unit)}</p>` : ''}</div>`).join('')}</div><div class="field" style="margin-top:16px"><label>Daily reflection / journal</label><textarea name="notes" placeholder="Wins, challenges, tomorrow's priorities...">${esc(l.notes || '')}</textarea></div><button class="btn primary" type="submit">Save daily log</button></form><div class="card" style="margin-top:16px"><h2>Recent check-ins</h2>${Object.keys(p.logs).sort().reverse().slice(0, 14).map(d => `<div class="item"><div class="body"><strong>${pretty(d)}</strong><div class="small muted">${Object.values(p.logs[d].values).filter(v => v !== '').length} metrics · ${esc((p.logs[d].notes || '').slice(0, 100))}</div></div>${btn('Open', 'openDay', d)}${btn('Delete', 'delLog', d, 'danger')}</div>`).join('') || empty('Nothing logged yet.')}</div>`; }
function metrics() { let p = P(), days = Array.from({ length: range }, (_, i) => dateShift(i - range + 1, day)); return `<div class="toolbar"><div><h1>Metric builder & trends</h1><p class="muted">Create any habit or measurement, in your own units.</p></div>${btn('+ Custom metric', 'addMetric', '', 'primary')}</div><div class="toolbar"><div class="actions">${[7, 14, 30].map(n => btn(n + ' days', 'range', String(n), range === n ? 'primary' : '')).join('')}</div><div style="max-width:180px"><input id="day" aria-label="Trend end date" type="date" value="${day}"></div></div><div class="grid">${p.metrics.map(m => { let a = days.map(d => getLog(d).values[m.id]).filter(v => v !== '' && v !== undefined), last = a.at(-1), numeric = m.type === 'number', avg = numeric && a.length ? fmt(a.reduce((s, v) => s + num(v), 0) / a.length) : '—'; let hit = numeric && m.target !== '' && m.direction !== 'none' ? a.filter(v => m.direction === 'atleast' ? num(v) >= num(m.target) : num(v) <= num(m.target)).length : null; return `<div class="card"><div class="toolbar"><h2>${esc(m.name)}</h2><div class="actions">${btn('Edit', 'editMetric', m.id)}${btn('Delete', 'delMetric', m.id, 'danger')}</div></div><div class="kpi">${last === undefined ? '—' : m.type === 'boolean' ? (last === 'yes' ? 'Yes' : 'No') : esc(last)} <span class="muted small">${esc(m.unit)}</span></div><div class="muted small">${a.length}/${range} days logged${numeric ? ' · average ' + avg : ''}${hit !== null ? ' · target met ' + hit + '/' + a.length + ' recorded days' : ''}${m.type === 'boolean' ? ' · yes ' + a.filter(x => x === 'yes').length + ' days' : ''}</div>${numeric && range <= 14 ? chart(days, d => Math.max(0, num(getLog(d).values[m.id])), m.unit || m.name) : ''}${numeric && range > 14 ? '<p class="small muted">Switch to 7 or 14 days for daily bar view.</p>' : ''}</div>`; }).join('') || empty('Add a metric to get started.')}</div><p class="small muted">Missing values show as zero-height bars; averages exclude missing entries. Negative measurements are not represented in the bar view.</p>`; }
function settings() { let p = P(); return `<div class="toolbar"><div><p class="eyebrow">YOUR WORKSPACE</p><h1>Settings</h1><p class="muted">Targets, security and control of your data.</p></div></div><div class="grid"><div class="card"><h2>Daily targets & streak rules</h2><form id="targetsForm">${field('Study minutes per day', input('minutes', p.dailyTargets.minutes, 'number', 'min="0" step="1" required'))}${field('PYQs per day', input('pyqs', p.dailyTargets.pyqs, 'number', 'min="0" step="1" required'))}${field('Minutes required for a study streak day', input('streak', p.dailyTargets.streak ?? 25, 'number', 'min="1" max="1440" step="1" required'))}<p class="small muted">Changing the streak threshold recalculates all past days. Rest days are not penalised by scores; a missed day ends the current study streak.</p><button class="btn primary">Save targets</button></form></div><div class="card"><h2>Account security</h2><p>${esc(account.email)}</p><p>Authenticator app (TOTP): <strong>${account.mfa ? 'Enabled' : 'Not enabled'}</strong></p>${account.mfa ? '<p class="small muted">Use your authenticator or one of your recovery codes when signing in.</p>' : btn('Enable authenticator', 'mfaSetup', '', 'primary')}<p class="small muted">Store your recovery codes offline. Email: ${account.verified?'Verified':'Not verified'}. ${account.email_enabled?'Verify your email to enable password recovery.':'Email delivery is not configured by this deployment.'}</p>${account.email_enabled&&!account.verified?btn('Verify email','verifyEmail','','primary'):''}<div class="actions">${btn('Change password','accountSecurity','password')}${btn('Sign out other devices','accountSecurity','revoke-sessions')}${account.mfa?btn('Disable MFA','accountSecurity','disable-mfa','danger'):''}${btn('Delete account','accountSecurity','delete','danger')}</div></div><div class="card"><h2>Workspaces</h2><p>Separate workspaces within your private account.</p>${field('Current workspace name', `<input id="rename" value="${esc(p.name)}">`)}<div class="actions">${btn('Rename', 'renameProfile')}${btn('New workspace', 'newProfile')}${btn('Delete current', 'deleteProfile', '', 'danger')}</div></div><div class="card"><h2>Backup & restore</h2><p>Export all workspaces or import an existing Dayline/Aevor JSON backup. Import replaces account data after confirmation.</p><div class="actions">${btn('Export JSON', 'export', '', 'primary')}${btn('Import JSON', 'import')}${btn('Export study CSV', 'csv')}${btn('Retry save', 'retrySave')}${btn('Reload server copy', 'reloadState')}</div><input id="fileInput" type="file" accept="application/json,.json" hidden></div><div class="card"><h2>Optional starter template</h2><p>Add editable study and career goals, or create your own from scratch.</p>${btn('Add study & career template', 'template')}</div><div class="card"><h2>Data & privacy</h2><p>Data is stored in your account on the server. Your device timezone is used for daily study summaries. Do not change timezone during an active session.</p><p class="small muted">No health device integration, automatic screen tracking or push notifications yet. Export backups regularly.</p></div></div>`; }
const navIcons = { Calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M7 3v4M17 3v4"/>', Learning:'<path d="M3 5h8v15H3zM13 5h8v15h-8z"/>', Habits:'<path d="M4 12l5 5L20 6"/>', Career:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V3h8v4M3 13h18"/>', Resources:'<path d="M4 3h12l4 4v14H4zM8 12h8M8 16h8"/>', Finances: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>', Analytics: '<path d="M3 3v18h18M6 16l5-6 4 3 5-7"/>', Dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', Tasks: '<path d="M9 6h12M9 12h12M9 18h12M3 6l1 1 2-3M3 12l1 1 2-3M3 18l1 1 2-3"/>', Goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>', 'Study & focus': '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6M12 2v3"/>', 'Daily log': '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>', Metrics: '<path d="M4 19V5M4 19h16M8 15v-4M12 15V7M16 15V9M20 15V4"/>', Settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>' };
function render() { if (!db)
    return; let p = P(); $('profileSelect').innerHTML = db.profiles.map(x => `<option value="${esc(x.id)}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join(''); $('nav').innerHTML = tabs.map(x => `<button data-action="nav" data-id="${esc(x)}" class="${x === tab ? 'active' : ''}" ${x === tab ? 'aria-current="page"' : ''}><span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${navIcons[x]}</svg></span>${x}</button>`).join(''); $('currentTab').textContent = tab; $('main').innerHTML = ({ Dashboard: dashboard, Tasks: tasks, Goals: goals, 'Study & focus': study, 'Daily log': daily, Metrics: metrics, Finances: ()=>financeView()+product.savings(), Calendar:product.calendar, Learning:product.learning, Habits:product.habits, Career:product.career, Resources:product.resources, Analytics: analyticsView, Settings: settings }[tab])() + `<div class="footer">Aevor · Your time, your progress · ${esc(p.name)} · v1.0</div>`; tick(); }
function modal(title, body, fn) { let el = $('modal'); el.innerHTML = `<div class="toolbar"><h2>${title}</h2><button class="btn sm" type="button" id="closeModal">Close</button></div><form id="modalForm">${body}<div class="actions"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" id="cancelModal">Cancel</button></div></form>`; el.showModal(); $('closeModal').onclick = $('cancelModal').onclick = () => el.close(); $('modalForm').onsubmit = e => { e.preventDefault(); let data = Object.fromEntries(new FormData(e.target)); if (fn(data) !== false) {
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
function editSession(id, preset = {}) { let p = P(), s = p.sessions.find(x => x.id === id) || { date: day, subject: '', topic: '', minutes: 30, pyqs: 0, questions: 0, correct: 0, notes: '', ...preset }; modal(id ? 'Edit session' : 'Log study session', `<div class="formgrid">${field('Date', input('date', s.date, 'date', 'required'))}${field('Subject', select('subject', [['', 'General'], ...p.subjects.map(x => [x.id, x.name])], s.subject))}${field('Topic', input('topic', s.topic))}${field('Study minutes', input('minutes', s.minutes, 'number', 'min="0" step="any" required'))}${field('PYQs solved', input('pyqs', s.pyqs, 'number', 'min="0" step="1" required'))}${field('All questions attempted (including PYQs)', input('questions', s.questions, 'number', 'min="0" step="1" required'))}${field('Correct answers', input('correct', s.correct, 'number', 'min="0" step="1" required'))}</div>` + field('Notes / mistakes', `<textarea name="notes">${esc(s.notes)}</textarea>`), d => { if (num(d.correct) > num(d.questions) || num(d.pyqs) > num(d.questions)) {
    toast('Correct answers and PYQs cannot exceed all questions attempted.');
    return false;
} Object.assign(s, d, { id: id || uid(), minutes: num(d.minutes), pyqs: num(d.pyqs), questions: num(d.questions), correct: num(d.correct) }); if (!id)
    p.sessions.push(s); }); }
function editMetric(id) { let p = P(), m = p.metrics.find(x => x.id === id) || { name: '', unit: '', type: 'number', target: '', direction: 'none' }; modal(id ? 'Edit metric' : 'New custom metric', field('Metric name', input('name', m.name, 'text', 'required')) + `<div class="formgrid">${field('Measurement type', select('type', [['number', 'Number'], ['time', 'Clock time'], ['boolean', 'Yes / no habit'], ['text', 'Text']], m.type))}${field('Unit', input('unit', m.unit, 'text', 'placeholder="kg, minutes, pages..."'))}${field('Numeric target (optional)', input('target', m.target, 'number', 'step="any"'))}${field('Target direction', select('direction', [['none', 'No target'], ['atleast', 'At least'], ['atmost', 'At most']], m.direction))}</div><p class="muted small">Changing a metric type with existing entries is disabled. Create another metric instead.</p>`, d => { if (!d.name.trim())
    return false; if (id && d.type !== m.type && Object.values(p.logs).some(l => l.values[id] !== undefined)) {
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
    case 'nav':
        if(!tabs.includes(id))break;
        tab = id;
        render();
        window.scrollTo(0,0);
        break;
    case 'filter':
        taskFilter = id;
        render();
        break;
    case 'goDaily':
        tab = 'Daily log';
        render();
        break;
    case 'addTask':
        editTask('', id);
        break;
    case 'editTask':
        editTask(id);
        break;
    case 'toggleTask': {
        let t = p.tasks.find(t => t.id === id);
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
        if (confirm('Delete metric and all its historical values?')) {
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
            p.timer = newTimer();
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
    case 'newProfile':
        newProfile();
        break;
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
        download('aevor-study-' + today() + '.csv', [['Date', 'Subject', 'Topic', 'Minutes', 'PYQs', 'All questions', 'Correct', 'Notes'], ...p.sessions.map(s => [s.date, labelFor(p.subjects, s.subject), s.topic, s.minutes, s.pyqs, s.questions, s.correct, s.notes])].map(r => r.map(q).join(',')).join('\n'), 'text/csv');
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
document.addEventListener('change', async (e) => { let t = e.target; if(t.id==='financeMonth'&&t.value){setMonth(t.value);return} if (['timerSubject', 'timerTopic', 'timerMode', 'timerDuration'].includes(t.id)) {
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
        if (confirm('Replace all account workspaces with this backup?')) {
            await pendingSave; if(dirty)throw Error('Resolve unsaved changes before importing');
            x.profiles.forEach(p => p.timer = newTimer());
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
document.addEventListener('submit', e => { if (e.target.id === 'dailyForm') {
    e.preventDefault();
    let d = Object.fromEntries(new FormData(e.target));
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
    return; const t = T(); t.subject = $('timerSubject').value; t.topic = $('timerTopic').value; t.mode = $('timerMode').value; t.duration = Math.max(1, Math.min(480, Number($('timerDuration').value) || 25)) * 60000; }
function timerCard() { const t = T(), active = timerActive(), locked = active ? 'disabled' : '', remaining = t.mode === 'countdown' ? Math.max(0, t.duration - elapsed(t)) : elapsed(t); return `<div class="card timer-card"><div class="toolbar"><h2>Focus session</h2><span class="timer-state">${t.started !== null ? 'Running' : active ? 'Paused' : 'Ready'}</span></div><div class="timer" id="clock" role="timer">${clock(remaining)}</div><div class="formgrid">${field('Timer mode', `<select id="timerMode" ${locked}><option value="stopwatch" ${t.mode === 'stopwatch' ? 'selected' : ''}>Stopwatch</option><option value="countdown" ${t.mode === 'countdown' ? 'selected' : ''}>Countdown</option></select>`)}<div ${t.mode === 'countdown' ? '' : 'hidden'}>${field('Duration (minutes)', `<input id="timerDuration" type="number" min="1" max="480" value="${t.duration / 60000}" ${locked}>`)}</div></div>${field('Subject', `<select id="timerSubject" ${locked}><option value="">Choose subject</option>${P().subjects.map(x => `<option value="${esc(x.id)}" ${x.id === t.subject ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)}${field('Topic (optional)', `<input id="timerTopic" maxlength="200" value="${esc(t.topic)}" ${locked} placeholder="e.g. Probability distributions">`)}<div class="actions">${btn(t.started !== null ? 'Pause' : active ? 'Resume' : 'Start focus', 'timerToggle', '', 'primary')}${btn('Finish & log', 'timerSave')}${btn('Discard', 'timerReset', '', 'danger')}</div><p class="small muted">Paused time is excluded. Finish to add the exact time to your daily subject totals. Countdown sessions finish automatically while open or on your next visit.</p></div>`; }
function toggleTimer() { const t = T(); if (t.started !== null) {
    pause(t);
    update();
    return;
} if (!t.subject || !P().subjects.some(s => s.id === t.subject)) {
    toast('Create or select a subject first.');
    return;
} t.started = Date.now(); update(); }
function finishTimer(automatic = false) { const t = T(); if (!timerActive()) {
    toast('Start a focus session first.');
    return;
} pause(t); const days = splitSegments(t.segments); if (!Object.keys(days).length) {
    toast('No elapsed study time yet.');
    P().timer = newTimer();
    update();
    return;
} for (const [date, ms] of Object.entries(days)) {
    P().sessions.push({ id: uid(), date, subject: t.subject, topic: t.topic, minutes: ms / 60000, pyqs: 0, questions: 0, correct: 0, notes: '', source: t.mode });
} const total = Object.values(days).reduce((a, b) => a + b, 0); P().timer = { ...newTimer(), subject: t.subject, mode: t.mode, duration: t.duration }; save(); if (!automatic || (['Dashboard', 'Study & focus'].includes(tab) && !$('modal').open))
    render(); toast(`Focus saved · ${clock(total)}`); }
let lastRoutineDay='';
function tick() { if (!db || !account)
    return; if(lastRoutineDay!==today()){lastRoutineDay=today();if(materialize(P(),today()))save();} const t = T(), ms = elapsed(t); if (t.started !== null && t.mode === 'countdown' && ms >= t.duration) {
    finishTimer(true);
    return;
} const display = t.mode === 'countdown' ? Math.max(0, t.duration - ms) : ms; const el = $('clock'); if (el)
    el.textContent = clock(display); const mini = $('miniTimer'); mini.hidden = !timerActive(); mini.textContent = (t.started === null ? 'Paused · ' : 'Focus · ') + clock(display); }
setInterval(tick, 250);
function subjectReport(d, withDate = false) { const by = new Map(); for (const s of P().sessions.filter(s => s.date === d)) {
    const k = s.subject || '';
    const row = by.get(k) || { minutes: 0, pyqs: 0 };
    row.minutes += num(s.minutes);
    row.pyqs += num(s.pyqs);
    by.set(k, row);
} const total = [...by.values()].reduce((a, b) => a + b.minutes, 0); const rows = [...by].sort((a, b) => b[1].minutes - a[1].minutes); return `<div class="card"><div class="toolbar"><div><p class="eyebrow">DAILY BREAKDOWN</p><h2>Time by subject</h2></div>${withDate ? `<input id="day" aria-label="Report date" type="date" value="${esc(d)}" style="width:145px">` : `<span class="small muted">${pretty(d)}</span>`}</div><div class="kpi">${clock(total * 60000 + 0.00001)}</div><p class="muted small">Total recorded study time</p>${rows.map(([id, r]) => `<div class="subject-row"><div class="subject-label"><strong>${esc(labelFor(P().subjects, id))}</strong><span>${clock(r.minutes * 60000 + 0.00001)} · ${r.pyqs} PYQs</span></div>${bar(pct(r.minutes, total))}</div>`).join('') || empty('Your finished focus sessions will appear here.')}${btn('Start focus', 'nav', 'Study & focus', 'primary')}</div>`; }
function streakCard() { const daily = {}; for (const s of P().sessions)
    daily[s.date] = (daily[s.date] || 0) + num(s.minutes); const threshold = num(P().dailyTargets.streak) || 25; const stats = streakStats(daily, threshold, today()); const days = Array.from({ length: 28 }, (_, i) => dateShift(i - 27)); return `<div class="card streak-card"><div><p class="eyebrow">CONSISTENCY</p><h2>Study streak</h2><div class="streak-number">${stats.current} <span class="muted" style="font-size:16px;letter-spacing:0">${stats.current === 1 ? 'day' : 'days'}</span></div><p class="small muted">Best: ${stats.best} days · ${threshold} min/day to qualify</p></div><div class="heatmap" aria-label="Last 28 days of study">${days.map(d => `<div class="heat-cell ${daily[d] >= threshold ? 'met' : ''}" title="${d}: ${fmt(daily[d] || 0)} min">${Number(d.slice(-2))}</div>`).join('')}</div><p class="small muted">${stats.qualifiedToday ? 'Today qualifies. Well done.' : 'Today: ' + fmt(daily[today()] || 0) + ' / ' + threshold + ' min'}. A streak remains active until a full day is missed.</p>${btn('Edit streak rule', 'nav', 'Settings')}</div>`; }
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
 const el=$('modal');el.innerHTML=`<div class="toolbar"><h2>Verify your email</h2><button class="btn sm" id="emailClose">Close</button></div><p>Request a single-use token sent to ${esc(account.email)}. Copy it here within 30 minutes.</p><button class="btn" id="emailSend">Send token</button><form id="emailVerifyForm" class="section-gap">${field('Verification token',input('token','','text','required maxlength="128"'))}<p id="emailStatus" role="status" class="muted"></p><button class="btn primary">Verify</button></form>`;el.showModal();$('emailClose').onclick=()=>el.close();$('emailSend').onclick=async()=>{const b=$('emailSend');b.disabled=true;try{await api('/email/verify/request','POST');$('emailStatus').textContent='Token sent. Check your inbox.'}catch(e){$('emailStatus').textContent=e.message}finally{b.disabled=false}};$('emailVerifyForm').onsubmit=async e=>{e.preventDefault();try{account=await api('/email/verify/confirm','POST',Object.fromEntries(new FormData(e.target)));el.close();render();toast('Email verified.')}catch(e){$('emailStatus').textContent=e.message}};
}
function resetDialog(){const el=$('modal');el.innerHTML=`<div class="toolbar"><h2>Reset password</h2><button class="btn sm" id="resetClose">Close</button></div><p>Available only to verified email accounts. Authenticator protection stays enabled.</p><form id="resetRequest">${field('Email',input('email',$('email').value,'email','required'))}<button class="btn">Send reset token</button></form><form id="resetConfirm" class="section-gap">${field('Reset token',input('token','','text','required maxlength="128"'))}${field('New password',input('password','','password','required minlength="12" autocomplete="new-password"'))}<button class="btn primary">Reset password</button></form><p id="resetStatus" role="status" class="muted"></p>`;el.showModal();$('resetClose').onclick=()=>el.close();$('resetRequest').onsubmit=async e=>{e.preventDefault();try{await api('/email/reset/request','POST',Object.fromEntries(new FormData(e.target)));$('resetStatus').textContent='If this email is verified, a token will be sent.'}catch(e){$('resetStatus').textContent=e.message}};$('resetConfirm').onsubmit=async e=>{e.preventDefault();try{await api('/email/reset/confirm','POST',Object.fromEntries(new FormData(e.target)));el.close();toast('Password reset. Sign in with your new password.')}catch(e){$('resetStatus').textContent=e.message}}}
$('forgotPassword').onclick=resetDialog;
api('/config').then(c=>{$('forgotPassword').hidden=!c.email_enabled}).catch(()=>{});
async function accountDialog(action){
    if(action==='delete'&&!confirm('Permanently delete your account and all workspaces? Export a backup first.'))return;
    const el=$('modal');const title={password:'Change password','revoke-sessions':'Sign out other devices','disable-mfa':'Disable authenticator',delete:'Delete account'}[action];
    el.innerHTML=`<div class="toolbar"><h2>${title}</h2><button class="btn sm" id="accountClose">Close</button></div><form id="accountAction"><p class="muted">Confirm your identity. This action revokes other sessions.</p>${field('Current password',input('password','','password','required autocomplete="current-password"'))}${account.mfa?field('Fresh authenticator or recovery code',input('code','','text','required autocomplete="one-time-code"')):''}${action==='password'?field('New password',input('new_password','','password','required minlength="12" autocomplete="new-password"')):''}<p role="alert" class="error" id="accountError"></p><button class="btn ${action==='delete'?'danger':'primary'}">Confirm</button></form>`;
    el.showModal();$('accountClose').onclick=()=>el.close();$('accountAction').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{await pendingSave;if(dirty)throw Error('Save or export unsaved changes first.');const r=await api('/account/'+action,'POST',Object.fromEntries(new FormData(e.target)));el.close();if(action==='delete'){showAuth();toast('Account deleted.');}else{account=r;render();toast('Account updated.')}}catch(err){$('accountError').textContent=err.message;b.disabled=false}};
}
let registering = false;
function authMode() { $('authTitle').textContent = registering ? 'Create your workspace' : 'Welcome back'; $('authSubtitle').textContent = registering ? 'Start with a private account.' : 'Sign in to continue to Aevor.'; $('nameField').hidden = !registering; $('authName').required = registering; $('password').minLength = registering ? 12 : 1; $('password').autocomplete = registering ? 'new-password' : 'current-password'; $('authSubmit').textContent = registering ? 'Create account' : 'Sign in'; $('authSwitch').textContent = registering ? 'Already have an account? Sign in' : 'New to Aevor? Create an account'; $('authError').textContent = ''; $('codeField').hidden = true; $('authCode').value = ''; }
$('authSwitch').onclick = () => { registering = !registering; authMode(); };
async function enter(user) { const state = await api('/state'); account = user; revision = state.revision; blocked = false; dirty = false; tab = 'Dashboard'; day = today(); db = state.data; if (!db) {
    const p = fresh(user.name + '’s workspace');
    db = { version: 1, active: p.id, profiles: [p] };
    save();
} if(materialize(P(),today())) save(); $('loading').hidden=true; $('auth').hidden = true; $('app').hidden = false; $('accountName').textContent = user.name; $('accountEmail').textContent = user.email; $('avatar').textContent = user.name.slice(0, 1).toUpperCase(); render(); }
function showAuth() { $('loading').hidden=true; account = null; db = null; $('app').hidden = true; $('auth').hidden = false; registering = false; authMode(); }
$('authForm').onsubmit = async (e) => { e.preventDefault(); $('authSubmit').disabled = true; $('authError').textContent = ''; try {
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
    $('authSubmit').disabled = false;
} };
$('logout').onclick = async () => { try {
    await pendingSave;
    if (dirty) {
        toast('Export or retry unsaved changes before signing out.');
        return;
    }
    await api('/logout', 'POST');
    showAuth();
}
catch (e) {
    toast(e.message);
} };
$('profileSelect').onchange = e => { if (timerActive()) {
    toast('Finish or discard your active session first.');
    render();
    return;
} db.active = e.target.value; materialize(P(),today()); update(); };
$('newProfile').onclick = newProfile;
const {financeView,analyticsView,financeAction,setMonth,setRange}=createAnalyticsViews({P,today,uid,esc,fmt,num,pct,field,input,select,btn,empty,bar,chart,dateShift,totals,getLog,labelFor,streakCard,modal,toast,update,render,remove,download,$});
const product=createProductViews({P,today,uid,esc,field,input,select,btn,empty,bar,pct,modal,toast,update,render,remove,labelFor,dateShift});
(async () => { try {
    const user = await api('/me');
    await enter(user);
}
catch (e) {
    showAuth();
    if (e.status !== 401)
        $('authError').textContent = e.message;
} })();
