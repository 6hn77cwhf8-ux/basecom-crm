import { useEffect, useState } from "react";
import { EMAIL_LEGAL_FORMS, EMAIL_SEQUENCES, OPPORTUNITY_STAGES, emailCompanyName, renderEmail, type EmailCampaignConfig, type EmailSequenceId } from "@basecom/shared";
import { api } from "../api";
import { btn, btnDark, c, card, ErrorText, Field, input } from "../ui";

/** Imagem da assinatura servida com os ecrãs (/app/email/…). */
export const signatureImage = () => new URL("email/assinatura-nos-basecom.png", document.baseURI).href;

/** Pré-visualização do email numa moldura isolada (o HTML do email não mexe no resto do ecrã). */
export function EmailFrame({ html, height = 640 }: { html: string; height?: number }) {
  return <iframe title="Email tal como vai sair" sandbox="" srcDoc={html} style={{ width: "100%", height, border: `1px solid ${c.line}`, borderRadius: 12, background: "#fff" }} />;
}

/**
 * Configurações › Emails da campanha (28/12/2026): os textos aprovados pelo Administrador (3 por sequência), quem assina,
 * botões, resposta já escrita, dias entre emails e etapas que param os emails. A assinatura e o rodapé com a ligação
 * para cancelar são fixos: não se apagam nos textos.
 */
