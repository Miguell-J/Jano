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

| Bloco | Conteúdo |
| --- | --- |
| Missão | Origem e destino (oito planetas), tipo de chegada (entrar em órbita ou sobrevoo), data de partida, duração do voo, botão "Buscar melhor janela" e a lista de métodos |
| Resultado | Δv total, propelente, duração com data de chegada, energia de partida C3 |
| Veículo e corpos | Massa seca, impulso específico e empuxo máximo ajustáveis; duração estimada das queimas; GM, raio, semieixo, excentricidade e período da origem e do destino |
| Sistema solar | Órbitas no plano da eclíptica, planetas na data do cursor, arco de transferência, impulsos, nave |
| Instante | Data do cursor, fase, distância ao Sol, velocidade, distâncias à origem e ao destino, massa, longitude eclíptica, propelente gasto e a gastar, restrições |
| Linha do tempo | Distância ao Sol (nave, origem e destino), impulsos e distância ao destino; cursor arrastável |

Comportamento:

- Trocar origem, destino ou tipo de chegada busca de novo a melhor janela a partir de 15 dez 2026.
- Escolher a mesma origem e o mesmo destino troca um pelo outro.
- Mudar a data ou a duração recalcula a transferência sem buscar janela.
- O mapa ajusta a escala à maior órbita envolvida e mostra só os planetas que cabem.
- O cursor move a nave e todos os planetas.

Estados:

| Estado | Quando | Como aparece |
| --- | --- | --- |
| Viável | massa final maior ou igual à massa seca | quadrado verde, margem em kg |
| Propelente insuficiente | massa final menor que a massa seca | valor e nota em coral, "faltam X kg" |
| Efemérides extrapoladas | chegada depois de 2050 | quadrado coral, ano de chegada |
| Método indisponível | etapas 3 a 5 do roteiro | botão desabilitado com a etapa |
| Pontryagin sem resultado | não há resultado para o par de planetas escolhido | botão desabilitado, "sem resultado" |

**Modo Pontryagin.** O botão "Pontryagin, empuxo contínuo" fica ativo quando `ui/data/pontryagin.js` tem resultados para a origem e o destino escolhidos (hoje, Terra para Marte). Ao ativá-lo:

- O problema passa a ser o do resultado: encontro heliocêntrico, veículo elétrico do arquivo, data de partida do arquivo.
- O controle de duração escolhe entre os tempos de voo resolvidos.
- O mapa marca em laranja os arcos com empuxo ligado e mostra a direção do empuxo na nave.
- A linha do tempo troca os impulsos pela função de comutação, com faixas onde o empuxo está ligado. A curva é comprimida por tangente hiperbólica para caber; sinal e cruzamentos de zero são exatos.
- O painel Instante mostra empuxo, função de comutação, erro terminal no propagador independente, desvio do Hamiltoniano e folga de otimalidade.
- Mudar origem, destino ou data volta para o Lambert.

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

Endereços:

- https://ssd.jpl.nasa.gov/planets/approx_pos.html
- https://ssd.jpl.nasa.gov/astro_par.html
- https://ssd.jpl.nasa.gov/planets/phys_par.html
- https://ssd.jpl.nasa.gov/api/horizons.api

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

## 5. Cálculos da referência

Tudo em `ui/js/jano-core.js`.

1. **Posição de um planeta** (`pos`). Elementos na data, anomalia média, equação de Kepler por Newton, rotação para a eclíptica. É o procedimento que a página do JPL descreve.
2. **Velocidade** (`vel`). Diferença central da posição em ±0,25 dia.
3. **Lambert** (`lambert`). Variável universal com funções de Stumpff, uma revolução, sentido prógrado, raiz por bisseção.
4. **Impulsos** (`dvPark`, `leg`). Cônicas ligadas: partida e chegada em órbita circular a 300 km de altitude. Com excesso hiperbólico `v∞`, GM `μ` e raio `r`, o impulso é `sqrt(v∞² + 2μ/r) − sqrt(μ/r)`. No sobrevoo o impulso de chegada é zero.
5. **Massa** (`mission`). Equação de Tsiolkovsky com massa inicial de 1.000 kg. A duração de cada queima é a massa gasta vezes a velocidade de exaustão, dividida pelo empuxo máximo.
6. **Trajetória** (`mission`). RK4 de passo variável sob a gravidade do Sol, com passo de 1/200 do período circular local. O erro de fechamento é a distância entre o fim do arco integrado e o planeta de destino.
7. **Melhor janela** (`bestWindow`). Varredura de 241 datas por 13 durações, entre 0,55 e 1,39 vezes o tempo de Hohmann. O intervalo de datas é 1,05 período sinódico, limitado a 20 anos e ao fim de 2049. Minimiza o Δv total.

