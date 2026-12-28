/**
 * Prospeção por email, 2.ª parte (28/12/2026): textos, campos automáticos e aspeto do email.
 * Regras puras, usadas pelo servidor (preparar e aprovar lotes) e pelo ecrã (pré-visualizar em Configurações).
 * Decidido pelo Leonardo: três emails por sequência, textos fixos aprovados por ele (a IA não os escreve),
 * aspeto discreto, dois botões leves e uma só imagem na assinatura (logótipos NOS e BASECOM).
 */

export type EmailSequenceId = "prospect" | "nos_client";
export type EmailTemplate = { subject: string; body: string };
export type EmailSigner = { id: string; name: string; mailbox: string; phone: string; active: boolean };
export type EmailCampaignConfig = {
  /** Dias entre um email e o seguinte da mesma empresa. */
  intervalDays: number;
  sequences: Record<EmailSequenceId, EmailTemplate[]>;
  buttons: { yes: string; no: string };
  /** Texto já escrito no email de resposta do botão «Sim, quero falar». */
  replyText: string;
  /** Linha por baixo do nome de quem assina. */
  signatureRole: string;
  signers: EmailSigner[];
  /** Etapas das Oportunidades que param os emails (proposta em curso). */
  stopStages: string[];
  /** Formas legais tiradas do fim do nome da empresa nos emails (Lda, S.A., …). Sem valor = EMAIL_LEGAL_FORMS. */
  legalForms?: string[];
};

export const EMAIL_SEQUENCES: { id: EmailSequenceId; label: string }[] = [
  { id: "prospect", label: "Captação" },
  { id: "nos_client", label: "Clientes NOS – renovação e upgrade" },
];

/** Campos que o CRM preenche. Qualquer outro texto entre chavetas é recusado ao gravar. */
export const EMAIL_FIELDS = ["nome do contacto", "empresa", "nome", "telemóvel"] as const;
export type EmailField = (typeof EMAIL_FIELDS)[number];
export const EMAIL_FIELD_LABEL: Record<EmailField, string> = {
  "nome do contacto": "o nome do contacto", empresa: "o nome da empresa", nome: "o nome de quem assina", telemóvel: "o telemóvel de quem assina",
};

const GREETING = /^Olá \{nome do contacto\},?[ \t]*$/m;

export const DEFAULT_EMAIL_CAMPAIGN: EmailCampaignConfig = {
  intervalDays: 7,
  sequences: {
    prospect: [
      { subject: "Comunicações da {empresa}", body: "Olá {nome do contacto},\n\nChamo-me {nome} e acompanho empresas como a {empresa} na escolha e gestão das suas comunicações, através das soluções NOS Empresas.\n\nMuitas empresas pagam por serviços que já não usam, ou têm internet e voz que não acompanham o ritmo da equipa. Se me enviar a última fatura, digo-lhe com clareza o que pode ser melhorado.\n\nFaz sentido falarmos 10 minutos?" },
      { subject: "Quando termina o contrato da {empresa}?", body: "Bom dia,\n\nEscrevi-lhe na semana passada sobre as comunicações da {empresa}.\n\nA pergunta mais útil costuma ser esta: sabe em que data termina a fidelização atual? É perto dessa data que há mais margem para rever condições, seja connosco ou com o operador que já têm.\n\nSe me disser a data, mesmo aproximada, volto a contactar só nessa altura." },
      { subject: "Fico por aqui", body: "Bom dia,\n\nComo não tive resposta, não quero insistir. Este é o meu último email sobre este assunto.\n\nSe um dia quiser rever as comunicações da {empresa}, basta responder a esta mensagem, que eu trato do resto.\n\nBom trabalho," },
    ],
    nos_client: [
      { subject: "O contrato NOS da {empresa}", body: "Olá {nome do contacto},\n\nChamo-me {nome} e trabalho na BASECOM, agente NOS para empresas.\n\nA {empresa} já é cliente NOS, e escrevo para saber se os serviços que têm continuam a servir bem: velocidade da internet, dados dos telemóveis e número de linhas.\n\nSe quiser, revejo consigo o que têm contratado e digo-lhe se há condições mais ajustadas ao que usam hoje.\n\nQual é a melhor altura para falarmos?" },
      { subject: "Mudou alguma coisa na {empresa}?", body: "Bom dia,\n\nVolto a escrever por causa dos serviços NOS da {empresa}.\n\nNormalmente vale a pena rever o contrato quando entrou ou saiu gente da equipa, abriram outro espaço, ou a internet ou os dados deixaram de chegar.\n\nAconteceu alguma destas coisas? Responda com uma linha e eu vejo o que se pode fazer." },
      { subject: "Fico disponível", body: "Bom dia,\n\nNão quero insistir, por isso este é o meu último email sobre este assunto.\n\nSe precisar de rever os serviços NOS da {empresa}, responda a esta mensagem, que eu ajudo.\n\nBom trabalho," },
    ],
  },
  buttons: { yes: "Sim, quero falar", no: "Não tenho interesse" },
  replyText: "Olá, quero falar sobre as comunicações da {empresa}. O melhor dia e contacto são: ",
  signatureRole: "Gestor de Clientes NOS · Intermediário exclusivo NOS Empresas",
  // Caixa e telemóvel de cada um ficam por preencher em Configurações: sem eles, os emails dessa pessoa ficam bloqueados.
  signers: [
    { id: "leonardo", name: "Leonardo Rocha", mailbox: "", phone: "", active: true },
    { id: "paula", name: "Paula", mailbox: "", phone: "", active: true },
    { id: "catarina", name: "Catarina Machado", mailbox: "", phone: "", active: true },
    { id: "angela", name: "Angela Dias", mailbox: "", phone: "", active: true },
  ],
  stopStages: ["proposal", "negotiation", "documents"],
};

