# Estudo Med

App de estudo para a faculdade de medicina e a residência: semestres, matérias e tópicos, banco de questões, flashcards com repetição espaçada (FSRS) e materiais. Roda no Mac e funciona sem internet; só as funções de IA usam a API do Claude.

O plano completo está no doc "Arquitetura do app de estudo de medicina".

## Estado

| Etapa | Conteúdo | Situação |
| --- | --- | --- |
| 0 | Tela de entrada com saudação e dias seguidos de uso | Pronta |
| 0b | Dois modos: na entrada escolhe-se **Estudo do semestre** (Início com plano do dia, próximas aulas, matérias com aulas dadas, acerto e cards do dia, pontos fracos dos temas do semestre; menu Matérias, Biblioteca, Tópicos, Questões) ou **Flashcards e questões** (Início com treino do dia, provas-alvo, pontos fracos e acerto por área; menu Questões, Flashcards, Provas-alvo, Tópicos). Teclas 1 e 2 escolhem, Enter repete o último modo, e a barra lateral troca de modo a qualquer hora. Meta de questões por dia em Ajustes | Pronta |
| 0c | Tudo preso ao semestre atual: a escolha das questões que entram no estudo é guardada por semestre (no treino há uma escolha própria). No modo semestre, **Tópicos** mostra só os temas das matérias, com banca, ano e palavras-chave de cada questão e a opção de ocultar as que não são das bancas-alvo ou irmãs; ali se escolhe o que entra nas listas e nos simulados do semestre (a página Matérias não tem mais a aba Questões). **Por área** começa pelas áreas das matérias do semestre. **Flashcards** em árvore, com sub-baralhos (nomes com `::`, como no Anki), que somam os números dos filhos e podem ser renomeados ou movidos com tudo dentro. **Biblioteca** com uma pasta para cada matéria do semestre e prévia dos PDFs dentro do app | Pronta |
| 0d | **Página de cada matéria** (clicar no nome em Matérias ou no Início): números da matéria, tabela de temas com estado (estudado, em andamento, não iniciado), questões feitas e no banco, acerto e cards, sumário do último resumo, materiais e próxima aula. **Sessão de questões** com trilha de acertos e erros (no simulado não revela) e painel "Esta sessão". **Busca geral** (Cmd+K ou botão Buscar): matérias, temas, questões do banco, flashcards e Biblioteca, sem ligar para acento | Pronta |
| 0e | **Incidência por tema**: os nomes dos guias das provas-alvo ficam ligados aos temas do banco (`src/simulado/mapa-temas.json`, revisado à mão; quase 100% dos rótulos ligados). No sorteio, a chance de um tema acompanha quantas vezes ele caiu nas provas (o banco é de provas reais), multiplicada pelo guia: tema com p% da área × (1 + p/10), assunto mais cobrado × 2, tema em destaque com p% da prova × (1 + p/2), acima da média nacional em p% × (1 + p/100), pouco cobrado × 0,3; com várias provas, vale a prova em que o tema pesa mais. No simulado, 25% da cota de cada especialidade vai para os temas fora dos mais cobrados, sorteando o tema por igual, para cobrir o que varia de ano para ano. A divisão por área e especialidade é **ajustada às provas reais da banca** que estão no banco (últimas 3 provas completas, com 80 a 160 questões e 6 ou mais áreas), misturada com o guia como se o guia valesse 100 questões. Validação (`ferramentas/validar-simulados.test.ts`, prova mais recente fora da calibragem, banco com classificação automática): diferença por grande área, só o guia → ajustado: ENAMED 12%→11%, USP-SP 21%→13%, USP-RP 18%→7%, UNIFESP 21%→12%, UNICAMP 8%→11%; a própria banca varia 10% a 22% de um ano para outro. Questões sem banca oficial mostram a banca "provável" deduzida pelo banco; temas do classificador automático aparecem como "tema sugerido". Marcador **Alta frequência** (20% de temas com maior peso), **Acima da média** ou **Pouco cobrado** nas questões, em Tópicos e na página da matéria | Pronta |
| 0f | **Atualização do banco de questões**: em Ajustes, "Escolher arquivo do computador…" (troca ao reiniciar) ou link do `questoes.sqlite` e de um `versao.txt` (Google Drive, GitHub Releases ou link direto). Ao abrir, o app compara a versão e pergunta "Há uma nova versão do banco de questões: deseja atualizar?"; baixa ao lado do atual e troca ao reiniciar | Pronta |
| 0g | **App mais enxuto**: cada matéria tem uma página só, com abas Visão geral, Temas (temas, datas de aula e as questões de cada tema que entram no estudo), Cards e Materiais; a página Matérias mostra cartões e troca, cria e edita o semestre num seletor no topo (com "Importar plano de estudos"). Menu do semestre: Início, Matérias, Questões, Flashcards, Biblioteca, Desempenho, Provas-alvo (a árvore de Tópicos fica só no treino). Início com o plano do dia e o widget do Desempenho (pontos fracos e acerto por área moram na página Desempenho). Questões em dois caminhos: **Treino rápido** (matéria, tema, área ou tudo) e **Simulado**. Importar questões fica em Ajustes › Banco de questões. Uma opção só de bancas-alvo (priorizar, só elas ou ignorar) em Provas-alvo | Pronta |
| 1 | Semestres, matérias, árvore de tópicos (20 especialidades e 333 temas da Estratégia MED) | Pronta |
| 1c | Matérias com temas escolhidos na árvore do banco (com quantas questões e cards cada tema tem), abas Questões e Cards para tirar, devolver e adicionar itens; importar o plano de estudos (PDF ou texto) com sugestão de matérias e subtemas; praticar e revisar só uma matéria; na árvore de Tópicos, ver as questões de cada tema, escolher quais entram no estudo por questões (os simulados usam todas) e corrigir enunciado, banca, ano e gabarito (as alternativas não mudam; correções ficam na cópia do banco no Mac) | Pronta |
| 1d | Presets de provas-alvo do usuário: criar, duplicar e editar (pesos por especialidade, siglas da banca, bancas irmãs), importar e exportar arquivo `.json` no formato `estudo-med/presets-provas` (o mesmo que a skill do Claude gera) | Pronta |
| 1b | Várias provas-alvo (ou "não tenho preferência") com presets (ENAMED, USP-SP, USP-RP, Unicamp, Unifesp), sorteio de simulado por incidência com bancas irmãs | Pronta (falta o banco de questões para rodar o simulado) |
| 2 | Banco de questões com banca e ano visíveis em cada questão; modo residência (uma área, tudo, mix, simulado geral, de uma prova ou de um tema, com cronômetro opcional) puxando primeiro as provas-alvo escolhidas e as bancas irmãs, ou sem preferência; tela **Importar questões** (arrastar PDF, colar questão, formulário manual ou print lido pelo Claude; entra com origem `usuario`, sem duplicar por id e sha256) | Pronta, menos ler print (precisa do Claude com chave da API). Imagens das questões: o app já mostra (no enunciado, nas alternativas ou no comentário, com zoom), lendo os bytes da tabela `imagens` (coluna `dados`) ou os arquivos de `imagens/` ao lado do banco; falta o banco com as imagens extraídas |
| 3 | Flashcards com FSRS: revisão diária, cards básicos e de lacuna, cards dos erros nas questões, importar e exportar .apkg do Anki | Pronta. Imagens nos cards: botão Imagem, colar (Cmd+V) uma imagem copiada (do Google também, inclusive só o endereço da imagem) ou arrastar o arquivo; ficam na pasta de mídia do app e vão e vêm nos .apkg do Anki. Áudio dos baralhos do Anki ainda não toca |
| 3b | **Flashcards Osler pré-feitos**: o baralho Osler (60.673 notas) vem dentro do banco de questões (tabelas `osler_notas` e `osler_midia`, montadas por `node ferramentas/osler/montar-osler.mjs "<Osler.apkg>" "<questoes.sqlite>" [--midia]`), classificado nos mesmos temas das questões: pelo caminho do baralho do Osler (`ferramentas/osler/mapa-baralhos.mjs`, revisado à mão) e, quando o caminho não basta, pelo texto comparado às questões e às notas de cada tema. A montagem também cria no banco os temas que o Osler cobre e o banco não tinha (especialidades Anatomia, Semiologia, Alergia e Imunologia; Trauma, Hérnias, Vias Biliares, Urologia, Anestesiologia, Pré e Pós-operatório em Cirurgia; Ética Médica e Medicina Legal; Dislipidemia; TEP e Intersticiais) e liga a eles as questões cujo texto fica claramente mais perto deles. Na aba Flashcards, "Deseja usar flashcards Osler pré-feitos?": no treino, entra o baralho inteiro; no semestre, só os temas escolhidos nas matérias (temas novos entram sozinhos). Os cards ficam em `Osler › Especialidade › Tema`, ligados ao tema; desmarcar só esconde, o progresso fica. As imagens (16.070, em WebP; GIFs de ultrassom viram WebP animado) ficam em `osler_midia`: `ferramentas/osler/extrair-midia.mjs` tira do .apkg completo (2,7 GB) só as usadas, em partes .zip, e `ferramentas/osler/importar-midia.mjs` grava as partes no banco (que passa de ~300 MB para ~730 MB); ao copiar, o app salva cada imagem na pasta de mídia dos flashcards. Nota cuja imagem não está no banco espera | Pronta |
| 3c | **Agendamento dos cards** (pesquisa em `docs` do projeto): FSRS com retenção-alvo escolhida em Ajustes › Ritmo da revisão (Leve 85%, Padrão 90%, Intensiva 94%); opção de usar as datas das provas do semestre achadas na Google Agenda ou nos horários (evento com "prova", "avaliação", "exame" ou "P1/P2" no título e o nome da matéria): nas 8 semanas antes sobe a retenção para 92% (95% nas 2 últimas) e o intervalo máximo vira 20% do tempo que falta. **Cards dos erros** em lacuna (resposta curta) ou pergunta curta, com o porquê do gabarito do banco e a alternativa marcada. **Questões erradas voltam em 1, 7 e 30 dias** (tabela `questoes_revisao`; botão "Rever erros" no Início e na página Questões). Card esquecido 8 vezes ganha aviso para reescrever, dividir ou suspender | Pronta |
| 4 | Biblioteca: PDFs e outros arquivos guardados no Mac (abrem no app padrão, com busca no texto dos PDFs), resumos escritos no app com Markdown simples (títulos, negrito, destaque, listas, tabelas) e links; tudo ligado a matérias e temas, com a aba Materiais em cada matéria | Pronta |
| 0h | **Atualização do próprio app** pelo GitHub Releases: ao abrir, o app procura versão nova, baixa, confere a assinatura, instala e reinicia (Mac e Windows). Se a versão não tiver o arquivo de atualização automática, avisa e abre a página de download. Em Ajustes › Atualizações do app dá para procurar na hora. **Tutoriais de primeiro uso**: um geral na tela de entrada (modos, menus, instalar e atualizar o banco) e um para cada modo, na primeira entrada nele; cada um aparece sozinho só uma vez e pode ser revisto em Ajustes › Tutoriais. Os links do banco no Google Drive vêm como padrão em Ajustes | Pronta |
| 5 | Atualização do banco e extras | — |

