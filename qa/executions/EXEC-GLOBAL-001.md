# EXEC-GLOBAL-001 — Revisão global e calendário

## Auditoria e correções

| Área | Diagnóstico | Correção |
|---|---|---|
| Site público | Fontes e cores principais divergiam da referência. O menu extenso podia ultrapassar a altura em paisagem, o rodapé móvel empilhava todas as colunas e a página 404 adotava outra paleta. | Tokens da marca, Playfair Display e Inter, foco mais contrastante, menu rolável e fechável com Escape, link de salto, rodapé compacto e 404 integrada. Páginas editoriais mantiveram seus conteúdos e imagens. |
| Autenticação e formulários | Títulos de escala editorial grande em operações como entrar e recuperar senha. Estilos funcionais eram definidos dentro da folha de autenticação. | Títulos compactos, controles e feedback compartilhados e orientação de relogin ao expirar a sessão durante operações de aula. |
| Área do aluno | Agendar levava ao layout público e remarcar selecionava implicitamente o primeiro horário disponível. | A rota de agendamento usa o ambiente do aluno quando autenticado. O seletor é compartilhado, a confirmação de remarcação requer escolha explícita e rejeições recuperáveis mantêm o diálogo e a reserva original. As sete seções permanecem na arquitetura aprovada. |
| Administração | Quatro versões duplicadas do cabeçalho e Minha conta com cabeçalho público. Os horários apareciam depois dos formulários no celular. | Cabeçalho administrativo compartilhado, inclusive na conta. Navegação ativa por URL. Horários priorizados em ambas as ordens, visual e do DOM. Estados e contadores mantêm as regras anteriores. |
| Agendamento | A busca era uma lista longa de cards agrupados por data. | Calendário mensal padrão, modo lista, seleção explícita, resumo e confirmação. A data usa a agenda efetiva fornecida pela API. Datas passadas ficam desabilitadas e 409 invalida a seleção e consulta a agenda de novo. |

O escopo cobre as rotas institucionais, conta do aluno, agendamento, erros, autenticação, Agenda, Funil, Planos e Financeiro ADMIN. O painel administrativo utiliza a agenda e o funil como entradas operacionais. Alunos e configurações são trabalhados nas telas existentes de agenda, funil, planos, financeiro, conta e integração.

## Validação

| Suíte | Referência anterior | Esta execução |
|---|---:|---:|
| Backend, PostgreSQL isolado e Google simulado | 208 | 210 aprovados, 0 reprovados. Cinco casos de desempenho ficaram para o perfil separado. |
| Unitários de frontend | 9 | 12 aprovados, 0 reprovados. |
| Navegador Chrome com API simulada | 1 | 1 aprovado, 0 reprovados. |
| Perfil de desempenho | 5 | 5 aprovados, 0 reprovados. |
| Builds frontend e backend | Aprovados | Aprovados. |

Somam-se 228 testes aprovados nas quatro execuções automatizadas. A suíte de navegador contém diversas jornadas dentro de um único teste. A suíte de desempenho filtra os demais testes de Google Calendar. A automação percorreu 27 entradas em 320, 375, 390, 414, 768, 1024, 1280, 1440 e 1920 px. Conferiu a existência de uma região principal e a largura do documento em cada combinação. A validação pontual adicional incluiu paisagem em 568 × 320 px com tamanho de texto a 125%, navegação de teclado, contraste de seleção, estrutura, altura e área de rolagem do diálogo. Os 38 CT-GCAL permanecem nos casos e na matriz.

Os fluxos simulados da revisão incluem cadastro, recuperação, tentativa com sessão expirada, seleção e troca de mês, estado vazio, mudança de visualização sem perder o horário, confirmação, conflito e recuperação da agenda, remarcação rejeitada com preservação da reserva e remarcação bem-sucedida. Virada de ano, fevereiro bissexto e data civil de São Paulo têm testes unitários. O servidor continua sendo a autoridade na confirmação.