export function EmailCampaignSettings() {
  const [cfg, setCfg] = useState<EmailCampaignConfig | null>(null);
  const [seq, setSeq] = useState<EmailSequenceId>("prospect");
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { api.settings().then((s) => setCfg(s.emailCampaign ?? null)).catch((e) => setError(e.message)); }, []);
  if (!cfg) return <section style={{ ...card, padding: 24 }}>{error ? <ErrorText>{error}</ErrorText> : "A carregar…"}</section>;

  const set = (f: (x: EmailCampaignConfig) => void) => { const x = structuredClone(cfg); f(x); setCfg(x); setSaved(false); };
  const tpl = cfg.sequences[seq][step]!;
  const signer = cfg.signers.find((s) => s.active) ?? cfg.signers[0];
  const preview = renderEmail(cfg, tpl, { contactName: "Sr. Exemplo", company: emailCompanyName("EMPRESA EXEMPLO, LDA", cfg.legalForms ?? EMAIL_LEGAL_FORMS), signer },
    { unsubscribeUrl: "https://crm.basecom.pt/cancelar-emails?t=exemplo", imageUrl: signatureImage() });
  const area = { ...input, height: "auto", padding: 10, fontFamily: "inherit", lineHeight: 1.5, resize: "vertical" as const };
  const tab = (on: boolean) => ({ ...btn, height: 32, background: on ? c.ink : undefined, color: on ? "#fff" : undefined });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        <b style={{ fontSize: 16 }}>Textos dos emails</b>
        <span style={{ fontSize: 13, color: c.muted }}>
          Três emails por sequência. Campos que o CRM preenche: <b>{"{nome do contacto}"}</b>, <b>{"{empresa}"}</b>, <b>{"{nome}"}</b> (de quem assina) e <b>{"{telemóvel}"}</b>.
          Sem nome de contacto, «Olá {"{nome do contacto}"},» passa a «Bom dia,». Se faltar um campo, esse email fica bloqueado. A assinatura e o rodapé (basecom.pt e «Cancelar aqui») são fixos.
        </span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {EMAIL_SEQUENCES.map((s) => <button key={s.id} style={tab(seq === s.id)} onClick={() => { setSeq(s.id); setStep(0); }}>{s.label}</button>)}
          <span style={{ width: 12 }} />
          {[0, 1, 2].map((i) => <button key={i} style={tab(step === i)} onClick={() => setStep(i)}>Email {i + 1}</button>)}
        </div>
        <div className="bc-stack" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <Field label="Assunto"><input aria-label="Assunto" style={input} value={tpl.subject} onChange={(e) => set((x) => { x.sequences[seq][step]!.subject = e.target.value; })} /></Field>
            <Field label="Texto"><textarea aria-label="Texto do email" rows={16} style={area} value={tpl.body} onChange={(e) => set((x) => { x.sequences[seq][step]!.body = e.target.value; })} /></Field>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 13, color: c.muted }}>Pré-visualização (empresa «EMPRESA EXEMPLO, LDA» e contacto de exemplo, assina {signer?.name ?? "—"})</span>
            {preview.ok
              ? <><b style={{ fontSize: 14 }}>{preview.subject}</b><EmailFrame html={preview.html} height={560} /></>
              : <span role="alert" style={{ color: c.danger, fontSize: 14 }}>Este email ficaria bloqueado: falta {preview.missing.join(", ")}.</span>}
          </div>
        </div>
      </section>

      <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
        <b style={{ fontSize: 16 }}>Botões, resposta e assinatura</b>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Field label="Botão para falar"><input aria-label="Botão para falar" style={{ ...input, width: 220 }} value={cfg.buttons.yes} onChange={(e) => set((x) => { x.buttons.yes = e.target.value; })} /></Field>
          <Field label="Botão sem interesse (abre a página de cancelar)"><input aria-label="Botão sem interesse" style={{ ...input, width: 220 }} value={cfg.buttons.no} onChange={(e) => set((x) => { x.buttons.no = e.target.value; })} /></Field>
          <Field label="Dias entre emails"><input aria-label="Dias entre emails" type="number" min={1} max={60} style={{ ...input, width: 90 }} value={cfg.intervalDays} onChange={(e) => set((x) => { x.intervalDays = Number(e.target.value); })} /></Field>
        </div>
        <Field label="Resposta já escrita (botão para falar; vai para a caixa de quem assina)"><textarea aria-label="Resposta já escrita" rows={2} style={area} value={cfg.replyText} onChange={(e) => set((x) => { x.replyText = e.target.value; })} /></Field>
        <Field label="Linha por baixo do nome (igual para todos)"><input aria-label="Linha por baixo do nome" style={input} value={cfg.signatureRole} onChange={(e) => set((x) => { x.signatureRole = e.target.value; })} /></Field>
      </section>

      <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
        <b style={{ fontSize: 16 }}>Nome da empresa nos emails</b>
        <span style={{ fontSize: 13, color: c.muted }}>
          Nos emails, o nome sai curto e normal: sem maiúsculas seguidas e sem a forma legal no fim («PADARIA CENTRAL, LDA» passa a «Padaria Central»).
          Ficam em maiúsculas as siglas claras (com pontos, sem vogais ou com algarismos). O nome da ficha não muda. Cada nome pode ser corrigido à mão no ecrã «Aprovar emails».
        </span>
        <Field label="Formas legais a tirar do fim do nome (uma por linha)">
          <textarea aria-label="Formas legais" rows={6} style={{ ...area, maxWidth: 420 }} value={(cfg.legalForms ?? EMAIL_LEGAL_FORMS).join("\n")}
            onChange={(e) => set((x) => { x.legalForms = e.target.value.split("\n").map((v) => v.trim()).filter(Boolean); })} />
        </Field>
      </section>

      <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
        <b style={{ fontSize: 16 }}>Quem assina</b>
        <span style={{ fontSize: 13, color: c.muted }}>As empresas de cada lote são repartidas por igual pelas pessoas ativas. A mesma pessoa assina os três emails de uma empresa. Sem caixa de email ou telemóvel, os emails dessa pessoa ficam bloqueados.</span>
        {cfg.signers.map((s, i) => (
          <div key={s.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <input aria-label={`Nome ${i + 1}`} placeholder="Nome" style={{ ...input, width: 200 }} value={s.name} onChange={(e) => set((x) => { x.signers[i]!.name = e.target.value; })} />
            <input aria-label={`Caixa de email ${i + 1}`} placeholder="Caixa de email" style={{ ...input, width: 260 }} value={s.mailbox} onChange={(e) => set((x) => { x.signers[i]!.mailbox = e.target.value; })} />
            <input aria-label={`Telemóvel ${i + 1}`} placeholder="Telemóvel" style={{ ...input, width: 150 }} value={s.phone} onChange={(e) => set((x) => { x.signers[i]!.phone = e.target.value; })} />
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={s.active} onChange={(e) => set((x) => { x.signers[i]!.active = e.target.checked; })} />Ativo</label>
          </div>
        ))}
        <div><button style={btn} onClick={() => set((x) => { x.signers.push({ id: `p${Date.now().toString(36)}`, name: "", mailbox: "", phone: "", active: true }); })}>+ Pessoa</button></div>
      </section>

      <section style={{ ...card, padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
        <b style={{ fontSize: 16 }}>Proposta em curso</b>
        <span style={{ fontSize: 13, color: c.muted }}>Uma empresa com oportunidade numa destas etapas deixa de receber os emails. As empresas com venda feita no CRM ficam sempre de fora.</span>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
          {OPPORTUNITY_STAGES.filter((s) => s.open).map((s) => (
            <label key={s.id} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 14 }}>
              <input type="checkbox" checked={cfg.stopStages.includes(s.id)} onChange={(e) => set((x) => { x.stopStages = e.target.checked ? [...x.stopStages, s.id] : x.stopStages.filter((v) => v !== s.id); })} />{s.label}
            </label>
          ))}
        </div>
      </section>

      <ErrorText>{error}</ErrorText>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button style={btnDark} onClick={() => { setError(""); api.saveSetting("emailCampaign", cfg).then(() => setSaved(true)).catch((e) => setError(e.message)); }}>Guardar emails da campanha</button>
        {saved && <span role="status" style={{ color: c.ok, fontSize: 13, fontWeight: 600 }}>Guardado. Nenhum email foi enviado.</span>}
      </div>
    </div>
  );
}
