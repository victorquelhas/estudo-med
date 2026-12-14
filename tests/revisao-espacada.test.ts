import { describe, expect, it } from "vitest";
import * as repo from "../src/db/repo";
import * as f from "../src/db/flashcards";
import * as bq from "../src/db/questoes";
import * as rq from "../src/db/revisao-questoes";
import { ajusteDaProva, atualizarProvasDoCalendario, provaDoCard, retencaoDaIntensidade } from "../src/db/provas-cards";
import { pareceProva, provasDoTexto } from "../src/agenda/provas";
import { numerosDasLacunas } from "../src/flashcards/lacuna";
import { bancoDeTeste } from "./banco-teste";

const D = (s: string) => new Date(s);
const DIA = 86400000;

describe("cards de erro no padrão Osler", () => {
  const base = { ref: "400010", enunciado: "Gestante de 32 semanas, hipertensa, com PA 170x110 mmHg e convulsão há 2 horas. Qual a droga de escolha?", banca: "USP RP", ano: 2023, caminho: "Obstetrícia › Eclâmpsia",
    alternativas: [{ letra: "A", texto: "Hidralazina" }, { letra: "B", texto: "sulfato de magnésio;" }], gabarito: "B", resposta: "A",
    comentarios: ["O sulfato de magnésio previne e trata a convulsão eclâmptica.\nMonitorar reflexo patelar e diurese."] };

  it("frente: enunciado com os dados-chave grifados e a pergunta em negrito; verso: só a resposta certa e o comentário", () => {
    const c = f.cardDoErro(base);
    expect(numerosDasLacunas(c.frente)).toEqual([]);
    expect(c.frente).toContain("USP RP 2023");
    expect(c.frente).toContain("<mark>Gestante</mark>");
    expect(c.frente).toContain("<mark>hipertensa</mark>");
    expect(c.frente).toContain("<mark>PA 170x110 mmHg</mark>");
    expect(c.frente).toContain("<mark>há 2 horas</mark>");
    expect(c.frente).toContain("<b>Qual a droga de escolha?</b>");
    expect(c.frente).not.toContain("Hidralazina");            // sem as alternativas: responder de memória
    expect(c.verso).toContain("<b>Resposta:</b> Sulfato de magnésio");
    expect(c.verso).not.toContain("sulfato de magnésio;");
    expect(c.verso).toContain("<b>Comentário:</b>");
    expect(c.verso).toContain("Monitorar reflexo patelar");
    expect(c.verso).not.toContain("Hidralazina");             // a alternativa marcada não entra
    expect(c.verso).not.toContain("Você marcou");
  });

  it("comentário com fonte: o texto vai para o comentário e a fonte aparece embaixo", () => {
    const c = f.cardDoErro({ ...base, comentarios: [{ texto: "Sulfato de magnésio é a droga de escolha. Explicação escrita por Claude (IA)", fonte: { titulo: "Protocolo RBEHG 2023", url: "https://exemplo.org/rbehg", consultada: true } }] });
    expect(c.verso).toContain("Sulfato de magnésio é a droga de escolha");
    expect(c.verso).toContain("Fonte: Protocolo RBEHG 2023");
  });

  it("pergunta que depende das alternativas (assinale a incorreta) mostra as alternativas na frente", () => {
    const c = f.cardDoErro({ ...base, enunciado: "De acordo com o GINA 2022, assinale a alternativa incorreta .", alternativas: [{ letra: "A", texto: "Corticoide oral é tão eficaz quanto o venoso." }, { letra: "B", texto: "Manter ipratrópio de horário." }], gabarito: "B" });
    expect(c.frente).toContain("A) Corticoide oral é tão eficaz quanto o venoso.");
    expect(c.frente).toContain("B) Manter ipratrópio de horário.");
    expect(c.frente).toContain("incorreta.");
    expect(c.verso).toContain("Resposta (a alternativa que a questão pede):</b> B) Manter ipratrópio de horário.");
    const itens = f.cardDoErro({ ...base, enunciado: "I. Um. II. Dois. É correto o que se afirma em", alternativas: [{ letra: "A", texto: "I, apenas." }, { letra: "B", texto: "I e II, apenas." }], gabarito: "B" });
    expect(itens.frente).toContain("A) I, apenas.");
    expect(itens.verso).toContain("B) I e II, apenas.");
  });

  it("certo/errado pergunta \"Certo ou errado?\" e responde com o gabarito", () => {
    const ce = f.cardDoErro({ ...base, enunciado: "A hidralazina é a droga de escolha na eclâmpsia.", alternativas: [{ letra: "A", texto: "Certo" }, { letra: "B", texto: "Errado" }], gabarito: "B" });
    expect(ce.frente).toContain("Certo ou errado?");
    expect(ce.verso).toContain("<b>Resposta:</b> Errado");
  });

  it("sem comentário fica só a resposta; texto estranho é escapado e não vira lacuna", () => {
    const sem = f.cardDoErro({ ...base, comentarios: undefined });
    expect(sem.verso).toBe("<b>Resposta:</b> Sulfato de magnésio");
    const estranho = f.cardDoErro({ ...base, enunciado: "<b>A</b> {{c1::x}}", alternativas: [{ letra: "B", texto: "a::b }} c" }], gabarito: "B", resposta: null });
    expect(estranho.frente).toContain("&lt;b&gt;A&lt;/b&gt;");
  });

  it("corta comentários enormes numa frase", () => {
    const grande = Array.from({ length: 80 }, (_, i) => `Frase número ${i} do comentário.`).join(" ");
    const c = f.cardDoErro({ ...base, comentarios: [grande] });
    expect((c.verso ?? "").length).toBeLessThan(1400);
    expect(c.verso).toContain("…");
  });

  it("cria o card uma vez só, como card básico", async () => {
    const db = bancoDeTeste();
    const id = await f.criarCardDoErro(db, base);
    expect(id).not.toBeNull();
    expect(await f.criarCardDoErro(db, base)).toBeNull();
    const [card] = await db.select<f.Card>("SELECT * FROM cards WHERE id = ?", [id]);
    expect(card).toMatchObject({ tipo: "basico", origem: "erro", questao_ref: "400010" });
  });
});

