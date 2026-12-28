# Alterações pedidas para versões futuras

Lista de pedidos do Leonardo (Administrador) que ficam para uma próxima versão.
Cada linha só sai daqui depois de feita, testada e publicada com a autorização dele.

## Publicado a 27/11/2026

- **0.16.1 (12:44):** chamada a entrar com uma só caixa, «Atender e abrir script» atende no telemóvel e abre o script grande da empresa certa. App Android 0.16.21.
- **0.16.2 (12:58):** SMS «Tentámos ligar» com dois modelos (Novos clientes e Clientes atuais), editáveis em Configurações › Mensagens; comercial «A trabalhar» parado fora do Ligar volta sozinho ao Ligar ao fim de 3 min (Configurações › Limites de tempo; 0 desliga). **Por confirmar em uso real:** o regresso automático (o ensaio local não chegou a ficar com a comercial no estado «A trabalhar»).

## Publicado a 02/12/2026 · 0.17.2

- **Oportunidades › Ligar:** liga sem resultado de campanha; ao desligar abre a nota de feedback com Ganha e Perdida.
- **Agenda e ficha:** no fim da chamada, feedback de contacto (nota, próximo contacto que reagenda a tarefa, Ganha/Perdida); «Outro resultado» abre os resultados de campanha. A chamada da ficha é uma barra em baixo e a ficha continua a dar para consultar.
- **Telemóveis primeiro** (Configurações › Tentativas, ligado por omissão): liga sempre primeiro para os telemóveis válidos, mesmo com um fixo principal; o fixo só quando os telemóveis estiverem incorretos ou em «Não atende permanentemente».
- Corrigido: a chamada da Agenda falhava com «Consultei a NOS» em empresas de campanhas de clientes atuais.

## Publicado a 02/12/2026 · 0.17.0

- **0.16.3 — chamadas a entrar (relato de 27/11, telemóvel TCL 20R 5G, app 0.16.21):**
  - «Empresa errada»: ao atender, a contagem para a seguinte retomava e o Ligar carregava (e podia marcar) a empresa seguinte da fila por cima da que estava a ligar. Corrigido.
  - «Continua a tocar»: a app tenta atender da forma normal e, se ao fim de 1,5 s ainda tocar, como o botão de uns auriculares. Diz ao CRM se conseguiu; se não, aparece no CRM o aviso vermelho «Atenda no telemóvel: …» com o motivo, que também fica na auditoria («telemovel_nao_atendeu»).
  - **NN sem L2B (pedido de 30/11):** numa proposta NN, ou numa empresa que ainda não é cliente NOS, «Cliente desistiu», Perdida e recusa depois de proposta já não pedem a mensalidade L2B nem os meses que faltam. Clientes NOS continuam a pedir.
- **Design v2 (estilo Apple, pedido de 30/11):** todos os ecrãs com as cores, botões, cartões e menu do guia (docs/design-v2/guia.md), em claro e escuro. Ecrãs com maqueta: Resumo, Ligar, resultados, Em cliente, Agenda, Oportunidades (quadro, menu «⋯», painel), Ficha, O meu dia. Novos clientes e Clientes atuais = lista de Empresas filtrada por tipo de conta. Nomes das empresas mostrados em capitalização normal.
- **Por confirmar em uso real:** «Atender» no TCL 20R 5G (atualizar a app Android); regresso automático ao Ligar.
- **Por fazer:** Objetivos continua «Em construção» (faltam as regras). Solicitações feitas a 16/12: tipos Pendente, Portabilidade, Cancelamento, Reclamação, Refazer VPro, Avaria (configuráveis, sem subtipos); comercial vê as suas, CE e Administrador tudo; fecha o responsável ou o Administrador com resolução; aviso sem movimento ao fim de 2 dias úteis. Relatórios feitos a 16/12: Resultados de chamadas, Oportunidades e Produção por ciclo; Excel só do Administrador, com 2FA. a caixa «Com quem está a falar» e algumas janelas antigas só receberam as cores novas.

## Exportação do ponto (Excel) — pedido de 16/11/2026, fase de testes

- Feito (confirmado a 16/12): uma folha por comercial, só tempo de login, só o Administrador, totais de dias e horas no fim.

Não é para hoje nem para amanhã: fica para quando se juntarem as alterações dos testes.

1. **Uma folha por comercial** no ficheiro Excel.
2. **Soma do tempo diário de login**: o tempo do ponto conta só pelo login (entrada até saída, sem o almoço). Não se separa nem se soma Formação, Apoio, Office, Em cliente, Intervalo, etc.
3. **Só o Administrador exporta**, e apenas quando entra com o login de Administrador. Hoje o Chefe de Equipa também pode exportar a sua equipa; isto deixa de ser possível.

4. **No fim de cada folha, os totais do período**: número de dias de trabalho e total de horas de login.

## Tema escuro, fotos e Pipeline — pedido de 16/11/2026 (desenho por aprovar)

Desenho: https://claude.ai/artifact/U2NSSE9SRcvhQhsumFExEu

1. **Dois temas, Claro e Escuro (azul-noite)**, à escolha de cada pessoa, mais «Automático» (segue o Windows/Mac). Fica guardado por login.
2. **Fotos das pessoas** (carregadas em Equipa comercial); até lá, iniciais.
3. **Pipeline (Oportunidades)** com cores por etapa, cartão com OP, estado pela regra dos 7 dias, barra de dias sem atividade e foto do comercial; vista «Por etapa» e «Por comercial».

Decidido a 17/11/2026:
- Cores do tema escuro aprovadas (desenho, ecrãs 1 a 9).
- A vista «Por comercial» é vista pelo Administrador e pelo Chefe de Equipa.
- Campo novo «valor proposto (€/mês)» na oportunidade (soma por coluna e por comercial).
- Tudo o que é novo (Pipeline com cores, fotos, valor proposto, vista por comercial) também no **tema claro**, com as mesmas funções.

## Melhorias de 17/11/2026

Desenhos 10 a 12 em https://claude.ai/artifact/U2NSSE9SRcvhQhsumFExEu

Aprovado:
- **Callback com atalhos**: «1 hora · 1 dia · 1 semana · 1 mês» + calendário + horas (desenho 12 aprovado). **Todos os calendários do CRM passam a ter este design** (seleção de dia + horas de 30 em 30 min), em tamanho mais pequeno. No callback, **o calendário só deixa escolher até 1 mês** (configurável); sem mensagens de aviso. Nas outras datas (ex.: fim de fidelização) não há este limite.
- **«Aguarda docs»: tarefa automática** (Pedir documentos) ao fim de **2 dias**, com mensagem de lembrete pronta.
- **Mensagem rápida** WhatsApp/SMS/email (desenho 10). SMS: abre a app de mensagens do telemóvel BASECOM emparelhado com número e texto.

Por testar pelo Leonardo depois de construído:
- SMS pelo telemóvel BASECOM.

Confirmado (17/11): XSell e Upsell nunca vão juntos na mesma proposta (ou um ou outro, cada um pode juntar-se à FID).

