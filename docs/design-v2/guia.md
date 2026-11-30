# CRM BASECOM — Guia de design v2.0 (estilo Apple)

**Regra principal:** todos os ecrãs, painéis, janelas e menus do CRM seguem a lógica deste guia: os que já estão desenhados, os que faltam e os do Arranque B.

Se um ecrã ainda não tem maqueta, constrói-se com os mesmos componentes e regras. Não se inventam estilos novos.

As maquetas de referência estão na pasta `02_Ecras_estilo_Apple`, em modo claro e escuro.

---

## 1. A ideia

O CRM deve parecer uma app de Mac feita pela Apple. Para isso:
- é calmo e tem muito espaço em branco;
- usa títulos grandes e cartões cinzento-claro sem molduras;
- os botões são em forma de pílula;
- o laranja BASECOM é a cor de destaque, como o azul nas apps da Apple, mas usa-se pouco.

**Três regras de ouro:**
1. **Ação principal:** há uma por zona, num botão preto (branco no modo escuro).
2. **Laranja:** é identidade, não decoração. Aparece no máximo em 1 ou 2 pontos por ecrã.
3. **Vermelho:** só para o que está atrasado, para erros ou para ações destrutivas.

---

## 2. Cores

| Variável | Claro | Escuro | Uso |
|---|---|---|---|
| `--window` | `#FFFFFF` | `#1C1C1E` | Fundo da área de trabalho |
| `--sidebar` | `#F2F2F5` | `#26262A` | Menu lateral |
| `--fill` | `#F5F5F7` | `#2C2C2E` | Cartões, campos, pílulas secundárias |
| `--selected` | `#E2E2E7` | `#3A3A3E` | Item ativo do menu |
| `--text` | `#1D1D1F` | `#F5F5F7` | Texto principal |
| `--text-2` | `#6E6E73` | `#98989D` | Texto secundário e rótulos |
| `--text-3` | `#A1A1A6` | `#636366` | Datas, notas, «—» |
| `--separator` | `rgba(0,0,0,.08)` | `rgba(255,255,255,.09)` | Linhas entre itens |
| `--accent` | `#FF5A00` | `#FF6A1A` | Destaque BASECOM |
| `--accent-tint` | `#FFF0E6` | `#3A2416` | Fundo de ícones de destaque |
| `--red` | `#D70015` | `#FF453A` | Atrasado, erro, desligar, perdida |
| `--amber` | `#B25000` | `#FF9F0A` | Atenção (alerta dos 5 dias, prazo amanhã) |
| `--green` | `#248A3D` | `#32D74B` | Estado «A trabalhar», «Ganha», interruptor ligado |
| `--button` | `#1D1D1F` | `#F5F5F7` | Botão principal (o texto é a cor oposta) |

**Onde pode aparecer o laranja (`--accent`):**
- ícone do item ativo no menu;
- botão «Iniciar chamada»;
- anel e barra de objetivos;
- contador dos 15 segundos (passa a vermelho se exceder);
- ponto do sino;
- ✓ e caixas selecionadas, data e hora escolhidas no calendário;
- seleção do menu de contexto;
- ponto «Em cliente».

Não pode ser usado em cabeçalhos, faixas, molduras grossas nem em fundos grandes.

---

## 3. Tipografia e medidas

**Letra:** Manrope 400, 600 e 800.

| Elemento | Tamanho |
|---|---|
| Título grande da página | 32 px / 800, espaçamento −0,8 px |
| Título de janela | 21 px / 800 |
| Texto | 13,5–14,5 px |
| Rótulos de secção | 13 px / 700, em `--text-2` (sem maiúsculas) |
| Script do Ligar | 28 px, line-height 1,5 |
| Cronómetro «Em cliente» | 96 px / 800 |

**Cantos:**
- cartões: 18 px;
- janelas: 22 px;
- painéis laterais: 0, porque encostam à direita;
- campos: 11 px;
- itens de menu: 8 px;
- pílulas: 999 px.

**Sombras:** só em elementos que flutuam (janelas, painéis, menus, avisos). Os cartões dentro da página não têm sombra nem moldura.

