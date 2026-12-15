# JANO: especificação da interface

Esta é a especificação da interface em `ui/`. Ela descreve o que cada tela faz, de onde vêm os dados, como o visual é construído e o que falta para ligar a interface ao código Python do JANO.

A interface roda só no navegador. A referência de dois impulsos é calculada em `ui/js/jano-core.js`. Os resultados do método de Pontryagin são calculados pelo pacote `jano` e lidos de um arquivo; a seção 8 descreve essa ligação.

## 1. Objetivo

O JANO é software de pesquisa para transferências de consumo mínimo de propelente. A interface serve para três trabalhos:

1. Montar um problema de transferência entre dois corpos do sistema solar.
2. Inspecionar uma solução ao longo do tempo.
3. Comparar métodos sobre o mesmo problema.

Quem usa é quem desenvolve o JANO. A interface é densa e técnica de propósito.

## 2. Princípios

- **Duas faces.** Jano olha para trás e para a frente. Um cursor de tempo divide a tela: à esquerda está o que já foi integrado (azul), à direita o que falta percorrer e gastar (areia). Mapa, linha do tempo e barra de propelente seguem a mesma regra.
- **Dados reais.** Constantes e efemérides vêm do JPL. Nenhuma tela mostra número inventado. O que ainda não é calculado aparece como "sem resultado", com a etapa do roteiro em que entra.
- **Estado visível.** Aprovação, falha e extrapolação têm cor e forma próprias, além do número.
- **Unidades explícitas.** Todo valor traz a unidade. Internamente a interface usa km, km/s e s; o modelo em `docs/model.tex` usa SI.

## 3. Telas

A moldura é igual nas três: barra superior com o logo, as abas e o contexto; barra de estado no rodapé dizendo de onde vêm os dados.

### 3.1 Transferência (`ui/index.html`)

A página é uma bancada, na linha do GMAT (árvore de recursos, sequência da missão, vista de órbita) e do EMTG (relatório de eventos), com o desenho da seção 6.

| Região | Conteúdo |
| --- | --- |
| Barra superior | Páginas, escolha do solver (Lambert ou Pontryagin; os métodos futuros aparecem desabilitados), "Executar" (resolve o problema de Pontryagin com os campos atuais), "Cancelar" durante o cálculo, estado da solução e o botão do tema |
| Recursos (esquerda) | Árvore: jornada, sonda e motor, origem, destino, solver e as saídas. Um recurso abre suas propriedades à direita; uma saída troca a aba do centro |
| Sequência da missão (esquerda) | Uma linha por evento (impulso, cruzeiro, arco de empuxo, sobrevoo), com data, duração, custo e massa ao fim; clicar leva o cursor ao evento |
| Aba Vista de órbita | A vista 3D, com centro, câmera, zoom e camadas; abaixo, as faixas de empuxo e de massa alinhadas ao cursor, o controle de tempo e a reprodução |
| Aba Gráficos | Distância ao Sol (nave, origem e destino), impulsos ou função de comutação e distância ao destino; cursor arrastável |
| Aba Relatório de eventos | A sequência como tabela e a exportação da trajetória em CSV e, no Pontryagin, da solução em JSON |
| Aba Luas | Tabela das luas do planeta em foco |
| Mensagens (centro, embaixo) | Problema, método, resultado e o que o solver informa; durante um cálculo, a etapa, o tiro, a escada da homotopia e o perfil do motor |
| Propriedades (direita) | Do recurso escolhido. Jornada: origem e destino (oito planetas), tipo de chegada, data de partida, duração, "Buscar melhor janela". Sonda e motor: massa inicial, massa seca, impulso específico, empuxo máximo e, no Lambert, as altitudes das órbitas. Corpos: GM, raio, elementos, esfera de influência. Solver: solução exibida e efemérides do problema |
| Instante (direita) | Data do cursor, fase, distância ao Sol, velocidade, distâncias à origem e ao destino, massa, longitude eclíptica, propelente gasto e a gastar, restrições |
| Resumo da solução (direita) | Δv total, propelente, duração e chegada |

Comportamento:

- Trocar origem, destino ou tipo de chegada busca de novo a melhor janela a partir de 15 dez 2026.
- Escolher a mesma origem e o mesmo destino troca um pelo outro.
- Mudar a data ou a duração recalcula a transferência sem buscar janela.
- Os campos numéricos valem ao sair do campo ou com Enter, e são limitados à faixa aceita. O veículo do Lambert e o do Pontryagin são guardados separadamente.
- O cursor move a nave, todos os planetas e as luas.

**Vista 3D.** A referência de uso são as vistas de órbita do GMAT e os relatórios de eventos do EMTG; o desenho é o da seção 6.

