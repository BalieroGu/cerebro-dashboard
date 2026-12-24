# 🧠 cérebro · dashboard de metas para Obsidian

Um dashboard **local** que transforma as notas do seu vault do Obsidian em um plano diário: metas quebradas em etapas, previsão de término, calendário, relógio do dia, cronômetro com pomodoro e uma floresta que cresce com o seu foco.

Não há banco de dados nem conta: o app lê e escreve direto nos seus `.md`. O planejamento das metas é feito conversando com o [Claude Code](https://claude.com/claude-code) dentro do vault (as instruções já vêm prontas em `modelo/.claude/CLAUDE.md`).

## O que tem

- **Hoje:** as etapas do dia de cada meta, com checkbox (grava `✅ data` na nota), lembretes e prazos.
- **Relógio do dia:** um relógio de 24h com as tarefas do dia. Ele diz se dá tempo até a hora de dormir, sugere horários e permite adiar o que não cabe. Compromissos com hora ocupam espaço e a sugestão desvia deles.
- **Cronômetro e modo foco:** ▶ em qualquer tarefa, livre ou pomodoro (25/5 ou 50/10). Uma contagem 3·2·1 abre uma tela de foco em tela cheia, com uma árvore que cresce na cor da meta. O tempo cronometrado é descontado do que falta na tarefa. Opcional: ativar o Não Perturbe do macOS.
- **Floresta (3D):** cada pomodoro planta uma árvore, agrupada por dia e por mês. Cada dia com tudo feito alimenta a fogueira do streak. Se um dia ficar tarefa para trás, o fogo escapa e queima a floresta.
- **Calendário, Linha do tempo e Metas:** a previsão de término de cada meta comparada com o planejado, os marcos e os atalhos (links, pastas, VS Code, Obsidian).
- **Contadores:** horas que se acumulam vindas de várias metas até um prazo (ex.: atividades complementares).
- **Ao vivo:** edite no Obsidian e o dashboard atualiza na hora.

## Requisitos

- [Node.js](https://nodejs.org) **24 ou mais novo**: o servidor roda TypeScript direto, sem build.
- Obsidian (opcional, mas é a ideia) e Claude Code (para planejar as metas em conversa).
- Testado no macOS. Os atalhos de pasta e VS Code usam `open` e `code`.

## Começando

### 1. Vault novo, a partir do modelo

```bash
git clone https://github.com/BalieroGu/cerebro-dashboard.git
mkdir meu-vault
cp -R cerebro-dashboard/modelo/. meu-vault/        # metas de exemplo, lembretes, agenda e o CLAUDE.md
mv cerebro-dashboard meu-vault/.dashboard          # a pasta oculta não aparece no Obsidian
cd meu-vault/.dashboard && npm install && npm start
```

### 2. Num vault que você já tem

```bash
cd caminho/do/seu-vault
git clone https://github.com/BalieroGu/cerebro-dashboard.git .dashboard
cp -R .dashboard/modelo/.claude .                  # instruções para o Claude Code planejar as metas
cd .dashboard && npm install && npm start
```

Abra http://localhost:3737. Por padrão o app lê a **pasta acima dele**. Para apontar para outro lugar:

```bash
VAULT_DIR=~/Documents/meu-vault PORT=4000 npm start
```

## Criando metas

Uma meta é uma nota com `tipo: meta` no frontmatter e checkboxes no corpo. Cada checkbox é uma etapa, e o app distribui as etapas pelos dias conforme o `ritmo`:

```markdown
---
tipo: meta
area: Estudos
status: ativa
inicio: 2027-01-04
ritmo: 1
duracao: 1h
dias: [seg, ter, qua, qui, sex]
---
# Aprender Python

- [ ] Assistir aula 1 e fazer os exercícios
- [ ] Assistir aula 2 e fazer os exercícios
- [ ] Prova final 📅 2027-02-10 ⏱ 2h
```

O formato completo (lembretes, agenda, contadores, atalhos, durações, datas fixas) está em [`modelo/.claude/CLAUDE.md`](modelo/.claude/CLAUDE.md).

Com o Claude Code aberto no vault, é só dizer **"vamos planejar a meta X"**. Ele lê o contexto, faz perguntas (material, tempo por dia, prazos), propõe o plano e grava as etapas na nota.

## Extras

**Não Perturbe no Mac durante o foco:** crie no app Atalhos dois atalhos, `Cérebro Foco On` (ação "Definir Foco" → Não Perturbe, ativado) e `Cérebro Foco Off` (desativado). Depois marque a opção ao começar um foco.

**Abrir com dois cliques (macOS):** copie `scripts/Cérebro.command` para a Mesa, ajuste o caminho do vault dentro dele e rode `chmod +x` no arquivo.

**Horário:** o relógio usa o fuso do computador, e o dia vai das 07:00 às 23:00. Para mudar, edite `WAKE` e `SLEEP` em `src/components/DayClock.tsx`.

## Estrutura

```
server/   lê o vault, calcula o agendamento, observa mudanças e manda o estado ao navegador (SSE)
shared/   tipos e datas usados pelos dois lados
src/      interface React (Hoje, Calendário, Linha do tempo, Metas, Floresta, modo foco)
modelo/   vault inicial: meta de exemplo, Lembretes.md, Agenda.md e .claude/CLAUDE.md
```

`npm run typecheck` confere os tipos.

## Licença

[MIT](LICENSE)
