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
| Missão | Origem e destino (oito planetas), tipo de chegada (entrar em órbita ou sobrevoo), data de partida, duração do voo (controle deslizante e campo numérico), botão "Buscar melhor janela" e a lista de métodos. No modo Pontryagin: solução exibida, efemérides do problema, botão "Resolver com Pontryagin" e o quadro do cálculo em andamento |
| Resultado | Δv total, propelente, duração com data de chegada, energia de partida C3 (Lambert) ou tempo de empuxo (Pontryagin) |
| Veículo e corpos | Campos numéricos de massa inicial, massa seca, impulso específico e empuxo máximo; no Lambert, também as altitudes das órbitas de partida e de chegada e a duração estimada das queimas; aceleração inicial e razão de massas; GM, raio, semieixo, excentricidade, período e esfera de influência da origem e do destino |
| Mapa | Órbitas no plano da eclíptica, planetas e luas na data do cursor, arco de transferência, impulsos ou arcos de empuxo, nave. Centro da vista, zoom, camadas, barra de reprodução e a tabela das luas do planeta em foco |
| Instante | Data do cursor, fase, distância ao Sol, velocidade, distâncias à origem e ao destino, massa, longitude eclíptica, propelente gasto e a gastar, restrições |
| Linha do tempo | Distância ao Sol (nave, origem e destino), impulsos e distância ao destino; cursor arrastável; exportação da trajetória em CSV e, no Pontryagin, do resultado em JSON |

Comportamento:

- Trocar origem, destino ou tipo de chegada busca de novo a melhor janela a partir de 15 dez 2026.
- Escolher a mesma origem e o mesmo destino troca um pelo outro.
- Mudar a data ou a duração recalcula a transferência sem buscar janela.
- Os campos numéricos valem ao sair do campo ou com Enter, e são limitados à faixa aceita. O veículo do Lambert e o do Pontryagin são guardados separadamente.
- O cursor move a nave, todos os planetas e as luas.

**Mapa.**

- *Centro da vista*: Sol, nave ou qualquer planeta. A vista é sempre heliocêntrica e sem rotação; só o centro acompanha o corpo escolhido na data do cursor.
- *Zoom*: botões, "Ajustar", e Ctrl + roda do mouse (o gesto de pinça do trackpad). A roda sozinha continua rolando a página. Com o zoom automático, a vista no Sol enquadra a maior órbita envolvida; num planeta, enquadra a lua mais distante (ou a esfera de influência, se não houver lua); na nave, um quinto do enquadramento do Sol.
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
| Resolvendo | pedido em andamento no solver local | quadro do cálculo, tiros no mapa, botão "Cancelar" |
| Sem convergência | o solver não achou solução ou passou do limite de tempo | nota em coral com a causa |

**Modo Pontryagin.** O botão "Pontryagin, empuxo contínuo" fica ativo quando há resultados para a origem e o destino escolhidos (em `ui/data/pontryagin.js` ou resolvidos na sessão) ou quando o solver local responde. Ao ativá-lo:

- O problema é o encontro heliocêntrico. Data, duração e veículo ficam nos mesmos campos do formulário; "Solução exibida" lista os problemas já resolvidos para o par e, ao escolher um, os campos passam a mostrá-lo.
- Se os campos coincidem com uma solução existente, ela é exibida. Se diferem, a página diz isso e habilita "Resolver com Pontryagin".
- O mapa marca em laranja os arcos com empuxo ligado e mostra a direção do empuxo na nave.
- A linha do tempo troca os impulsos pela função de comutação, com faixas onde o empuxo está ligado. A curva é comprimida por tangente hiperbólica para caber; sinal e cruzamentos de zero são exatos.
- O painel Instante mostra empuxo, função de comutação, erro terminal no propagador independente, desvio do Hamiltoniano e folga de otimalidade.
- Sem solução para o par, o mapa mostra a referência de Lambert até que uma seja resolvida.

**Resolver na página.** Só com a interface aberta por `python -m jano.serve` (seção 8). Sem ele os campos do veículo ficam travados no modo Pontryagin e a página explica por quê. Enquanto o solver trabalha, a página mostra o cálculo de verdade, não um indicador genérico:

- No mapa, o arco de cada tiro (uma integração da trajetória com os coestados daquela tentativa), os tiros anteriores esmaecidos, o alvo (o destino na data de chegada) e uma linha tracejada do fim do tiro até o alvo. A solução anterior fica esmaecida.
- No quadro do cálculo: a fase (partida aleatória N de 20 no problema de energia, homotopia com o ε corrente, ou partida de uma solução vizinha), o número do tiro, o erro de chegada em posição e velocidade, o resíduo, a escada da homotopia de ε = 1 até 0 e o perfil do motor naquele tiro, que vai de suave a liga-desliga conforme ε cai.
- "Cancelar" encerra o processo do solver. Falhas aparecem com a causa: não convergiu, limite de tempo, campos inválidos.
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
| Terra-Júpiter, 1.500 d com 0,5 N e 1.317 d com 1,0 N (5 dez 2027) | sem solução | | 130 a 180 s | nenhuma das 20 partidas aleatórias convergiu |

Os tempos são de um notebook comum, em Python. Todas as soluções da tabela fecham no propagador independente com erro abaixo de 50 m. O que a tabela mostra: entre vizinhos (Vênus, Terra, Marte), na janela certa e com duração suficiente, o solver responde em segundos; fora disso, falha e diz que falhou. Pontryagin dá condições necessárias: a solução é um extremo local, e nada aqui prova que é o ótimo global.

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
- O solver converge entre Vênus, Terra e Marte na janela certa; para Mercúrio e para os planetas externos as partidas a frio falharam nos casos testados (tabela da seção 8).
- A solução é um extremo local; não há prova de ótimo global.
- As soluções resolvidas na sessão somem ao recarregar a página.
- O mapa é o plano da eclíptica visto de cima; não há vista em 3D nem rotação.

## 11. Relação com o roteiro do README

| Etapa | O que muda na interface |
| --- | --- |
| 1. Validar propagação de Kepler | Validação passa a ler a saída do pytest em vez de recalcular |
| 2. Efemérides do JPL e harmônicos | `jano-core.js` deixa de embarcar elementos; as luas passam a vir de SPICE e entram na gravidade; entram asteroides; dois ensaios novos na Validação |
| 3. Otimização direta e Pontryagin | Pontryagin feito com gravidade do Sol e resolvido a pedido da página, entre Vênus, Terra e Marte; falta a otimização direta, a realimentação por Riccati e um ponto de partida que funcione para os outros pares |
| 4. HJB reduzido | um método habilitado; visualização da função valor |
| 5. Valor neural, RL e MPC | três métodos habilitados; coluna Robustez preenchida com ensaios sob perturbação |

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

O que foi conferido à mão num Chrome sem interface, em 15 dez 2026, e não tem teste automático: os campos do veículo, as vistas centradas em cada planeta, a reprodução com mudança de velocidade e pausa, um cálculo completo pela página com os tiros no mapa, o cancelamento e as larguras de 720 e 390 px.