- Desenhada em WebGL 1 por `ui/js/scene3d.js`, sem biblioteca. Eixos dos dados: x para o equinócio vernal, z para o norte da eclíptica (J2000). Projeção em perspectiva com 30° de campo vertical.
- *Centro da vista*: Sol, nave ou qualquer planeta; clicar no nome de um corpo na vista também o escolhe. A vista é heliocêntrica e os eixos não giram com o corpo; só o centro o acompanha na data do cursor.
- *Câmera*: arrastar gira em torno do centro (azimute livre, elevação de −89,5° a 89,5°); as setas do teclado fazem o mesmo em passos de 5°. "Perspectiva", "Topo" (o antigo mapa da eclíptica, x à direita e y para cima) e "Lado" são posições prontas.
- *Zoom*: botões, "Ajustar", roda do mouse sobre a vista e as teclas + e −. Com o zoom automático, a vista no Sol enquadra a maior órbita envolvida; num planeta, a lua mais distante (ou a esfera de influência, se não houver lua); na nave, um quinto do enquadramento do Sol.
- *Precisão*: as posições são subtraídas do centro e divididas pela distância da câmera em precisão dupla antes de irem para a placa de vídeo, de modo que os 32 bits do WebGL bastam do sistema solar inteiro até uma lua. As curvas são subdivididas até ficarem retas a 0,3 px vistas da câmera.
- *Corpos*: discos em escala real, com tamanho mínimo de 3 px para não sumirem, iluminados pelo lado do Sol quando têm tamanho para isso.
- *Malha*: anéis e raios no plano da eclíptica em torno do centro, a distâncias redondas (UA, ou km perto de um planeta). Esferas de influência aparecem como três círculos.
- *Rótulos*: texto HTML sobre o canvas; um rótulo que cobriria outro já colocado é omitido.
- Sem WebGL a vista mostra um aviso e o resto da página continua valendo.
- *Camadas*: luas, rótulos, esferas de influência (raio de Laplace, `a (m/M)^(2/5)`) e vetores (velocidade em branco, empuxo em laranja).
- Sol, planetas e luas são desenhados em escala quando o raio passa do tamanho mínimo do símbolo. Quando o Sol sai do quadro, uma marca na borda aponta a direção dele e diz a distância.
- A barra de escala usa UA enquanto 0,01 UA couber, e km abaixo disso.
- Curvas (órbitas e arco) são subdivididas até ficarem retas a menos de 0,3 px e só são desenhadas onde podem cruzar o quadro, então continuam corretas com qualquer zoom. Entre duas amostras a posição da nave vem de interpolação de Hermite (posição e velocidade), não de uma reta.
- As órbitas das luas são a projeção na eclíptica; as de Urano aparecem quase de perfil, como são.

**Animação.** "Reproduzir" avança o cursor em dias de voo por segundo de relógio; "−" e "+" percorrem 0,1 a 5.000 dias/s (o valor inicial faz o voo inteiro durar cerca de 25 s); "Repetir" recomeça no fim. Mexer no cursor pausa. A animação só começa por ação da pessoa.

Estados:

| Estado | Quando | Como aparece |
| --- | --- | --- |
| Viável | massa final maior ou igual à massa seca | quadrado verde, margem em kg |
| Propelente insuficiente | massa final menor que a massa seca | valor e nota em coral, "faltam X kg" |
| Efemérides extrapoladas | chegada depois de 2050 | quadrado coral, ano de chegada |
| Método indisponível | etapas 3 a 5 do roteiro | botão desabilitado com a etapa |
| Pontryagin sem resultado | não há resultado para o par e o solver local não responde | botão desabilitado, "sem resultado" |
| Pontryagin a resolver | não há resultado para o par, mas o solver local responde | botão ativo com a etiqueta "resolver" |
| Campos diferentes da solução | modo Pontryagin, formulário alterado | nota no bloco Missão e botão "Resolver com Pontryagin" habilitado |
| Resolvendo | pedido em andamento no solver local | quadro do cálculo, tiros na vista 3D, botão "Cancelar" |
| Sem convergência | o solver não achou solução ou passou do limite de tempo | nota em coral com a causa |

**Modo Pontryagin.** O botão "Pontryagin, empuxo contínuo" fica ativo quando há resultados para a origem e o destino escolhidos (em `ui/data/pontryagin.js` ou resolvidos na sessão) ou quando o solver local responde. Ao ativá-lo:

- O problema é o encontro heliocêntrico. Data, duração e veículo ficam nos mesmos campos do formulário; "Solução exibida" lista os problemas já resolvidos para o par e, ao escolher um, os campos passam a mostrá-lo.
- Se os campos coincidem com uma solução existente, ela é exibida. Se diferem, a página diz isso e habilita "Resolver com Pontryagin".
- A vista 3D marca em laranja os arcos com empuxo ligado, com a direção do empuxo ao longo deles e na nave.
- A linha do tempo troca os impulsos pela função de comutação, com faixas onde o empuxo está ligado. A curva é comprimida por tangente hiperbólica para caber; sinal e cruzamentos de zero são exatos.
- O painel Instante mostra empuxo, função de comutação, erro terminal no propagador independente, desvio do Hamiltoniano e folga de otimalidade.
- Sem solução para o par, a vista mostra a referência de Lambert até que uma seja resolvida.

**Resolver na página.** Só com a interface aberta por `python -m jano.serve` (seção 8). Sem ele os campos do veículo ficam travados no modo Pontryagin e a página explica por quê. Enquanto o solver trabalha, a página mostra o cálculo de verdade, não um indicador genérico:

- Na vista 3D, o arco de cada tiro (uma integração da trajetória com os coestados daquela tentativa), os tiros anteriores esmaecidos, o alvo (o destino na data de chegada) e uma linha tracejada do fim do tiro até o alvo. A solução anterior fica esmaecida.
- No quadro do cálculo: a fase (partida pelo vetor primer de Lambert, partida aleatória N de 20, redução do empuxo até o do problema, homotopia com o ε corrente, ou partida de uma solução vizinha), o número do tiro, o erro de chegada em posição e velocidade, o resíduo, a escada da homotopia de ε = 1 até 0 e o perfil do motor naquele tiro, que vai de suave a liga-desliga conforme ε cai.
- "Cancelar" encerra o processo do solver. Falhas aparecem com a causa: não convergiu, limite de tempo, campos inválidos. Quando o método acha solução com mais empuxo mas não com o da sonda, a mensagem diz com quanto achou ("encontra solução com 0,59 N, mas não chegou aos 0,50 N").
- Antes de resolver, a janela de mensagens compara o que o motor entrega ligado o voo inteiro com a estimativa de Edelbaum para ir de uma órbita à outra com empuxo contínuo, e avisa quando a folga é menor que 2,3 vezes. É uma estimativa, não uma prova: o solver é quem decide.
- Ao escolher o Pontryagin para um par sem solução, ou ao trocar de par ou buscar a janela já no Pontryagin, a duração proposta é a da janela de Lambert esticada (até 2,5 vezes a de Hohmann) até haver essa folga. Terra-Vênus sai com 265 dias em vez de 193, que não bastam para 0,5 N.
- As soluções resolvidas na sessão entram na lista marcadas com "(sessão)" e somem ao recarregar; "Exportar JSON" guarda uma delas.

