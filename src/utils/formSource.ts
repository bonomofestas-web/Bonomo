import type { CommercialFunnel } from '../types/admin';
import type { FormField, Source } from '../types/sources';

/**
 * Formulário de origem: catálogo de campos (nativos do lead + personalizados do funil) e geradores
 * do código para incorporar no site (HTML + CSS) e da especificação para um agente de IA montar o formulário.
 * O `id` do campo é a chave enviada à API: nativos vão para a coluna do lead; `cf_<id>` vai para os campos do funil.
 */

export const FORM_REQUIRED_IDS = ['name', 'phone'];

export const NATIVE_FORM_FIELDS: FormField[] = [
  { id: 'name', label: 'Nome completo', type: 'text', required: true, placeholder: 'Seu nome' },
  { id: 'phone', label: 'WhatsApp', type: 'phone', required: true, placeholder: '(21) 99999-9999' },
  { id: 'email', label: 'E-mail', type: 'email', required: false, placeholder: 'seu@email.com' },
  { id: 'eventType', label: 'Tipo de festa', type: 'select', required: false, options: ['15 Anos', 'Casamento', 'Infantil', 'Formatura', 'Corporativo', 'Outro'] },
  { id: 'eventDate', label: 'Data do evento', type: 'date', required: false },
  { id: 'estimatedGuests', label: 'Número de convidados', type: 'number', required: false, placeholder: 'Ex.: 150' },
  { id: 'desiredPeriod', label: 'Período desejado', type: 'text', required: false, placeholder: 'Ex.: março de 2027' },
  { id: 'notes', label: 'Observações', type: 'textarea', required: false, placeholder: 'Conte um pouco sobre a sua festa' },
];

// Campos nativos que o funil pode ocultar (chaves de hiddenFieldKeys)
const NATIVE_HIDE_KEYS: Record<string, string> = { email: 'email', eventType: 'eventType', eventDate: 'eventDate', estimatedGuests: 'estimatedGuests', desiredPeriod: 'desiredPeriod' };

/** Campos que o formulário pode pedir, conforme o funil de destino. */
export function buildFormFieldCatalog(funnel?: CommercialFunnel | null): FormField[] {
  const hidden = new Set(funnel?.hiddenFieldKeys || []);
  const natives = NATIVE_FORM_FIELDS.filter(f => !NATIVE_HIDE_KEYS[f.id] || !hidden.has(NATIVE_HIDE_KEYS[f.id]));
  const custom: FormField[] = (funnel?.customFields || [])
    .filter(cf => cf && cf.id && cf.type !== 'todo' && !hidden.has(cf.id))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(cf => ({
      id: `cf_${cf.id}`,
      label: cf.label,
      type: cf.type === 'multi_select' ? 'multi_select' : cf.type === 'select' ? 'select' : cf.type === 'date' ? 'date' : cf.type === 'number' ? 'number' : 'text',
      required: false,
      placeholder: cf.placeholder,
      options: cf.options,
    }));
  return [...natives, ...custom];
}

/** Ajusta campos antigos (guestsCount) e garante nome e telefone obrigatórios no topo. */
export function normalizeFormFields(fields?: FormField[] | null): FormField[] {
  const list = (fields || []).map(f => (f.id === 'guestsCount' ? { ...f, id: 'estimatedGuests' } : f));
  const out: FormField[] = [];
  FORM_REQUIRED_IDS.forEach(id => {
    const found = list.find(f => f.id === id) || NATIVE_FORM_FIELDS.find(f => f.id === id)!;
    out.push({ ...found, required: true });
  });
  list.forEach(f => { if (!FORM_REQUIRED_IDS.includes(f.id) && !out.some(o => o.id === f.id)) out.push(f); });
  return out;
}

export const formEndpoint = (origin: string) => `${origin.replace(/\/$/, '')}/api/public-form`;

const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const jsStr = (s: string) => JSON.stringify(String(s || '')).replace(/</g, '\\u003c');

