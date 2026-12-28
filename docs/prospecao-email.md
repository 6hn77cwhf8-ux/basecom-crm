# Prospeção por email — desenho do módulo

Estado a 28/12/2026. A 1.ª parte (dados, importação, cancelamento e decisão de envio) e a 2.ª parte (textos, aspeto do email e aprovação de lotes) estão feitas. **O CRM ainda não envia emails** e não está ligado a nenhum fornecedor.

## Como vai funcionar

1. **Escolher.** O CRM escolhe empresas da lista e, imediatamente antes de cada envio, pergunta à função `emailDecision` se aquela empresa pode receber.
2. **Escrever.** Textos fixos aprovados pelo Leonardo (três emails por sequência), com os campos preenchidos pelo CRM. **A IA não escreve estes emails** (decisão de 28/12/2026); fica para ler e classificar as respostas. Clientes NOS têm mensagem própria (renovação e upgrade).
3. **Enviar.** Em nome de Leonardo, Paula, Catarina ou Angela, como «BASECOM, agente NOS», sempre com a ligação para deixar de receber. Ritmo controlado: um limite de emails por caixa e por dia (configurável pelo Administrador), a subir aos poucos nas caixas novas, só no horário de trabalho.
4. **Ler as respostas.** A IA separa-as em: interessado, pedido de proposta, não obrigado, ausente, quer sair. Quem responde sai da sequência; quem quer sair fica bloqueado.
5. **Preparar a resposta.** A IA deixa um rascunho; uma pessoa revê e envia.
6. **Passar ao comercial.** Um interessado cria uma tarefa «Ligar» no CRM.
7. **Vigiar.** Devolvidos e queixas de spam são vistos todos os dias. Um devolvido marca o endereço inválido (e passa ao de reserva, se houver); uma queixa de spam conta como pedido para sair. Acima do limite configurado, o CRM pára os envios dessa caixa e avisa o Administrador.

A IA usa uma conta técnica do CRM, sem entrada pelo ecrã. Só lê o necessário para escrever, regista envios, cria tarefas e marca quem quer sair. Não vê faturação nem comissões.

## Partes

| Parte | O que inclui | Estado |
| --- | --- | --- |
| 1. Base | Dados, importação, cancelamento, decisão de envio | **Feita** |
| 2. Escrita e aprovação | Textos em Configurações, aspeto do email, quem assina, lotes para aprovar | **Feita** |
| 3. Envio | Ligação ao fornecedor, ritmo e aquecimento, registo de cada email | Espera pelo fornecedor |
| 4. Respostas | Leitura, classificação, rascunhos, tarefa «Ligar» | Por fazer |
| 5. Ecrã e vigilância | Estado de cada empresa, resultados, avisos | Por fazer |

## O que já existe

- **`email_prospects`**: uma linha por empresa com o email a usar, o de reserva, se está verificado, a origem «campanha de email», a sequência (`prospect` ou `nos_client`) e o estado (`not_started`, `active`, `replied`, `finished`, `opted_out`).
- **`companies.do_not_email`**: «Não contactar por email». Só trava os emails; o Ligar continua. O «Não contactar» (RGPD) já existente trava tudo.
- **`email_opt_outs`**: os pedidos para sair, por NIF e endereço. Continuam a valer se a empresa for apagada e voltar a entrar, e valem para todas as empresas com o mesmo endereço.
- **Importação**: Empresas › Importar ficheiro › «Importar lista de emails» (no ecrã Empresas não cabe: a 1300 px empurrava «Nova empresa» para fora), só o Administrador, com pré-visualização e código 2FA. O ficheiro preparado não traz o ID do CRM, por isso liga pelo **NIF**, que é único no CRM. Se um ficheiro futuro trouxer a coluna «ID CRM», usa essa e confirma o NIF.
- **Cancelamento**: `/cancelar-emails?t=…`, página pública sem login. A ligação é cifrada e autenticada com a `ENCRYPTION_KEY`: não se consegue alterar nem inventar, e não mostra o NIF nem o endereço. Abrir só pergunta; o botão confirma, porque os antivírus abrem ligações sozinhos. Aceita também o botão de um clique do Gmail e do Yahoo (RFC 8058: o email leva `List-Unsubscribe` com esta ligação e `List-Unsubscribe-Post: List-Unsubscribe=One-Click`).

