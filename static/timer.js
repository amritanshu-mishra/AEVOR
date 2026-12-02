// Pure time-domain functions. Time is measured in milliseconds, not UI ticks.
export const newTimer=()=>({mode:'stopwatch',duration:25*60000,subject:'',topic:'',started:null,segments:[]});
export const elapsed=(t,now=Date.now())=>t.segments.reduce((a,[s,e])=>a+Math.max(0,e-s),0)+(t.started===null?0:Math.max(0,now-t.started));
export function pause(t,now=Date.now()){
  if(t.started===null)return;
  const past=elapsed({...t,started:null},now);
  const end=t.mode==='countdown'?Math.min(now,t.started+Math.max(0,t.duration-past)):now;
  if(end>t.started)t.segments.push([t.started,end]);t.started=null;
}
export function localDay(ms){const d=new Date(ms);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
export function splitSegments(segments,rollover=0){
  const totals={};
  for(const [start,end] of segments){let p=start;while(p<end){const d=new Date(p);const label=new Date(p);if(label.getHours()<rollover)label.setDate(label.getDate()-1);d.setHours(rollover,0,0,0);if(d.getTime()<=p)d.setDate(d.getDate()+1);const stop=Math.min(end,d.getTime());if(stop<=p)break;const day=localDay(label.getTime());totals[day]=(totals[day]||0)+(stop-p);p=stop;}}
  return totals;
}
export function streakStats(daily,threshold,today){
  const shift=(date,n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+n);return localDay(d.getTime());};
  const qualifying=Object.keys(daily).filter(d=>d<=today&&daily[d]>=threshold).sort();const set=new Set(qualifying);
  let best=0,run=0,prev='';for(const d of qualifying){run=prev&&shift(prev,1)===d?run+1:1;best=Math.max(best,run);prev=d;}
  let cursor=set.has(today)?today:shift(today,-1),current=0;while(set.has(cursor)){current++;cursor=shift(cursor,-1);}
  return {current,best,qualifiedToday:set.has(today),qualifying};
}
export function clock(ms){let n=Math.max(0,Math.floor(ms/1000));return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');}
