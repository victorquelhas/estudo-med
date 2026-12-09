# Estudo Med

App de estudo para a faculdade de medicina e a residência: semestres, matérias e tópicos, banco de questões, flashcards com repetição espaçada (FSRS) e materiais. Roda no Mac e funciona sem internet; só as funções de IA usam a API do Claude.

O plano completo está no doc "Arquitetura do app de estudo de medicina".

## Estado

| Etapa | Conteúdo | Situação |
| --- | --- | --- |
| 0 | Tela de entrada com saudação e dias seguidos de uso | Pronta |
| 0b | Dois modos: na entrada escolhe-se **Estudo do semestre** (Início com plano do dia, próximas aulas, matérias com aulas dadas, acerto e cards do dia, pontos fracos dos temas do semestre; menu Matérias, Biblioteca, Tópicos, Questões) ou **Flashcards e questões** (Início com treino do dia, provas-alvo, pontos fracos e acerto por área; menu Questões, Flashcards, Provas-alvo, Tópicos). Teclas 1 e 2 escolhem, Enter repete o último modo, e a barra lateral troca de modo a qualquer hora. Meta de questões por dia em Ajustes | Pronta |
| 0c | Tudo preso ao semestre atual: a escolha das questões que entram no estudo é guardada por semestre (no treino há uma escolha própria). No modo semestre, **Tópicos** mostra só os temas das matérias, com banca, ano e palavras-chave de cada questão e a opção de ocultar as que não são das bancas-alvo ou irmãs; ali se escolhe o que entra nas listas e nos simulados do semestre (a página Matérias não tem mais a aba Questões). **Por área** começa pelas áreas das matérias do semestre. **Flashcards** em árvore, com sub-baralhos (nomes com `::`, como no Anki), que somam os números dos filhos e podem ser renomeados ou movidos com tudo dentro. **Biblioteca** com uma pasta para cada matéria do semestre e prévia dos PDFs dentro do app | Pronta |
| 1 | Semestres, matérias, árvore de tópicos (20 especialidades e 333 temas da Estratégia MED) | Pronta |
| 1c | Matérias com temas escolhidos na árvore do banco (com quantas questões e cards cada tema tem), abas Questões e Cards para tirar, devolver e adicionar itens; importar o plano de estudos (PDF ou texto) com sugestão de matérias e subtemas; praticar e revisar só uma matéria; na árvore de Tópicos, ver as questões de cada tema, escolher quais entram no estudo por questões (os simulados usam todas) e corrigir enunciado, banca, ano e gabarito (as alternativas não mudam; correções ficam na cópia do banco no Mac) | Pronta |
| 1d | Presets de provas-alvo do usuário: criar, duplicar e editar (pesos por especialidade, siglas da banca, bancas irmãs), importar e exportar arquivo `.json` no formato `estudo-med/presets-provas` (o mesmo que a skill do Claude gera) | Pronta |
| 1b | Várias provas-alvo (ou "não tenho preferência") com presets (ENAMED, USP-SP, USP-RP, Unicamp, Unifesp), sorteio de simulado por incidência com bancas irmãs | Pronta (falta o banco de questões para rodar o simulado) |
| 2 | Banco de questões com banca e ano visíveis em cada questão; modo residência (uma área, tudo, mix, simulado geral, de uma prova ou de um tema, com cronômetro opcional) puxando primeiro as provas-alvo escolhidas e as bancas irmãs, ou sem preferência; tela **Importar questões** (arrastar PDF, colar questão, formulário manual ou print lido pelo Claude; entra com origem `usuario`, sem duplicar por id e sha256) | Pronta, menos ler print (precisa do Claude com chave da API). Imagens das questões: o app já mostra (no enunciado, nas alternativas ou no comentário, com zoom), lendo os bytes da tabela `imagens` (coluna `dados`) ou os arquivos de `imagens/` ao lado do banco; falta o banco com as imagens extraídas |
| 3 | Flashcards com FSRS: revisão diária, cards básicos e de lacuna, cards dos erros nas questões, importar e exportar .apkg do Anki | Pronta. Imagens nos cards: botão Imagem, colar (Cmd+V) uma imagem copiada (do Google também, inclusive só o endereço da imagem) ou arrastar o arquivo; ficam na pasta de mídia do app e vão e vêm nos .apkg do Anki. Áudio dos baralhos do Anki ainda não toca |
| 4 | Biblioteca: PDFs e outros arquivos guardados no Mac (abrem no app padrão, com busca no texto dos PDFs), resumos escritos no app com Markdown simples (títulos, negrito, destaque, listas, tabelas) e links; tudo ligado a matérias e temas, com a aba Materiais em cada matéria | Pronta |
| 5 | Atualização do banco e extras | — |

## Instalar no Mac (sem programar)

1. Em **Actions › Gerar app para Mac**, abra a execução mais recente e baixe `Estudo-Med-mac`.
2. Abra o `.dmg` e arraste o app para Aplicativos.
3. Na primeira vez, o macOS bloqueia (o app não é assinado pela Apple). Vá em **Ajustes do Sistema › Privacidade e Segurança** e clique em **Abrir Mesmo Assim**.

Os dados ficam em `~/Library/Application Support/med.estudo.app/estudo.db`. Para fazer backup, copie esse arquivo.

## Desenvolver

Precisa de Node 22 e Rust ([rustup.rs](https://rustup.rs)).

```bash
npm install
npm run tauri dev      # abre o app em modo de desenvolvimento
npm test               # testes do banco
npx tauri build        # gera o .app e o .dmg
```

Estrutura:

- `src/db/repo.ts`: todas as consultas (semestres, matérias, tópicos). Testadas em `tests/` com SQLite em memória.
- `src-tauri/migrations/`: o esquema do banco, aplicado pelo plugin SQL do Tauri ao abrir o app.
- `src/db/topicos-seed.json`: árvore inicial de tópicos, gerada por `npm run topicos -- "<pasta do banco por matéria>"`.
- `src/pages/`: telas.

O banco de questões da Estratégia MED é material licenciado para uso pessoal e não entra neste repositório.