describe("questões erradas voltam em 1, 7 e 30 dias", () => {
  const t = (ref: string, acertou: boolean, extra: object = {}) => ({ ref, banca: "X", especialidade: "Cardiologia", resposta: "A", acertou, modo: "tema", ...extra });
  const fila = async (db: ReturnType<typeof bancoDeTeste>, quando: Date) => (await rq.questoesParaRever(db, quando)).map((x) => x.ref);

  it("erro entra na fila e a questão sobe de passo a cada acerto depois de vencer", async () => {
    const db = bancoDeTeste();
    const t0 = D("2026-12-01T10:00:00Z");
    await rq.registrarResultadoNaRevisao(db, "q1", false, t0);
    expect(await fila(db, new Date(t0.getTime() + 0.5 * DIA))).toEqual([]);
    expect(await fila(db, new Date(t0.getTime() + DIA))).toEqual(["q1"]);

    // Acertar antes de vencer não encurta o espaçamento.
    await rq.registrarResultadoNaRevisao(db, "q1", true, new Date(t0.getTime() + 0.5 * DIA));
    expect((await rq.questoesParaRever(db, new Date(t0.getTime() + DIA)))[0].estagio).toBe(0);

    const t1 = new Date(t0.getTime() + DIA);
    await rq.registrarResultadoNaRevisao(db, "q1", true, t1);
    expect(await fila(db, new Date(t1.getTime() + 6 * DIA))).toEqual([]);
    expect(await fila(db, new Date(t1.getTime() + 7 * DIA))).toEqual(["q1"]);

    const t2 = new Date(t1.getTime() + 7 * DIA);
    await rq.registrarResultadoNaRevisao(db, "q1", true, t2);
    expect(await fila(db, new Date(t2.getTime() + 29 * DIA))).toEqual([]);
    expect(await fila(db, new Date(t2.getTime() + 30 * DIA))).toEqual(["q1"]);

    // Acertou o último passo: sai da fila.
    await rq.registrarResultadoNaRevisao(db, "q1", true, new Date(t2.getTime() + 30 * DIA));
    expect(await rq.questoesNaFila(db)).toBe(0);
  });

  it("errar de novo volta ao primeiro passo", async () => {
    const db = bancoDeTeste();
    const t0 = D("2026-12-01T10:00:00Z");
    await rq.registrarResultadoNaRevisao(db, "q1", false, t0);
    await rq.registrarResultadoNaRevisao(db, "q1", true, new Date(t0.getTime() + DIA));
    const t2 = new Date(t0.getTime() + 8 * DIA);
    await rq.registrarResultadoNaRevisao(db, "q1", false, t2);
    const [x] = await rq.questoesParaRever(db, new Date(t2.getTime() + DIA));
    expect(x).toMatchObject({ ref: "q1", estagio: 0 });
  });

  it("acertar uma questão que nunca foi errada não cria nada", async () => {
    const db = bancoDeTeste();
    await rq.registrarResultadoNaRevisao(db, "q1", true);
    expect(await rq.questoesNaFila(db)).toBe(0);
  });

  it("registrarTentativa alimenta a fila, menos discursiva e questão sem gabarito", async () => {
    const db = bancoDeTeste();
    await bq.registrarTentativa(db, t("q-erro", false));
    await bq.registrarTentativa(db, t("q-discursiva", false, { resposta: null }));
    await bq.registrarTentativa(db, t("q-anulada", false, { comGabarito: false }));
    await bq.registrarTentativa(db, t("q-certa", true));
    expect(await rq.questoesNaFila(db)).toBe(1);
    expect((await db.select<{ questao_ref: string }>("SELECT questao_ref FROM questoes_revisao"))[0].questao_ref).toBe("q-erro");
  });
});

