import type { Passo } from "./Tour";

const Caminho = ({ children }: { children: string }) => <span className="font-medium text-tinta">{children}</span>;

/** Tutorial geral: aparece uma vez, na primeira abertura do app, na tela de entrada. */
export const TOUR_GERAL: Passo[] = [
  {
    titulo: "Bem-vindo ao Estudo Med",
    texto: <>
      <p>Um app para a faculdade e para a residência: matérias e temas do semestre, banco de questões de provas reais, flashcards com repetição espaçada e uma biblioteca com seus PDFs e resumos.</p>
      <p>Este tour leva um minuto. Use <kbd>Enter</kbd> ou as setas para avançar e <kbd>Esc</kbd> para pular.</p>
    </>,
  },
  {
    alvo: "entrada-modos",
    titulo: "Dois modos de estudo",
    texto: <>
      <p><Caminho>Estudo do semestre</Caminho>: o que a faculdade está dando agora. Questões e cards só dos temas das suas matérias.</p>
      <p><Caminho>Flashcards e questões</Caminho>: preparação para a residência, com o banco inteiro, simulados e as provas-alvo.</p>
      <p>As teclas 1 e 2 escolhem o modo; Enter repete o último. Dentro do app, dá para trocar de modo no topo da barra lateral.</p>
    </>,
  },
  {
    titulo: "Os menus",
    texto: <>
      <p>No <Caminho>semestre</Caminho>: Início (plano do dia), Matérias, Questões, Flashcards, Biblioteca, Desempenho e Provas-alvo.</p>
      <p>No <Caminho>treino</Caminho>: Início (treino do dia), Questões, Flashcards, Desempenho, Provas-alvo e Tópicos (a árvore com todas as especialidades).</p>
      <p>Nos dois: <Caminho>Buscar</Caminho> (⌘K ou Ctrl K) acha matérias, temas, questões, cards e materiais; <Caminho>Ajustes</Caminho> fica embaixo; o botão de lua e sol troca entre claro e escuro.</p>
      <p>Na primeira vez em cada modo, um tour curto mostra os detalhes dele.</p>
    </>,
  },
  {
    titulo: "Instale o banco de questões",
    texto: <>
      <p>O app vem sem as questões. O banco é o arquivo <Caminho>questoes.sqlite</Caminho> (ele também traz os flashcards Osler pré-feitos). Há dois jeitos de instalar, os dois em <Caminho>Ajustes › Banco de questões</Caminho>.</p>
      <p><Caminho>Pela internet (o padrão)</Caminho>: os links do banco e da versão já vêm preenchidos. Logo depois de entrar num modo, o app pergunta "Há uma nova versão do banco de questões: deseja atualizar?". Clique em <Caminho>Atualizar</Caminho>, espere o download (cerca de 200 MB) e clique em <Caminho>Reiniciar agora</Caminho>.</p>
      <p><Caminho>Do computador</Caminho>: clique em <Caminho>Escolher arquivo do computador…</Caminho>, escolha o questoes.sqlite (a pasta <Caminho>imagens</Caminho> ao lado dele vem junto) e reinicie o app.</p>
      <p>Depois de instalado, funciona sem internet.</p>
    </>,
  },
  {
    titulo: "Atualização automática",
    texto: <>
      <p><Caminho>Banco de questões</Caminho>: em Ajustes ficam dois links, o do arquivo do banco e o de um arquivo de texto com a versão (ex.: 2026-12-09). Já vêm com os links oficiais do Google Drive. Toda vez que o app abre, ele lê a versão e, se houver uma mais nova, pergunta se você quer atualizar. Para usar outro banco, cole os seus links ali; apague o campo para voltar ao padrão. Suas respostas e cards continuam.</p>
      <p>Questões extras, como as inéditas feitas por IA, entram como apêndices, sem apagar nada. Em Ajustes › Apêndices instalados você vê quais estão no app e pode remover qualquer um.</p>
      <p><Caminho>O próprio app</Caminho>: ao abrir, ele procura versões novas no GitHub e oferece instalar. Em Ajustes › Atualizações do app dá para procurar na hora ou desligar as atualizações automáticas.</p>
    </>,
  },
  {
    alvo: "entrada-modos",
    titulo: "Tudo pronto",
    texto: <>
      <p>Escolha um modo para começar. Se quiser rever este tour, ele fica em <Caminho>Ajustes › Tutoriais</Caminho>.</p>
    </>,
  },
];

