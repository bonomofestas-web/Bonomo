import type { CommercialFunnel } from '../types/admin';
import type { FormField, Source } from '../types/sources';

/**
 * Formulário de origem: catálogo de campos (nativos do lead + personalizados do funil) e geradores
 * do código para incorporar no site (HTML + CSS) e da especificação para um agente de IA montar o formulário.
 * O `id` do campo é a chave enviada à API: nativos vão para a coluna do lead; `cf_<id>` vai para os campos do funil.
 */

export const FORM_REQUIRED_IDS = ['name', 'phone'];

export type FormFieldGroup = 'Contato' | 'Festa' | 'Comercial' | 'Campos do funil';
export interface FormCatalogItem extends FormField {
  group: FormFieldGroup;
  /** Pode virar lista de opções no formulário; na ficha o campo continua livre para a equipe digitar. */
  allowOptions: boolean;
  /** Campo de número/valor: aceita só lista de uma opção; grava o primeiro número da opção (ex.: "De R$ 10.000 a R$ 25.000" -> 10000). */
  numeric?: boolean;
}

// Gravados como código na ficha (mae, pai...): o servidor converte (RELATION_CODES em public-form.ts)
const RELATION_OPTIONS = ['Mãe', 'Pai', 'Própria aniversariante', 'Responsável', 'Noivo(a)', 'Tio(a)', 'Outro'];

/** Todos os campos da ficha do lead que o formulário pode pedir (mesma lista do servidor em api/_handlers/public-form.ts). */
export const NATIVE_FORM_FIELDS: FormCatalogItem[] = [
  { group: 'Contato', id: 'name', label: 'Nome completo', type: 'text', required: true, placeholder: 'Seu nome', allowOptions: false },
  { group: 'Contato', id: 'phone', label: 'WhatsApp', type: 'phone', required: true, placeholder: '(21) 99999-9999', allowOptions: false },
  { group: 'Contato', id: 'email', label: 'E-mail', type: 'email', required: false, placeholder: 'seu@email.com', allowOptions: false },
  { group: 'Contato', id: 'cpf', label: 'CPF', type: 'text', required: false, placeholder: '000.000.000-00', allowOptions: false },
  { group: 'Contato', id: 'primaryContactRole', label: 'Relação com o aniversariante', type: 'select', required: false, options: RELATION_OPTIONS, allowOptions: false },
  { group: 'Contato', id: 'birthday', label: 'Data de nascimento', type: 'date', required: false, allowOptions: false },
  { group: 'Contato', id: 'profession', label: 'Profissão', type: 'text', required: false, allowOptions: true },
  { group: 'Contato', id: 'neighborhood', label: 'Bairro', type: 'text', required: false, allowOptions: true },
  { group: 'Contato', id: 'address', label: 'Endereço', type: 'text', required: false, allowOptions: false },
  { group: 'Festa', id: 'debutanteName', label: 'Nome da debutante / aniversariante', type: 'text', required: false, placeholder: 'Nome de quem faz a festa', allowOptions: false },
  { group: 'Festa', id: 'debutanteBirthDate', label: 'Data de nascimento da debutante', type: 'date', required: false, allowOptions: false },
  { group: 'Festa', id: 'eventType', label: 'Tipo de festa', type: 'select', required: false, options: ['15 Anos', 'Casamento', 'Infantil', 'Formatura', 'Corporativo', 'Outro'], allowOptions: true },
  { group: 'Festa', id: 'eventDate', label: 'Data do evento', type: 'date', required: false, allowOptions: false },
  { group: 'Festa', id: 'eventYear', label: 'Ano do evento', type: 'text', required: false, placeholder: 'Ex.: 2027', allowOptions: true },
  { group: 'Festa', id: 'desiredPeriod', label: 'Período desejado', type: 'text', required: false, placeholder: 'Ex.: março de 2027', allowOptions: true },
  { group: 'Festa', id: 'estimatedGuests', label: 'Número de convidados', type: 'number', required: false, placeholder: 'Ex.: 150', allowOptions: true, numeric: true },
  { group: 'Comercial', id: 'estimatedBudget', label: 'Valor previsto de investimento (R$)', type: 'number', required: false, placeholder: 'Ex.: 25000', allowOptions: true, numeric: true },
  { group: 'Comercial', id: 'interestService', label: 'Serviço de interesse', type: 'text', required: false, allowOptions: true },
  { group: 'Comercial', id: 'packageSold', label: 'Pacote de interesse', type: 'text', required: false, allowOptions: true },
  { group: 'Comercial', id: 'paymentMethod', label: 'Forma de pagamento', type: 'text', required: false, allowOptions: true },
  { group: 'Comercial', id: 'downPayment', label: 'Valor de entrada (R$)', type: 'number', required: false, allowOptions: true, numeric: true },
  { group: 'Comercial', id: 'installments', label: 'Número de parcelas', type: 'number', required: false, allowOptions: true, numeric: true },
  { group: 'Comercial', id: 'hasCreditCard', label: 'Tem cartão de crédito?', type: 'select', required: false, options: ['Sim', 'Não'], allowOptions: false },
  { group: 'Comercial', id: 'decisionMakers', label: 'Quem decide a contratação', type: 'text', required: false, allowOptions: true },
  { group: 'Comercial', id: 'urgencyLevel', label: 'Para quando precisa fechar', type: 'text', required: false, allowOptions: true },
  { group: 'Comercial', id: 'notes', label: 'Observações', type: 'textarea', required: false, placeholder: 'Conte um pouco sobre a sua festa', allowOptions: false },
];