**Espaçamento:**
- página: 26 px na vertical e 40 px na horizontal;
- entre cartões: 18 px;
- entre secções de uma janela: 18 px.

---

## 4. Estrutura da janela

### Menu lateral (248 px)
- Os três círculos da janela do Mac, o logótipo BASECOM e a pesquisa.
- **Grupos:** sem título para o principal (Resumo, Ligar, Agenda, Oportunidades, Carteira), depois **Clientes**, **Acompanhamento**, **Equipa** e, só para o Administrador, **Configurações**.
- **Ícones:** cinzentos, de traço fino; o do item ativo fica laranja, sobre fundo `--selected`.
- **Contadores:** números cinzentos à direita, sem bolha.
- **Rodapé:** um cartão com a foto, o nome e o estado (ponto e texto). «Pedir ajuda» abre a partir daqui.

### Barra de topo (52 px)
- À direita fica o seletor de estado (A trabalhar · Office · Intervalo · Em cliente), num controlo segmentado, seguido do sino.
- **Em cliente:** aparece ao centro uma pílula discreta com o ponto laranja, «Em cliente · Proposta», o tempo, a OP, «Guardar e fechar» e «⋯». Fica visível em todos os ecrãs.

### Área de trabalho
- Título grande com subtítulo cinzento, ou saudação no Resumo.
- O conteúdo vai em cartões `--fill`.

---

## 5. Componentes

**Botões**
- **Principal:** pílula preta, com ícone opcional.
- **Secundário:** pílula `--fill`.
- **Destrutivo:** pílula vermelha, só em confirmações.
- **Ligação:** texto laranja (por exemplo «Ver ficha», «Editar»).

**Controlo segmentado:** usar para escolher uma opção entre poucas (resultado da chamada, separadores da ficha, vistas). O selecionado fica com fundo branco e sombra leve.

**Pílulas de escolha (chips):** usar em listas de opções (motivos, canais, modelos). A selecionada fica preta.

**Campos**
- Fundo `--fill`, sem moldura e com 11 px de canto.
- O campo em foco leva um contorno laranja de 2 px.
- O código OP escreve-se em 7 caixas, como um código de verificação.

**Listas agrupadas:** um cartão `--fill` com linhas separadas por `--separator` e o rótulo à esquerda (`--text-2`). O valor fica à direita, em `--text` com peso 600.

**Seleção**
- Caixas de escolha: círculos laranja com ✓.
- Opções únicas: círculo com contorno laranja grosso.
- Interruptores: verdes quando ligados, como no iOS.

**Estados (ponto e texto, nunca caixa)**
| Estado | Aspeto |
|---|---|
| Normal (Ativo, Dentro do prazo, Em dia) | Texto cinzento |
| Em curso | Ponto cinzento e texto preto |
| Atenção | Ponto e texto âmbar |
| Urgente (Atrasada, Fora de prazo, Parado) | Ponto e texto vermelho |
| Concluído / Ganha | Texto verde |
| Perdida | Texto cinzento com o motivo |

**Etiquetas (NN, NC, FC, Ex-cliente, setor, zona):** pílula `--fill` com texto `--text-2`, sem cor.

**Avatares:** foto redonda; sem foto, usar as iniciais sobre fundo cinzento.

---

## 6. Elementos que flutuam

| Tipo | Quando | Como |
|---|---|---|
| **Painel lateral** | Ver ou editar um registo sem sair do ecrã (ficha da empresa, oportunidade aberta) | Entra pela direita com 620–820 px, fundo escurecido a 28 %, «‹ Voltar» laranja e ✕ |
| **Janela (sheet)** | Pedir dados para concluir uma ação (guardar proposta, cliente desistiu, mensagem, nova tarefa, reagendar, perdida) | Centrada, 700–760 px, cantos de 22 px; título, subtítulo com empresa e OP, ações em baixo à direita |
| **Menu de contexto** | Atalhos num cartão ou linha | Botão «⋯» ao passar o rato ou clique direito; separador antes das ações finais; a destrutiva fica a vermelho |
| **Popover** | Escolha rápida ligada a um botão (Pedir ajuda, filtros) | Balão com seta, 330 px, ícone com fundo `--accent-tint` |
| **Aviso** | Lembrete que não bloqueia («Falta registar o resultado», tarefa a seguir) | Canto inferior direito, 440 px, ícone, texto e botão principal |
| **Alerta por cima de tudo** | Chamada a entrar, pedido de ajuda ao chefe | Janela neutra com ícone colorido; sem molduras coloridas grossas |