/** Tutorial do modo semestre: aparece na primeira vez que se entra nele. */
export const TOUR_SEMESTRE: Passo[] = [
  {
    titulo: "Modo Estudo do semestre",
    texto: <>
      <p>Aqui tudo gira em torno do <Caminho>semestre atual</Caminho>: as matérias, os temas de cada aula e só as questões e cards desses temas.</p>
      <p>A ideia é acompanhar a faculdade: aula dada, tema estudado, questões feitas e cards revisados.</p>
    </>,
  },
  {
    alvo: "menu-materias",
    titulo: "1. Comece pelas Matérias",
    texto: <>
      <p>No seletor do topo da página, crie o semestre (ex.: 2027.1). Depois adicione as matérias à mão ou use <Caminho>Importar plano de estudos</Caminho> com o PDF do plano: o app sugere as matérias e os temas.</p>
      <p>Cada matéria tem abas: <Caminho>Visão geral</Caminho>, <Caminho>Temas</Caminho> (os temas e a data de cada aula), <Caminho>Cards</Caminho> e <Caminho>Materiais</Caminho>.</p>
    </>,
  },
  {
    alvo: "menu-inicio",
    titulo: "2. Início: o plano do dia",
    texto: <>
      <p>Mostra as próximas aulas, as matérias com aulas já dadas, o anel da meta do dia (questões mais cards que vencem hoje) e um resumo do desempenho.</p>
      <p>As datas das aulas vêm da aba Temas de cada matéria (ou da Google Agenda, ligada no card Próximas aulas).</p>
    </>,
  },
  {
    alvo: "menu-questoes",
    titulo: "3. Questões dos temas do semestre",
    texto: <>
      <p><Caminho>Treino rápido</Caminho>: de uma matéria, um tema, uma área ou de tudo do semestre, com o gabarito a cada questão.</p>
      <p><Caminho>Simulado</Caminho>: distribuição de prova, cronômetro opcional e gabarito só no fim.</p>
      <p>Na aba Temas de cada matéria você escolhe quais questões de cada tema entram no estudo.</p>
    </>,
  },
  {
    alvo: "menu-flashcards",
    titulo: "4. Flashcards com repetição espaçada",
    texto: <>
      <p>Revise todo dia os cards que vencem: o app agenda a próxima revisão conforme a sua resposta.</p>
      <p>Crie cards (básico ou de lacuna), importe do Anki, ligue os <Caminho>flashcards Osler pré-feitos</Caminho> (no semestre, só dos temas das suas matérias) e transforme erros de questões em cards.</p>
    </>,
  },
  {
    alvo: "menu-materiais",
    titulo: "5. Biblioteca",
    texto: <>
      <p>Uma pasta para cada matéria. Guarde apostilas e PDFs (com prévia e busca no texto) e escreva resumos dentro do app, inclusive os feitos pelo Claude.</p>
      <p>O sumário do último resumo aparece na página da matéria.</p>
    </>,
  },
  {
    alvo: "menu-desempenho",
    titulo: "6. Desempenho e Provas-alvo",
    texto: <>
      <p><Caminho>Desempenho</Caminho> mostra o acerto por área e os pontos fracos dos temas do semestre.</p>
      <p><Caminho>Provas-alvo</Caminho> diz para quais provas você estuda: as questões dessas bancas vêm primeiro.</p>
      <p>Por padrão, as provas-alvo são as mesmas no Semestre e no Treino. Desmarque <Caminho>Usar as mesmas provas-alvo no Semestre e no Treino</Caminho> para ter provas diferentes em cada modo, como o ENAMED para treinar no semestre e só as de residência no Treino.</p>
    </>,
  },
  {
    alvo: "semestre-atual",
    titulo: "Como usar bem",
    texto: <>
      <ol className="list-decimal space-y-1 pl-5">
        <li>No começo do semestre: crie as matérias e marque os temas com a data das aulas.</li>
        <li>Depois de cada aula: estude o tema, guarde o material na Biblioteca e faça um treino rápido do tema.</li>
        <li>Todo dia: revise primeiro os cards que vencem e depois as questões da meta.</li>
        <li>Errou? Crie o card do erro na própria questão (ou ligue isso sozinho em Ajustes).</li>
      </ol>
    </>,
  },
];