### Quem não recebe

`emailDecision` (em `apps/server/src/email/eligibility.ts`) é **a única função** que decide. Quem enviar tem de a chamar imediatamente antes de cada envio, e nunca guardar a resposta para mais tarde. Recusa, com o motivo:

| Motivo | Quando |
| --- | --- |
| `not_found` | A empresa não existe |
| `do_not_contact` | «Não contactar» (RGPD) |
| `company_closed` | Empresa encerrada |
| `opted_out` | Pediu para sair (pela empresa, pelo NIF ou pelo endereço) |
| `waiting_period` | Prazo depois de uma recusa ou «Insatisfeito NOS» ainda a correr |
| `sold` | Venda feita no CRM que não caiu (a mesma regra das campanhas de chamadas) |
| `not_in_campaign` | Fora da lista de emails |
| `shared_email` | O endereço é partilhado e quem recebe é outra empresa |
| `email_invalid` | Verificação «Não», ou o endereço está marcado «Incorreto» na ficha |
| `email_not_verified` | Ainda por verificar |
| `replied` | Já respondeu |
| `sequence_ended` | Sequência terminada ou parada |

As empresas em carteira **podem** receber.

### Pedido para sair

- Marca «Não contactar por email» a empresa da ligação **e todas as que usam o mesmo endereço**, pára a sequência, deixa uma nota no histórico e um registo na auditoria. Na ficha aparece o aviso. As chamadas continuam.
- Fica guardado à parte (`email_opt_outs`), sem ligação à empresa: se a empresa for apagada e voltar a entrar, a importação seguinte marca-a logo outra vez.
- Importar de novo a lista nunca retira a marca nem recomeça a sequência.

## 2.ª parte: escrita e aprovação

- **Textos** em Configurações › Emails da campanha (só o Administrador): duas sequências (Captação e Clientes NOS), três emails cada, com assunto e texto. Começam com os textos aprovados pelo Leonardo.
  - Campos: `{nome do contacto}`, `{empresa}`, `{nome}` (de quem assina), `{telemóvel}`. Um campo que não exista é recusado ao gravar.
  - O nome do contacto é o do decisor indicado na ficha (a mesma regra do script do Ligar, com o tratamento: «Sr.», «Dra.»…). Sem ele, «Olá {nome do contacto},» passa a «Bom dia,».
  - Nunca sai um campo por preencher: esse email fica bloqueado e o lote mostra o motivo (ex.: «falta o telemóvel de quem assina»).
  - Dias entre emails configuráveis (começa em 7). A pré-visualização ao lado mostra o email enquanto se escreve.
- **Aspeto** (`packages/shared/src/email-campaign.ts`, `renderEmail`): texto corrido, sem logótipo no topo, sem título e sem caixas.
  - Dois botões leves feitos em HTML (tabelas, para funcionarem no Outlook, no Gmail e no telemóvel).
  - Assinatura com **uma única imagem** (`apps/desktop/src/renderer/public/email/assinatura-nos-basecom.png`, servida em `https://crm.basecom.pt/app/email/assinatura-nos-basecom.png`), com os logótipos da NOS em destaque e da BASECOM.
  - Cada email tem também a versão só de texto, com as duas ligações, e os cabeçalhos de cancelamento num clique para o envio (RFC 8058).
  - **«Sim, quero falar»** abre um email de resposta já escrito para a caixa de quem assina. **«Não tenho interesse»** abre a página de cancelamento da 1.ª parte (só o botão dessa página confirma). Os textos dos botões e da resposta são editáveis.