/** HTML + CSS + JS pronto para colar no site. Captura a URL da página e segue a regra de "após o envio". */
export function buildEmbedHtml(source: Source, origin: string): string {
  const cfg = source.configuration || {};
  const fields = normalizeFormFields(cfg.fields);
  const slug = source.slug || source.id;
  const uid = `f5f-${slug.replace(/[^a-z0-9-]/gi, '')}`;
  const color = cfg.themeColor || '#D4AF37';

  const fieldHtml = fields.map(f => {
    const req = f.required ? ' required' : '';
    const star = f.required ? ' <span class="f5f-req">*</span>' : '';
    const ph = f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : '';
    let input: string;
    if (f.type === 'textarea') input = `<textarea name="${f.id}" rows="3"${ph}${req}></textarea>`;
    else if (f.type === 'select') input = `<select name="${f.id}"${req}><option value="">Selecione</option>${(f.options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select>`;
    else if (f.type === 'multi_select') input = `<div class="f5f-checks">${(f.options || []).map(o => `<label><input type="checkbox" name="${f.id}" value="${esc(o)}"> ${esc(o)}</label>`).join('')}</div>`;
    else {
      const t = f.type === 'phone' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'date' ? 'date' : f.type === 'number' ? 'number' : 'text';
      input = `<input type="${t}" name="${f.id}"${ph}${req}>`;
    }
    return `    <div class="f5f-field">\n      <label>${esc(f.label)}${star}</label>\n      ${input}\n    </div>`;
  }).join('\n');

  return `<!-- Formulário F5 System: ${esc(source.name)} -->
<div id="${uid}" class="f5f">
  <form novalidate>
${cfg.title ? `    <h3 class="f5f-title">${esc(cfg.title)}</h3>\n` : ''}${cfg.description ? `    <p class="f5f-desc">${esc(cfg.description)}</p>\n` : ''}${fieldHtml}
    <input type="text" name="_hp" tabindex="-1" autocomplete="off" class="f5f-hp" aria-hidden="true">
    <button type="submit">${esc(cfg.buttonText || 'Enviar')}</button>
    <p class="f5f-error" hidden></p>
  </form>
  <div class="f5f-done" hidden>${esc(cfg.successMessage || 'Recebemos seus dados. Em breve entraremos em contato.')}</div>
</div>
<style>
  #${uid}{font-family:inherit;max-width:520px;margin:0 auto;color:#1f2937}
  #${uid} form{display:flex;flex-direction:column;gap:14px}
  #${uid} .f5f-title{margin:0;font-size:1.4rem;font-weight:800}
  #${uid} .f5f-desc{margin:0;color:#6b7280;font-size:.95rem}
  #${uid} .f5f-field{display:flex;flex-direction:column;gap:6px}
  #${uid} label{font-size:.85rem;font-weight:600}
  #${uid} .f5f-req{color:#dc2626}
  #${uid} input,#${uid} select,#${uid} textarea{width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid #d1d5db;border-radius:10px;font:inherit;font-size:.95rem;background:#fff;color:inherit}
  #${uid} input:focus,#${uid} select:focus,#${uid} textarea:focus{outline:none;border-color:${color};box-shadow:0 0 0 3px ${color}33}
  #${uid} .f5f-checks{display:flex;flex-wrap:wrap;gap:8px 16px}
  #${uid} .f5f-checks label{font-weight:400;display:flex;align-items:center;gap:6px}
  #${uid} .f5f-checks input{width:auto}
  #${uid} .f5f-hp{position:absolute;left:-9999px;opacity:0;height:0}
  #${uid} button{padding:14px;border:0;border-radius:12px;background:${color};color:#111;font:inherit;font-weight:800;font-size:1rem;cursor:pointer}
  #${uid} button[disabled]{opacity:.6;cursor:wait}
  #${uid} .f5f-error{margin:0;color:#dc2626;font-size:.85rem}
  #${uid} .f5f-done{padding:24px;border-radius:12px;background:#ecfdf5;color:#065f46;font-weight:600;text-align:center}
</style>
<script>
(function(){
  var root=document.getElementById(${jsStr(uid)}),form=root.querySelector('form'),err=root.querySelector('.f5f-error'),btn=form.querySelector('button');
  form.addEventListener('submit',function(e){
    e.preventDefault();err.hidden=true;
    var data={},missing=[];
    Array.prototype.forEach.call(form.elements,function(el){
      if(!el.name)return;
      if(el.type==='checkbox'){if(el.checked)data[el.name]=(data[el.name]?data[el.name]+', ':'')+el.value;return;}
      data[el.name]=el.value.trim();
      if(el.required&&!data[el.name])missing.push(el);
    });
    if(missing.length){err.textContent='Preencha os campos obrigatórios.';err.hidden=false;missing[0].focus();return;}
    btn.disabled=true;
    fetch(${jsStr(formEndpoint(origin))},{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},
      body:JSON.stringify({slug:${jsStr(slug)},formData:data,pageUrl:location.href,referrer:document.referrer})})
    .then(function(r){return r.json();})
    .then(function(r){
      if(!r||!r.ok)throw new Error(r&&r.error||'Falha no envio.');
      if(r.redirect_url){window.location.href=r.redirect_url;return;}
      form.hidden=true;var done=root.querySelector('.f5f-done');if(r.message)done.textContent=r.message;done.hidden=false;
    })
    .catch(function(x){err.textContent=x.message||'Não foi possível enviar. Tente novamente.';err.hidden=false;})
    .then(function(){btn.disabled=false;});
  });
})();
</script>`;
}

