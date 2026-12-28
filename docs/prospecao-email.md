# Prospeção por email — desenho do módulo

Estado a 28/12/2026. A primeira parte está feita (dados, importação, cancelamento e decisão de envio). **O CRM ainda não envia emails** e não está ligado a nenhum fornecedor.

## Como vai funcionar

1. **Escolher.** O CRM escolhe empresas da lista e, imediatamente antes de cada envio, pergunta à função `emailDecision` se aquela empresa pode receber.
2. **Escrever.** A IA escreve cada email com os dados do CRM (nome, setor, concelho, operadora, fim da fidelização), dentro de textos aprovados pelo Leonardo. Clientes NOS têm mensagem própria (renovação e upgrade).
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
| 2. Escrita | Textos por sequência, geração pela IA, ecrã de aprovação | Por fazer |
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

## Decidido pelo Leonardo (28/12/2026)

- Caixas em nome de Leonardo, Paula, Catarina e Angela, como «BASECOM, agente NOS».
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
3. **Clientes com venda feita no CRM:** hoje ficam fora, como nas campanhas de chamadas. Devem receber a mensagem de renovação?
4. **Empresas com proposta em curso:** hoje podem receber. Devem parar?
5. **Quem pode retirar a marca «Não contactar por email».** Hoje não há botão; ninguém a retira.

## Obrigatório antes do primeiro envio

- **Verificar os endereços** e importar de novo o ficheiro com a coluna «Email válido» (Sim/Não). A coluna está vazia: enquanto estiver, nenhuma empresa pode receber (`email_not_verified`).
- **Cruzar a lista com a lista nacional de oposição** da Direção-Geral do Consumidor. Ainda não está feito no CRM.
- **Guardar a prova do consentimento** e a **autorização da NOS/Noptis** para usar a marca.
- Se a `ENCRYPTION_KEY` do servidor mudar, as ligações para deixar de receber já enviadas deixam de funcionar: não a mudar depois do primeiro envio.
