# JANO: especificação da interface

Esta é a especificação da interface em `ui/`. Ela descreve o que cada tela faz, de onde vêm os dados, como o visual é construído e o que falta para ligar a interface ao código Python do JANO.

A interface hoje é uma demonstração que roda só no navegador. Ela não chama o pacote `jano`; os cálculos de referência estão em `ui/js/jano-core.js`.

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

### 3.2 Validação (`ui/validacao.html`)

- **Propagação sem empuxo.** O mesmo caso de `tests/test_dynamics.py::test_circular_orbit`: órbita circular de 7.000 km, um período. Mostra o desvio relativo da energia e o erro do raio. O seletor de passo existe para mostrar o estado de falha: com 30 s ou 60 s a órbita não fecha dentro de 0,1 m.
- **Ensaios.** Um por asserção do pytest, com o limite da asserção. Energia e momento angular aparecem medidos e marcados "sem limite", porque os testes ainda não os limitam.
- **Efemérides contra o Horizons.** Tabela com o erro de cada planeta em 1 jan 2027. Os números são estáticos e foram gerados por `ui/tools/check-horizons.cjs`.

### 3.3 Comparação (`ui/comparacao.html`)

Uma linha por método, todas sobre o mesmo problema (Terra para Marte na melhor janela). Colunas: Δv total, propelente, duração, erro de chegada, restrições violadas, tempo de cálculo, robustez. São os critérios de `docs/model.tex`, seção "Validation and limitations".

Hoje só duas linhas têm números: Hohmann coplanar circular (fórmula fechada) e Lambert de dois impulsos.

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

## 8. Contrato para ligar ao JANO

Quando os métodos do pacote `jano` existirem, cada um deve entregar à interface um resultado com esta forma. É uma proposta; nada no Python a implementa ainda.

```json
{
  "method": "pontryagin",
  "problem": { "origin": "earth", "target": "mars", "epoch_jd": 2462098.5, "tof_s": 26352000,
               "m0_kg": 1000, "m_dry_kg": 200, "isp_s": 450, "f_max_n": 400 },
  "samples": [ { "t_s": 0, "r_m": [0, 0, 0], "v_m_s": [0, 0, 0], "m_kg": 1000, "u_n": [0, 0, 0] } ],
  "switching": [ { "t_s": 0, "value": 0 } ],
  "metrics": { "fuel_kg": 0, "terminal_error_m": 0, "constraint_violations": 0, "runtime_s": 0 }
}
```

- `samples` alimenta o mapa, a linha do tempo e o painel Instante. Unidades SI, como em `docs/model.tex`.
- `switching` é a função de comutação `|p| − b` do modelo. Com ela a linha do tempo ganha uma faixa a mais, com os cruzamentos de zero alinhados aos arcos de queima.
- `metrics` preenche uma linha da Comparação.

Com empuxo finito, os losangos de impulso viram arcos de queima com duração real, e o painel Instante passa a mostrar `|u|` em vez de "Impulso".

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
- A referência é impulsiva. O empuxo máximo só entra na estimativa de duração das queimas.
- Massa inicial fixa em 1.000 kg e altitude de estacionamento fixa em 300 km.
- A interface não lê nem grava nada: recarregar a página volta ao problema inicial.

## 11. Relação com o roteiro do README

| Etapa | O que muda na interface |
| --- | --- |
| 1. Validar propagação de Kepler | Validação passa a ler a saída do pytest em vez de recalcular |
| 2. Efemérides do JPL e harmônicos | `jano-core.js` deixa de embarcar elementos; entram luas e asteroides; dois ensaios novos na Validação |
| 3. Otimização direta e Pontryagin | dois métodos habilitados; faixa da função de comutação na linha do tempo |
| 4. HJB reduzido | um método habilitado; visualização da função valor |
| 5. Valor neural, RL e MPC | três métodos habilitados; coluna Robustez preenchida com ensaios sob perturbação |

## 12. Checagens

```sh
node ui/tools/smoke.cjs
```

Verifica, sem navegador e sem rede: a posição de Marte contra um vetor do Horizons, a transferência Terra-Marte, o fechamento do arco integrado, o sobrevoo, os 56 pares de planetas e a renderização das três telas.