### 3.2 Validação (`ui/validacao.html`)

- **Propagação sem empuxo.** O mesmo caso de `tests/test_dynamics.py::test_circular_orbit`: órbita circular de 7.000 km, um período. Mostra o desvio relativo da energia e o erro do raio. O seletor de passo existe para mostrar o estado de falha: com 30 s ou 60 s a órbita não fecha dentro de 0,1 m.
- **Ensaios.** Um por asserção do pytest, com o limite da asserção. Energia e momento angular aparecem medidos e marcados "sem limite", porque os testes ainda não os limitam.
- **Efemérides contra o Horizons.** Tabela com o erro de cada planeta em 1 jan 2027. Os números são estáticos e foram gerados por `ui/tools/check-horizons.cjs`.

### 3.3 Comparação (`ui/comparacao.html`)

Uma linha por método, todas sobre o mesmo problema: Terra para Marte, encontro heliocêntrico, com o veículo e a data do arquivo de resultados. Colunas: Δv total, propelente, duração, erro de chegada, restrições violadas, tempo de cálculo, robustez. São os critérios de `docs/model.tex`, seção "Validation and limitations".

Três linhas têm números: Hohmann coplanar circular (fórmula fechada), Lambert de dois impulsos (calculado no navegador) e Pontryagin (calculado em Python). As duas primeiras supõem empuxo sem limite.

Abaixo, a tabela "Propelente contra duração" põe Lambert e Pontryagin lado a lado para cada tempo de voo resolvido. É a resposta à pergunta "combustível ou tempo": o problema minimiza só combustível com o tempo fixo, e o tempo é varrido por fora. Em voos curtos o empuxo limitado custa mais; a partir de uns 340 dias o controle ótimo gasta menos que o Lambert de dois impulsos, que é obrigado a usar o tempo todo num arco só.

## 4. Dados

| Dado | Fonte | Onde |
| --- | --- | --- |
| Elementos keplerianos e taxas dos oito planetas | JPL SSD, "Approximate Positions of the Planets", Tabela 1, válida de 1800 a 2050 | `bodies()` |
| GM do Sol e dos planetas | JPL DE440 | `bodies()`, constante `MUS` |
| Raio médio | JPL SSD, parâmetros físicos dos planetas | `bodies()` |
| Vetor de referência de Marte | JPL Horizons, consultado em 15 dez 2026 | `ui/tools/smoke.cjs` |
| Semieixo maior das 20 luas | JPL SSD, "Planetary Satellite Mean Elements" | `moons()` |
| GM e raio médio das luas | JPL SSD, "Planetary Satellite Physical Parameters" | `moons()` |
| Plano, excentricidade, fase e movimento médio das luas | ajuste a vetores do JPL Horizons, feito por `ui/tools/fit-moons.cjs` | `moons()` |
| Elementos médios da Lua com precessão | JPL SSD, mesma tabela | `moons()` |
| Raio do Sol | valor nominal da IAU, 695.700 km | `ui/js/transferencia.js` |

Endereços:

- https://ssd.jpl.nasa.gov/planets/approx_pos.html
- https://ssd.jpl.nasa.gov/astro_par.html
- https://ssd.jpl.nasa.gov/planets/phys_par.html
- https://ssd.jpl.nasa.gov/api/horizons.api
- https://ssd.jpl.nasa.gov/sats/elem/
- https://ssd.jpl.nasa.gov/sats/phys_par/

A Terra usa os elementos do baricentro Terra-Lua. Referencial: heliocêntrico, eclíptica e equinócio médios de J2000.

Erro medido contra o Horizons em 1 jan 2027, 00:00 TDB:

| Corpo | Erro de posição (km) | Erro angular (″) | Erro de velocidade (m/s) |
| --- | ---: | ---: | ---: |
| Mercúrio | 2.501 | 8 | 2,4 |
| Vênus | 6.947 | 13 | 2,2 |
| Terra | 1.315 | 2 | 0,7 |
| Marte | 10.340 | 9 | 1,5 |
| Júpiter | 490.022 | 127 | 4,8 |
| Saturno | 1.812.068 | 266 | 1,1 |
| Urano | 748.226 | 53 | 11,2 |
| Netuno | 663.800 | 31 | 11,2 |

Para repetir: `node ui/tools/check-horizons.cjs 2027-01-01`.

### Luas

São vinte: Lua; Fobos e Deimos; Io, Europa, Ganimedes e Calisto; Mimas, Encélado, Tétis, Dione, Reia, Titã e Jápeto; Miranda, Ariel, Umbriel, Titânia e Oberon; Tritão.

A tabela de elementos médios do JPL dá cada órbita num plano próprio (de Laplace ou do equador do planeta) e não serve sozinha para pôr a lua no lugar certo décadas depois: testada assim, a fase errava dezenas de graus em 2027. Por isso `ui/tools/fit-moons.cjs` monta uma elipse por lua a partir de vetores do Horizons relativos ao centro do planeta, na eclíptica J2000: plano, excentricidade, periapse e anomalia em 1 jan 2027, e o movimento médio corrigido para coincidir com o Horizons 2, 40, 800 e 4.000 dias depois. O semieixo, o GM e o raio continuam vindo das tabelas do JPL. A Lua é a exceção: mantém os elementos médios do JPL em J2000 com a precessão do nodo (18,6 anos) e do perigeu (6,0 anos), e só o movimento médio é corrigido.