/** Campos que o formulário pode pedir, conforme o funil de destino (ficha do lead + campos personalizados do funil). */
export function buildFormFieldCatalog(funnel?: CommercialFunnel | null): FormCatalogItem[] {
  const hidden = new Set(funnel?.hiddenFieldKeys || []);
  const natives = NATIVE_FORM_FIELDS.filter(f => FORM_REQUIRED_IDS.includes(f.id) || !hidden.has(f.id));
  const custom: FormCatalogItem[] = (funnel?.customFields || [])
    .filter(cf => cf && cf.id && cf.type !== 'todo' && !hidden.has(cf.id))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(cf => ({
      group: 'Campos do funil' as const,
      id: `cf_${cf.id}`,
      label: cf.label,
      type: cf.type === 'multi_select' ? 'multi_select' : cf.type === 'select' ? 'select' : cf.type === 'date' ? 'date' : cf.type === 'number' ? 'number' : 'text',
      required: false,
      placeholder: cf.placeholder,
      options: cf.options,
      allowOptions: cf.type === 'text' || cf.type === 'number' || cf.type === 'select' || cf.type === 'multi_select',
      numeric: cf.type === 'number',
    }));
  return [...natives, ...custom];
}

/** Ajusta campos antigos (guestsCount) e garante nome e telefone obrigatórios, mantendo a ordem escolhida. */
export function normalizeFormFields(fields?: FormField[] | null): FormField[] {
  const out: FormField[] = [];
  (fields || []).forEach(raw => {
    const f = raw.id === 'guestsCount' ? { ...raw, id: 'estimatedGuests' } : raw;
    if (out.some(o => o.id === f.id)) return;
    out.push(FORM_REQUIRED_IDS.includes(f.id) ? { ...f, required: true } : f);
  });
  [...FORM_REQUIRED_IDS].reverse().forEach(id => {
    if (!out.some(o => o.id === id)) out.unshift({ ...NATIVE_FORM_FIELDS.find(f => f.id === id)!, required: true });
  });
  return out.map(({ group: _g, allowOptions: _a, numeric: _n, ...f }: any) => f as FormField);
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
  if (cfg.mode === 'conversation') return buildConversationSpec(source, origin);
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

/** Prompt do formulário em 2 etapas (Typeform): para uma IA montar a página usando as perguntas e o envio do F5. */
function buildConversationSpec(source: Source, origin: string): string {
  const cfg = source.configuration || {};
  const slug = source.slug || source.id;
  const endpoint = formEndpoint(origin);
  const fields = (cfg.fields || []).filter(f => f && f.id);
  const table = (step: number) => fields.filter(f => (f.step === 2 ? 2 : 1) === step).map(f =>
    `| \`${f.id}\` | ${f.label} | ${TYPE_DOC[f.type] || 'texto'}${f.options?.length ? `: ${f.options.map(o => `"${o}"`).join(' | ')}` : ''} | ${f.required ? 'sim' : 'não'} |`).join('\n');
  const consent = cfg.consent;
  return `# Formulário em 2 etapas (estilo Typeform): "${source.name}"

Monte no site o formulário com o visual que combinar com a página e ligue-o ao CRM F5 System como abaixo. Se não quiser desenhar nada, basta incorporar \`${origin}/f/${slug}\` num iframe (já vem pronto).

## Como funciona
- **Etapa 1 (conversa)**: o visitante informa os dados de contato. Ao enviar, ele já vira lead no CRM, marcado como "preenchendo formulário" (o time só trabalha o lead quando terminar).
- **Etapa 2 (uma pergunta por vez)**: cada resposta é gravada na hora. Ao responder tudo, o lead é liberado para o time.
- A sessão vive só na tela aberta: se a página for recarregada, o token se perde e a etapa 2 não continua (a etapa 1 já está guardada).

## Acesso (não há senha nem chave: o endereço e o slug bastam; o acesso do visitante é um token de sessão)
- URL única: ${endpoint}
- Slug: \`${slug}\`
- Cabeçalho nos POST: \`Content-Type: text/plain;charset=UTF-8\` (corpo JSON; evita bloqueio de CORS).
- **Configuração viva (opcional)**: \`GET ${endpoint}?slug=${slug}\` devolve título, cor, textos, consentimento e todos os campos (\`id\`, \`label\`, \`type\`, \`step\`, \`options\`). Use para não deixar perguntas fixas no código.

## Campos
**Etapa 1** (conversa)
| Chave | Pergunta | Tipo | Obrigatório |
|---|---|---|---|
${table(1)}

**Etapa 2** (uma por vez; \`multi_select\` aceita várias opções, enviadas juntas separadas por vírgula e espaço)
| Chave | Pergunta | Tipo / opções | Obrigatório |
|---|---|---|---|
${table(2)}
${consent ? `\n## Consentimento (obrigatório na etapa 1)\nMostre uma caixa de seleção com o texto: "${consent.text}"${consent.linkUrl ? ` e o link "${consent.linkLabel || 'política'}" para ${origin}${consent.linkUrl}` : ''}. Só envie a etapa 1 com a caixa marcada (\`consent: "true"\`).\n` : ''}
## Chamadas (todas POST em ${endpoint})
1. **Início** (fim da etapa 1) \`{ "slug": "${slug}", "phase": "start", "formData": { ...campos da etapa 1, "consent": "true", "intent": "diagnostico", "_hp": "" }, "pageUrl": location.href, "referrer": document.referrer }\`
   Resposta: \`{ "ok": true, "token": "...", "lead_code": "..." }\`. Guarde o \`token\` **só em memória** (variável), nunca em localStorage, cookie ou URL.
2. **Resposta** (a cada pergunta da etapa 2) \`{ "slug": "${slug}", "phase": "answer", "token": "<token>", "key": "<chave>", "value": "<resposta>" }\`
3. **Fim** (depois da última) \`{ "slug": "${slug}", "phase": "finish", "token": "<token>", "formData": { "<chave>": "<resposta>", ... todas da etapa 2 } }\`
   Resposta: \`{ "ok": true, "message": "..." }\`: mostre a mensagem de agradecimento.

## Regras obrigatórias
1. Validação no navegador (o servidor valida de novo): nome com 2+ letras, WhatsApp com DDD (10 ou 11 dígitos, aplique máscara enquanto digita), e-mail no formato nome@dominio.com. Dado inválido não avança.
2. Anti-spam: campo oculto \`_hp\` (fora da tela, vazio) na etapa 1. Preenchido = envio descartado.
3. Para selects, envie exatamente o texto de uma das opções; qualquer outro valor é recusado. Respostas só entram para as chaves da tabela.
4. Segurança: o token só serve para esta sessão, expira em 2 horas e vale uma vez. Não registre o token em logs, analytics nem URL. A API nunca devolve dados de lead.
5. Em erro (\`ok: false\`), mostre o texto de \`error\` e deixe tentar de novo; desabilite o botão enquanto envia.
6. Modo Typeform: uma pergunta por tela, opções como cartões grandes, barra de progresso, botão voltar, "Pergunta X de N".
`;
}