/**
 * Formas legais que não aparecem no nome da empresa nos emails (28/12/2026). Compara-se sem pontos, espaços, «ª» nem
 * maiúsculas: «S.A.», «S. A.» e «SA» são a mesma. As mais compridas primeiro.
 */
export const EMAIL_LEGAL_FORMS = [
  "Sociedade Unipessoal Lda", "Sociedade Unipessoal", "Sociedade Anónima", "Sociedade por Quotas", "Unipessoal Lda", "Unipessoal", "Unip Lda", "Unip",
  "Limitada", "Lda", "Ld", "S.A.", "SGPS", "S.U.", "CRL", "EIRL", "ACE",
];

const VOWELS = /[aeiouáàâãéêíóôõúü]/i;
/** Palavras pequenas que ficam em minúsculas a meio do nome. */
const PARTICLES = new Set(["de", "da", "do", "das", "dos", "e", "em", "a", "o", "para", "com", "ao", "aos", "à", "às", "no", "na", "nos", "nas", "que"]);
/** Formas legais coladas com hífen ao resto do nome («EXEMPLO-LDA», «EXEMPLO-UNIPESSOAL LDA»): separa-as para as reconhecer. */
const GLUED_LEGAL = /\s*-\s*(?=(?:lda|ld|limitada|unipessoal|unip)\.?(?![\p{L}\d]))/giu;
/** Descrição a seguir a « - » («EXEMPLAR - ENGENHARIA E GESTÃO»): fica só a primeira parte. */
const DESCRIPTION = /\s+[-–—]\s+/u;
/** Iniciais coladas ao apelido («M.EXEMPLO» → «M. EXEMPLO»). */
const GLUED_INITIALS = /(^|[\s&(])((?:\p{L}\.)+)(?=\p{L}{2,})/gu;
const legalKey = (s: string) => s.normalize("NFC").toLowerCase().replace(/[.\sª]/g, "");

/** Uma palavra toda em maiúsculas que é claramente uma sigla: com pontos (A.B.C.), sem vogais (CTT) ou com algarismos (B2B). */
const isAcronym = (w: string) => {
  const letters = w.replace(/[^\p{L}]/gu, "");
  return letters.length > 0 && (/\p{L}\.\p{L}/u.test(w) || !VOWELS.test(letters) || (/\d/.test(w) && letters.length <= 4));
};
const capital = (w: string) => w.split(/([-'’])/).map((p) => (p.length > 1 || /\p{L}/u.test(p) ? p.charAt(0).toLocaleUpperCase("pt-PT") + p.slice(1).toLocaleLowerCase("pt-PT") : p)).join("");

/**
 * Nome da empresa como aparece nos emails (assunto, texto e resposta já escrita): curto e normal.
 * Tira a forma legal do fim e acaba com as maiúsculas seguidas («PADARIA CENTRAL, LDA» → «Padaria Central»).
 * As siglas claras ficam em maiúsculas; num nome escrito com minúsculas, as palavras curtas em maiúsculas também.
 * Se não sobrar nome, fica o nome completo. Só muda o email: o nome na ficha não muda.
 * Acertos de 28/12/2026: a descrição a seguir a « - » sai («EXEMPLAR - ENGENHARIA E GESTÃO, LDA» → «Exemplar»), salvo se a
 * primeira parte tiver menos de 3 letras; três letras antes de « - » são uma sigla («ABA»); iniciais coladas ao apelido
 * separam-se («M.EXEMPLO» → «M. Exemplo»); formas legais coladas com hífen («-LDA») e «UNIP LDA» também saem.
 */
export function emailCompanyName(name: string, legalForms: string[] = EMAIL_LEGAL_FORMS): string {
  const full = name.normalize("NFC").replace(GLUED_LEGAL, " ").replace(GLUED_INITIALS, (_, pre: string, ini: string) => `${pre}${ini.replace(/\./g, ". ")}`)
    .replace(/\s+/g, " ").trim();
  const forms = [...new Set(legalForms.map(legalKey).filter(Boolean))];
  let rest = full;
  for (;;) {
    const tokens = [...rest.matchAll(/[^\s,;]+/g)];
    let cut = -1;
    for (let n = Math.min(4, tokens.length); n >= 1 && cut < 0; n--) {
      const tail = tokens.slice(-n);
      if (forms.includes(legalKey(tail.map((t) => t[0]).join("")))) cut = tail[0]!.index!;
    }
    if (cut < 0) break;
    rest = rest.slice(0, cut).replace(/[\s,;:&–—-]+$/, "");
  }
  if (!rest.replace(/[^\p{L}\d]/gu, "")) rest = full;
  // Descrição a seguir a « - »: fica a primeira parte, se tiver pelo menos 3 letras. Três letras numa só palavra são uma sigla.
  const head = rest.split(DESCRIPTION)[0]!.trim();
  if (head !== rest) {
    const letters = head.replace(/[^\p{L}]/gu, "").length;
    if (letters === 3 && !/\s/.test(head)) return head.toLocaleUpperCase("pt-PT");
    if (letters >= 3) rest = head;
  }
  const shouting = !/\p{Ll}/u.test(rest);
  let first = true;
  return rest.split(" ").map((w) => {
    const isFirst = first;
    if (/\p{L}/u.test(w)) first = false;
    const upper = !/\p{Ll}/u.test(w) && /\p{Lu}/u.test(w);
    if (!upper) return w;
    if (isAcronym(w) || (!shouting && w.replace(/[^\p{L}]/gu, "").length <= 4)) return w;
    const lower = w.toLocaleLowerCase("pt-PT");
    if (!isFirst && PARTICLES.has(lower)) return lower;
    return capital(w);
  }).join(" ");
}

/** Campos entre chavetas que não existem (para recusar ao gravar). */
export function unknownEmailFields(text: string): string[] {
  return [...new Set([...text.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!).filter((f) => !(EMAIL_FIELDS as readonly string[]).includes(f)))];
}

export type EmailVars = { contactName?: string | null; company?: string | null; signer?: Partial<EmailSigner> | null };
export type EmailLinks = {
  /** Ligação de cancelamento da 1.ª parte (assinada). Obrigatória: sem ela o email não sai. */
  unsubscribeUrl: string;
  /** Imagem da assinatura (endereço público). */
  imageUrl: string;
  siteUrl?: string;
};
export type RenderedEmail =
  | { ok: true; subject: string; html: string; text: string; replyTo: string; replyUrl: string; headers: Record<string, string> }
  | { ok: false; missing: string[] };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Preenche os campos de um texto; devolve também os que faltaram. */
function fill(text: string, values: Record<EmailField, string>, missing: Set<string>) {
  return text.replace(/\{([^{}]*)\}/g, (all, f: string) => {
    if (!(EMAIL_FIELDS as readonly string[]).includes(f)) { missing.add(`campo desconhecido «${all}»`); return all; }
    const v = values[f as EmailField];
    if (!v) missing.add(EMAIL_FIELD_LABEL[f as EmailField]);
    return v;
  });
}

/**
 * Prepara um email tal como sai: assunto, HTML (botões em HTML, que funcionam no Outlook, no Gmail e no telemóvel),
 * versão só de texto e cabeçalhos de cancelamento num clique (RFC 8058).
 * Nunca deixa sair um campo por preencher: nesse caso devolve ok=false com o que falta.
 * A assinatura e o rodapé (basecom.pt e «Cancelar aqui») são fixos e não dependem dos textos.
 */
export function renderEmail(cfg: Pick<EmailCampaignConfig, "buttons" | "replyText" | "signatureRole">, tpl: EmailTemplate, vars: EmailVars, links: EmailLinks): RenderedEmail {
  const s = vars.signer ?? {};
  const values: Record<EmailField, string> = {
    "nome do contacto": (vars.contactName ?? "").trim(), empresa: (vars.company ?? "").trim(), nome: (s.name ?? "").trim(), telemóvel: (s.phone ?? "").trim(),
  };
  const missing = new Set<string>();
  // Sem nome de contacto, «Olá {nome do contacto},» passa a «Bom dia,».
  const body0 = values["nome do contacto"] ? tpl.body : tpl.body.replace(GREETING, "Bom dia,");
  const subject = fill(tpl.subject, values, missing).replace(/\s+/g, " ").trim();
  const body = fill(body0, values, missing).trim();
  const reply = fill(cfg.replyText, values, missing);
  // A assinatura leva sempre o nome e o telemóvel; a resposta vai para a caixa de quem assina.
  if (!values.nome) missing.add(EMAIL_FIELD_LABEL.nome);
  if (!values.telemóvel) missing.add(EMAIL_FIELD_LABEL.telemóvel);
  const mailbox = (s.mailbox ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailbox)) missing.add("a caixa de email de quem assina");
  if (!subject) missing.add("o assunto");
  if (!body) missing.add("o texto");
  if (!/^https:\/\//.test(links.unsubscribeUrl)) missing.add("a ligação para cancelar");
  if (missing.size) return { ok: false, missing: [...missing] };

  const site = links.siteUrl ?? "https://basecom.pt";
  const replyUrl = `mailto:${mailbox}?subject=${encodeURIComponent(`Re: ${subject}`)}&body=${encodeURIComponent(reply)}`;
  const font = "font-family:Arial,Helvetica,sans-serif;";
  const paras = body.split(/\n\s*\n/).map((p) => `<p style="margin:0 0 18px;${font}font-size:16px;line-height:1.6;color:#1a1a1a">${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("\n");
  // Botões «à prova de bala»: a margem interior fica na célula da tabela (o Outlook ignora-a na ligação).
  const button = (href: string, label: string, strong: boolean) =>
    `<td style="border:${strong ? "2px solid #FF5A00" : "1px solid #c8c8c8"};border-radius:6px;padding:11px 20px" bgcolor="#ffffff">` +
    `<a href="${esc(href)}" style="${font}font-size:15px;${strong ? "font-weight:bold;color:#111111" : "color:#444444"};text-decoration:none;display:inline-block">${esc(label)}</a></td>`;
  const html = `<!DOCTYPE html>
<html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff"><tr><td align="left" style="padding:24px 16px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td>
${paras}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 28px"><tr>
${button(replyUrl, cfg.buttons.yes, true)}
<td style="width:12px;font-size:0;line-height:0">&nbsp;</td>
${button(links.unsubscribeUrl, cfg.buttons.no, false)}
</tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px"><tr>
<td style="border-left:3px solid #FF5A00;padding:2px 0 2px 16px">
<p style="margin:0 0 4px;${font}font-size:16px;font-weight:bold;color:#111111">${esc(values.nome)}</p>
<p style="margin:0;${font}font-size:14px;line-height:1.5;color:#555555">${esc(cfg.signatureRole)}<br>${esc(values.telemóvel)}</p>
<img src="${esc(links.imageUrl)}" width="200" height="52" alt="NOS Empresas · BASECOM" style="display:block;border:0;margin-top:14px;width:200px;height:52px">
</td></tr></table>
<p style="margin:0;${font}font-size:13px;line-height:1.6;color:#888888"><a href="${esc(site)}" style="color:#888888">basecom.pt</a><br>Não quer receber mais emails? <a href="${esc(links.unsubscribeUrl)}" style="color:#888888">Cancelar aqui</a>.</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
  const text = [
    body, "",
    `${cfg.buttons.yes}: ${replyUrl}`,
    `${cfg.buttons.no}: ${links.unsubscribeUrl}`, "",
    "--", values.nome, cfg.signatureRole, values.telemóvel, "",
    "basecom.pt",
    `Não quer receber mais emails? Cancelar aqui: ${links.unsubscribeUrl}`,
  ].join("\n");
  return {
    ok: true, subject, html, text, replyTo: mailbox, replyUrl,
    headers: { "List-Unsubscribe": `<${links.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}