Erro medido por `node ui/tools/check-moons.cjs` em quatro datas que não entraram no ajuste (15 mar 2012, 1 jun 2029, 10 set 2033, 20 fev 2045), como ângulo visto do planeta entre a posição da tela e a do Horizons: mediana de 0,4°; pior caso fora Mimas, 6,3° (Fobos em 2012); Mimas chega a 53,9° em 2012, porque sua longitude oscila dezenas de graus na ressonância com Tétis e uma elipse fixa não descreve isso. A tabela completa está na página Validação. As luas servem ao mapa e às distâncias mostradas; não entram na gravidade de nenhum cálculo.

## 5. Cálculos da referência

Tudo em `ui/js/jano-core.js`.

1. **Posição de um planeta** (`pos`). Elementos na data, anomalia média, equação de Kepler por Newton, rotação para a eclíptica. É o procedimento que a página do JPL descreve.
2. **Velocidade** (`vel`). Diferença central da posição em ±0,25 dia.
3. **Lambert** (`lambert`). Variável universal com funções de Stumpff, uma revolução, sentido prógrado, raiz por bisseção.
4. **Impulsos** (`dvPark`, `leg`). Cônicas ligadas: partida e chegada em órbita circular, na altitude escolhida para cada uma (300 km de início). Com excesso hiperbólico `v∞`, GM `μ` e raio `r`, o impulso é `sqrt(v∞² + 2μ/r) − sqrt(μ/r)`. No sobrevoo o impulso de chegada é zero.
5. **Massa** (`mission`). Equação de Tsiolkovsky a partir da massa inicial escolhida (1.000 kg de início). A duração de cada queima é a massa gasta vezes a velocidade de exaustão, dividida pelo empuxo máximo.
6. **Trajetória** (`mission`). RK4 de passo variável sob a gravidade do Sol, com passo de 1/200 do período circular local. O erro de fechamento é a distância entre o fim do arco integrado e o planeta de destino.
7. **Melhor janela** (`bestWindow`). Varredura de 241 datas por 13 durações, entre 0,55 e 1,39 vezes o tempo de Hohmann. O intervalo de datas é 1,05 período sinódico, limitado a 20 anos e ao fim de 2049. Minimiza o Δv total.

O que a referência não faz: empuxo finito, gravidade dos planetas ao longo do cruzeiro, mais de uma revolução, assistência gravitacional. São justamente os problemas que os métodos das etapas 3 a 5 resolvem.

## 6. Sistema visual

Direção: bancada de engenharia. Painéis planos e encaixados, separados por linhas de 1 px, sem vidro, sombra ou gradiente; densidade de ferramenta de mesa (controles de 28 a 34 px); rótulos em caixa normal. A paleta continua a de Duna, contida.

### Temas

Escuro (padrão) e claro, trocados pelo botão "Modo claro" da barra superior das três páginas. `ui/js/tema.js` grava a escolha em `localStorage` (chave `jano.tema`) e põe `data-tema="claro"` em `<html>` antes de a página ser desenhada. Todas as cores do HTML e do CSS são variáveis de `ui/css/jano.css`. A vista 3D acompanha o tema: no escuro, linhas claras sobre fundo quase preto, como a vista de órbita do GMAT; no claro, tinta sobre papel, como um gráfico de relatório. O que o WebGL desenha tem as duas paletas em `transferencia.js`, e o botão do tema avisa a página pelo evento `jano:tema` para ela redesenhar.

| Variável | Escuro | Claro | Uso |
| --- | --- | --- | --- |
| `--noite` | `#171411` | `#E8E5DF` | fundo da página |
| `--painel` | `#1F1B17` | `#FFFFFF` | painéis |
| `--barra` | `#28231D` | `#F4F2EE` | cabeçalhos de painel, barras |
| `--linha` | `#3B342B` | `#D6D1C7` | todas as linhas de 1 px |
| `--campo` | `#171411` | `#FFFFFF` | campos de entrada |
| `--fundo` | `#171411` | `#FFFFFF` | tabelas, gráficos, aba escolhida |
| `--vista` | `#0A0706` | `#FCFBF8` | fundo da vista de órbita |
| `--areia` | `#E8DCC8` | `#1C1917` | texto |
| `--areia-2` | `#A89880` | `#665E53` | texto secundário |
| `--especiaria` | `#E8872B` | `#BC5A06` | empuxo, escolha ativa, ação principal |
| `--especiaria-2` | `#F2A455` | `#9A4A05` | texto de destaque |
| `--ibad` | `#4AA3DF` | `#1769AA` | o que já foi percorrido |
| `--duna` | `#D9BE8E` | `#8A6F3A` | o que falta percorrer |
| `--ok`, `--falha` | `#86C29A`, `#F0806A` | `#2F7D4A`, `#B3372A` | estado |
| `--cursor` | `#FFF4E1` | `#1C1917` | cursor de tempo |
| `--sobre` | `#1A1206` | `#FFFFFF` | texto sobre preenchimento de destaque |

Estado nunca depende só da cor: há sempre um texto ou uma forma junto (quadrado cheio ou vazado, rótulo da fase).

### Movimento

O movimento responde a uma ação ou mostra trabalho em curso; fora disso nada se mexe sozinho. Tudo é desligado por `prefers-reduced-motion`.

