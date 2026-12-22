import { tr } from '../i18n';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Télécommande servie par la TV et ouverte dans le navigateur du téléphone (QR code) : croix directionnelle,
 * OK, retour, lecture / pause, saut ±10 s, recherche et saisie de texte. Aucune ressource externe.
 */
export function remotePageHtml(deviceName: string): string {
  const L = {
    title: tr("Télécommande · {0}", [deviceName]),
    back: tr("Retour"),
    home: tr("Accueil"),
    play: tr("Lecture / pause"),
    rew: tr("−10 s"),
    ffw: tr("+10 s"),
    search: tr("Rechercher"),
    type: tr("Taper du texte sur la TV"),
    send: tr("Envoyer"),
    off: tr("TV injoignable : vérifie que l'app est ouverte et sur le même Wi-Fi"),
    idle: tr("Rien en lecture"),
    up: tr("Haut"), down: tr("Bas"), left: tr("Gauche"), right: tr("Droite"),
  };
  return `<!doctype html><html lang="${esc((typeof document !== 'undefined' && document.documentElement.lang) || 'fr')}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><meta name="theme-color" content="#0b0b0f">
<title>${esc(L.title)}</title><style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{height:100%}
body{margin:0;font:16px/1.4 system-ui,-apple-system,Roboto,sans-serif;background:#0b0b0f;color:#f2f2f7;display:flex;flex-direction:column;align-items:center;padding:18px 18px 28px;user-select:none;-webkit-user-select:none}
.top{width:100%;max-width:380px;display:flex;align-items:center;gap:12px}.logo{width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#7c5cff,#2fb5ff);display:grid;place-items:center;font-weight:900;font-size:1.3rem;flex:none}
.now{min-width:0}.now b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.now span{font-size:.8rem;color:#a1a1b3}
.err{color:#ff8a8a}
.pad{position:relative;width:min(78vw,300px);aspect-ratio:1;border-radius:50%;background:#1a1a24;border:1px solid #2c2c3a;margin:28px 0 22px}
.pad button{position:absolute;border:0;background:transparent;color:#f2f2f7;display:grid;place-items:center}
.pad .u,.pad .d{left:33%;width:34%;height:33%}.pad .u{top:0}.pad .d{bottom:0}.pad .l,.pad .r{top:33%;height:34%;width:33%}.pad .l{left:0}.pad .r{right:0}
.pad .ok{left:31%;top:31%;width:38%;height:38%;border-radius:50%;background:#7c5cff;font-weight:900;font-size:1.15rem;box-shadow:0 8px 24px rgba(124,92,255,.35)}
.pad button:active{opacity:.55}.pad .ok:active{transform:scale(.95)}
.row{width:100%;max-width:380px;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:12px}
.row button{height:58px;border:0;border-radius:16px;background:#1a1a24;color:#f2f2f7;font:inherit;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px}
.row button:active{background:#2c2c3a}.row .pp{background:#f2f2f7;color:#0b0b0f}
svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
form{width:100%;max-width:380px;display:flex;gap:10px;margin-top:22px}
input{flex:1;min-width:0;font:inherit;color:inherit;background:#1a1a24;border:1px solid #2c2c3a;border-radius:14px;padding:14px}
form button{border:0;border-radius:14px;padding:0 18px;background:#7c5cff;color:#fff;font:inherit;font-weight:800}
</style></head><body>
<div class="top"><div class="logo">D</div><div class="now"><b id="t">${esc(deviceName)}</b><span id="s">${esc(L.idle)}</span></div></div>
<div class="pad">
<button class="u" data-k="up" aria-label="${esc(L.up)}"><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>
<button class="l" data-k="left" aria-label="${esc(L.left)}"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
<button class="ok" data-k="ok">OK</button>
<button class="r" data-k="right" aria-label="${esc(L.right)}"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>
<button class="d" data-k="down" aria-label="${esc(L.down)}"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button>
</div>
<div class="row">
<button data-k="back" aria-label="${esc(L.back)}"><svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button>
<button data-k="home" aria-label="${esc(L.home)}"><svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z"/></svg></button>
<button data-k="search" aria-label="${esc(L.search)}"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></button>
<button data-k="rew" aria-label="${esc(L.rew)}">${esc(L.rew)}</button>
<button class="pp" data-k="playpause" aria-label="${esc(L.play)}"><svg viewBox="0 0 24 24"><path d="M5 5v14l8-7Z" fill="currentColor"/><path d="M16 6v12M20 6v12"/></svg></button>
<button data-k="ffw" aria-label="${esc(L.ffw)}">${esc(L.ffw)}</button>
</div>
<form id="f"><input id="q" placeholder="${esc(L.type)}" autocomplete="off" autocapitalize="off"><button>${esc(L.send)}</button></form>
<script>
var q=location.search,T=document.getElementById('t'),S=document.getElementById('s'),OFF=${JSON.stringify(L.off)},IDLE=${JSON.stringify(L.idle)};
function send(o){if(navigator.vibrate)navigator.vibrate(8);return fetch(location.pathname+q,{method:'POST',body:new URLSearchParams(o)}).then(function(){S.classList.remove('err')}).catch(function(){S.textContent=OFF;S.classList.add('err')})}
document.querySelectorAll('[data-k]').forEach(function(b){b.addEventListener('click',function(){send({cmd:'key',k:b.getAttribute('data-k')})})});
document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();var i=document.getElementById('q');if(!i.value)return;send({cmd:'text',v:i.value});i.value='';i.blur()});
function info(){fetch('/info'+q).then(function(r){return r.json()}).then(function(j){S.classList.remove('err');T.textContent=j.title||j.name||T.textContent;S.textContent=j.title?(j.sub||''):IDLE}).catch(function(){S.textContent=OFF;S.classList.add('err')})}
info();setInterval(function(){if(!document.hidden)info()},4000);
</script></body></html>`;
}