## Publicar uma versão nova

Em **Actions › Gerar app para Mac e Windows**, clique em **Run workflow**. A execução gera os instaladores e publica a versão `v0.1.<número da execução>` em **Releases**. Quem já tem o app instalado recebe o aviso "Há uma nova versão do Estudo Med" na próxima abertura.

A atualização automática precisa, uma vez só, do segredo `TAURI_SIGNING_PRIVATE_KEY` em **Settings › Secrets and variables › Actions** (a chave privada que combina com o `pubkey` de `src-tauri/tauri.conf.json`; gerada com `npx tauri signer generate`). Sem o segredo, a versão sai do mesmo jeito, mas o app só avisa e abre a página de download. Se a chave for perdida, gere outra, troque o `pubkey` e reinstale o app uma vez à mão.

## Instalar no Mac (sem programar)

1. Em **Releases** (ao lado do código no GitHub), abra a versão mais recente e baixe o `.dmg` (também fica em Actions, na execução, como `Estudo-Med-mac`).
2. Abra o `.dmg` e arraste o app para Aplicativos.
3. Na primeira vez, o macOS bloqueia (o app não é assinado pela Apple). Vá em **Ajustes do Sistema › Privacidade e Segurança** e clique em **Abrir Mesmo Assim**.

Os dados ficam em `~/Library/Application Support/med.estudo.app/estudo.db`. Para fazer backup, copie esse arquivo.

