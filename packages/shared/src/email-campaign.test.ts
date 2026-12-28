import { describe, expect, it } from "vitest";
import { DEFAULT_EMAIL_CAMPAIGN as CFG, EMAIL_SEQUENCES, renderEmail, unknownEmailFields, emailCompanyName } from "./email-campaign.js";

// Só dados fictícios.
const signer = { id: "s1", name: "Rita Exemplo", mailbox: "rita@exemplo.invalid", phone: "910 000 000", active: true };
const links = { unsubscribeUrl: "https://crm.exemplo.invalid/cancelar-emails?t=abc.def", imageUrl: "https://crm.exemplo.invalid/app/email/assinatura-nos-basecom.png" };
const vars = { contactName: "Sr. Teste", company: "Fictícia & Filhos, Lda", signer };
const ok = (r: ReturnType<typeof renderEmail>) => { if (!r.ok) throw new Error(r.missing.join(", ")); return r; };

describe("emails da prospeção", () => {
  it("preenche os campos do CRM no assunto, no texto e na resposta", () => {
    const r = ok(renderEmail(CFG, CFG.sequences.prospect[0]!, vars, links));
    expect(r.subject).toBe("Comunicações da Fictícia & Filhos, Lda");
    expect(r.text).toMatch(/^Olá Sr\. Teste,\n\nChamo-me Rita Exemplo e acompanho empresas como a Fictícia & Filhos, Lda/);
    expect(r.html).toContain("Fictícia &amp; Filhos, Lda");
    expect(r.html).not.toMatch(/\{[^}]*\}/);
    expect(decodeURIComponent(r.replyUrl)).toBe("mailto:rita@exemplo.invalid?subject=Re: Comunicações da Fictícia & Filhos, Lda&body=Olá, quero falar sobre as comunicações da Fictícia & Filhos, Lda. O melhor dia e contacto são: ");
    expect(r.replyTo).toBe("rita@exemplo.invalid");
  });

  it("sem nome de contacto, «Olá {nome do contacto},» passa a «Bom dia,»", () => {
    const r = ok(renderEmail(CFG, CFG.sequences.nos_client[0]!, { ...vars, contactName: "  " }, links));
    expect(r.text.startsWith("Bom dia,\n\nChamo-me Rita Exemplo")).toBe(true);
  });

  it("o nome do contacto noutro sítio do texto, sem contacto, bloqueia o email", () => {
    const r = renderEmail(CFG, { subject: "Para {nome do contacto}", body: "Bom dia," }, { ...vars, contactName: "" }, links);
    expect(r).toEqual({ ok: false, missing: ["o nome do contacto"] });
  });

  it("nunca sai um campo por preencher: fica bloqueado com o motivo", () => {
    expect(renderEmail(CFG, CFG.sequences.prospect[0]!, { ...vars, company: "" }, links)).toEqual({ ok: false, missing: ["o nome da empresa"] });
    expect(renderEmail(CFG, CFG.sequences.prospect[1]!, { ...vars, signer: { ...signer, phone: "" } }, links)).toEqual({ ok: false, missing: ["o telemóvel de quem assina"] });
    expect(renderEmail(CFG, CFG.sequences.prospect[1]!, { ...vars, signer: { ...signer, mailbox: "" } }, links)).toEqual({ ok: false, missing: ["a caixa de email de quem assina"] });
    expect(renderEmail(CFG, CFG.sequences.prospect[1]!, { ...vars, signer: null }, links).ok).toBe(false);
    expect(renderEmail(CFG, { subject: "Olá {cargo}", body: "Texto" }, vars, links)).toEqual({ ok: false, missing: ["campo desconhecido «{cargo}»"] });
    expect(renderEmail(CFG, CFG.sequences.prospect[0]!, vars, { ...links, unsubscribeUrl: "" })).toEqual({ ok: false, missing: ["a ligação para cancelar"] });
  });

  it("os seis emails têm os dois botões, a assinatura com uma só imagem e a ligação para cancelar, em HTML e em texto", () => {
    for (const { id } of EMAIL_SEQUENCES) {
      for (const tpl of CFG.sequences[id]) {
        const r = ok(renderEmail(CFG, tpl, vars, links));
        expect(r.html).toContain(">Sim, quero falar</a>");
        expect(r.html).toContain(">Não tenho interesse</a>");
        expect(r.html.match(/href="https:\/\/crm\.exemplo\.invalid\/cancelar-emails\?t=abc\.def"/g)).toHaveLength(2); // botão e rodapé
        expect(r.html.match(/<img /g)).toHaveLength(1);
        expect(r.html).toContain("Gestor de Clientes NOS · Intermediário exclusivo NOS Empresas<br>910 000 000");
        expect(r.html).toContain(">basecom.pt</a>");
        expect(r.html).not.toMatch(/\{[^}]*\}/);
        expect(r.text).toContain(`Sim, quero falar: ${r.replyUrl}`);
        expect(r.text).toContain(`Não tenho interesse: ${links.unsubscribeUrl}`);
        expect(r.text).toContain(`Cancelar aqui: ${links.unsubscribeUrl}`);
        expect(r.headers).toEqual({ "List-Unsubscribe": `<${links.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
      }
    }
  });

  it("o rodapé não depende dos textos: apagar tudo do texto não tira a ligação para cancelar", () => {
    const r = ok(renderEmail(CFG, { subject: "Assunto", body: "Só isto." }, vars, links));
    expect(r.html).toContain("Cancelar aqui</a>");
  });

  it("os botões são texto em HTML (não imagens) e mudam com a configuração", () => {
    const r = ok(renderEmail({ ...CFG, buttons: { yes: "Quero proposta", no: "Agora não" } }, CFG.sequences.prospect[0]!, vars, links));
    expect(r.html).toContain(">Quero proposta</a>");
    expect(r.html).toContain(">Agora não</a>");
  });

  it("o texto dos clientes protege o HTML (sem código a entrar pelo nome da empresa)", () => {
    const r = ok(renderEmail(CFG, CFG.sequences.prospect[0]!, { ...vars, company: "<b>X</b>" }, links));
    expect(r.html).not.toContain("<b>X</b>");
  });

  it("deteta campos desconhecidos para recusar ao gravar", () => {
    expect(unknownEmailFields("Olá {nome do contacto}, da {empresa} — {cargo} {Empresa}")).toEqual(["cargo", "Empresa"]);
    expect(unknownEmailFields(CFG.replyText)).toEqual([]);
  });
});

describe("emailCompanyName: nome da empresa nos emails (28/12/2026)", () => {
  it("tira a forma legal e acaba com as maiúsculas seguidas", () => {
    expect(emailCompanyName("PADARIA CENTRAL, LDA")).toBe("Padaria Central");
    expect(emailCompanyName("Café Ensaio, Lda.")).toBe("Café Ensaio");
    expect(emailCompanyName("OFICINA MODELO - SOCIEDADE UNIPESSOAL, LDA")).toBe("Oficina Modelo");
    expect(emailCompanyName("Hotel Fictício Unipessoal Lda")).toBe("Hotel Fictício");
    expect(emailCompanyName("EXEMPLO TÊXTIL, S.A.")).toBe("Exemplo Têxtil");
    expect(emailCompanyName("Exemplo Têxtil SA")).toBe("Exemplo Têxtil");
    expect(emailCompanyName("GRUPO TESTE SGPS, S. A.")).toBe("Grupo Teste");
    expect(emailCompanyName("LOJA DEMO LIMITADA")).toBe("Loja Demo");
    expect(emailCompanyName("Atelier Ficção Ld.ª")).toBe("Atelier Ficção");
  });
  it("palavras pequenas a meio ficam em minúsculas; hífenes e apóstrofos", () => {
    expect(emailCompanyName("PADARIA DO BAIRRO E FILHOS, LDA")).toBe("Padaria do Bairro e Filhos");
    expect(emailCompanyName("A CASA DA ESQUINA, LDA")).toBe("A Casa da Esquina");
    expect(emailCompanyName("SANTA-MARIA D'OURO, LDA")).toBe("Santa-Maria D'Ouro");
  });
  it("as siglas claras ficam em maiúsculas", () => {
    expect(emailCompanyName("CTT EXPRESSO TESTE, LDA")).toBe("CTT Expresso Teste");
    expect(emailCompanyName("A.B.C. CONSULTORES, LDA")).toBe("A.B.C. Consultores");
    expect(emailCompanyName("B2B SOLUÇÕES, LDA")).toBe("B2B Soluções");
    // Num nome já escrito com minúsculas, as palavras curtas em maiúsculas são siglas.
    expect(emailCompanyName("Clínica XPTO Saúde, Lda")).toBe("Clínica XPTO Saúde");
    expect(emailCompanyName("Padaria CENTRAL, Lda")).toBe("Padaria Central");
  });
  it("se não sobrar nome, usa o nome completo", () => {
    expect(emailCompanyName("UNIPESSOAL LDA")).toBe("Unipessoal Lda");
    expect(emailCompanyName("S.A.")).toBe("S.A.");
  });
  it("não mexe num nome já curto e normal; a lista de formas legais é configurável", () => {
    expect(emailCompanyName("Empresa Exemplo")).toBe("Empresa Exemplo");
    expect(emailCompanyName("Empresa Exemplo, Lda", ["S.A."])).toBe("Empresa Exemplo, Lda");
  });
});

describe("emailCompanyName: acertos ao nome (28/12/2026)", () => {
  it("tira a descrição a seguir a « - »", () => {
    expect(emailCompanyName("EXEMPLAR - ENGENHARIA E GESTÃO, LDA")).toBe("Exemplar");
    expect(emailCompanyName("CASA FICTÍCIA - COMÉRCIO DE MÓVEIS UNIPESSOAL LDA")).toBe("Casa Fictícia");
    expect(emailCompanyName("Modelo – Serviços de Limpeza, Lda")).toBe("Modelo");
    // Hífen sem espaços faz parte do nome.
    expect(emailCompanyName("SANTA-MARIA EXEMPLO, LDA")).toBe("Santa-Maria Exemplo");
  });
  it("se a primeira parte tiver menos de 3 letras, fica o nome completo sem a forma legal", () => {
    expect(emailCompanyName("AB - ACADEMIA EXEMPLO, LDA")).toBe("Ab - Academia Exemplo");
    expect(emailCompanyName("X - OFICINA TESTE, LDA")).toBe("X - Oficina Teste");
  });
  it("três letras antes de « - » são uma sigla", () => {
    expect(emailCompanyName("ABA - ACADEMIA, LDA")).toBe("ABA");
    expect(emailCompanyName("Ifo - Instituto Fictício, Lda")).toBe("IFO");
  });
  it("iniciais coladas ao apelido separam-se", () => {
    expect(emailCompanyName("M.EXEMPLO & FILHOS")).toBe("M. Exemplo & Filhos");
    expect(emailCompanyName("J.M.TESTE, LDA")).toBe("J. M. Teste");
    // Siglas com pontos e sem apelido colado não mudam.
    expect(emailCompanyName("A.B.C. CONSULTORES, LDA")).toBe("A.B.C. Consultores");
  });
  it("reconhece «-LDA», «-UNIPESSOAL LDA» e «UNIP LDA» como forma legal", () => {
    expect(emailCompanyName("PADARIA EXEMPLO-LDA")).toBe("Padaria Exemplo");
    expect(emailCompanyName("OFICINA TESTE-UNIPESSOAL LDA")).toBe("Oficina Teste");
    expect(emailCompanyName("LOJA FICÇÃO UNIP LDA")).toBe("Loja Ficção");
    expect(emailCompanyName("LOJA FICÇÃO, UNIP. LDA")).toBe("Loja Ficção");
  });
  it("«ao», «aos», «à», «às», «no», «na», «nos», «nas» e «que» ficam em minúsculas a meio do nome", () => {
    expect(emailCompanyName("CAFÉ AO CANTO, LDA")).toBe("Café ao Canto");
    expect(emailCompanyName("ROUPA AOS MONTES, LDA")).toBe("Roupa aos Montes");
    expect(emailCompanyName("PÃO À PORTA, LDA")).toBe("Pão à Porta");
    expect(emailCompanyName("COMIDA ÀS HORAS, LDA")).toBe("Comida às Horas");
    expect(emailCompanyName("TASCA NO LARGO, LDA")).toBe("Tasca no Largo");
    expect(emailCompanyName("LOJA NA PRAÇA, LDA")).toBe("Loja na Praça");
    expect(emailCompanyName("FEITO NOS AÇORES, LDA")).toBe("Feito nos Açores");
    expect(emailCompanyName("FLORES NAS JANELAS, LDA")).toBe("Flores nas Janelas");
    expect(emailCompanyName("A CASA QUE CANTA, LDA")).toBe("A Casa que Canta");
    // No início do nome, a primeira palavra fica com maiúscula.
    expect(emailCompanyName("NA PRAÇA EXEMPLO, LDA")).toBe("Na Praça Exemplo");
  });
});
