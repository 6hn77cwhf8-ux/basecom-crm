# Prospeção por email — desenho do módulo

Estado a 28/12/2026. A primeira parte está feita (dados, importação, cancelamento e decisão de envio). **O CRM ainda não envia emails** e não está ligado a nenhum fornecedor.

## Como vai funcionar

1. **Escolher.** O CRM escolhe empresas da lista e, imediatamente antes de cada envio, pergunta à função `emailDecision` se aquela empresa pode receber.
2. **Escrever.** A IA escreve cada email com os dados do CRM (nome, setor, concelho, operadora, fim da fidelização), dentro de textos aprovados pelo Leonardo. Clientes NOS têm mensagem própria (renovação e upgrade).
3. **Enviar.** Em nome de Leonardo, Paula, Catarina ou Angela, como «BASECOM, agente NOS», sempre com a ligação para deixar de receber.
4. **Ler as respostas.** A IA separa-as em: interessado, pedido de proposta, não obrigado, ausente, quer sair. Quem responde sai da sequência; quem quer sair fica bloqueado.
5. **Preparar a resposta.** A IA deixa um rascunho; uma pessoa revê e envia.
6. **Passar ao comercial.** Um interessado cria uma tarefa «Ligar» no CRM.
7. **Vigiar.** Devolvidos e queixas de spam são vistos todos os dias; acima do limite, o CRM avisa.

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
- **Importação**: Empresas › Importar ficheiro › «Importar lista de emails», só o Administrador, com pré-visualização e código 2FA. O ficheiro preparado não traz o ID do CRM, por isso liga pelo **NIF**, que é único no CRM. Se um ficheiro futuro trouxer a coluna «ID CRM», usa essa e confirma o NIF.
- **Cancelamento**: `/cancelar-emails?t=…`. A ligação é cifrada e autenticada com a `ENCRYPTION_KEY`. Abrir só pergunta; o botão confirma, porque os antivírus abrem ligações sozinhos. Aceita também o botão de um clique do Gmail e do Yahoo. **Se a `ENCRYPTION_KEY` mudar, as ligações já enviadas deixam de funcionar.**

### Quem não recebe

`emailDecision` recusa: empresa inexistente, «Não contactar», encerrada, que pediu para sair, em prazo de recusa ou «Insatisfeito NOS», com venda feita no CRM, fora da lista, com email partilhado (recebe outra empresa), com email inválido ou por verificar, ou com a sequência terminada.

As empresas em carteira **podem** receber.

## Decidido pelo Leonardo (28/12/2026)

- Caixas em nome de Leonardo, Paula, Catarina e Angela.
- Clientes NOS entram, com mensagem própria.
- Empresas em carteira entram.
- Os negócios da campanha são da empresa e não geram comissão.
- O Brevo ainda não respondeu se aceita a lista: não se liga nenhum fornecedor.

## Comissões: proposta, por confirmar

Nada mudou no cálculo. **A marca «campanha de email» na empresa não chega para decidir a comissão:** a lista tem 22.087 empresas, e uma venda conseguida só por telefone também perderia a comissão.

Proposta: a marca passa também para a **oportunidade**, quando esta nasce de uma resposta a um email. As vendas dessa oportunidade não contam para pontos, escalões, RAA nem Campeão de NIFs do comercial. A Receita NOS (só gerência) continua a contá-las.

Por confirmar:
1. É a resposta ao email que torna o negócio da empresa, ou basta a empresa ter recebido um email?
2. Se já havia uma oportunidade aberta de um comercial antes do email, o negócio é dele?
3. A empresa ganha nesta campanha fica sem carteira?
4. Um chargeback destas vendas também não desconta nada ao comercial?

## Decisões em aberto

1. **Fornecedor:** Brevo (cerca de 2 meses, falta a resposta escrita) ou caixas de prospeção (cerca de 9 meses com 8 caixas).
2. **Domínio de envio, conta e textos:** o que já existe.
3. **Objetivo e data:** reuniões ou renovações primeiro, e até quando.
4. **Quem trata as respostas:** uma fila comum da BASECOM ou cada dono de caixa.
5. **Clientes com venda feita no CRM:** hoje ficam fora, como nas campanhas de chamadas. Devem receber a mensagem de renovação?
6. **Empresas com proposta em curso:** hoje podem receber. Convém pará-las?
7. **Email de reserva:** passar a ele sozinho quando o principal é devolvido, ou pedir confirmação?
8. **Voltar atrás:** quem pode retirar a marca «Não contactar por email». Hoje não há botão.

## Obrigatório antes do primeiro envio

- Verificar os endereços e importar de novo o ficheiro com a coluna «Email válido» (Sim/Não). Enquanto estiver vazia, nenhuma empresa pode receber.
- Cruzar a lista com a lista nacional de oposição da Direção-Geral do Consumidor. **Ainda não está feito no CRM.**
- Guardar a prova do consentimento e a autorização da NOS/Noptis para usar a marca.