const TYPE_DOC: Record<string, string> = {
  text: 'texto', phone: 'telefone (com DDD)', email: 'e-mail', date: 'data no formato AAAA-MM-DD', number: 'número inteiro',
  select: 'uma das opções', multi_select: 'uma ou mais opções, separadas por vírgula', textarea: 'texto longo',
};

/** Especificação para colar num agente de IA que vai construir o formulário personalizado no site. */
export function buildAgentSpec(source: Source, origin: string): string {
  const cfg = source.configuration || {};
  const fields = normalizeFormFields(cfg.fields);
  const slug = source.slug || source.id;
  const lines = fields.map(f => {
    const opts = f.options?.length ? `: ${f.options.map(o => `"${o}"`).join(', ')}` : '';
    return `| \`${f.id}\` | ${f.label} | ${TYPE_DOC[f.type] || 'texto'}${opts} | ${f.required ? 'sim' : 'não'} |`;
  });
  const after = cfg.afterSubmit === 'redirect' && cfg.redirectUrl
    ? `A resposta traz \`redirect_url\` ("${cfg.redirectUrl}"): leve o visitante para essa página.`
    : `A resposta traz \`message\`: mostre essa mensagem no lugar do formulário. Se vier \`redirect_url\`, leve o visitante para essa página.`;
  const example: Record<string, string> = {};
  fields.forEach(f => { example[f.id] = f.type === 'phone' ? '21999999999' : f.type === 'date' ? '2027-03-20' : f.type === 'number' ? '150' : f.type === 'email' ? 'maria@email.com' : f.options?.[0] || (f.id === 'name' ? 'Maria Silva' : '...'); });

  return `# Formulário de captação de leads: "${source.name}"

Crie no site um formulário com o visual que combinar com a página e ligue o envio ao CRM F5 System conforme abaixo.

## Envio
- Método: POST
- URL: ${formEndpoint(origin)}
- Cabeçalho: \`Content-Type: text/plain;charset=UTF-8\` (o corpo é JSON; esse tipo evita bloqueio de CORS). \`application/json\` também funciona.
- Corpo:
\`\`\`json
${JSON.stringify({ slug, formData: example, pageUrl: 'https://site.com.br/pagina?utm_source=instagram', referrer: '' }, null, 2)}
\`\`\`

## Campos (use exatamente estas chaves em \`formData\`)
| Chave | Rótulo sugerido | Tipo | Obrigatório |
|---|---|---|---|
${lines.join('\n')}

Nome e telefone são sempre obrigatórios. Valide os obrigatórios antes de enviar.

## Regras obrigatórias
1. **URL da página**: envie sempre \`pageUrl: window.location.href\` (com os parâmetros UTM, se houver) e \`referrer: document.referrer\`. É assim que o CRM sabe em que página o lead foi captado.
2. **Anti-spam**: inclua um campo oculto \`_hp\` (fora da tela, vazio). Se vier preenchido, o envio é descartado.
3. **Após o envio**: a resposta é JSON \`{ "ok": true, "lead_code": "...", "message": "...", "redirect_url": "..." }\`. ${after}
4. **Erro**: se \`ok\` for \`false\`, mostre o texto de \`error\` e deixe o visitante tentar de novo. Desabilite o botão enquanto envia.
5. Não envie chaves que não estão na tabela; elas são ignoradas.

## Exemplo de envio (JavaScript)
\`\`\`js
const r = await fetch('${formEndpoint(origin)}', {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
  body: JSON.stringify({ slug: '${slug}', formData, pageUrl: location.href, referrer: document.referrer }),
}).then(res => res.json());
if (!r.ok) throw new Error(r.error);
if (r.redirect_url) location.href = r.redirect_url; else mostrarMensagem(r.message);
\`\`\`
`;
}