describe("provas do calendário", () => {
  const ICS = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:a
SUMMARY:Prova de Pneumologia
DTSTART;VALUE=DATE:20261211
DTEND;VALUE=DATE:20261212
END:VEVENT
BEGIN:VEVENT
UID:b
SUMMARY:Aula de Pneumologia
DTSTART;VALUE=DATE:20261210
DTEND;VALUE=DATE:20261211
END:VEVENT
BEGIN:VEVENT
UID:c
SUMMARY:P2 Dermato
DTSTART;VALUE=DATE:20261220
DTEND;VALUE=DATE:20261221
END:VEVENT
END:VCALENDAR`;

  it("reconhece títulos de prova", () => {
    for (const ok of ["Prova de Pneumologia", "AVALIAÇÃO final", "P2 Cardio", "Exame prático", "Teste de progresso", "OSCE Clínica"]) expect(pareceProva(ok), ok).toBe(true);
    for (const nao of ["Aula de Pneumologia", "Reunião do projeto", "Provável atraso", "Plantão"]) expect(pareceProva(nao), nao).toBe(false);
  });

  it("acha as provas no .ics e liga cada uma à matéria pelo nome", () => {
    const provas = provasDoTexto(ICS, new Date(2026, 11, 1), new Date(2027, 11, 1), [{ nome: "Pneumologia" }, { nome: "Cardiologia" }]);
    expect(provas).toEqual([
      { data: "2026-12-11", titulo: "Prova de Pneumologia", materia: "Pneumologia" },
      { data: "2026-12-20", titulo: "P2 Dermato", materia: null },
    ]);
  });

  it("ajusta a retenção e o intervalo máximo conforme a distância da prova", () => {
    expect(ajusteDaProva(0, 0.9)).toBeNull();
    expect(ajusteDaProva(-3, 0.9)).toBeNull();
    expect(ajusteDaProva(400, 0.9)).toBeNull();
    expect(ajusteDaProva(10, 0.9)).toEqual({ retencao: 0.95, intervaloMaximo: 2 });
    expect(ajusteDaProva(30, 0.9)).toEqual({ retencao: 0.92, intervaloMaximo: 6 });
    expect(ajusteDaProva(100, 0.9)).toEqual({ retencao: 0.9, intervaloMaximo: 20 });
    expect(ajusteDaProva(3, 0.9)?.intervaloMaximo).toBe(1);
    // Nunca baixa a retenção que o usuário escolheu.
    expect(ajusteDaProva(10, 0.97)?.retencao).toBe(0.97);
  });

  async function preparar(opcoes: { guia: boolean; intensidade?: repo.Intensidade }) {
    const db = bancoDeTeste();
    await repo.semearTopicosSeVazio(db);
    const s = await repo.criarSemestre(db, "2026.2");
    await repo.definirSemestreAtual(db, s);
    const [pneumo] = (await repo.listarEspecialidades(db)).filter((e) => e.nome === "Pneumologia");
    const m = await repo.criarMateria(db, s, "Pneumologia", pneumo.id);
    const [tema] = await repo.buscarTopicos(db, "Asma");
    await repo.ligarTopico(db, m, tema.id);
    await repo.salvarAjustes(db, { provasGuiamCards: opcoes.guia, intensidade: opcoes.intensidade ?? "padrao", calendarioIcs: "https://exemplo/agenda.ics" });
    const b = await f.criarBaralho(db, "Pneumo");
    const [dentro] = await f.criarCards(db, b, { frente: "Asma: padrão-ouro?", verso: "Espirometria", topicoId: tema.id }, D("2026-12-01T09:00:00Z"));
    const [fora] = await f.criarCards(db, b, { frente: "Outro assunto", verso: "Resposta" }, D("2026-12-01T09:00:00Z"));
    return { db, dentro, fora };
  }
  const leitor = async () => ({ texto: ICS });
  const agora = new Date(2026, 11, 1, 10, 0);   // 1/12/2026, hora local

  it("guarda as provas e só guia os cards da matéria da prova", async () => {
    const { db, dentro, fora } = await preparar({ guia: true });
    const provas = await atualizarProvasDoCalendario(db, agora, leitor);
    expect(provas.map((p) => p.data)).toEqual(["2026-12-11", "2026-12-20"]);
    const [cDentro] = await db.select<f.Card>("SELECT * FROM cards WHERE id = ?", [dentro]);
    const [cFora] = await db.select<f.Card>("SELECT * FROM cards WHERE id = ?", [fora]);
    expect((await provaDoCard(db, cDentro.guid, agora))?.dias).toBe(10);
    expect(await provaDoCard(db, cFora.guid, agora)).toBeNull();
    expect(await f.opcoesDoCard(db, cDentro, agora)).toEqual({ retencao: 0.95, intervaloMaximo: 2 });
    expect(await f.opcoesDoCard(db, cFora, agora)).toEqual({ retencao: 0.9, intervaloMaximo: 3650 });
  });

  it("a resposta fica com intervalo curto antes da prova e normal depois dela ou com a opção desligada", async () => {
    const guiado = await preparar({ guia: true });
    await atualizarProvasDoCalendario(guiado.db, agora, leitor);
    const c1 = await f.responder(guiado.db, guiado.dentro, 4, agora);
    expect((new Date(c1.vence_em).getTime() - agora.getTime()) / DIA).toBeLessThanOrEqual(2);

    const livre = await preparar({ guia: false });
    await atualizarProvasDoCalendario(livre.db, agora, leitor);
    const c2 = await f.responder(livre.db, livre.dentro, 4, agora);
    expect((new Date(c2.vence_em).getTime() - agora.getTime()) / DIA).toBeGreaterThan(5);

    // Depois da prova, a data passada não pesa mais.
    const depois = new Date(2026, 11, 15, 10, 0);
    const c3 = await f.responder(guiado.db, guiado.fora, 4, depois);
    expect((new Date(c3.vence_em).getTime() - depois.getTime()) / DIA).toBeGreaterThan(5);
    const [cDentro] = await guiado.db.select<f.Card>("SELECT * FROM cards WHERE id = ?", [guiado.dentro]);
    expect(await f.opcoesDoCard(guiado.db, cDentro, depois)).toEqual({ retencao: 0.9, intervaloMaximo: 3650 });
  });

  it("a intensidade muda a retenção-alvo e o prazo mostrado", async () => {
    expect([retencaoDaIntensidade("leve"), retencaoDaIntensidade("padrao"), retencaoDaIntensidade("intensiva"), retencaoDaIntensidade(undefined)]).toEqual([0.85, 0.9, 0.94, 0.9]);
    const leve = await preparar({ guia: false, intensidade: "leve" });
    const intensa = await preparar({ guia: false, intensidade: "intensiva" });
    // Mesmo histórico: um card já aprendido, respondido "Bom" no dia do vencimento.
    const prazo = async (x: Awaited<ReturnType<typeof preparar>>) => {
      let t = agora;
      for (let i = 0; i < 4; i++) { const r = await f.responder(x.db, x.dentro, 3, t); t = new Date(r.vence_em); }
      const r = await f.responder(x.db, x.dentro, 3, t);
      return new Date(r.vence_em).getTime() - t.getTime();
    };
    expect(await prazo(leve)).toBeGreaterThan(await prazo(intensa));
  });
});

describe("card muito esquecido", () => {
  it("conta os lapsos do estado FSRS", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "X");
    const [id] = await f.criarCards(db, b, { frente: "P", verso: "R" }, D("2026-12-01T09:00:00Z"));
    let t = D("2026-12-02T09:00:00Z");
    let card = await f.responder(db, id, 3, t);
    expect(f.lapsosDoCard(card)).toBe(0);
    for (let i = 0; i < f.LAPSOS_PARA_REESCREVER; i++) {
      t = new Date(new Date(card.vence_em).getTime() + 3600000);
      card = await f.responder(db, id, 4, t);                                     // aprende
      t = new Date(new Date(card.vence_em).getTime() + 60 * DIA);
      card = await f.responder(db, id, 1, t);                                     // esquece
    }
    expect(f.lapsosDoCard(card)).toBeGreaterThanOrEqual(f.LAPSOS_PARA_REESCREVER);
    expect(f.lapsosDoCard({ fsrs: "não é json" })).toBe(0);
  });
});
