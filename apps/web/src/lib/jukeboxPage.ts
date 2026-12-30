import { tr } from '../i18n';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Page de la file de soirée : le titre en cours, les votes, la recherche. Aucune ressource externe. */
export function jukeboxPageHtml(max: number): string {
  const L = { none: tr("Aucun résultat"), off: tr("Appareil injoignable : reste sur le même Wi-Fi"), over: tr("La file de soirée est terminée"), empty: tr("Aucune demande : cherche un titre et ajoute-le !"), now: tr("En cours"), added: tr("Ajouté !"), many: tr("{0} titres à la fois par personne : attends qu'un des tiens passe.", [max]) };
  return `<!doctype html><html lang="${esc((typeof document !== 'undefined' && document.documentElement.lang) || 'fr')}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b0b0f"><title>MediaHub</title><style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}body{margin:0;font:16px/1.4 system-ui,-apple-system,Roboto,sans-serif;background:#0b0b0f;color:#f2f2f7;padding:20px 16px 90px;max-width:640px;margin:auto}
h1{font-size:1.5rem;margin:4px 0 14px}h2{font-size:.8rem;text-transform:uppercase;letter-spacing:.08em;color:#a1a1b3;margin:22px 0 8px}
input{width:100%;font:inherit;color:inherit;background:#1a1a24;border:1px solid #2c2c3a;border-radius:14px;padding:14px}#n{padding:10px 14px;font-size:.92rem;margin-top:8px}
.r{display:flex;align-items:center;gap:12px;padding:8px 0}.r img,.r i{width:52px;height:52px;border-radius:10px;background:#1a1a24 linear-gradient(135deg,#26263a,#15151f);object-fit:cover;flex:none}
.r div{flex:1;min-width:0}.r b,.r span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.r span{font-size:.82rem;color:#8a8a9c}
.r button{border:0;border-radius:12px;background:#26263a;color:#fff;font:inherit;font-weight:800;min-width:56px;height:44px;flex:none}.r button.on{background:#7c5cff}
#cur .r img,#cur .r i{width:72px;height:72px}.e{color:#a1a1b3;padding:14px 0}
#t{position:fixed;left:16px;right:16px;bottom:20px;max-width:420px;margin:auto;background:#24243a;border-radius:16px;padding:14px;text-align:center;font-weight:700;display:none}
</style></head><body><h1>${esc(tr("File de soirée"))}</h1>
<input id="q" type="search" placeholder="${esc(tr("Chercher un titre à ajouter"))}" autocomplete="off"><input id="n" maxlength="30" placeholder="${esc(tr("Ton prénom (facultatif)"))}" autocomplete="off">
<div id="s"></div><div id="h"><div id="cur"></div><h2>${esc(tr("À voter"))}</h2><div id="l"></div></div><div id="t"></div>
<script>
var L=${JSON.stringify(L).replace(/</g, '\\u003c')},M=${max},K=location.search.slice(1),$=function(i){return document.getElementById(i)},q=$('q'),n=$('n'),me='',turn=0,t,tt,mine=0;
try{n.value=localStorage.getItem('n')||'';me=localStorage.getItem('c')||''}catch(e){}
if(me.length<8){me=Math.random().toString(36).slice(2,12)+Date.now().toString(36);try{localStorage.setItem('c',me)}catch(e){}}
function note(b,x){b.textContent='';var d=document.createElement('div');d.className='e';d.textContent=x;b.appendChild(d)}
function say(x){$('t').textContent=x;$('t').style.display='block';clearTimeout(tt);tt=setTimeout(function(){$('t').style.display='none'},2600)}
function ask(x){return fetch('/ask?'+K+'&q='+encodeURIComponent(x)).then(function(r){if(r.status===403)throw 1;return r.json()})}
function send(x){try{localStorage.setItem('n',n.value)}catch(e){}return fetch('/?'+K,{method:'POST',body:new URLSearchParams({i:x.i,n:n.value,c:me})}).then(function(r){if(!r.ok)throw 0;return state()}).catch(function(){say(L.off)})}
function row(x,label,on,f){var r=document.createElement('div');r.className='r';var i=document.createElement(x.p?'img':'i');if(x.p){i.alt='';i.loading='lazy';i.src='/img?'+K+'&i='+x.i}var d=document.createElement('div'),b=document.createElement('b'),s=document.createElement('span');b.textContent=x.t;s.textContent=x.s+(x.by?' · '+x.by:'');d.appendChild(b);d.appendChild(s);r.appendChild(i);r.appendChild(d);
if(label){var o=document.createElement('button');o.textContent=label;o.className=on?'on':'';o.disabled=!f;o.onclick=function(){o.disabled=true;f()};r.appendChild(o)}return r}
function state(){return ask('~'+me).then(function(j){var c=$('cur'),l=$('l');c.textContent='';if(j.now){var h=document.createElement('h2');h.textContent=L.now;c.appendChild(h);c.appendChild(row(j.now))}
var a=j.list||[];mine=a.filter(function(x){return x.own}).length;if(!a.length)note(l,L.empty);else{l.textContent='';a.forEach(function(x){l.appendChild(row(x,'▲ '+x.v,x.me,x.own?null:function(){send(x)}))})}}).catch(function(e){note($('l'),e===1?L.over:L.off)})}
function find(){var m=++turn;if(q.value.trim().length<2){$('s').textContent='';$('h').style.display='';return}$('h').style.display='none';ask(q.value).then(function(j){if(m!==turn)return;var a=j.items||[],s=$('s');if(!a.length)return note(s,L.none);s.textContent='';a.forEach(function(x){s.appendChild(row(x,'+',0,function(){if(mine>=M){say(L.many);find();return}send(x).then(function(){say(L.added);q.value='';find()})}))})}).catch(function(e){if(m===turn)note($('s'),e===1?L.over:L.off)})}
q.oninput=function(){clearTimeout(t);t=setTimeout(find,400)};
state();setInterval(function(){if(!document.hidden)state()},5000);
</script></body></html>`;
}
