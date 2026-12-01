// Pure calendar and routine operations. No background job needed: dates are materialised on demand.
export function monthShift(month,n){const [y,m]=month.split('-').map(Number);const d=new Date(Date.UTC(y,m-1+n,1));return d.toISOString().slice(0,7)}
export function monthDays(month){const [y,m]=month.split('-').map(Number);return Array.from({length:new Date(Date.UTC(y,m,0)).getUTCDate()},(_,i)=>`${month}-${String(i+1).padStart(2,'0')}`)}
export function occurrences(r,day){if(day<r.start||(r.end&&day>r.end))return false;const n=(Date.parse(day)-Date.parse(r.start))/86400000;return r.frequency==='daily'||(r.frequency==='weekly'&&n%7===0)}
export function routineTask(r,day){return {id:`${r.id}-${day}`,name:r.name,due:day,priority:r.priority||'Medium',status:'To do',goal:'',notes:r.notes||'',routine:r.id,completed:''}}
export function materialize(p,day){let count=0;const ids=new Set(p.tasks.map(t=>t.id));for(const r of p.routines||[]){const t=routineTask(r,day);if(occurrences(r,day)&&!ids.has(t.id)){p.tasks.push(t);ids.add(t.id);count++}}return count}
export function safeUrl(s){if(!s)return '';try{const u=new URL(s);return ['https:','http:'].includes(u.protocol)?u.href:''}catch{return ''}}