A revisão de capturas nos três formatos confirmou a consistência geral. O primeiro modal de remarcação exigia rolagem excessiva no tablet, e a primeira tentativa de manter os controles visíveis sobrepunha a última linha do conteúdo. A versão final colocou a área rolável e as ações em regiões próprias. As imagens foram capturadas com dados sintéticos, nomes e telefones mascarados quando aplicável e fotografias com desfoque, sem alterar a página servida ao usuário. As fontes externas foram bloqueadas no Chrome do ensaio. [Índice de capturas](../evidence/REVISAO-GLOBAL/INDICE.md)

O conjunto contém 90 PNGs de 30 telas e estados. A seleção de datas e a alternância de visualização são locais. A agenda é consultada ao abrir, recuperar falhas e após tentativas de mutação. O bundle principal do frontend passou de 395,34 kB para 398,93 kB na comparação dos builds, de 116,45 kB para 118,34 kB com gzip. O calendário não adicionou bibliotecas. A troca de família editorial mantém o carregamento externo com fallback local.

## Riscos técnicos

| Item | Resultado e risco |
|---|---|
| Listeners do Supertest | A análise anterior localizou a acumulação na partida implícita do servidor de teste. O teste concorrente agora usa servidor loopback explícito, pronto antes das requisições e encerrado no teardown. Na regressão e no perfil com `--trace-warnings` o aviso anterior não apareceu. A alteração fica no harness. |
| Esperas e concorrência | Com vinte reservas no mesmo horário, 1 HTTP 201 e 19 HTTP 409. Com vinte horários distintos, 20 HTTP 201, fila máxima do pool de 11 e p95 de espera amostrada de 1.026 ms. O p95 na série com Google atrasado em 2 s foi 2.070 ms. O timeout retornou 503 em 5.024 ms. O contador de deadlocks não aumentou. Espera continua risco médio sob concorrência. A janela de 200 ms e as variações do ambiente impedem comparação direta como SLA. |
| Leitura e commit | Permanece a janela entre a consulta ao calendário e a transação local. Mudanças externas posteriores são reconciliadas pelo worker. Risco médio conhecido. |
| Identidade e tamanho de ID | Dois testes novos reproduzem a omissão de uma oferta válida com ID de 65 caracteres e de uma oferta de outro calendário com ID já conhecido. Ambos passam ao caracterizar o comportamento atual. A API do Google documenta unicidade por calendário e admite IDs informados de 5 a 1024 caracteres. Um ajuste estrutural futuro deve avaliar a chave composta `(calendar_id, event_id)`, o tamanho suportado, a migração de dados legados e a fila. O comportamento permanece registrado como risco médio. |

[Evidência do perfil isolado](../evidence/REVISAO-GLOBAL/perfil-isolado.txt) · [Contrato de eventos Google](https://developers.google.com/workspace/calendar/api/v3/reference/events#resource) · [Encerramento anterior](ENCERRAMENTO-GCAL-ALUNO.md)

## Homologação e versionamento

O frontend local respondeu HTTP 200 em `http://localhost:5173/agendar`. O ambiente real fica disponível para homologação autorizada. A revisão não gravou no Google Calendar real, não usou o banco de desenvolvimento nos testes e não modificou migrations, contratos de API ou dependências. O aceite visual anterior das sete seções em desktop permanece histórico. O reteste humano global, inclusive celular, tablet, tecnologias assistivas, fontes reais e integração autorizada, permanece pendente.

A revisão ficou na branch `feature/google-calendar-sync`. A proposta de commits mantém a integração e suas migrations no primeiro conjunto, correções administrativas no segundo, Design System e navegação em um conjunto próprio, agendamento e remarcação com seus testes dependentes em outro, e QA e evidências no último. O conjunto novo inclui o cabeçalho compartilhado, o seletor mensal, os utilitários e testes de calendário, a documentação e o índice de capturas. As folhas de UI, autenticação, áreas autenticadas, rota de agendamento e testes existentes receberam ajustes. Não houve exclusão de arquivos nem alteração no índice do Git.

**Parecer:** pronta para homologação com ressalvas de integração e acessibilidade humana. [Roteiro](../test-cases/HOM-GLOBAL-001.md) · [Matriz](../MATRIZ-DE-RASTREABILIDADE.md)