Aprovado também:
- **Previsão de pontos** (desenho 11 aprovado): tipos de venda com até 2 por proposta (FID + XSell ou FID + Upsell; NN sozinho), valor por tipo, etiqueta «+X pontos» e caixa «Pontos do ciclo» com barra. Sem tabela de escalões.

- **Botão «Copiar» no NIF e na OP** onde aparecem (ficha, Ligar, Em cliente, oportunidades). Sem link para a extranet (o endereço da OP não traz o número).

Fora: lista «Prontos para FID» (já se faz com os filtros de campanha).

## Alterações de 17/11/2026 (tarde) — docx «Alterações ao CRM Basecom»

Desenhos 13 a 17 em https://claude.ai/artifact/U2NSSE9SRcvhQhsumFExEu (por aprovar).

Decidido:
- Cartão de chamada flutuante em todas as páginas, com **Mute**, Voltar e Desligar (desenho 13).
- Valor da proposta obrigatório (Proposta enviada, Em negociação, Venda).
- Proposta em 2 passos: só a OP → «Em cliente»; «Guardar e fechar» pede tipos, valor, canal, próxima ação; depois **volta ao Ligar normalmente** (desenhos 15 e 16).
- Canal de envio obrigatório: Email, WhatsApp, SMS, Em chamada, Presencial (configurável).
- Formação: Chefe de Equipa/Administrador põem e **tiram**; o comercial não sai sozinho; ao tirar recomeçam os 10 s.
- Terminar sessão por cima do nome.
- Ecrã «Chamadas recebidas» (não atendidas, incluindo durante outra chamada); carregar no número abre a(s) empresa(s) (desenho 14).
- Chamada recebida atendida abre janela igual à das chamadas da ficha (desenho 17).
- Números (badges) no menu: Agenda, Ligar (não atendidas), Pendências, Solicitações, Oportunidades.
- Assinatura do comercial no WhatsApp (à espera das assinaturas).
- RGPD fica como está.
- Callbacks saem da Agenda e voltam à fila do mesmo comercial à hora marcada, em qualquer campanha (opção a).
- iPhone: opção pessoal «Ligar pelo computador» (FaceTime do Mac) só no login do Leonardo.
- Foto do avatar dava «Não foi possível ler a imagem» (CSP bloqueava blob:) — corrigido.

Por decidir:
- Chamadas iniciadas e desligadas logo (contam no rating e reiniciam os tempos).

Aprovado (17/11, fim do dia): desenhos 13 a 18.
- Cores sóbrias (ecrã 18 «Cor com calma»): ícones do menu com cor suave, painel do dia com caixas de cor, ponto pequeno nos estados e etiquetas, linha fina nas etapas; números do menu a cinzento, só as não atendidas a laranja.
- **Sem pontos de cor nos botões de resultado** (Recusa, Callback, …): ficam brancos; o escolhido fica preto.

Construído na 0.12.0 (17/11, por publicar): itens acima, exceto assinaturas do WhatsApp (à espera) e chamadas desligadas logo a seguir (por decidir).
Por testar pelo Leonardo no telemóvel: Mute (depende do modelo), janela ao atender, não atendidas durante outra chamada.

## Correções de 18/11/2026 — para o fim do dia (NÃO fazer antes de o Leonardo dizer)

O Leonardo vai juntando correções durante o dia; só se constrói quando ele disser. Podem chegar mais.

1. **Mudar cliente para ex-cliente (ou NN) na ficha.** As bases estão desatualizadas. Na ficha, carregar no NC/FC (ou em «Cliente») e escolher NN ou Ex-cliente; a empresa passa a ser ex-cliente e sai da base de clientes atuais para a de ex-clientes.
   (Hoje: tipo de conta = Cliente/NN; «EX-CLIENTE» vem do estado no portal NOS e é usado nos filtros de campanha.)
2. **Recusa nova «Insatisfeito NOS».** Mesmo efeito do RGPD (Não contactar): sai de todas as campanhas e não se liga durante **1 ano**; depois do ano pode voltar a entrar.
3. **«O meu dia»: número de recusas** do dia (além das chamadas, atendidas, propostas e vendas).
4. **Próxima ação na proposta: escolher de uma lista** — Follow-up SMS, Follow-up email, Follow-up WhatsApp, Follow-up chamada — com o calendário à frente para a data.
5. **Feedback anterior com o resultado escolhido.** Hoje mostra data, comercial e o texto; tem de mostrar sempre o resultado (Recusa · motivo, Não atende, Callback, etc.). Linhas sem comentário aparecem vazias (print de 18/11).
6. **Não atende / voicemail: passar ao número seguinte.** Quando um número esgota o ciclo de não atende ou voicemail, fica em quarentena com a nota «Não atende permanentemente» / «Voicemail permanente» (não «incorreto») e entra o número seguinte. Ligar a todos os números. Sem mais números: a empresa fica em quarentena.
7. **Botão «Abrir ficha» sempre à mão** enquanto se trata um cliente: no resultado (feedback), na proposta, no Em cliente. Num canto, sem atrapalhar.

8. **Chamadas em simultâneo (muito importante).** O CRM tem de mostrar sempre o cliente que está de facto no telemóvel, seja recebida ou feita. Já aconteceu: o script ia avançar para o cliente seguinte, entrou uma chamada, o comercial falou com quem ligou, desligou e deu o feedback — e o feedback ficou no cliente que ia ser marcado, não no que ligou.
9. **Botão «Abrir script» no aviso de chamada a entrar.**
10. **Carregar num número ou email não abre logo o script.** Hoje, carregar num número abre a janela da chamada e não há forma de voltar atrás: é obrigatório pôr «Não atende» para fechar. Tem de perguntar primeiro (ex.: «Ligar e abrir script» · «Copiar» · «Cancelar»; no email «Abrir email» · «Copiar») e deixar fechar sem registar resultado quando ainda não se falou.

11. **Caixa «Cliente NOS sem NC/FC» no resultado: acrescentar NN** (ao lado de NC e FC). Escolher NN = a empresa já não é cliente → passa a ex-cliente (mesmo efeito do ponto 1).
12. **Agenda: os callbacks antigos** (de antes da 0.12) passam para a fila de cada comercial; as atrasadas vêm primeiro.
13. **Chamadas desligadas logo a seguir** (decidido 18/11): religar a mesma empresa antes de guardar o resultado põe a contagem em pausa (não recomeça); chamadas com menos de **5 s** (configurável) não contam no rating; religar conta como 1 chamada; CE e Administrador veem «chamadas curtas» na Equipa comercial. Sem códigos nem avisos.

