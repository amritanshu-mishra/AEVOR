// Original procedural ambience, no third-party recordings or compositions.
let context,source,gain,kind='off';
function audio(){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Audio is unavailable in this browser.');return context||=new C();}
export async function ambience(next,volume=.3){stopAmbience();if(next==='off')return;const c=audio();await c.resume();if(c.state!=='running')throw Error('Tap play again to allow audio.');const len=c.sampleRate*8,b=c.createBuffer(1,len,c.sampleRate),data=b.getChannelData(0);let brown=0;for(let i=0;i<len;i++){const white=Math.random()*2-1;brown=(brown+.025*white)/1.025;const wave=.6+.4*Math.sin(2*Math.PI*i/len);data[i]=next==='brown'?brown*4:next==='ocean'?brown*3*wave:next==='rain'?white*.22+brown*.5:white*.28;} // Crossfade ends for a smooth loop.
const fade=Math.floor(c.sampleRate*.03);for(let i=0;i<fade;i++){data[i]*=i/fade;data[len-1-i]*=i/fade;}
source=c.createBufferSource();source.buffer=b;source.loop=true;gain=c.createGain();gain.gain.value=Math.max(0,Math.min(1,volume))*.45;const filter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=next==='rain'?2600:next==='white'?8000:600;source.connect(filter).connect(gain).connect(c.destination);source.start();kind=next;}
export function stopAmbience(){if(source){try{source.stop();source.disconnect();}catch{}source=null;}kind='off';}
export function setVolume(v){if(gain&&context)gain.gain.setTargetAtTime(Math.max(0,Math.min(1,v))*.45,context.currentTime,.05);}
export function currentSound(){return kind;}
export async function chime(){const c=audio();if(c.state!=='running')return;for(const [i,hz] of [523.25,659.25,783.99].entries()){const o=c.createOscillator(),g=c.createGain(),t=c.currentTime+i*.14;o.frequency.value=hz;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.07,t+.03);g.gain.exponentialRampToValueAtTime(.0001,t+.35);o.connect(g).connect(c.destination);o.start(t);o.stop(t+.36);}}
export async function armAudio(){try{await audio().resume();}catch{}}
let lock=null,pending=false;
export async function wakeScreen(wanted){if(!wanted){if(lock){const old=lock;lock=null;await old.release().catch(()=>{});}return;}if(lock||pending||!navigator.wakeLock||document.visibilityState!=='visible')return;pending=true;try{lock=await navigator.wakeLock.request('screen');lock.addEventListener('release',()=>{lock=null;});}catch{}finally{pending=false;}}