- Câmera: predefinições, troca de centro, clique no nome de um corpo, botões de zoom e "Ajustar" levam a vista até a nova pose em 0,3 a 0,5 s, pelo caminho mais curto em azimute e em escala logarítmica no zoom. Arrastar, a roda do mouse e as setas continuam imediatos. Ao abrir a página, a vista desce uma vez de mais longe.
- Solução nova: quando o solver converge, o arco é desenhado da partida à chegada em 1,4 s, com os arcos de empuxo e os vetores, e o Δv total e o propelente contam até o valor final. Acontece uma vez por cálculo.
- Cálculo em curso: uma faixa corre sob a barra superior e o ponto de estado pulsa, além dos tiros na vista.
- Reprodução com o motor ligado: a exaustão oscila atrás da nave.
- Interface: abas e painéis de propriedades entram com 0,18 s de transparência; botões e itens trocam de cor em 0,14 s; a troca de tema cruza as cores em 0,28 s.

### Tipografia

IBM Plex Sans em toda a interface, com algarismos tabulares; IBM Plex Mono só na janela de mensagens. Títulos de painel em 12,5 a 13 px, peso 600; texto em 13 px.

## 7. Estrutura do código

```
ui/
  index.html, validacao.html, comparacao.html
  css/jano.css          tokens, moldura e classes compartilhadas
  js/view.js            ligação entre valores e HTML, sem dependências
  js/jano-core.js       dados do JPL, efemérides, Lambert, missão
  js/scene3d.js         vista 3D em WebGL: câmera, linhas e corpos
  js/tema.js            tema escuro ou claro, carregado no <head>
  js/transferencia.js   tela Transferência
  js/validacao.js       tela Validação
  js/comparacao.js      tela Comparação
  data/pontryagin.js    resultados do pacote jano, gerado por python -m jano.export
  tools/smoke.cjs       checagens sem navegador
  tools/check-horizons.cjs  planetas contra o Horizons
  tools/fit-moons.cjs   monta a tabela das luas a partir do JPL
  tools/check-moons.cjs luas contra o Horizons
src/jano/serve.py       serve ui/ e resolve transferências a pedido da página
```

Cada tela é uma classe com `renderVals()`, que devolve os valores que o HTML lê, e `setState()`, que muda o estado e redesenha. A sintaxe do HTML está no topo de `ui/js/view.js`:

| Sintaxe | Efeito |
| --- | --- |
| `{{caminho}}` | texto |
| `data-bind-<atributo>="... {{caminho}} ..."` | define o atributo |
| `data-on-<evento>="caminho"` | chama a função com o evento |
| `<j-if data-test="caminho">` | mostra se o valor for verdadeiro |
| `<j-for data-list="caminho" data-as="item">` | repete os filhos |
| `data-for="caminho" data-as="item"` em qualquer elemento | o mesmo; é a forma que funciona dentro de `<svg>` e de `<select>` |

`disabled` e `checked` são ligados como "true" ou "false".

Não há etapa de build. Há três jeitos de abrir, do mais completo ao mais simples:

```sh
python -m jano.serve                         # páginas e solver; http://127.0.0.1:8765
python -m http.server 8765 --directory ui    # só as páginas
```

ou abrir `ui/index.html` direto do disco. Nos dois últimos tudo funciona, menos "Resolver com Pontryagin".

A página guarda no navegador (`localStorage`, chave `jano.transferencia.v1`) os dois veículos, as altitudes, a fonte de efemérides, as camadas do mapa e a opção de repetir. Problema, data e soluções da sessão não são guardados.

As fontes vêm do Google Fonts; sem rede a página usa as fontes do sistema.

## 8. Ligação com o pacote `jano`

Há dois caminhos. No primeiro o Python resolve, grava um arquivo, e as páginas leem esse arquivo:

```sh
python -m jano.export --origin earth --target mars --departure 2028-11-23 --tof 305 280 260 320 340
```

O comando escreve `ui/data/pontryagin.js`, um script que define a variável global `JANO_RESULTS`. É um script, e não JSON puro, para as páginas funcionarem abertas direto do disco. Com `--horizons` os estados dos planetas vêm do JPL Horizons em vez dos elementos embarcados.

Cada resultado tem esta forma, em unidades SI como em `docs/model.tex`:

```json
{
  "method": "pontryagin",
  "problem": { "origin": "earth", "target": "mars", "epoch_jd": 2462098.5, "tof_s": 26352000,
               "m0_kg": 1000, "m_dry_kg": 200, "isp_s": 3000, "f_max_n": 0.5, "ephemeris": "elements" },
  "samples": { "t_s": [], "r_m": [[0, 0, 0]], "v_m_s": [[0, 0, 0]], "m_kg": [], "u_n": [[0, 0, 0]], "switching": [] },
  "switch_times_s": [],
  "metrics": { "fuel_kg": 0, "delta_v_m_s": 0, "burn_time_s": 0, "thrust_arcs": 0, "terminal_error_m": 0,
               "constraint_violations": 0, "runtime_s": 0, "warm_start": false,
               "homotopy_eps": 0, "optimality_gap_kg": 0, "hamiltonian_drift": 0 }
}
```

- `samples` é colunar: todas as listas têm o mesmo comprimento. Num instante de comutação o tempo aparece duas vezes, uma de cada lado. Alimenta o mapa, a linha do tempo e o painel Instante.
- `samples.switching` é a função de comutação. Negativa, empuxo ligado; positiva, desligado.
- `metrics.terminal_error_m` vem de voar o comando de empuxo em `jano.dynamics.propagate`, que não usa os coestados. É a conferência independente.
- `metrics.homotopy_eps` é zero quando a solução é o bang-bang exato. Se a homotopia parar um pouco antes, o valor fica registrado e `optimality_gap_kg` dá a folga máxima de propelente em relação ao ótimo.
- `metrics` preenche uma linha da Comparação.