14. **Menos avisos:** o aviso ao CE/Administrador de «resultado registado tarde» passa a ser só **a partir dos 100 s** (configurável). O comercial continua a ver os 15 s no ecrã, sem aviso.
15. **SMS «Tentámos ligar» no 1.º não atende** (desenho 19, por aprovar): no 1.º não atende de cada empresa, o resultado traz a SMS já escrita (decisor, empresa, comercial); «Não atende + SMS» grava e abre a SMS no telemóvel BASECOM; «Guardar sem SMS» só grava. Só telemóveis. Texto aprovado (18/11): «Bom dia, {decisor}. Tentámos ligar-lhe da NOS Empresas sobre as comunicações da {empresa}. Ligue-nos para este número quando lhe der jeito — são 2 minutos. {comercial} · NOS Empresas» (sem «BASECOM»; «Boa tarde» depois das 13h). Configurável em Mensagens rápidas.
16. **Editar o L2B na ficha** (mensalidade e meses de permanência; ex.: paga 200 € mas o L2B em Vpro é 130 €): qualquer perfil edita; fica no histórico (antigo → novo); a empresa **troca logo de campanha** (sai das que já não cumpre, entra nas que passa a cumprir); as importações seguintes não apagam a correção.

### Respostas do Leonardo (18/11)
- **Ex-cliente:** todos os perfis podem mudar, **com justificação** (auditoria e histórico). Sai das campanhas de clientes atuais, **perde a carteira NC/FC** e entra nas campanhas de ex-clientes (ex.: «NN | Ex-Cliente»). Só existe uma opção: **Ex-cliente** (não há «mudar para NN» separado).
- **Insatisfeito NOS:** motivo dentro de **Recusa**; sai de todas as campanhas; **12 meses configurável**; a ficha mostra «Insatisfeito NOS até dd/mm/aaaa»; o Administrador pode retirar antes; volta sozinha no fim do prazo.
- **Recusas:** no «O meu dia» e na Equipa comercial (por pessoa).
- **Próxima ação:** **só a lista** (Follow-up SMS · email · WhatsApp · chamada) + data, sem texto. Em Proposta (Guardar e fechar), Interessado e Em negociação. No dia: **Follow-up chamada → fila do comercial** (como os callbacks); SMS/email/WhatsApp → **Agenda** (com o botão Mensagem).
- **Números que não atendem:** **4 tentativas** (não atende ou voicemail; configurável) → o número fica em quarentena («Não atende permanentemente» / «Voicemail permanente») e passa ao seguinte. Sem mais números: a empresa **vai para o fim da fila** e só volta a sair quando já não houver empresas por contactar (não é por tempo).
- **Abrir ficha:** botão pequeno **ao lado do nome da empresa**, no resultado, na proposta e no Em cliente; abre por cima sem perder o que já escreveu.
- **Chamadas em simultâneo:** o CRM **segue o telemóvel**; só quando houver dúvida pergunta ao comercial («Está a falar com X ou com Y?»). A marcação cancelada por uma chamada a entrar volta ao **início da fila, sem contar tentativa**. Chamada em espera atendida: muda para quem ligou e volta à primeira se continuar.
- **Abrir script no aviso:** abre logo a **janela da chamada** (cliente + resultados), mesmo antes de atender; com várias empresas no número, escolhe primeiro a empresa.
- **Número/email na ficha:** menu primeiro (número: Ligar · Copiar · Cancelar; email: Abrir email · Copiar · Cancelar). Na janela da chamada, **«Fechar sem registar» só se não foi atendida**; essa chamada não conta no dia.

Prints recebidos: feedback anterior com linhas vazias; O meu dia (tema escuro); caixa NC/FC (tema escuro); Agenda ainda cheia de callbacks de 17/11.

Assinaturas recebidas a 19/11 (Ângela e Leonardo): construídas (cargo, telemóvel e email profissional por pessoa; modelo nas Configurações). Catarina ainda sem assinatura.

## Erros e pedidos de 20/11/2026 — FEITO na 0.14.0 (publicada a 23/11 à noite)

1. **Contador dos 10 s chega a 0 e não marca** (Ângela, 2 vezes). Causa provável: com uma chamada a entrar (aviso aberto) o Ligar pausa a marcação (0.13). Na app Android, uma chamada em espera que deixa de tocar durante outra chamada pode ser lida como «atendida» (o telemóvel volta ao estado «em chamada»), o que abre a janela da recebida e mantém o Ligar em pausa. A confirmar com a Ângela (viu o aviso «Chamada a entrar»?).
2. **Empresas recusadas voltaram a cair** (NIF 508657695 e 508898102). Causa provável: o resultado foi registado numa chamada fora da campanha (ex.: o cliente devolveu a chamada depois da SMS e a recusa foi dada na janela da chamada recebida, ou pela ficha). Nesse caso a entrada da campanha não é fechada e a empresa volta a ser marcada. Corrigir: um resultado com conversa, registado fora da campanha, fecha também as entradas por trabalhar dessa empresa em todas as campanhas.
   - No 508898102 o fim de fidelização ficou 19/11/2026 (o próprio dia) com o comentário «mais um ano»: o calendário deixa escolher datas passadas/hoje.
3. **Pipeline do comercial:** n.º de OPs, valor em pontos (pontos do plano: NN 6, XSell 3, FID 1, Upsell 0,5; FC 50 %), ganhos, perdidos, em atraso.
4. **Criar empresa diretamente no CRM.**
5. **Pipeline do Chefe de Equipa:** os mesmos números, por comercial e por equipa.
6. **Pipeline do Administrador:** n.º de OPs, valor em € ponderado pelos multiplicadores NOS (FID 1,5×, Upsell 1,5×, XSell 4,5×, NN 7,5×; FC ÷ 2), ganhos, perdidos, em atraso; por comercial, por equipa e total.
7. **Administrador começa no Pipeline** e não usa o Ligar.
8. **Chamada recebida: botão para abrir o script grande no Ligar.**
9. **O Administrador chama-se «Incognit Truth, Unipessoal Lda»**, não Leonardo.
10. **A SMS «Tentámos ligar» não é automática**: hoje abre a mensagem no telemóvel e é preciso carregar em enviar. Possível: a app envia sozinha (permissão de SMS na app BASECOM, que não está na Play Store).

Por publicar (feito a 19/11): assinatura no WhatsApp/email e telemóvel no fim da SMS.