## Instalar no Windows

1. Em **Releases**, baixe o instalador `_x64-setup.exe` da versão mais recente e abra.
2. O Windows pode mostrar "O Windows protegeu o computador" (o app não é assinado): clique em **Mais informações › Executar assim mesmo**.
3. Precisa do WebView2 (já vem no Windows 10 atualizado e no 11; se faltar, o instalador baixa).

Os dados ficam em `%APPDATA%\med.estudo.app\estudo.db`. O banco de questões entra por **Ajustes › Banco de questões**.

## Desenvolver

Precisa de Node 22 e Rust ([rustup.rs](https://rustup.rs)).

```bash
npm install
npm run tauri dev      # abre o app em modo de desenvolvimento
npm test               # testes do banco
npx tauri build        # gera o .app e o .dmg
```

Estrutura:

- `src/navegacao.ts`: a única forma de trocar de tela (`navegar({ pagina, ... })` e atalhos como `praticarMateria`).
- `src/db/repo.ts`: todas as consultas (semestres, matérias, tópicos, `temasDoSemestre`, `obterMateria`). Testadas em `tests/` com SQLite em memória.
- `src-tauri/migrations/`: o esquema do banco, aplicado pelo plugin SQL do Tauri ao abrir o app.
- `src/db/topicos-seed.json`: árvore inicial de tópicos, gerada por `npm run topicos -- "<pasta do banco por matéria>"`.
- `src/pages/`: telas. Partes grandes ficam ao lado: `src/materia/` (abas da matéria), `src/questoes/Sessao.tsx` (sessão e resultado), `src/flashcards/` (revisão e editor de cards).

O banco de questões da Estratégia MED é material licenciado para uso pessoal e não entra neste repositório.
