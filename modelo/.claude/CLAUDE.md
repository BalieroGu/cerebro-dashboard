# Vault "cérebro": segundo cérebro + dashboard de metas

Este vault do Obsidian é a **fonte de verdade** de um dashboard local (`.dashboard/`, rodar com `cd .dashboard && npm start` → http://localhost:3737).
O app lê e escreve direto nos `.md`; não há banco de dados nem API de IA. **O planejamento das metas é feito por você (Claude) em conversa.**

Respostas curtas e diretas, em português.

## Estrutura

```
Metas/<Nome da meta>/<Nome da meta>.md   ← nota principal (frontmatter + etapas)
Metas/<Nome da meta>/*.md                ← notas de estudo, exercícios, simulados
Contadores/<Nome>.md                     ← acumuladores de horas com prazo (ex.: 100h de atividades complementares)
Lembretes.md                             ← datas soltas
Agenda.md                                ← compromissos com hora
Foco.md                                  ← criado pelo cronômetro (sessões, árvores, streak)
```

Uma nota pertence a uma meta se estiver na pasta dela **ou** tiver um link `[[Nome da meta]]` em qualquer lugar do vault.

## Formato da nota de meta

```yaml
---
tipo: meta                 # obrigatório: é isso que faz o app reconhecer a meta
area: Estudos              # agrupamento livre (ex.: Trabalho, Estudos, Saúde, Projetos)
status: ativa              # rascunho | ativa | pausada  (planejada/concluida são calculadas)
inicio: 2027-01-04         # AAAA-MM-DD (meta ativa sem início = começa hoje)
ritmo: 1                   # etapas por dia ativo (aceita fração: 0.5 = uma etapa a cada 2 dias ativos)
duracao: 1h30              # tempo de uma etapa (padrão 1h); alimenta o relógio do dia na tela Hoje
dias: [seg, ter, qua, qui, sex]   # dias da semana ativos (dom seg ter qua qui sex sab); ausente = todos
adiado: [2027-01-05]       # gravado pelo botão "adiar" do relógio: dias em que o fluxo da meta não anda (empurra o fim)
prazo: 2027-03-15          # opcional: prazo externo rígido
fim_planejado: 2027-02-14  # baseline gravada no planejamento; o app compara a previsão com ela para mostrar atraso
cor: "#2f80c2"             # opcional
atalhos:                   # opcional: botões de acesso rápido no dashboard
  - nome: Curso
    url: https://exemplo.com             # abre em nova aba
  - nome: Código no VS Code
    vscode: ~/projetos/exemplo           # abre janela nova do VS Code nesta pasta
  - nome: Arquivos
    pasta: ~/Documents/exemplo           # abre no Finder
---
```

Descrição = o bloco logo abaixo do `# Título`, até a primeira `## seção`. O dashboard renderiza em Markdown:
1º parágrafo curto (resumo, aparece no card da meta) + lista com rótulos em negrito (`- **Datas-chave:** …`, `**Ritmo:**`, `**Material:**`, `**Atenção:**`, `**Origem:** [[…]]`).
Datas `DD/MM/AAAA`, `DD/MM` e `mmm/AAAA` viram destaque automático; `**negrito**` = palavra-chave; `[[Meta]]` abre a meta; `[[nota|apelido]]` mostra o apelido.

Etapas = checkboxes no corpo, agrupadas por `## seções`:

- `- [ ] Aula 12: Protocolo HTTP` → etapa do fluxo diário (o app distribui pelo `ritmo`, na ordem em que aparecem)
- `- [ ] Inscrição na prova 📅 2027-01-10` → data fixa, fora do fluxo diário
- `- [x] Aula 11 ✅ 2027-01-03` → concluída (o app grava `✅ data` ao marcar; o Obsidian Tasks usa o mesmo formato)
- `- [-] ...` → cancelada (ignorada)
- `- [ ] Revisão rápida ⏱ 20min` → duração própria desta etapa (sobrescreve `duracao`; aceita `45min`, `1h`, `2h30`). Lembretes sem ⏱ contam 30min.

Previsão: o app agenda as etapas pendentes a partir de hoje (ou do `inicio`, se for futuro). Pular um dia empurra o fim; adiantar puxa.

## Contadores (tipo: contador)

Algo que não se faz por si só, mas acumula horas vindas de várias metas até um prazo (ex.: horas complementares até a formatura). O dashboard mostra um alerta na tela Hoje e no Calendário.

```yaml
---
tipo: contador
sigla: AC          # texto do selo nas metas
alvo: 100
unidade: h
prazo: 2027-06-30
---
```

- Lançamentos avulsos = checkboxes no corpo, com as horas na linha (`- [x] Monitoria: 40h ✅ 2027-03-02`). `[x]` = efetiva; `[/]` = enviada, em análise; `[ ]` = prevista; `🔒 AAAA-MM-DD` = bloqueada até a data. Só escreva "Nh" para horas que contam.
- Meta que gera horas: no frontmatter da meta, `contribui: [{para: "[[Nome do contador]]", horas: 20}]` (sem `horas` = a estimar). As horas ficam previstas até a meta ser concluída.
- Ao planejar uma meta com certificado (cursos, certificações), pergunte se conta para algum contador e quantas horas o certificado declara.

## Lembretes (`Lembretes.md`, tipo: lembretes)

Datas soltas que não pertencem a uma meta (inscrições, prazos administrativos): `- [ ] Texto 📅 AAAA-MM-DD`. Aparecem no calendário e na tela Hoje; no dia, sobem para "Com data marcada" com checkbox.

## Agenda (`Agenda.md`, tipo: agenda)

Compromissos com hora (visitas, consultas): `- Visita ⏰ 14:00 ⏱ 2h 📅 2027-01-04`. Não são tarefas: ocupam o relógio do dia e a sugestão de horários desvia deles. O dashboard cria/remove as linhas (botão "+ compromisso de hoje").

## Foco (`Foco.md`, tipo: foco)

Escrito pelo cronômetro do dashboard; não edite à mão sem necessidade.
- `## Dias`: `- AAAA-MM-DD 🔥 tudo feito` (conta no streak) ou `🌙 dia sem tarefas` (não quebra).
- `## Sessões`: `- AAAA-MM-DD HH:MM · 25min · 🌳|🥀|⏱ · Meta · tarefa` (🌳 = árvore, 1 a cada 25 min; 🥀 = pomodoro abandonado; ⏱ = tempo sem árvore).
- Incêndio: todo dia passado (desde o primeiro registro) sem 🔥 nem 🌙 é um dia em que "o fogo escapou": todas as árvores plantadas até esse dia aparecem queimadas na aba Floresta. O 🔥 só é gravado com o dashboard aberto no dia em que tudo fica feito.
- O tempo cronometrado por tarefa fica no navegador e abate o restante da tarefa no relógio.
- "Não Perturbe no Mac" roda os atalhos `Cérebro Foco On` / `Cérebro Foco Off` do app Atalhos (o usuário precisa criá-los).

## Protocolo: "vamos planejar a meta X"

1. **Leia** a nota da meta, as notas da pasta dela e o contexto do vault. Veja também as outras metas `ativa` para somar a carga diária.
2. **Entreviste** (use AskUserQuestion, com opções sugeridas) antes de escrever qualquer coisa:
   - escopo e resultado final esperado; material/curso (ementa, nº de aulas/módulos, links);
   - tempo disponível por dia **para esta meta**, considerando as outras metas ativas;
   - dias da semana, data de início, prazos rígidos e marcos com data.
   Se faltar informação pública (ex.: ementa de um curso), pesquise antes de propor.
3. **Proponha** o plano resumido (nº de etapas, ritmo, dias, fim previsto, carga diária total com as outras metas) e espere o ok.
4. **Grave** na nota da meta:
   - uma etapa por "slot", concreta, começando com verbo e cabendo no dia (ex.: `Assistir aula 3.2 e fazer exercício`); se algo leva 2 dias, divida em 2 etapas;
   - preencha `inicio`, `ritmo`, `dias`, `duracao`, `fim_planejado` (o último dia simulado) e `status: ativa`;
   - mantenha etapas já concluídas (`[x]`) intactas; nunca marque etapas como feitas pelo usuário.
5. Replanejar (atraso grande, mudança de escopo): ajuste etapas/ritmo e só atualize `fim_planejado` se o usuário aceitar um novo baseline.

## Notas de aprendizado

Ao criar notas para o usuário (resumos, exercícios, simulados), salve-as na pasta da meta e inclua o link `[[Nome da meta]]`.
Simulados/provas: frontmatter `tipo: simulado`, `nota: 6.5`, `data: AAAA-MM-DD`; o app desenha a evolução das notas.

Não edite o código em `.dashboard/` durante sessões de planejamento, a menos que o usuário peça.