### Respostas do Leonardo (20–21/11)
- **1. Contador:** ficou no ecrã da contagem, parado no 0 (sem aviso visível). Fazer: o Ligar volta a tentar sozinho se ficar parado no 0, mostra a razão quando está em pausa e guarda um registo de cada vez que devia marcar e não marcou; corrigir também a app (chamada em espera não atendida não conta como atendida).
- **2. Recusas:** um resultado com conversa registado fora da campanha fecha a empresa em todas as campanhas; o fim de fidelização só aceita datas a partir de amanhã.
- **3/5/6. Pipeline:** «N.º de OPs» e «Em atraso» = abertas agora; «Ganhos» e «Perdidos» = ciclo atual, quantidade e valor. Comercial em pontos (NN 6, XSell 3, FID 1, Upsell 0,5; FC 50 %); Administrador em € com os multiplicadores NOS (FID 1,5×, Upsell 1,5×, XSell 4,5×, NN 7,5×; FC ÷ 2), configuráveis e só visíveis ao Administrador (a partir do C1/2027: plano oficial NOS por escalões de NN do ciclo da empresa, incluindo as vendas do Administrador (confirmado 16/12) — base ×6/×3/×1/×1, 250 € ×7/×4/×1,5/×1,1, 500 € ×8/×5/×2/×1,25, 750 € ×9/×6/×2,5/×1,5 para NN/XSell/Upsell/FID; o 8,5× ficou sem efeito). CE: por comercial e por equipa; Administrador: por comercial, por equipa e total.
- **4. Criar empresa:** todos os perfis; pode preencher tudo; NN, NC ou FC; NIF validado e sem duplicados; fica sem carteira; abre logo a ficha, sem campanha.
- **7. Administrador:** começa no Pipeline e não tem o Ligar; pode ligar pela ficha.
- **8. Abrir script (chamada recebida):** abre o Ligar com o script grande dessa empresa — o da campanha onde está, ou o por omissão (NN / Cliente NOS); o resultado fecha a entrada da campanha.
- **9. Administrador** passa a chamar-se «Incognit Truth, Unipessoal Lda»; o Leonardo tem login próprio como Chefe de Equipa (assinatura e «Ligar pelo computador» nesse login).
- **10. SMS «Tentámos ligar»:** enviada sozinha pela app (autorização de SMS dada uma vez em cada telemóvel); histórico com «SMS enviada» / «falhou».

### Estado (23/11)
- Tudo construído na 0.14.0 e ensaiado com dados inventados. O prazo de segunda às 08:00 falhou (a sessão parou durante a noite); publicada na segunda, 23/11, depois das 19:35.
- Também na 0.14: o Administrador pode mudar nomes em Equipa comercial; «Receita NOS (multiplicadores)» nas Configurações.
- A confirmar no uso real: contador do Ligar (ver «Ligar parado no 0» na auditoria se voltar a acontecer); SMS automática nos 3 telemóveis.
- Por fazer pelo Leonardo: atualizar a app nos 3 telemóveis e dar a autorização de SMS; criar o login de Chefe de Equipa (Leonardo Rocha) se ainda não existir; assinatura da Catarina em falta.

## Pedidos de 23/11/2026 (noite) — Pipeline, Em cliente e Ligar (0.15)

Investigado:
- Pipeline: arrastar/«Mudar» nunca pede a OP; «Ganha» não pede o valor da venda; Ganha/Perdida no Pipeline não contam no «O meu dia» (só as chamadas contam).
- Em cliente: «Mudar para Venda/Proposta» abre um período novo → o tempo recomeça do zero (dá para aldrabar os tempos). Dá também para sair do Em cliente por outro estado sem «Guardar e fechar» (fica sem valor).

### Respostas do Leonardo (23/11)
1. **OP obrigatória** a partir de Proposta enviada (e Em negociação, Aguarda docs, Ganha): ao mudar de etapa sem OP, abre a janela a pedir a OP (7 algarismos). Interesse e Levantamento sem OP.
2. **Ganha/Perdida no Pipeline contam no dia do fecho:** Ganha = 1 venda, Perdida = 1 recusa no «O meu dia» do comercial (e nos números da equipa); sem contar duas vezes a mesma empresa fechada numa chamada.
3. **Valor da venda ao cêntimo obrigatório em todos os «Ganha»** (Pipeline, chamada, Em cliente): tipos (NN/XSell/FID/Upsell) já com os valores da proposta, que o comercial confirma ou corrige; guarda valor proposto e valor vendido.
4. **Em cliente:** mudar entre Proposta e Venda mantém a mesma contagem (a contar do início) e fica no histórico. Só se sai com «Guardar e fechar» (tipos e valor) ou «Cliente desistiu» (motivo → Perdida, conta como recusa); os outros estados ficam bloqueados enquanto está Em cliente.
5. **Nova recusa «Recusa à abordagem»:** 120 dias fora das campanhas (configurável), nos motivos de recusa e de perda.
6. **3 segundos:** depois de guardar o resultado, «Iniciar chamada» fica inativo 3 s (configurável).
7. **Chamada «Desligada» com o telemóvel ainda em chamada** (de vez em quando): a investigar (eventos da app Android/estado no Ligar).

### Estado (23/11, noite)
- 0.14.1 publicada às 19:34 (tags de campanha).
- 0.15.0 construída e ensaiada com dados inventados (OP pedida no Pipeline; Ganha com valor confirmado ao cêntimo; Em cliente: tempo contínuo ao mudar Proposta↔Venda, estados bloqueados, «Cliente desistiu»; Recusa à abordagem 120 dias; 3 s sem ligar; fechos no Pipeline/Em cliente contam no «O meu dia»). App Android 0.15: corrige o «Desligada» com a chamada ainda a decorrer (a confirmar no uso real).
- Fechos já feitos antes da 0.15 não têm valor vendido (ficam só com o valor proposto).

## Pedidos de 24/11/2026 — decididos, por construir (0.16; NÃO publicar sem ordem do Leonardo)

1. **Formação:** na Equipa comercial sai, mas o ecrã do comercial continua «Em formação» e o Ligar parado. Causa provável: o ecrã só relê o estado de 30 em 30 s e o Ligar guarda o seu próprio estado. Fazer: o sinal de presença (15 s) devolve o estado e o ecrã atualiza logo; o Ligar retoma; aviso «O seu responsável terminou a formação».
2. **Tags e juntar grupos nas campanhas:** todas as tags podem ser escolhidas (abaixo do mínimo só avisa). Juntam sempre (OU): Tags, Meses para o fim da permanência, Fim de fidelização (datas), Campanha NBO. Valor L2B: botão «Juntar / Restringir» em cada campanha. Os outros filtros restringem (E). Regra: restrições E (qualquer um dos que juntam).
3. **«Com quem está a falar?» trocado** (recebida atendida ao mesmo tempo que o script marcava): mostrar os dois números e as duas empresas; se o número que entra é da empresa do script, é a mesma conversa (não pergunta); número em várias empresas → mostrar todas (hoje apanha uma qualquer); registar cada caso.
4. **Ligar ao cliente durante a proposta (Em cliente) sem feedback:** botão «Ligar ao cliente»; no fim, nota opcional; histórico «Chamada durante a proposta · OP X · duração / não atendeu»; não conta como chamada de campanha; o tempo Em cliente continua.
5. **Callback de outra campanha:** faixa laranja larga por cima do script «CALLBACK · campanha X · marcado por Y para as HH:MM» e script rodeado a laranja.
6. **Avisos de tarefas da Agenda:** banner laranja no topo à hora marcada (em qualquer ecrã, mesmo em chamada, sem a cortar) com «Abrir» e «Daqui a 10 min»; caixa vermelha por cima de «Terminar sessão» com as tarefas em atraso até serem feitas; som curto (não toca durante uma chamada).
7. **Ganha/Perdida (Pipeline e Em cliente) fecha as tarefas dessa oportunidade** e os follow-ups de chamada dessa empresa na fila; outras tarefas da empresa ficam.
8. **Retribuir a chamada abre sempre o script grande:** «Ligar de volta» nas Chamadas recebidas e nas não atendidas (aviso e menu do número) abre o Ligar com o script dessa empresa.
9. **Ecrã proporcional em todo o CRM:** letra, caixas e espaços escalam com a janela; no Ligar o script cabe sempre inteiro, sem scroll. Ensaiar em 1280×800, 1366×768 e 1920×1080.
10. **Telemóveis:** OPPO a funcionar bem; TCL por testar (qualidade da chamada e eventos).