- **Rodapé fixo**, que os textos não conseguem apagar: assinatura (nome, linha do cargo, telemóvel e imagem), basecom.pt e «Cancelar aqui».
- **Quem assina:** lista em Configurações (nome, caixa de email, telemóvel, ativo). Ao preparar um lote, as empresas são repartidas por igual pelas pessoas ativas. A pessoa fica fixa ao aprovar, e a mesma pessoa assina os três emails dessa empresa. **As caixas e os telemóveis estão por preencher:** até lá, todos os emails ficam bloqueados.
- **Aprovar emails** (menu Comercial, só o Administrador):
  - escolher sequência, distrito, setor e quantidade;
  - ver quantas empresas entram, quantas ficam de fora (com os motivos) e quantas ficam para outro lote;
  - ver os três emails de até 5 empresas do lote, em HTML e em texto;
  - aprovar ou recusar. **Aprovar só deixa o lote pronto; não envia nada.**
  - Uma empresa não entra em dois lotes por enviar; recusar um lote liberta as empresas. Só entram empresas com a sequência por começar.
- **Acertos de 28/12/2026:**
  - **Nome da empresa nos emails** (assunto, texto e resposta já escrita), pela função `emailCompanyName`: curto e normal, sem maiúsculas seguidas e sem a forma legal no fim. Exemplo: «PADARIA CENTRAL, LDA» passa a «Padaria Central».
    - A lista de formas legais (Lda, Limitada, Unipessoal, S.A., Sociedade Unipessoal, SGPS…) está em Configurações › Emails da campanha.
    - As siglas claras ficam em maiúsculas: com pontos (A.B.C.), sem vogais (CTT) ou com algarismos (B2B). Num nome já escrito com minúsculas, as palavras curtas em maiúsculas também ficam («Clínica XPTO»).
    - Se ao tirar a forma legal não sobrar nome, fica o nome completo.
    - A descrição a seguir a « - » sai: «EXEMPLAR - ENGENHARIA E GESTÃO, LDA» passa a «Exemplar». Se a primeira parte tiver menos de 3 letras, fica o nome completo, só sem a forma legal. Três letras antes de « - » são uma sigla: «ABA - ACADEMIA, LDA» passa a «ABA».
    - Iniciais coladas ao apelido separam-se: «M.EXEMPLO & FILHOS» passa a «M. Exemplo & Filhos».
    - Também se reconhecem as formas legais coladas com hífen («-LDA», «-UNIPESSOAL LDA») e «UNIP LDA».
    - A meio do nome ficam em minúsculas: de, da, do, das, dos, e, em, a, o, para, com, ao, aos, à, às, no, na, nos, nas e que.
    - Só muda a forma como aparece no email: o nome da ficha não muda.
    - No ecrã «Aprovar emails» aparece a lista de todas as empresas do lote, com o nome tal como vai sair. O Administrador pode corrigir um nome antes de aprovar; a correção fica guardada na empresa (`email_prospects.email_company_name`) para os emails seguintes. Corrigir e deixar em branco volta ao nome automático.
  - **Linha por baixo do nome de quem assina:** «Gestor de Clientes NOS · Intermediário exclusivo NOS Empresas», igual para todos e editável em Configurações.
  - **Lote aprovado fica fechado.** Ao aprovar, ficam guardados com o lote os textos, os botões, a resposta já escrita, a linha do cargo, os dados de quem assina, os nomes das empresas e os nomes dos contactos.
    - Mudar as Configurações depois não altera um lote aprovado. Ao abri-lo, vê-se exatamente o que foi aprovado. O envio (3.ª parte) tem de usar o que ficou guardado com o lote.
    - Um lote por aprovar usa as Configurações do momento.
    - Se as Configurações mudarem entre preparar e aprovar, o ecrã avisa e mostra os emails atualizados. A aprovação é recusada se as Configurações mudaram depois de o Administrador ter aberto o lote, e também se algum email ficou bloqueado.
    - A ligação para cancelar e a decisão `emailDecision` continuam a ser calculadas no momento do envio, mesmo para lotes aprovados.
