/**
 * Envio de e-mail transacional pelo Resend. Sem RESEND_API_KEY não envia (devolve false, nunca derruba quem chamou).
 * RESEND_FROM: remetente já verificado no Resend, ex.: "F5 System <contato@seudominio>".
 */
const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** Identificação da empresa responsável no fim de todo e-mail do sistema (mesmos dados da Central de Gestão). */
const COMPANY_SIGNATURE = `<p style="font-family:Arial,sans-serif;max-width:480px;margin:24px auto 0;border-top:1px solid #e2e8f0;padding-top:12px;color:#94a3b8;font-size:11px;line-height:1.6">F5 System · Realizar festas e eventos LTDA · CNPJ 29.802.828/0001-45<br>Estrada do Rio Grande, 4374, Taquara, Rio de Janeiro/RJ, CEP 22723-002<br>contato@sistemaf5.com.br · (21) 99700-6264</p>`;

export async function sendMail(to: string, subject: string, html: string): Promise<boolean> {
  const key = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.RESEND_FROM || '').trim();
  if (!key || !from || !to) return false;
  try {
    const resp = await fetch('https://api.resend.com/emails', { signal: AbortSignal.timeout(15_000),
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html: html + COMPANY_SIGNATURE }),
    });
    // sem isto a recusa do provedor não aparece em lugar nenhum (o endereço não vai para o registro)
    if (!resp.ok) console.error('[mail] recusado', resp.status, (await resp.text().catch(() => '')).replace(/[^\s"<>]+@[^\s"<>]+/g, '***').slice(0, 300));
    return resp.ok;
  } catch (e: any) { console.error('[mail] falha no envio', e?.message); return false; }
}

export const spaceInviteMail = (spaceName: string, inviter: string, appUrl: string) => ({
  subject: `Você foi convidado para o espaço de trabalho ${spaceName}`,
  html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a">
<h2 style="margin:0 0 12px">Você foi convidado para o espaço de trabalho ${esc(spaceName)}</h2>
<p style="line-height:1.5">${esc(inviter)} convidou você para participar deste espaço no F5 System. Entre com o seu e-mail de sempre e aceite o convite na tela de espaços.</p>
<p style="margin:24px 0"><a href="${esc(appUrl)}" style="background:#0ea5e9;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">Abrir o F5 System</a></p>
<p style="font-size:12px;color:#64748b">Se você não esperava este convite, pode ignorar este e-mail.</p></div>`,
});

export const avatarReadyMail = (avatarName: string, ownerName: string, appUrl: string) => ({
  subject: `Seu avatar ${avatarName} está pronto`,
  html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a">
<h2 style="margin:0 0 12px">Seu avatar ${esc(avatarName)} está pronto</h2>
<p style="line-height:1.5">${esc(ownerName || 'Olá')}, a nossa equipe terminou de configurar ${esc(avatarName)}. Entre no F5: ele já mandou uma mensagem para você nas Mensagens para começar o treinamento: ${esc(avatarName)} faz algumas perguntas sobre a sua empresa e, quando estiver pronto, você libera para os atendimentos.</p>
<p style="margin:24px 0"><a href="${esc(appUrl)}" style="background:#0ea5e9;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">Abrir o F5</a></p></div>`,
});

/** Avatar em configuração: a equipe recebeu o pedido e começou a montar. */
export const avatarConfiguringMail = (avatarName: string, ownerName: string, appUrl: string) => ({
  subject: `Estamos configurando o seu avatar ${avatarName}`,
  html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a">
<h2 style="margin:0 0 12px">Recebemos as orientações do ${esc(avatarName)}</h2>
<p style="line-height:1.5">${esc(ownerName || 'Olá')}, o nosso time já está configurando o ${esc(avatarName)} na sua conta. Em breve ele estará disponível e você recebe um novo aviso para começar o treinamento. Se precisarmos de alguma informação, falamos com você pelo Suporte do F5.</p>
<p style="margin:24px 0"><a href="${esc(appUrl)}" style="background:#0ea5e9;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">Abrir o F5</a></p></div>`,
});

/** Convite de acesso SEM link de sessão: o botão só abre o primeiro acesso, onde a pessoa pede o próprio código (que vale 5 minutos). */
export const accessInviteMail = (name: string, inviter: string, appUrl: string) => ({
  subject: 'Seu acesso ao F5 System foi liberado',
  html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a">
<h2 style="margin:0 0 12px">${esc(name ? `Olá, ${name.split(' ')[0]}!` : 'Olá!')} Seu acesso foi liberado</h2>
<p style="line-height:1.5">${esc(inviter || 'O nosso time')} liberou o seu acesso ao F5 System. Toque no botão, informe este e-mail e enviaremos um código para você criar a sua senha. O código vale por 5 minutos.</p>
<p style="margin:24px 0"><a href="${esc(appUrl.replace(/\/$/, ''))}/primeiro-acesso" style="background:#0ea5e9;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700">Fazer meu acesso agora</a></p>
<p style="font-size:12px;color:#64748b">Se você não esperava este e-mail, pode ignorá-lo.</p></div>`,
});

export const identityCodeMail = (code: string, name: string) => ({
  subject: `${code} é o seu código de confirmação do F5`,
  html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#0f172a">
<h2 style="margin:0 0 12px">Confirme que é você</h2>
<p style="line-height:1.5">${esc(name || 'Olá')}, responda ao Fiore no WhatsApp com este código. Ele vale por 10 minutos.</p>
<p style="margin:24px 0;font-size:32px;font-weight:800;letter-spacing:8px">${esc(code)}</p>
<p style="font-size:12px;color:#64748b">Se você não pediu, não informe o código a ninguém e avise a gerência.</p></div>`,
});