Os próximos métodos (otimização direta, HJB, redes) devem gravar no mesmo formato, mudando `method`.

### Solver local (`python -m jano.serve`)

No segundo caminho a página pede e o Python resolve na hora. `src/jano/serve.py` usa só a biblioteca padrão, serve a pasta `ui/` e responde no mesmo endereço:

| Pedido | Resposta |
| --- | --- |
| `GET /api/status` | o que o solver aceita: corpos, fontes de efemérides, limites dos campos, a escada de ε e o número de partidas aleatórias |
| `POST /api/solve` com JSON | `{"job": n}`; 400 com a causa se um campo for inválido, 409 se já houver um cálculo em andamento |
| `GET /api/job?id=n` | estado (`running`, `done`, `failed`, `cancelled`), tempo decorrido, o tiro corrente e as buscas já feitas enquanto roda, e o resultado ao terminar, no formato acima |
| `POST /api/cancel?id=n` | encerra o processo daquele cálculo |

Campos do pedido: `origin`, `target`, `departure` (AAAA-MM-DD) ou `departure_jd`, `tof_days`, `m0_kg`, `m_dry_kg`, `isp_s`, `f_max_n`, `source` (`elements` ou `horizons`), `samples`, `time_limit_s` (240 s se omitido). Os limites estão em `LIMITS`.

- Cada cálculo roda num processo próprio, um por vez, para poder ser cancelado e ter limite de tempo.
- Soluções exatas ficam na memória do servidor e servem de ponto de partida para problemas vizinhos do mesmo par (até cerca de 200 dias de diferença na partida, ou um fator e na aceleração de empuxo). Além disso a partida é a frio, porque um vizinho distante pode levar o tiro a outra solução local.
- O servidor escuta só em 127.0.0.1, a menos que `--host` diga outra coisa. Não há autenticação: não o exponha numa rede.
- Com `source: "horizons"` o servidor consulta o JPL Horizons pela rede (só o identificador do corpo e a data vão no pedido). O mapa continua desenhando os planetas pelos elementos embarcados, então o arco termina a alguns milhares de km do planeta desenhado.

**Acompanhamento do cálculo.** `jano.indirect.solve` aceita `progress`, uma função chamada a cada tiro e ao fim de cada busca de raiz com a fase, o ε, as incógnitas e os resíduos. Ela só observa: com e sem `progress` o resultado é idêntico (testado). O servidor repassa no máximo um tiro a cada 0,1 s, mais o último de cada busca, reintegrando o arco com tolerância frouxa só para desenhar; os erros de chegada mostrados vêm dos resíduos do próprio solver. Custo medido: 8,3 s sem acompanhamento e 9,1 s com, no caso de 305 dias.

- O serviço limita a biblioteca de álgebra linear a uma thread (`OPENBLAS_NUM_THREADS=1` e equivalentes, se ainda não definidas). Com várias, num computador com pouca memória livre o processo do solver ficava parado em "Preparando o problema" em vez de falhar; os problemas têm 8 incógnitas e não ganham nada com threads.

### O que o solver faz

`src/jano/indirect.py` resolve o problema de `docs/model.tex` com tempo final fixo pelo princípio de Pontryagin, que é a HJB ao longo de uma trajetória: os coestados são o gradiente da função valor.

- 14 equações diferenciais (7 estados e 7 coestados) e 8 incógnitas: os coestados iniciais e o multiplicador do custo, normalizados.
- Homotopia do problema de energia mínima (controle suave) até o de combustível mínimo (bang-bang). Cada passo parte da extrapolação dos dois anteriores ao longo do caminho.
- O problema de energia parte do vetor primer de Lawden sobre a solução de dois impulsos de Lambert (`src/jano/lambert.py`): ele dá a direção dos coestados, e a escala sai de igualar o impulso total do empuxo ao dos dois impulsos. Se o tiro não fecha daí, vêm quatro partidas aleatórias, depois a de Lambert com 2 a 32 vezes o empuxo (de onde o empuxo desce de volta, cada solução servindo de partida à seguinte) e, por fim, as demais partidas aleatórias.
- A integração para e recomeça em cada comutação, e em cada extremo da função de comutação confere se algum arco curto foi pulado.
- Gravidade só do Sol. A nave parte com a posição e a velocidade do planeta de origem e chega com as do destino; escape e captura ficam fora.

Medido em 15 dez 2026, Terra para Marte, partida em 23 nov 2028, 1.000 kg, 3.000 s, 0,5 N:

| Duração | Propelente | Arcos de empuxo | Erro terminal | Observação |
| ---: | ---: | ---: | ---: | --- |
| 260 d | 358,0 kg | 2 | 17,6 m | empuxo ligado 94 % do voo |
| 305 d | 217,0 kg | 2 | 1,6 m | partida a frio em 5 s, em Python |
| 340 d | 204,2 kg | 3 | 1,2 m | |
| 360 d | 203,3 kg | 3 | 14,2 m | homotopia parou em ε = 5,6×10⁻⁵; cerca de 30 s |
| 440 d | 199,3 kg | 3 | 6,0 m | |

Com 240 e 250 dias o solver não encontrou solução (em 250 dias ele acha com 0,55 N, mas não com 0,5 N). Seis sementes aleatórias diferentes deram a mesma solução em 305 dias. Com os estados dos planetas vindos do Horizons em vez dos elementos embarcados, o caso de 305 dias dá 216,9 kg.

