import { tr } from '../i18n';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Page ouverte par l'invité dans son navigateur : chercher un titre, le proposer. Aucune ressource externe. */
export function guestPageHtml(): string {
  const L = { sent: tr("Proposé !"), none: tr("Aucun résultat"), off: tr("Appareil injoignable : reste sur le même Wi-Fi"), ask: tr("Proposer"), over: tr("Le mode invité est terminé") };
  return `<!doctype html><html lang="${esc((typeof document !== 'undefined' && document.documentElement.lang) || 'fr')}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b0b0f"><title>MediaHub</title><style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}body{margin:0;font:16px/1.4 system-ui,-apple-system,Roboto,sans-serif;background:#0b0b0f;color:#f2f2f7;padding:20px 16px 40px;max-width:760px;margin:auto}
h1{font-size:1.5rem;margin:4px 0}p{margin:0 0 16px;color:#a1a1b3}
.bar{position:sticky;top:0;background:#0b0b0f;padding:8px 0 12px;display:grid;gap:8px;z-index:1}
input{width:100%;font:inherit;color:inherit;background:#1a1a24;border:1px solid #2c2c3a;border-radius:14px;padding:14px}
#n{padding:10px 14px;font-size:.92rem}
#l{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:16px 12px}
.c{border:0;background:none;color:inherit;font:inherit;text-align:left;padding:0;min-width:0}
.i{display:block;width:100%;aspect-ratio:2/3;border-radius:12px;background:#1a1a24 linear-gradient(135deg,#26263a,#15151f);object-fit:cover}
.c b{display:block;font-size:.86rem;margin-top:7px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.c span{display:block;font-size:.76rem;color:#8a8a9c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#m{position:fixed;left:16px;right:16px;bottom:20px;max-width:420px;margin:auto;background:#24243a;border:1px solid #3a3a55;border-radius:18px;padding:16px;display:none;align-items:center;gap:12px;box-shadow:0 14px 40px #000a}
#m.on{display:flex}#m b{flex:1;min-width:0}#m button{border:0;border-radius:12px;background:#7c5cff;color:#fff;font:inherit;font-weight:800;padding:12px 16px}
.e{grid-column:1/-1;text-align:center;color:#a1a1b3;padding:30px 0}
</style></head><body><h1>${esc(tr("Propose un titre"))}</h1><p>${esc(tr("Choisis un film, une série ou une musique : la demande s'affiche sur l'écran."))}</p>
<div class="bar"><input id="q" type="search" placeholder="${esc(tr("Rechercher"))}" autocomplete="off"><input id="n" maxlength="30" placeholder="${esc(tr("Ton prénom (facultatif)"))}" autocomplete="off"></div>
<div id="l"></div><div id="m"><b></b><button></button></div>
<script>
var L=${JSON.stringify(L).replace(/</g, '\\u003c')},K=location.search.slice(1),l=document.getElementById('l'),q=document.getElementById('q'),n=document.getElementById('n'),m=document.getElementById('m'),turn=0,t,pick;
try{n.value=localStorage.getItem('n')||''}catch(e){}
function note(x){l.textContent='';var d=document.createElement('div');d.className='e';d.textContent=x;l.appendChild(d)}
function load(){var mine=++turn;fetch('/ask?'+K+'&q='+encodeURIComponent(q.value)).then(function(r){if(r.status===403)throw 1;return r.json()}).then(function(j){if(mine!==turn)return;var a=j.items||[];if(!a.length)return note(L.none);l.textContent='';
a.forEach(function(x){var c=document.createElement('button');c.className='c';var i=document.createElement(x.p?'img':'div');i.className='i';if(x.p){i.loading='lazy';i.alt='';i.src='/img?'+K+'&i='+x.i}
var b=document.createElement('b');b.textContent=x.t;var s=document.createElement('span');s.textContent=x.s;c.appendChild(i);c.appendChild(b);c.appendChild(s);c.onclick=function(){pick=x;m.firstChild.textContent=x.t;m.lastChild.style.display='';m.lastChild.textContent=L.ask;m.className='on'};l.appendChild(c)})}).catch(function(e){if(mine===turn)note(e===1?L.over:L.off)})}
q.oninput=function(){clearTimeout(t);t=setTimeout(load,350)};
m.lastChild.onclick=function(){try{localStorage.setItem('n',n.value)}catch(e){}fetch('/?'+K,{method:'POST',body:new URLSearchParams({i:pick.i,n:n.value})}).then(function(r){if(!r.ok)throw 0;m.firstChild.textContent='✓ '+L.sent;m.lastChild.style.display='none';setTimeout(function(){m.className=''},2200)}).catch(function(){m.firstChild.textContent=L.off})};
load();
</script></body></html>`;
}