O que a referência não faz: empuxo finito, gravidade dos planetas ao longo do cruzeiro, mais de uma revolução, assistência gravitacional. São justamente os problemas que os métodos das etapas 3 a 5 resolvem.

## 6. Sistema visual

Direção: vidro escuro sobre fundo de deserto, com cara de instrumento industrial.

### Cores

| Nome | Valor | Uso |
| --- | --- | --- |
| noite | `#0D0A08` | fundo |
| painel | `#15100C` | células e campos opacos |
| areia | `#E8DCC8` | texto |
| areia 2 | `#A89880` | texto secundário, rótulos |
| especiaria | `#E8872B` | impulso, escolha ativa |
| especiaria 2 | `#F2A455` | texto de destaque |
| ibad | `#4AA3DF` | integrado, origem |
| duna | `#D9BE8E` | restante, destino |
| ok | `#86C29A` | restrição cumprida |
| falha | `#F0806A` | restrição violada, extrapolação |

Azul e areia nunca trocam de papel: azul é passado e origem, areia é futuro e destino. Laranja só marca empuxo e o que está ativo.

### Tipografia

| Família | Uso |
| --- | --- |
| Barlow Semi Condensed, 600, caixa alta com espaçamento | títulos de painel, rótulos, abas, etiquetas |
| Barlow | texto corrido e rótulos de gráfico |
| IBM Plex Mono | todo valor numérico |

### Painel de vidro (classe `.g`)

Fundo `rgba(17,13,10,.74)` com desfoque de 22 px, borda de 1 px em areia a 14%, canto de 6 px, brilho interno no topo. Todo painel tem uma barra de título (`.ph`) com o nome à esquerda e contexto à direita.

### Formas de estado

| Forma | Significado |
| --- | --- |
| quadrado cheio verde | cumprido |
| quadrado cheio coral | violado |
| quadrado vazado | medida sem limite |
| losango laranja | impulso |
| anel com ponto | planeta de origem (azul) ou destino (areia) |
| retículo branco | nave |

## 7. Estrutura do código

```
ui/
  index.html, validacao.html, comparacao.html
  css/jano.css          tokens, moldura e classes compartilhadas
  js/view.js            ligação entre valores e HTML, sem dependências
  js/jano-core.js       dados do JPL, efemérides, Lambert, missão
  js/transferencia.js   tela Transferência
  js/validacao.js       tela Validação
  js/comparacao.js      tela Comparação
  data/pontryagin.js    resultados do pacote jano, gerado por python -m jano.export
  tools/smoke.cjs       checagens sem navegador
  tools/check-horizons.cjs  comparação com o Horizons
```

Cada tela é uma classe com `renderVals()`, que devolve os valores que o HTML lê, e `setState()`, que muda o estado e redesenha. A sintaxe do HTML está no topo de `ui/js/view.js`:

| Sintaxe | Efeito |
| --- | --- |
| `{{caminho}}` | texto |
| `data-bind-<atributo>="... {{caminho}} ..."` | define o atributo |
| `data-on-<evento>="caminho"` | chama a função com o evento |
| `<j-if data-test="caminho">` | mostra se o valor for verdadeiro |
| `<j-for data-list="caminho" data-as="item">` | repete os filhos |

Não há etapa de build. Abra `ui/index.html` no navegador, ou sirva a pasta:

```sh
python -m http.server 8765 --directory ui
```

As fontes vêm do Google Fonts; sem rede a página usa as fontes do sistema.

## 8. Ligação com o pacote `jano`

A interface não chama o Python enquanto roda. O Python resolve, grava um arquivo, e as páginas leem esse arquivo:

```sh
python -m jano.export --origin earth --target mars --departure 2028-11-23 --tof 305 280 260 320 340
```

O comando escreve `ui/data/pontryagin.js`, um script que define a variável global `JANO_RESULTS`. É um script, e não JSON puro, para as páginas funcionarem abertas direto do disco. Com `--horizons` os estados dos planetas vêm do JPL Horizons em vez dos elementos embarcados.

Cada resultado tem esta forma, em unidades SI como em `docs/model.tex`:

```json
{
  "method": "pontryagin",
  "problem": { "origin": "earth", "target": "mars", "epoch_jd": 2462098.5, "tof_s": 26352000,
               "m0_kg": 1000, "m_dry_kg": 200, "isp_s": 3000, "f_max_n": 0.5 },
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

### O que o solver faz

`src/jano/indirect.py` resolve o problema de `docs/model.tex` com tempo final fixo pelo princípio de Pontryagin, que é a HJB ao longo de uma trajetória: os coestados são o gradiente da função valor.

- 14 equações diferenciais (7 estados e 7 coestados) e 8 incógnitas: os coestados iniciais e o multiplicador do custo, normalizados.
- Homotopia do problema de energia mínima (controle suave) até o de combustível mínimo (bang-bang).
- A integração para e recomeça em cada comutação, e em cada extremo da função de comutação confere se algum arco curto foi pulado.
- Gravidade só do Sol. A nave parte com a posição e a velocidade do planeta de origem e chega com as do destino; escape e captura ficam fora.

Medido em 15 dez 2026, Terra para Marte, partida em 23 nov 2028, 1.000 kg, 3.000 s, 0,5 N:

| Duração | Propelente | Arcos de empuxo | Erro terminal | Observação |
| ---: | ---: | ---: | ---: | --- |
| 260 d | 358,0 kg | 2 | 17,6 m | empuxo ligado 94 % do voo |
| 305 d | 217,0 kg | 2 | 1,6 m | partida a frio em 9 a 12 s, em Python |
| 340 d | 204,2 kg | 3 | 1,2 m | |
| 360 d | 203,3 kg | 3 | 14,2 m | homotopia parou em ε = 1,1×10⁻⁴; folga de até 0,014 kg; cerca de 60 s |
| 440 d | 199,3 kg | 3 | 6,0 m | |

Com 240 e 250 dias o solver não encontrou solução. Seis sementes aleatórias diferentes deram a mesma solução em 305 dias. Com os estados dos planetas vindos do Horizons em vez dos elementos embarcados, o caso de 305 dias dá 216,9 kg.

## 9. Acessibilidade e tela pequena

- Controles são `<button>`, `<select>`, `<input>` e `<a>` nativos, com rótulo. Botões, campos e abas têm 44 px de altura ou mais; os controles deslizantes têm 28 px.
- O cursor de tempo também é um `<input type="range">`, então funciona pelo teclado.
- As cores de texto principal e secundário têm contraste acima de 4,5:1 sobre o fundo dos painéis.
- Estado nunca depende só da cor: há forma e texto.
- Painéis empilham em telas estreitas (conferido a 720 px de largura). As tabelas rolam na horizontal dentro do próprio painel. A linha do tempo encolhe junto com o painel, e abaixo de uns 900 px os rótulos dela ficam pequenos demais; isso ainda está por resolver.

## 10. Limitações conhecidas

- Só os oito planetas. Luas, asteroides e planetas anões dependem de SPICE (etapa 2).
- Elementos aproximados, válidos de 1800 a 2050. Júpiter e Saturno têm erro de centenas de milhares de km.
- O Horizons não é chamado pela página. A tabela de validação é estática.
- A referência de Lambert é impulsiva. O empuxo máximo só entra na estimativa de duração das queimas.
- O modo Pontryagin só existe para os casos já resolvidos e gravados. A página não resolve nada novo; para outro par, data ou veículo é preciso rodar `python -m jano.export`.
- O solver usa só a gravidade do Sol e ignora escape e captura nos planetas. Empuxo e impulso específico são constantes; num veículo solar-elétrico o empuxo cairia com a distância ao Sol.
- O solver foi exercitado em Terra para Marte. Outros pares não foram testados.
- Massa inicial fixa em 1.000 kg e altitude de estacionamento fixa em 300 km.
- A interface não lê nem grava nada: recarregar a página volta ao problema inicial.

## 11. Relação com o roteiro do README

| Etapa | O que muda na interface |
| --- | --- |
| 1. Validar propagação de Kepler | Validação passa a ler a saída do pytest em vez de recalcular |
| 2. Efemérides do JPL e harmônicos | `jano-core.js` deixa de embarcar elementos; entram luas e asteroides; dois ensaios novos na Validação |
| 3. Otimização direta e Pontryagin | Pontryagin feito para Terra-Marte com gravidade do Sol; falta a otimização direta, a realimentação por Riccati e outros pares |
| 4. HJB reduzido | um método habilitado; visualização da função valor |
| 5. Valor neural, RL e MPC | três métodos habilitados; coluna Robustez preenchida com ensaios sob perturbação |

## 12. Checagens

```sh
node ui/tools/smoke.cjs
```

Verifica, sem navegador e sem rede: a posição de Marte contra um vetor do Horizons, a transferência Terra-Marte, o fechamento do arco integrado, o sobrevoo, os 56 pares de planetas, a renderização das três telas e, se houver arquivo de resultados, o modo Pontryagin.

O solver tem testes próprios em `tests/test_indirect.py` e `tests/test_ephemeris.py`, que rodam com `pytest`: convergência, condições necessárias (controle bang-bang, Hamiltoniano constante, massa acima da seca) e chegada ao alvo no propagador independente.