## Pedidos de 25/11/2026 — decididos, por construir (juntar à 0.16; NÃO publicar sem ordem do Leonardo)

Respostas do Leonardo:
- **Fidelizado recentemente (NOS)** (nova recusa): contacta-se sempre **8 meses DEPOIS do início do contrato** (corrigido a 25/11): contrato de 36 → liga quando faltarem **28**; contrato de 24 → quando faltarem **16**. Na nova fidelização, por omissão 36 (a 21: decisão nossa, em teoria 36).
- **Recusas que obrigam a deixar a informação do cliente** (mensalidade L2B e meses de permanência): só **recusa depois de proposta** (Perdida no Pipeline, «Cliente desistiu», recusa de empresa com proposta) e **Fidelizado recentemente**. As outras (ex.: Recusa à abordagem, Tem gestor) fecham só com o motivo, sem ir ao programa nem identificar NC/FC.
- **Ganha:** separar **valor ponderado** (o que se escreve por tipo, já com a FID proporcional; conta para os pontos; o total diz «Ponderado», sem «€/mês») de **nova mensalidade do cliente (L2B)** e **fidelização 24/36 meses**, obrigatórios, que atualizam a ficha.
- **L2B na venda muda no Ganha**, a contar da data do fecho (fim = fecho + 24/36 meses); quando houver a data de ativação (Arranque B), passa a contar da ativação.

Decidido pelo Claude (o Leonardo pediu para responder às perguntas):
- **O que o comercial escreve:** a **fidelização (24 ou 36 meses)** e os **meses que faltam** (a data de fim aparece logo). O CRM guarda a **data de fim de fidelização** e os meses descontam sozinhos na ficha e no L2B. Contacto automático = início do contrato + 8 meses (configurável), ou seja, quando faltarem 28 (de 36) ou 16 (de 24). Ex.: 36, faltam 34 → liga daqui a 6 meses. Se já faltarem 28/16 ou menos, entra já nas campanhas.
- **Campanhas por permanência:** o filtro passa a «**Faltam de X a Y meses**» (livre, ex.: 0–8, até 31), calculado a partir da data de fim; atalho «≤ 8 meses». Junta (OU) com os outros filtros de juntar, como decidido a 24/11.
- **Nova recusa «Tem gestor»:** volta às campanhas ao fim de **120 dias** (configurável); fecha só com o motivo.
- **Ponto em horas:** «7 h 32» (abaixo de 1 hora, «45 min»), igual na Equipa comercial, no «O meu dia» e no Excel.
- **Propostas com IA dentro do CRM:** ideia para o futuro (fim do Arranque B ou fase C); só anotado.

## Pedidos de 26/11/2026 — decididos, por construir (juntar à 0.16; NÃO publicar sem ordem do Leonardo)

1. **Empresa com oportunidade em curso no Ligar** (follow-up, callback ou campanha): etiqueta «Em oportunidade · etapa · OP» e três botões — «Iniciar chamada»; «Saltar» (sem resultado nem tentativa, volta mais tarde); «Follow-up» (dia e hora; sai da fila até lá, sem ligar). O Follow-up só aparece em empresas com oportunidade aberta.
2. **Cartão do Pipeline → «Em cliente» direto:** abre com a empresa e a OP do cartão (não se volta a escrever); só pergunta Proposta ou Venda. Sem OP no cartão, pede-a uma única vez e fica guardada.
3. **Etapa mudada numa chamada muda no Pipeline:** Interessado → Interesse; Proposta enviada → Proposta; Em negociação → Negociação; Venda → Ganha; Recusa → Perdida (mesmo motivo). Numa empresa com oportunidade, o resultado mostra «Etapa» para mudar à mão (com OP a partir de Proposta).
4. **Perdida (Pipeline, Em cliente ou recusa numa chamada) anula tudo o que está em espera dessa empresa:** callbacks, follow-ups, «Não atende» a voltar a tentar, entradas de campanha por trabalhar e tarefas da oportunidade. Só volta no fim do prazo do motivo. Tickets e tarefas que não são de vendas ficam. (Caso real: empresa dada como Perdida voltou a cair por um «Não atendeu» anterior.)
5. **Feedback do Pipeline aparece como «Importado» no Ligar** (erro): o «Feedback anterior» do Ligar marca como «Importado» tudo o que não é resultado de chamada, incluindo as notas escritas no CRM (Pipeline, atividades, Em cliente). Corrigir: «Importado» só nas notas que vieram de uma importação; as outras mostram a data e quem escreveu (`companyFeed` em `apps/server/src/dialer/service.ts` devolve se é importada; `PowerDialer.tsx` usa isso).
6. **Empresas recusadas voltam a cair (grave; caso real SERRALHARIA BRANCO, 23/11 e 26/11)** — vai na 0.16 (decisão do Leonardo):
   - Causa 1: a recusa dada dentro de uma campanha só fecha a entrada dessa campanha; a empresa continua por ligar noutras campanhas (aqui «NN | Ex-Cliente») e volta a cair (a correção da 0.14 só cobria recusas dadas fora de campanha).
   - Causa 2: a fila do Ligar não confirma, no momento de marcar, se a empresa está em prazo de recusa (`campaign_eligible_from`), «Não contactar» ou Insatisfeito NOS; só se vê ao criar/atualizar a campanha.
   - Fazer: recusa ou Perdida fecha a empresa em todas as campanhas e anula «Não atende»/callbacks/follow-ups em espera (ver ponto 4); a fila salta sempre empresas em prazo, «Não contactar» ou Insatisfeito; migração que limpa as empresas que já estão nesta situação; testes com o caso real (recusa por operadora em campanha A, empresa também pendente na campanha B).
