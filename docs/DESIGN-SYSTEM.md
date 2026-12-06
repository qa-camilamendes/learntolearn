# Design System — Learn to Learn English

## Identidade e tokens

| Uso | Valor | Token |
|---|---|---|
| Fundo e espaços de leitura | Creme `#F7F3E8` | `--color-background` |
| Marca, títulos, ações primárias e seleção | Verde floresta `#1F4636` | `--color-primary` |
| Superfícies secundárias, disponibilidade e sucesso | Sálvia `#DCE6D8` | `--color-soft-green` |
| Texto auxiliar | Verde `#335D49` | `--color-muted-text` |
| Chamadas de destaque e acentos | Amarelo `#E7D100` | `--color-accent` |

Playfair Display é a família editorial, com Georgia como fallback. H1 e H2 usam 700 e H3 usa 600. Inter é a família funcional, com Arial como fallback. Textos usam 400, rótulos usam 500 e controles principais usam 600. Os títulos institucionais mantêm escala própria e as telas operacionais usam títulos compactos. As fontes variáveis Latin são servidas localmente em WOFF2 com `font-display: swap`, nos estilos normal e itálico. Outros alfabetos podem recorrer ao fallback. [Declarações](../src/styles/fonts.css) · [Licença Inter](../public/font-licenses/OFL-Inter.txt) · [Licença Playfair Display](../public/font-licenses/OFL-Playfair-Display.txt)

As escalas partem de 4, 8, 12, 16, 24, 32, 40, 48, 64 e 96 px. Mantivemos intervalos intermediários usados nas telas existentes. Controles usam raio de 8 px, painéis de 16 px, cards de 24 px, diálogos de até 32 px e botões primários formato de pílula. O toque padrão usa 44 px. O calendário mantém 32 px verticais no dia compacto e cresce em telas maiores. Foco recebe contorno verde contrastante. Estados de erro, alerta e informação têm tokens semânticos. Texto, sublinhado, rótulos e estados nativos complementam as cores. [Tokens](../src/styles/tokens.css)

## Padrões de composição

| Padrão | Uso |
|---|---|
| Cabeçalho público | Navegação e chamada para agendar. Menu compacto em larguras menores, com fechamento por Escape e retorno de foco. Link de salto para o conteúdo. |
| Área do aluno | Cabeçalho em fluxo, navegação lateral a partir de 900 px, menu compacto e estado ativo por URL. Agendamento usa o mesmo ambiente quando a conta é STUDENT. |
| Administração | Cabeçalho compartilhado com `NavLink`. A agenda apresenta horários antes dos formulários na leitura visual e na ordem de navegação. |
| Botões | `Button` fornece variantes primária, contorno, texto, acento e destrutiva. Links navegam. Botões executam ações. Operações em andamento desabilitam confirmações repetidas. |
| Formulários | `.form-field` e feedback são compartilhados pela folha de UI. Alertas exibem texto, os campos usam labels nativos e os erros de uma ação recebem uma alternativa de recuperação. |
| Estados de agenda | `ScheduleStatus` e rótulos do ADMIN preservam o estado operacional. Conflitos verificados ficam fora dos contadores de livres e apresentam motivo genérico, sem dados do Google. |
| Diálogos | `ConfirmDialog` usa o modal nativo e título com ID por instância. Remarcação usa uma largura maior e área interna rolável em celulares. |
| Calendário e lista | `MonthCalendar` é usado pelo `BookingPicker` na reserva e remarcação e pelo painel do professor. As três jornadas compartilham datas civis de São Paulo, navegação mensal, foco e seleção. Setas movem o foco, Home e End percorrem a semana, Page Up e Page Down trocam o mês e Espaço ou Enter selecionam a data focada. O professor consulta datas passadas e vê mais de uma situação por dia. A origem de importação aparece separada dos estados. |

O calendário passa a duas colunas a partir de 700 px. A tabela de evidências mostra as composições operacionais em desktop, tablet e celular. [Referência visual](../qa/evidence/AGENDA-TIPOGRAFIA/INDICE.md) · [Componentes de UI](../src/components/ui/)