**Regras das janelas:**
- O botão de confirmar fica sempre à direita e o de cancelar ou voltar à esquerda dele.
- Os campos obrigatórios levam «· obrigatório» em cinzento, nunca um asterisco vermelho.
- O erro aparece em texto vermelho por baixo do campo.
- O botão principal fica cinzento enquanto faltar um campo obrigatório.

---

## 7. Regras por zona

- **Cartões de quadro (Oportunidades):** só mostram informação (empresa, serviço, valor, OP, estado, foto). Sem botões; as ações estão no «⋯» e no painel ao abrir. Arrastar o cartão muda a etapa.
- **Linhas de lista (Agenda, Carteira):**
  - círculo para concluir, empresa, descrição, hora;
  - um botão redondo de ação (ligar);
  - o resto vai para «⋯».
- **Tabelas (Empresas, Pendências, Tickets, Relatórios):**
  - cabeçalho cinzento e linhas separadas por `--separator`;
  - primeira coluna fixa;
  - números à direita;
  - nomes de empresa em capitalização normal e a negrito.
- **Indicadores:** números grandes sobre rótulos pequenos, em linha ou em cartões `--fill`. O valor só fica vermelho quando é um problema.
- **Nomes de empresas:** sempre em capitalização normal («Clínica Demo Ortopedia, Lda»), nunca em maiúsculas.

---

## 8. Ecrãs já desenhados (referência)

Resumo · Ligar · Ligar em chamada · Registar resultado (Callback, Não atende, Proposta) · Em cliente · Agenda · Aviso «Falta registar» · Oportunidades · Menu do cartão · Oportunidade aberta · Ficha da empresa · Janelas: Guardar a proposta, Cliente desistiu, Mensagem · Popover Pedir ajuda.

## 9. Ecrãs a fazer com esta lógica

| Ecrã | Base a seguir |
|---|---|
| Registar resultado · Recusa, Venda, Outro | Mesmo ecrã de resultado; Recusa com as pílulas de motivo e de operadora, e a data de fim de fidelização |
| Carteira | Lista como a Agenda: empresa, decisor, próxima ação e botão redondo de ligar |
| Oportunidades fechadas | Lista agrupada; Ganha a verde, Perdida a cinzento com o motivo |
| Empresas | Indicadores em linha e uma tabela |
| Equipa comercial | Cartões por pessoa e tabela do ponto |
| Painel do Administrador e do Chefe | Como o Resumo, com mais indicadores e a lista «Equipa agora» |
| Objetivos e comissões | Anel ou barra laranja, indicadores e listas agrupadas |
| Pendências e Solicitações | Indicadores em linha, tabela com estados (ponto e texto); criar como janela |
| Vendas e ativações, Registar venda, Reconciliação NOS | Tabela e registo em janela, com campos agrupados |
| Novos clientes e Clientes atuais | Como a Carteira |
| Relatórios | Controlo segmentado por tema, gráfico cinzento com o dia atual a laranja, tabela |
| Configurações | Como as Definições do Mac: lista de secções à esquerda e listas agrupadas à direita |
| Avisos (sino) | Popover com lista e ponto de nível |
| Chamada a entrar e chamada em curso | Alerta por cima de tudo e pílula preta da chamada |
| Entrar no CRM e verificação em dois passos | Janela centrada sobre fundo `--sidebar`, logótipo e campos agrupados |

## 10. Verificação antes de publicar um ecrã

- [ ] Há uma só ação principal por zona?
- [ ] O laranja aparece no máximo em 1 ou 2 pontos?
- [ ] Os vermelhos são todos atrasados, erros ou ações destrutivas?
- [ ] Os estados estão em ponto e texto, sem caixas coloridas?
- [ ] Os cartões de quadro e as linhas de lista estão sem botões repetidos?
- [ ] Funciona igual em modo escuro?
- [ ] Segue um dos componentes deste guia, sem estilos novos?