/** Tutorial do modo treino (residência): aparece na primeira vez que se entra nele. */
export const TOUR_TREINO: Passo[] = [
  {
    titulo: "Modo Flashcards e questões",
    texto: <>
      <p>A preparação para a <Caminho>residência</Caminho>: o banco inteiro de questões de provas reais, simulados no formato das provas que você quer e os flashcards de todas as áreas.</p>
    </>,
  },
  {
    alvo: "menu-provas",
    titulo: "1. Escolha as provas-alvo",
    texto: <>
      <p>Comece aqui. Marque as provas que vai fazer (ENAMED, USP, Unifesp, Unicamp…) ou "não tenho preferência".</p>
      <p>O sorteio das questões pesa os temas pela incidência nessas provas, puxa primeiro as bancas-alvo e as bancas irmãs, e o simulado segue a divisão por área de cada prova. Dá para criar e importar presets próprios.</p>
      <p>As provas-alvo são as mesmas do modo Semestre, a não ser que você desmarque <Caminho>Usar as mesmas provas-alvo no Semestre e no Treino</Caminho> na página: aí cada modo guarda as suas.</p>
    </>,
  },
  {
    alvo: "menu-inicio",
    titulo: "2. Início: o treino do dia",
    texto: <>
      <p>Os cards que vencem hoje, a meta de questões, as provas-alvo e o acerto por área, num lugar só.</p>
    </>,
  },
  {
    alvo: "menu-questoes",
    titulo: "3. Questões e simulados",
    texto: <>
      <p><Caminho>Treino rápido</Caminho>: um tema, uma área ou tudo, com gabarito e comentário a cada questão.</p>
      <p><Caminho>Simulado</Caminho>: geral, de uma prova ou de um tema, com a distribuição da prova-alvo e cronômetro opcional. Dá para exportar em PDF.</p>
      <p>Cada questão mostra banca e ano, e marcadores como <Caminho>Alta frequência</Caminho> ou <Caminho>Pouco cobrado</Caminho>.</p>
    </>,
  },
  {
    alvo: "menu-flashcards",
    titulo: "4. Flashcards",
    texto: <>
      <p>No treino entra o baralho <Caminho>Osler</Caminho> inteiro, se você quiser, organizado por especialidade e tema, mais os seus cards e os dos erros.</p>
      <p>Os baralhos ficam em árvore (como no Anki) e dá para importar e exportar .apkg.</p>
    </>,
  },
  {
    alvo: "menu-topicos",
    titulo: "5. Tópicos",
    texto: <>
      <p>A árvore com todas as especialidades e temas do banco: quantas questões e cards cada tema tem, quais questões entram no estudo e a correção de enunciado ou gabarito quando algo estiver errado.</p>
    </>,
  },
  {
    alvo: "menu-desempenho",
    titulo: "6. Desempenho",
    texto: <>
      <p>Acerto por grande área e os pontos fracos: os temas em que você mais erra, para virar o próximo treino rápido.</p>
    </>,
  },
  {
    alvo: "provas-atuais",
    titulo: "Como usar bem",
    texto: <>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Todo dia: primeiro os cards que vencem, depois a meta de questões (Ajustes › Meta do dia).</li>
        <li>Durante a semana: treinos rápidos nos pontos fracos e nos temas de alta frequência.</li>
        <li>A cada uma ou duas semanas: um simulado da prova-alvo, com cronômetro.</li>
        <li>Depois de cada sessão: transforme os erros em cards. É assim que o erro não se repete.</li>
      </ol>
    </>,
  },
];