7. **Janelas por cima de todas as aplicações** (aplicação do computador, Electron, «sempre por cima»; Windows e Mac):
   - **Chamada a entrar:** caixa por cima de qualquer aplicação com a empresa, «Abrir script» (traz o CRM para a frente) e «Não atender».
   - **Chamada em curso com o cliente:** caixa parecida com a chamada flutuante que já circula pelas outras páginas do CRM, mas por cima de tudo (empresa, tempo, Mute, Desligar) quando o comercial sai do CRM.
   - **Pedir ajuda:** botão «Pedir ajuda» do comercial (sempre visível, também em chamada) → alerta ao Chefe de Equipa por cima de todas as aplicações, com som no computador do CE: «Catarina pede ajuda · em chamada com EMPRESA X», com «Vou já» (o comercial vê «O CE vem aí») e «Abrir ficha». Sem CE disponível, vai para o Administrador. **Desenho aprovado a 26/11** (https://claude.ai/artifact/JV83ComiaoSqamkZAWEANS: botão laranja «Pedir ajuda» por cima de «Terminar sessão», motivo rápido opcional, «À espera do CE…» / «O Leonardo vem aí»; alerta do CE por cima de tudo com som, «Vou já» e «Abrir ficha»; chamada a entrar com «Abrir script»/«Não atender»; chamada em curso em barra escura com tempo, Mute, Desligar e «CRM»). **Todas estas caixas podem ser arrastadas para qualquer sítio do ecrã** (para não taparem nada); cada computador lembra-se da última posição de cada caixa; botão para minimizar a barra da chamada em curso a uma pastilha pequena.

### Estado (26/11, noite) — 0.16.0 construída, ensaiada e publicada
- Feito: pedidos de 24, 25 e 26/11 (ver acima). Ensaio com dados inventados: avisos de tarefas, Pedir ajuda → «vem aí», Formação (pôr e tirar, atualiza no ecrã do comercial), Ganha com mensalidade e 24/36, Perdida depois de proposta pede L2B, cartão → Em cliente, Ligar ao cliente, campanhas com «Juntar grupos». Testes: servidor 87, regras 42.
- Programa do computador 0.16 (instalador novo): caixas por cima de tudo e ecrã proporcional só funcionam depois de reinstalar em cada computador. No navegador e no programa antigo tudo o resto funciona.
- Por confirmar no uso real: caixas por cima de tudo em Windows e Mac; som dos avisos; recusas deixam de voltar a cair.

## Registo de chamadas (05/12/2026 · decidido · construído a 07/12/2026, entra na próxima atualização)
Ecrã parecido com o registo do telemóvel, no menu Ligar.
- **Substitui «Chamadas recebidas».** Um só ecrã com as chamadas feitas (`calls`), as recebidas e as perdidas (`incoming_calls`). Não é preciso tabela nova: o servidor junta as duas (`GET /call-log`).
- Ícones: ↗ verde feita e atendida · ↗ cinzento feita e não atendida · ↙ azul recebida · ↙ vermelho perdida.
- Separado por dia («Hoje», «Ontem», 03/12/2026). Em cada linha: empresa (ou «Número desconhecido»), número, contacto, origem (campanha, Carteira, Cliente atual, ficha, Agenda), comercial, hora, duração e resultado.
- Filtros: Todas · Perdidas (com contador) · Feitas · Recebidas. Pesquisa por empresa, número ou NIF. Escolha do comercial para o Chefe de Equipa e o Administrador.
- **As chamadas seguidas para o mesmo número ficam numa só linha, com «(3)».**
- Ao clicar numa linha, abre o painel da direita com todas as chamadas dessa empresa e com os botões «Ligar (abre script)» e «Abrir ficha».
- **Perdida → «Por retribuir»** até alguém da empresa ligar para esse número. Depois passa a «Retribuída HH:MM».
- **Quem vê:** a mesma regra dos tempos. O comercial vê as suas chamadas, o Chefe de Equipa vê as da equipa e o Administrador vê tudo.
- Maqueta aprovada: dados inventados, 05/12/2026.

## Avisos de prazo das pendências (07/12/2026 · decidido · construído)
- No sino do CRM. O comercial é avisado na véspera (1 dia útil antes, configurável em Configurações › Vendas › Regras) e no próprio dia.
- Fora de prazo: avisa o comercial e o Administrador (uma só vez por pendência).
- O menu «Pendências» mostra o número de pendências abertas, como notificação.
- «Próximo slot» (sem prazo) não avisa.
- **Feriados (07/12/2026):** os dias úteis descontam os feriados nacionais (incl. Sexta-feira Santa e Corpo de Deus), o S. João (24/06), 24/12 e 31/12. Configurável em Configurações › Feriados (fixos, móveis e dias soltos).

## Arranque B — Vendas (05/12/2026 · decidido, em construção)
- **Ordem:** primeiro as Vendas (registar a venda, Vendas e ativações, Pendências e Solicitações). A seguir, os ficheiros NOS (export de processos 1870 e RUN/CB) e depois as comissões e os painéis.
- **Piloto:** começa quando estiver pronto, sem data marcada, com o Excel em paralelo.
- **Linha de venda = produto com quantidade.** Exemplo: «Móvel Max 5G × 3». Cada linha leva o tipo (NN, XSell, FID, Upsell), a mensalidade e a fidelização.
- **Estados da linha** (Fluxos, fluxo 3): Vendida → Em ativação → Ativa → Desativada (chargeback). Também Cancelada e Não ativada.
  - Cancelada, Não ativada e Desativada exigem motivo (catálogo 4).
  - Uma pendência aberta impede a passagem a Ativa.
  - A venda conta no ciclo da data de ativação.
- **Produtos NOS:** a lista é dada pelo Leonardo. Fica em Configurações e pode ser alterada pelo Administrador.
- **Quando se regista:** logo no «Ganha». Abre a janela «Registar venda» com as linhas já preenchidas a partir dos tipos e valores da oportunidade.
- **Registo de chamadas:** entra na próxima atualização (ver secção acima).

## Comissões (07/12/2026)

- Cálculo e ecrã «Comissões» feitos, com os exemplos aprovados como testes.
- Decidido: as ex-comerciais não estão na equipa do CRM, por isso não aparecem nas comissões (só contam pessoas ativas).
- Decidido: no Campeão de NIFs, com os mesmos NIFs e a mesma RAA, ganha quem tiver mais NN.
- Falta: ~~ecrã em Configurações para o plano~~ (feito 16/12: Configurações › Planos comissionais e › Processos NOS); ~~NN 8,5×~~ (substituído a 16/12 pelo plano oficial NOS 2027 por escalões, em Configurações › Receita NOS); ~~congelar o ciclo apurado~~ (feito 16/12: congela sozinho quando passa a «apurado», só para ciclos pagos a partir de 17/12/2026); conta-corrente com acertos de chargeback (precisa dos ficheiros RUN/CB da NOS).

## Perfil «Carregador de leads» (07/12/2026)

- Decisão do Leonardo: um acesso para o computador com AI, na aplicação do Windows, cujo único ecrã é a «Nova empresa".
- Entra **sem 2FA** (decisão do Leonardo; exceção à regra geral, porque o perfil só cria empresas).
- O servidor recusa tudo o resto (lista de empresas, pesquisa, fichas, contactos, exportações, chamadas, vendas…). Ao criar, só fica a saber se o NIF já existia.
- As empresas entram sem carteira, sem campanha e sem aprovação prévia.
- Cria-se em Equipa › novo utilizador, perfil «Carregador de leads».
- A «Nova empresa» passou a ter todos os campos da importação por Excel.

## Ficheiro de processos da NOS (07/12/2026 · decidido · construído)

- Ficheiro «processo negócios» exportado da NOS. Serve para atualizar os pendentes e os negócios concluídos das vendas que já estão no CRM.
- Importa-se em Vendas e ativações › «Importar processos NOS» (só o Administrador). Primeiro mostra o que muda; só grava com o código 2FA.
- Cada tarifário vem numa linha à parte: agrupa-se pelo Nº Processo.
- Ligação: pelo Nº Processo (depois da primeira importação) ou, da primeira vez, pelo NIF e pelo tipo (Novo NIF = NN, Cross Selling = XSell, Up Selling = Upsell, Fidelizada = FID), nas linhas por ativar.
- Concluído → Ativa na data «Concluído em» (conta no ciclo dessa data). Em Curso → Em ativação. Pendente → pendência «Pendente na NOS» com o subestado e as observações; fecha sozinha quando o processo avança.
- **Cancelado não cancela** (decisão do Leonardo): abre a pendência «NOS indica cancelado: confirmar com o cliente».
- Pendência aberta no CRM continua a impedir a ativação: fica um aviso para ativar à mão.
- Processos sem venda no CRM são ignorados (decisão do Leonardo).
- Os dois tipos de pendência novos têm 3 dias úteis de prazo (editável em Configurações › Vendas).
- Falta: ecrã em Configurações para a correspondência de estados e tipos (hoje usa os valores de origem).

## Carregador de leads — Excel (08/12/2026 · construído)

- «Carregar Excel» ativo no acesso do carregador. Decisões do Leonardo: **exatamente o mesmo ficheiro** da importação de empresas; as leads **ficam logo disponíveis** (sem aprovação).
- Só cria empresas novas; as que já existem não mudam. Entram sem carteira (mesmo com Comercial Responsável no ficheiro).
- O carregador só vê contagens (novas / já existiam / não entraram). O lote aparece em Importação do Administrador, que o pode anular.
- Ideia para o futuro: todas as importações de dados poderão passar a ser automáticas.

## Perfil «Gestor Comercial» (07/12/2026 · construído)

- Pedido do Leonardo: um acesso «Gestor Comercial», sem o Ligar automático.
- É um Comercial em tudo (Oportunidades, Agenda, Carteira, Empresas, Vendas, Pendências, Comissões, mesma visibilidade e 2FA), mas sem o ecrã «Ligar». O servidor recusa-lhe o Ligar automático e não lhe pode ser atribuída campanha do Ligar.
- Entra em Oportunidades. Não é mandado de volta ao Ligar quando está parado.
- **Liga na mesma** (pedido do Leonardo): botão «Ligar» na ficha e nos contactos, pela app BASECOM do telemóvel, com o registo do resultado. Chamadas a entrar: abre a janela da chamada com a empresa (não o script do Ligar).
- Escolhe-se em Equipa › Perfil «Gestor Comercial» (também ao criar um utilizador).
- Por confirmar: barra de estados e ponto (A trabalhar, Office, Intervalo, Em cliente) e chamadas a entrar pelo telemóvel; por agora fica igual ao Comercial, menos as chamadas a entrar, que vivem no ecrã Ligar.

## Carteiras escondidas (07/12/2026 · decidido · construído)

- Decisão do Leonardo: a base de dados inteira (cerca de 30.000 empresas) só é vista pelo Administrador. As carteiras dos colegas ficam escondidas umas das outras.
- Comercial (incluindo o de rua): vê a sua carteira e as empresas sem carteira (lista, números do topo e pesquisa).
- Chefe de Equipa: vê as carteiras da sua equipa e as empresas sem carteira.
- Ficha de uma empresa de um colega: fechada, com o aviso «Esta empresa está na carteira de outro comercial». Na pesquisa, o NIF exato só mostra esse aviso, sem nome nem dados.
- Exceções: **se a empresa lhe ligou, pode ver tudo** (decisão do Leonardo; vale 24 horas depois da chamada). Também abre se ele tiver trabalho seu nessa empresa: oportunidade aberta, tarefa aberta ou a empresa que o Ligar lhe deu nesse momento.
- Substitui a regra anterior (todos viam tudo e a consulta a outra carteira ficava só na auditoria).
- Por confirmar: as 24 horas da exceção da chamada recebida (devem ser configuráveis em Configurações).

## Oportunidade em curso: não voltar a pedir os valores (07/12/2026 · construído)

- Pedido do Leonardo: quando se volta a contactar o cliente de uma oportunidade em curso e ele não dá a resposta final, o CRM não pode pedir outra vez os valores.
- O resultado da chamada (Ligar, Agenda, ficha, chamada recebida) reconhece a oportunidade em curso dessa empresa e traz já preenchidos a OP, os tipos, os valores e os serviços. Mostra «Oportunidade em curso (etapa) · OP · valores»; só se altera o que mudou.
- O «Guardar e fechar» do «Em cliente» já trazia os valores da proposta.

## Agendar reunião (Gestor Comercial) — 07/12/2026

- Novo resultado no grupo «Proposta»: **Agendar reunião (Gestor Comercial)**. Pede: Reunião ou Pedido para ligar, data e hora, tipologia (NC/NN/FC), morada (vem da ficha), decisor, contacto direto (obrigatórios) e nota para o comercial (opcional).
- Cria só a tarefa na Agenda do Gestor Comercial (Reunião ou Ligar); não mexe na oportunidade nem na carteira. Fica nota no histórico da empresa.
- 07/12: dá em qualquer chamada e em qualquer fase — botão «Agendar reunião» na ficha, na barra da chamada, no feedback da chamada, no Ligar, na oportunidade e no Em cliente (barra e cartão). Durante a chamada não a termina: o resultado regista-se no fim, como sempre.
- Hoje vai sempre para o único Gestor Comercial ativo. **Por decidir:** quando houver mais do que um, como se escolhe (por zona? escolha na chamada?).

## Gestor Comercial — zonas, Ligar e calendário (07/12/2026)

- **Zonas:** na Equipa, cada Gestor Comercial tem «zonas» (distritos, concelhos ou localidades, separados por vírgulas). A reunião vai para o da zona da empresa (compara com distrito, concelho e localidade); com mais de um, a janela mostra a escolha. Sem nenhum na zona, pede para escolher.
- **Ligar:** as empresas da carteira de um colega deixam de aparecer no Ligar (só ao dono da carteira).
- **Estados e ponto:** o Gestor Comercial já tem a barra de estados e o ponto, como os outros.
- **Calendário:** a Agenda tem «Lista | Calendário» (Dia, Semana, Mês). O Gestor Comercial abre no calendário. Arrastar reagenda (pede a justificação); carregar num espaço vazio cria uma tarefa a essa hora. As tarefas não têm duração: no calendário, a Reunião ocupa 1 h e as outras 30 min.
- **Por decidir:** integração com o Google Calendar (ver resposta ao Leonardo); duração das reuniões; avisos de tempos do Gestor Comercial.
- **Aguarda:** ficheiros RUN antigos (o Leonardo envia mais à frente) para importar o histórico.

## Fichas de colegas e pedido ao Chefe de Equipa (07/12/2026)

- «Se o comercial viu uma vez, verá sempre»: deixou de haver as 24 h. Se a empresa lhe ligou (ou teve oportunidade, tarefa ou Ligar nessa empresa), a ficha fica aberta para sempre (tabela company_access).
- Na ficha de uma empresa da carteira de um colega, o GC - Atendimento tem «Submeter ao Chefe de Equipa»: descreve o pedido do cliente; vai aviso ao Chefe de Equipa (sem equipa, ao Administrador), fica nota na ficha e o Chefe passa a ver a ficha.
- Reunião do Gestor Comercial: 50 min no calendário (Configurações → Limites de tempo).
- Calendário na app Android: por decidir (ver resposta ao Leonardo).

## Respostas do Leonardo (09/12/2026)

- Ficheiros RUN/CB: o Leonardo envia a 10/12.
- Agenda na app Android: maqueta (proposta 2) **aprovada**. Por construir.
- Avisos de tempos do Gestor Comercial: «não precisamos de grandes avisos, tem de ter mais autonomia». Proposta por confirmar: sem avisos de tempos, mantendo o ponto.
- App para iPhone: não avança para já.
- Comissões: há **novos ponderadores** — aguarda os valores do Leonardo.

## Agenda na app Android (09/12/2026 · 1.ª parte construída)

- A app abre na Agenda. Separadores: **Hoje** (A seguir, Agenda de hoje, Em atraso, Próximos dias), **Calendário** (Dia, Semana, Mês, Lista) e **Mais** (Definições e ligação ao CRM).
- Detalhe da tarefa: Navegar (Google Maps ou Waze), Ligar (pelo CRM: a chamada fica registada), Iniciar (reunião) ou Terminar (com feedback).
- **Em cliente:** cronómetro com a duração prevista, pausa, nota rápida (escrever ou ditar); «Terminar e registar» fecha a tarefa com a nota. O resultado da oportunidade continua a registar-se no CRM.
- **Alarme antes das reuniões:** ligado por omissão, 15 min antes; o comercial liga/desliga e escolhe o tempo (5, 10, 15, 30, 60 min) em Mais › Definições. Alarme antes das chamadas: desligado por omissão. A app atualiza a Agenda de 15 em 15 min.
- **2.ª parte (por fazer):** Nova marcação (+), Clientes, Remarcar no telemóvel, calendários Pessoal e Google, lista de verificação da reunião, mapa no detalhe, estado «Em cliente» no CRM ao carregar em Iniciar.

## Ficheiros RUN/CB da NOS — leitura dos exemplos C1–C5/2026 (09/12/2026)

Ficheiros reais (dados de clientes): não entram no repositório. Estrutura observada:
- Uma folha. **Bloco RUN** em cima: uma linha por NIF e tipo de movimento — Receita angariada (NN), Receita adicionada (com Cross-Sell/Up-Sell), Receita fidelizada (FID). Colunas úteis: Nome do DC, NIF, Nome Cliente, Receita Líquida início/fim de ciclo, Receita Líquida, Receita Ponderada, Permanência início/fim, Delta, Ponderador Permanência, Valor do cliente, Múltiplo (0,75 a 7,5), Valor da comissão.
- **Bloco CB** por baixo, com o seu próprio cabeçalho (Nome, NIF, Nome Cliente, Tipo Movimento, % Chargeback 0,5/1, CicloPagamento, Mensalidade final do ciclo, Mensalidade atual, Redução de receita, Tipo CB Total/Parcial, Múltiplos finais, Charge Back a atribuir).
- **Totais escritos à mão** ao lado (total, CB a devolver, CB a debitar, CB a reter −250, total líquido, incentivo): não se importam.
- As colunas mudam de ciclo para ciclo (C1 36, C2 16, C3 34, C4 26); o C5 só tem o «cb provisório». O importador tem de procurar as colunas pelo nome e os blocos pelo cabeçalho.
- Em C2–C4 algumas linhas FID têm «Valor do cliente» = 0 com Receita Ponderada > 0. Por esclarecer com o Leonardo.
- **Respostas do Leonardo (09/12):** os ficheiros vêm assim do parceiro NOPTIS (o CRM tem de aceitar colunas variáveis e ignorar os totais). Servem para **histórico, mapeamento e CB**; há mais ficheiros por enviar. Vendas do RUN que não existem no CRM: **criar como vendas antigas, todas em nome de Leonardo Rocha**. FID com «Valor do cliente» = 0: situação pontual — a NOS deixou de pagar downgrades mas mostra-os no RUN; importam-se marcadas «não paga pela NOS».

## Conta-corrente dos chargebacks e empresas ganhas (10/12/2026)
- **Regra do CB ao comercial (Leonardo, 10/12):** desconta-se a parte que o NIF pesou na comissão do ciclo original, sempre em percentagem: comissão × pontos perdidos ÷ pontos do ciclo (ex.: 2.500 pontos, 200 €, NIF com 625 pontos → 25 % → 50 €). CB Parcial: só os pontos da redução de receita. Sem comissão no ciclo original → o CB não se aplica. O desconto entra na comissão seguinte a receber; até 12 meses depois da venda; só comerciais ativos.
- Feito: descontos criados ao gravar o RUN/CB (anular o RUN apaga-os); Comissões mostra «Descontos CB» e «A receber».
- **Saldo (10/12):** o Leonardo confirma que o desconto é sempre a percentagem da comissão do ciclo original (nunca passa essa comissão). Se o pagamento seguinte for menor do que o desconto, o ecrã mostra «A receber» negativo — a confirmar com o Leonardo quando acontecer o primeiro caso real.
- RUN/CB: «Valor do cliente» 0 fica só como informação; vendas antigas com contrato pela permanência; chargebacks a mais → lista «A reclamar à NOS» + Excel.
- **Empresa ganha voltava a cair no Ligar** (ex.: NIF 516063995): as campanhas não excluíam empresas ganhas e a venda no «Em cliente» não tirava as tags. Corrigido: com venda em curso ou ativa fica fora das campanhas; volta só se todas as linhas caírem.
- **Ponto:** começar a contar o tempo no primeiro toque do dia na app Android (resposta de 10/12) — feito 16/12: abrir ou tocar na app abre o ponto; o login no computador continua o mesmo período (sem buraco).
- Gestor Comercial: sem avisos de tempos, mantém o ponto (confirmado 10/12) — feito 16/12 (sem aviso de intervalo, de tempo em cliente nem de resultado tardio).

## 28/12/2026 — Prospeção por email
- Primeira parte feita: lista de emails, cancelamento e decisão de quem pode receber. Ainda não envia nada.
- Desenho completo, comissões por confirmar e decisões em aberto: [`prospecao-email.md`](prospecao-email.md).
