import { tr } from '../i18n';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Manette servie sur le Wi-Fi et ouverte dans le navigateur d'un téléphone (QR code). Aucune ressource externe.
 * L'état complet des boutons part à chaque changement, un envoi à la fois : un message perdu ne laisse rien d'enfoncé.
 */
export function padPageHtml(game: string): string {
  const L = { title: tr("Manette · {0}", [game]), player: tr("Joueur"), off: tr("Le jeu ne répond plus : même Wi-Fi ? jeu toujours ouvert ?") };
  const btn = (k: string, label: string, cls = '') => `<div class="b ${cls}" data-k="${k}">${label}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover"><meta name="theme-color" content="#0b0b0f"><title>${esc(L.title)}</title><style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;touch-action:none;user-select:none;-webkit-user-select:none}html,body{height:100%;margin:0;overflow:hidden}
body{font:700 16px system-ui,Roboto,sans-serif;background:#0b0b0f;color:#f2f2f7;display:grid;grid-template-rows:auto 1fr auto;padding:12px max(14px,env(safe-area-inset-left)) 16px}
.top{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}.top span{font-size:.82rem;color:#a1a1b3}.top button{width:40px;height:40px;border:1px solid #2c2c3a;border-radius:12px;background:#1a1a24;color:inherit;font:inherit}.top button.on{background:#7c5cff}
.err{color:#ff8a8a!important}.mid{display:grid;grid-template-columns:1fr 1fr;align-items:center;justify-items:center;gap:12px}
.pad{position:relative;width:min(42vw,62vh,230px);aspect-ratio:1}.b{display:grid;place-items:center;background:#1a1a24;border:1px solid #2c2c3a;color:#f2f2f7}.b.on{background:#7c5cff}
#cross{border-radius:50%;background:#14141c}#cross .b{position:absolute;width:34%;height:34%;border-radius:12px;pointer-events:none}
#cross [data-k=up]{left:33%;top:2%}#cross [data-k=down]{left:33%;bottom:2%}#cross [data-k=left]{left:2%;top:33%}#cross [data-k=right]{right:2%;top:33%}
#abxy .b{position:absolute;width:37%;height:37%;border-radius:50%;font-size:1.25rem}#abxy [data-k=x]{left:31.5%;top:0}#abxy [data-k=b]{left:31.5%;bottom:0}#abxy [data-k=y]{left:0;top:31.5%}#abxy [data-k=a]{right:0;top:31.5%}
.low{display:grid;grid-template-columns:1.3fr 1fr 1fr 1.3fr;gap:10px}.low .b{height:54px;border-radius:14px;font-size:.85rem}
@media(orientation:portrait){.mid{align-content:end;padding-bottom:8vh}}</style></head><body>
<div class="top"><span id="s">${esc(L.player)}</span>${[1, 2, 3, 4].map((n) => `<button data-j="${n - 1}">${n}</button>`).join('')}</div>
<div class="mid"><div class="pad" id="cross">${btn('up', '▲')}${btn('left', '◀')}${btn('right', '▶')}${btn('down', '▼')}</div><div class="pad" id="abxy">${btn('x', 'X')}${btn('y', 'Y')}${btn('a', 'A')}${btn('b', 'B')}</div></div>
<div class="low">${btn('l', 'L')}${btn('select', 'SELECT')}${btn('start', 'START')}${btn('r', 'R')}</div>
<script>
var K=['b','y','select','start','up','down','left','right','a','x','l','r'],S=document.getElementById('s'),cross=document.getElementById('cross'),J=1,mask=0,sent=-1,n=Date.now(),busy=false,id=Math.random().toString(36).slice(2,12),OFF=${JSON.stringify(L.off)},NAME=${JSON.stringify(L.player)};
try{J=+(localStorage.j||1)}catch(e){}
function player(){document.querySelectorAll('[data-j]').forEach(function(b){b.className=+b.getAttribute('data-j')===J?'on':''})}
document.querySelectorAll('[data-j]').forEach(function(b){b.addEventListener('pointerdown',function(){J=+b.getAttribute('data-j');try{localStorage.j=J}catch(e){}player();sent=-1;push()})});player();
function push(){if(busy||mask===sent)return;busy=true;var m=mask,t=new AbortController(),k=setTimeout(function(){t.abort()},1500);
fetch(location.pathname+location.search,{method:'POST',body:new URLSearchParams({p:id,n:++n,j:J,m:m}),signal:t.signal}).then(function(r){if(!r.ok)throw 0;sent=m;S.textContent=NAME;S.className=''}).catch(function(){sent=-1;S.textContent=OFF;S.className='err'}).then(function(){clearTimeout(k);busy=false;if(mask!==sent)setTimeout(push,sent===m?0:500)})}
var P={};
function keys(e){var t=document.elementFromPoint(e.clientX,e.clientY),out=[],r=cross.getBoundingClientRect();
if(P[e.pointerId]&&P[e.pointerId].cross||t&&t.closest('#cross')){var x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5,d=Math.hypot(x,y);if(d>.09){var a=Math.atan2(y,x)/Math.PI*8;if(a>-3&&a<3)out.push('right');if(a>5||a<-5)out.push('left');if(a>1&&a<7)out.push('down');if(a<-1&&a>-7)out.push('up')}return{cross:1,k:out}}
t=t&&t.closest('[data-k]');return{k:t?[t.getAttribute('data-k')]:[]}}
function draw(){var m=0;for(var i in P)P[i].k.forEach(function(k){m|=1<<K.indexOf(k)});if(m===mask)return;if(m&~mask&&navigator.vibrate)navigator.vibrate(8);mask=m;document.querySelectorAll('[data-k]').forEach(function(b){b.classList.toggle('on',!!(m>>K.indexOf(b.getAttribute('data-k'))&1))});push()}
addEventListener('pointerdown',function(e){if(e.target.closest('[data-j]'))return;e.preventDefault();P[e.pointerId]={k:[]};P[e.pointerId]=keys(e);draw()});
addEventListener('pointermove',function(e){if(P[e.pointerId]){P[e.pointerId]=keys(e);draw()}});
['pointerup','pointercancel'].forEach(function(t){addEventListener(t,function(e){delete P[e.pointerId];draw()})});
addEventListener('contextmenu',function(e){e.preventDefault()});
document.addEventListener('visibilitychange',function(){if(document.hidden){P={};draw()}else{sent=-1;push()}});
setInterval(function(){if(mask){sent=-1;push()}},1500);push();
if(navigator.wakeLock)navigator.wakeLock.request('screen').catch(function(){});
</script></body></html>`;
}
