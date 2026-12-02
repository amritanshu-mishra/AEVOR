export const defaults=Object.freeze({theme:'forest',timerStyle:'digital',maxMinutes:480,weekStart:'monday',rollover:0,seconds:true,awake:false,soundEffects:true,endSound:'chime',quote:false,caring:false,garden:true,nickname:'',avatar:'',template:'blank',sharePresence:false,shareSubject:false,nightStatus:false,friendAlerts:false});
export const themes=['forest','ocean','lavender','sand','midnight','system'];
export function preferences(profile){return {...defaults,...(profile?.preferences||{})};}
export function effectiveTheme(p, dark=matchMedia('(prefers-color-scheme: dark)').matches){return p.theme==='system'?(dark?'midnight':'forest'):p.theme;}
export function studyDay(ms,rollover=0){const d=new Date(ms);if(d.getHours()<rollover)d.setDate(d.getDate()-1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
export function duration(minutes,seconds=true){let s=Math.max(0,Math.round(minutes*60));return `${Math.floor(s/3600)}h ${Math.floor(s/60)%60}m${seconds?' '+s%60+'s':''}`;}
export function colorFor(id){const colors=['#3e806d','#667dbe','#bd8554','#9a70ae','#428eae','#b96a80','#7b894a','#8a7566'];let h=0;for(const c of String(id))h=(h*31+c.charCodeAt(0))>>>0;return colors[h%colors.length];}