Outros veículos, datas e pares, medidos em 15 dez 2026 pelo solver local (padrão: 1.000 kg, 200 kg secos, 3.000 s, 0,5 N; partida em 23 nov 2028 quando não dito):

| Problema | Propelente | Arcos | Tempo | Observação |
| --- | ---: | ---: | ---: | --- |
| Terra-Marte, 305 d, massa inicial 700 kg | 136,4 kg | 3 | 2,0 s | a partir da solução vizinha |
| Terra-Marte, 305 d, 2.000 kg e 1,0 N | 434,0 kg | 2 | 2,4 s | mesma aceleração do padrão: o dobro do propelente |
| Terra-Marte, 305 d, 1,0 N | 186,5 kg | 3 | 2,7 s | |
| Terra-Marte, 340 d, 0,35 N | 286,6 kg | 2 | 2,2 s | |
| Terra-Marte, 305 d, 4.500 s | 152,9 kg | 2 | 1,7 s | |
| Terra-Marte, 305 d, 2.000 s | 302,2 kg | 3 | 97 s | vizinho não serviu, partida a frio; parou em ε = 2,7×10⁻⁷ |
| Terra-Marte, 305 d, partida em 13 dez 2028 | 299,3 kg | 2 | 11,3 s | partida a frio |
| Terra-Marte, 305 d, massa inicial 1.500 kg | sem solução | | 17,8 s | empuxo insuficiente para a duração |
| Marte-Terra, 320 d | 357,3 kg | 2 | 5,3 s | |
| Marte-Terra, 380 d, partida em 6 ago 2028 | 180,0 kg | 3 | 7,7 s | janela do Lambert |
| Terra-Vênus, 230 d, partida em 17 jan 2028 | 183,4 kg | 3 | 7,8 s | janela do Lambert |
| Vênus-Terra, 260 d, partida em 29 mar 2028 | 257,5 kg | 2 | 7,5 s | janela do Lambert |
| Terra-Vênus, 200 d, partida em 23 nov 2028 | sem solução | | 7,7 s | fora da janela |
| Vênus-Mercúrio, 200 d com 0,5 N (23 nov 2028) e 160 d com 1,0 N (16 fev 2027) | sem solução | | 11 a 16 s | |

Com a partida pelo vetor primer de Lambert e a extrapolação na homotopia (medido em 15 dez 2026, veículo padrão, janela que a página propõe para cada par):

| Problema | Propelente | Arcos | Tempo | Observação |
| --- | ---: | ---: | ---: | --- |
| Terra-Marte, 305 d, partida em 23 nov 2028 | 217,0 kg | 2 | 4,9 s | mesma solução de antes, que levava de 9 a 12 s |
| Terra-Júpiter, 1.317 d, partida em 5 dez 2027 | 418,1 kg | 3 | 17 s | antes, nenhuma das 20 partidas aleatórias convergia; erro terminal de 143 m |
| Marte-Júpiter, 1.014 d, partida em 5 out 2028 | 677,0 kg | 4 | 18 s | |
| Júpiter-Terra, 1.317 d, partida em 18 jan 2027 | 571,8 kg | 2 | 13 s | |
| Marte-Terra, 342 d, partida em 6 ago 2028 | 244,2 kg | 2 | 4,7 s | |
| Terra-Vênus, 265 d, partida em 17 jan 2028 | 179,6 kg | 3 | 6,4 s | duração que a página propõe no Pontryagin; partida aleatória |
| Terra-Vênus, 230 d, mesma partida | 183,2 kg | 3 | 6,3 s | o Lambert de 2 impulsos pede 13,9 km/s aqui; o empuxo contínuo resolve com 6,0 km/s |
| Terra-Vênus, 193 d, mesma partida | sem solução | | 27 s | o método acha com 0,59 N, não com 0,5 N |
| Terra-Marte, 250 d, partida em 23 nov 2028 | sem solução | | 24 s | acha com 0,55 N, não com 0,5 N |
| Terra-Mercúrio, 88 d e 300 d, partida em 15 abr 2027 | sem solução | | 19 a 35 s | acha com 2,95 N e 0,96 N |
| Terra-Júpiter, 1.200 d e 1.500 d, partida em 5 dez 2027; 1.317 d, partida em 21 out 2027 | sem solução | | mais de 200 s | nenhuma partida convergiu: os tiros saem do domínio |
| Terra-Saturno, 2.451 d, partida em 6 jul 2027 | sem solução | | mais de 240 s | nenhuma partida convergiu |

O que mudou: Júpiter entrou, mas só na janela de Lambert que a página propõe (45 dias antes dela, ou com 10 % a menos ou a mais de duração, já não fecha), e as partidas a frio ficaram de duas a dez vezes mais rápidas. O que não mudou: fora da janela, e de Saturno em diante, o tiro simples a partir de um único palpite não fecha. O próximo passo natural é o tiro múltiplo ou a colocação direta do JANO 0.3, que não dependem de um palpite bom para os coestados, e mais de uma volta em torno do Sol para Mercúrio.

Os tempos são de um notebook comum, em Python, com a máquina livre; com ela ocupada, o caso de Júpiter levou 95 s pela página. Todas as soluções das tabelas fecham no propagador independente com erro abaixo de 150 m. O que as tabelas mostram: na janela certa e com duração suficiente, o solver responde em segundos entre vizinhos e em dezenas de segundos até Júpiter; fora disso, falha e diz que falhou. Pontryagin dá condições necessárias: a solução é um extremo local, e nada aqui prova que é o ótimo global.

## 9. Acessibilidade e tela pequena