- **`emailDecision`** passou a decidir muitas empresas numa só consulta (`emailDecisions`), com a mesma regra e a mesma ordem dos motivos. Motivo novo **`proposal_open`**: oportunidade numa das etapas escolhidas em Configurações (por omissão: Proposta enviada, Em negociação e Aguarda docs). A decisão é repetida no envio: a aprovação do lote não a substitui.

## Decidido pelo Leonardo (28/12/2026)

- Caixas em nome de Leonardo, Paula, Catarina e Angela, como «BASECOM, agente NOS». As empresas são repartidas por igual; a mesma pessoa assina os três emails.
- Três emails por empresa, com cerca de uma semana entre cada um. Pára quando a empresa responde ou pede para sair.
- Textos fixos aprovados pelo Leonardo. A IA não os escreve; fica para ler e classificar as respostas.
- Aspeto discreto, igual nos três emails, com dois botões leves e os logótipos da NOS (em destaque) e da BASECOM na assinatura, numa só imagem. Há autorização escrita da NOS para usar o logótipo.
- Propostas em curso param de receber: **da Proposta enviada em diante** (Proposta enviada, Em negociação, Aguarda docs). Interesse e Levantamento continuam a receber.
- Vendas feitas no CRM ficam de fora, por agora.
- Clientes NOS entram, com mensagem própria de renovação e upgrade.
- Empresas em carteira entram.
- Os negócios da campanha são da empresa e não geram comissão.
- **Um negócio só conta como da campanha quando nasce de uma resposta a um email.** Se o comercial ligar por iniciativa própria a uma empresa da lista, a comissão é a normal.

## Comissões (regra decidida; cálculo num pedido à parte)

Nesta parte **nada mudou no cálculo**. A marca «campanha de email» na empresa não chega para decidir, porque a regra é a resposta ao email, não a presença na lista. Para o pedido seguinte, a proposta técnica é:

- quando uma resposta a um email gera uma oportunidade (pela tarefa «Ligar» criada pelo agente), a oportunidade fica marcada «da campanha de email»;
- as vendas dessa oportunidade não contam para os pontos, escalões, RAA nem Campeão de NIFs do comercial; a Receita NOS (só gerência) continua a contá-las;
- uma oportunidade aberta pelo comercial sem resposta a email segue a comissão normal.

Para confirmar nesse pedido: se a empresa ganha pela campanha fica sem carteira, e como se tratam os chargebacks destas vendas.

## Decisões em aberto

1. **Fornecedor:** o Brevo (ainda não respondeu se aceita a lista) ou caixas de prospeção próprias.
2. **Quem trata as respostas:** uma fila comum da BASECOM ou cada dono de caixa.
3. **Clientes com venda feita no CRM:** ficam fora, por agora (decisão de 28/12). Rever mais tarde se devem receber a mensagem de renovação.
4. **Quem pode retirar a marca «Não contactar por email».** Hoje não há botão; ninguém a retira.

## Obrigatório antes do primeiro envio

- **Preencher em Configurações a caixa de email e o telemóvel** de cada pessoa que assina (e o apelido da Paula).

- **Verificar os endereços** e importar de novo o ficheiro com a coluna «Email válido» (Sim/Não). A coluna está vazia: enquanto estiver, nenhuma empresa pode receber (`email_not_verified`).
- **Cruzar a lista com a lista nacional de oposição** da Direção-Geral do Consumidor. Ainda não está feito no CRM.
- **Guardar a prova do consentimento.** A autorização escrita da NOS para usar o logótipo já existe (28/12/2026): guardá-la junto da prova do consentimento.
- Se a `ENCRYPTION_KEY` do servidor mudar, as ligações para deixar de receber já enviadas deixam de funcionar: não a mudar depois do primeiro envio.
