import { completeServerUrl, FIELD_LABELS, SERVER_PORTS, SOURCE_TYPES, sourceMeta } from './sourceTypes';
import type { DirectSource, DirectSourceType } from '../direct/vault';
import { tr } from '../i18n';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Types proposés sur le téléphone : ceux qui se configurent avec une adresse, des identifiants ou des liens */
export function pairTypes() {
  return SOURCE_TYPES.filter((t) => t.fields.length > 0);
}

/**
 * Page web autonome servie par la TV et ouverte sur le téléphone (QR code) : choix du type de source,
 * champs du formulaire, envoi à la TV. Aucune ressource externe (elle doit marcher sans Internet).
 */
export function pairPageHtml(deviceName: string): string {
  const types = pairTypes().map((t) => ({
    type: t.type,
    label: t.label,
    fields: t.fields.filter((f) => f !== 'userName'),
    labels: Object.fromEntries(t.fields.map((f) => [f, t.labels?.[f] ?? FIELD_LABELS[f]])),
    ph: t.placeholders ?? {},
  }));
  const groups: [string, string][] = [
    ['server', tr("Serveurs multimédia")],
    ['network', tr("Réseau local et NAS")],
    ['online', tr("En ligne")],
  ];
  const options = groups
    .map(([cat, label]) => {
      const opts = pairTypes().filter((t) => t.category === cat).map((t) => `<option value="${esc(t.type)}">${esc(t.label)}</option>`).join('');
      return opts ? `<optgroup label="${esc(label)}">${opts}</optgroup>` : '';
    })
    .join('');
  return `<!doctype html><html lang="${esc((typeof document !== 'undefined' && document.documentElement.lang) || 'fr')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MediaHub</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui,-apple-system,Roboto,sans-serif;background:#0b0b0f;color:#f2f2f7;padding:22px 18px 40px}
h1{font-size:1.45rem;margin:6px 0 4px}p{color:#a1a1b3;margin:0 0 20px}.logo{width:46px;height:46px;border-radius:13px;background:linear-gradient(135deg,#7c5cff,#2fb5ff);display:grid;place-items:center;font-weight:900;font-size:1.5rem}
label{display:block;font-size:.85rem;font-weight:650;color:#c8c8d6;margin:14px 0 6px}input,select,textarea{width:100%;font:inherit;color:inherit;background:#1a1a24;border:1px solid #2c2c3a;border-radius:12px;padding:13px 14px}
textarea{min-height:110px}button{margin-top:24px;width:100%;font:inherit;font-weight:800;border:0;border-radius:14px;padding:15px;background:#7c5cff;color:#fff}.hide{display:none}.note{font-size:.8rem;color:#8a8a9c;margin-top:16px}
</style></head><body>
<div class="logo">D</div><h1>${esc(tr("Ajouter une source à {0}", [deviceName]))}</h1><p>${esc(tr("Remplis le formulaire : la source est ajoutée directement sur ta TV."))}</p>
<form method="post" action="" id="f"><label for="type">${esc(tr("Type de source"))}</label><select id="type" name="type">${options}</select>
<label for="name">${esc(tr("Nom (optionnel)"))}</label><input id="name" name="name" autocomplete="off">
<div id="fields"></div><button type="submit">${esc(tr("Envoyer à la TV"))}</button>
<div class="note">${esc(tr("Les informations passent uniquement par ton Wi-Fi, de ce téléphone à ta TV."))}</div></form>
<script>
var T=${JSON.stringify(types).replace(/</g, '\\u003c')};
var box=document.getElementById('fields'),sel=document.getElementById('type');
function draw(){var t=T.filter(function(x){return x.type===sel.value})[0];box.innerHTML='';if(!t)return;
t.fields.forEach(function(f){var l=document.createElement('label');l.textContent=t.labels[f]||f;l.htmlFor='f_'+f;
var i=document.createElement(f==='urls'?'textarea':'input');i.id='f_'+f;i.name=f;i.autocomplete='off';
if(f==='password')i.type='password';else if(f==='port')i.inputMode='numeric';else if(i.tagName==='INPUT')i.type='text';
if(f==='baseUrl'||f==='host'){i.autocapitalize='off';i.inputMode='url'}if(t.ph[f])i.placeholder=t.ph[f];box.appendChild(l);box.appendChild(i)})}
sel.addEventListener('change',draw);draw();
</script></body></html>`;
}

/** Page affichée sur le téléphone une fois le formulaire envoyé */
export function pairDoneHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MediaHub</title>
<style>body{margin:0;font:17px/1.5 system-ui,Roboto,sans-serif;background:#0b0b0f;color:#f2f2f7;display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px}
.ok{width:72px;height:72px;border-radius:50%;background:#22c55e;display:grid;place-items:center;margin:0 auto 18px;font-size:2.2rem}a{color:#9d87ff}</style></head>
<body><div><div class="ok">✓</div><h2>${esc(tr("Envoyé à la TV"))}</h2><p>${esc(tr("Regarde ta TV : la connexion est en cours."))}</p><p><a href="javascript:history.back()">${esc(tr("Ajouter une autre source"))}</a></p></div></body></html>`;
}

/** Champs envoyés par le téléphone → source prête à enregistrer */
export function sourceFromPair(f: Record<string, string>): DirectSource | null {
  const type = f.type as DirectSourceType;
  const meta = sourceMeta(type);
  if (!f.type || meta.fields.length === 0) return null;
  const v = (k: string) => (f[k] ?? '').trim() || undefined;
  const src: DirectSource = { id: `${type}-${Date.now().toString(36)}`, type, name: v('name') ?? meta.label, enabled: true };
  for (const k of ['baseUrl', 'host', 'domain', 'share', 'path', 'username', 'password', 'token', 'epgUrl'] as const) {
    if (meta.fields.includes(k) && v(k)) (src as unknown as Record<string, unknown>)[k] = v(k);
  }
  if (meta.fields.includes('port') && v('port')) src.port = parseInt(v('port')!, 10) || undefined;
  if (meta.fields.includes('urls') && v('urls')) src.urls = v('urls')!.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (src.baseUrl && SERVER_PORTS[type]) src.baseUrl = completeServerUrl(src.baseUrl, type);
  return src;
}