- Controles são `<button>`, `<select>`, `<input>` e `<a>` nativos, com rótulo. Botões, seletores e abas têm 44 px de altura ou mais; os campos numéricos do veículo têm 36 px e os controles deslizantes, 28 px.
- A animação do voo só anda depois de "Reproduzir" e tem "Pausar". O tracejado em movimento do tiro corrente é desligado com `prefers-reduced-motion`; os tiros continuam aparecendo, parados.
- O quadro do cálculo é decorativo para leitores de tela (`aria-hidden`); o andamento e o desfecho são anunciados pela nota com `role="status"`.
- O cursor de tempo também é um `<input type="range">`, então funciona pelo teclado.
- As cores de texto principal e secundário têm contraste acima de 4,5:1 sobre o fundo dos painéis.
- Estado nunca depende só da cor: há forma e texto.
- Painéis empilham em telas estreitas (conferido a 720 e a 390 px de largura, sem rolagem horizontal da página). As tabelas rolam na horizontal dentro do próprio painel. A linha do tempo encolhe junto com o painel, e abaixo de uns 900 px os rótulos dela ficam pequenos demais; isso ainda está por resolver.

## 10. Limitações conhecidas

- Oito planetas e vinte luas. Asteroides, planetas anões e as luas menores dependem de SPICE (etapa 2).
- As luas são elipses fixas ajustadas ao Horizons: boas para o mapa (mediana de 0,4°), não para navegação. Mimas erra dezenas de graus longe de 2027. Não dá para escolher uma lua como origem ou destino.
- Elementos aproximados dos planetas, válidos de 1800 a 2050. Júpiter e Saturno têm erro de centenas de milhares de km.
- A página não chama o Horizons. As tabelas de validação são estáticas; o solver local consulta o Horizons se for pedido.
- A referência de Lambert é impulsiva. O empuxo máximo só entra na estimativa de duração das queimas.
- Resolver na página exige `python -m jano.serve`. Aberta de outro jeito, a página só mostra as soluções gravadas.
- O solver usa só a gravidade do Sol e ignora escape e captura nos planetas. Perto de um planeta o mapa mostra, portanto, o arco heliocêntrico, não uma hipérbole de escape. Empuxo e impulso específico são constantes; num veículo solar-elétrico o empuxo cairia com a distância ao Sol.
- O solver converge entre Vênus, Terra, Marte e Júpiter na janela certa; para Mercúrio, para Saturno em diante e para durações longe da janela, falhou nos casos testados (tabelas da seção 8).
- A solução é um extremo local; não há prova de ótimo global.
- As soluções resolvidas na sessão somem ao recarregar a página.
- A vista 3D não tem texturas nem os anéis de Saturno, e não esconde o que está atrás de um corpo (não usa teste de profundidade; os corpos são ordenados do mais distante para o mais próximo). A orientação dos polos dos planetas não é desenhada.

## 11. Relação com o roteiro do README

O roteiro passou a ser o de versões JANO 0.1 a 1.0, com o núcleo numérico em Rust. O que existe hoje está em Python e JavaScript e serve de referência para a portagem.

| Versão | O que já existe | O que muda na interface |
| --- | --- | --- |
| 0.1 Astrodynamics Core | Lambert de uma revolução, efemérides por elementos do JPL, propagação kepleriana e numérica, busca de janela, balanço de massa (em JavaScript e Python) | o núcleo em Rust substitui `jano-core.js`; entram Lambert multirrevolução e o diagrama porkchop |
| 0.2 High-Fidelity Dynamics | empuxo finito e massa variável, só com a gravidade do Sol | N corpos (as luas entram na gravidade), harmônicos, radiação solar, arrasto, relatividade; ensaios novos na Validação |
| 0.3 Trajectory Optimization | Pontryagin com homotopia e partida pelo primer de Lambert, de Vênus a Júpiter | otimização direta, multiple shooting, colocação, multiobjetivo |
| 0.4 Advanced Mission Design | nada | assistências gravitacionais e vários destinos na sequência da missão; pontos de Lagrange e variedades na vista 3D |
| 0.5 Optimal Feedback Control | nada | HJB, LQR, MPC e valor neural como métodos; coluna Robustez da Comparação |
| 0.6 a 1.0 | nada | navegação, gêmeo digital e plataforma: telas próprias, a definir |

## 12. Checagens

```sh
node ui/tools/smoke.cjs
```

Verifica, sem navegador e sem rede: a posição de Marte contra um vetor do Horizons, a transferência Terra-Marte, o fechamento do arco integrado, o sobrevoo, os 56 pares de planetas, a escala com a massa inicial e a altitude de partida, as vinte luas dentro de suas órbitas, a esfera de influência da Terra, a renderização das três telas e, se houver arquivo de resultados, o modo Pontryagin, os dez centros de vista, as luas de Saturno, o zoom e a exportação em CSV.

Com rede, contra o JPL Horizons:

```sh
node ui/tools/check-horizons.cjs 2027-01-01
node ui/tools/check-moons.cjs
```

O Python tem testes próprios, que rodam com `pytest`: `tests/test_indirect.py` e `tests/test_ephemeris.py` (convergência, condições necessárias, chegada ao alvo no propagador independente) e `tests/test_serve.py` (validação dos pedidos, o acompanhamento que só observa, um problema com outra massa inicial, e o servidor respondendo estado, páginas e erros).

O que foi conferido à mão num Chrome sem interface (WebGL por software), em 15 dez 2026, e não tem teste automático: a vista 3D nas três posições de câmera e centrada em cada corpo, girar arrastando, zoom pela roda, clique num rótulo, e os tiros do solver desenhados em 3D durante um cálculo. Além disso: os campos do veículo, as vistas centradas em cada planeta, a reprodução com mudança de velocidade e pausa, um cálculo completo pela página com os tiros na vista 3D, o cancelamento e as larguras de 720 e 390 px.
