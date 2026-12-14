import { describe, expect, it } from "vitest";
import { bancoDeTeste } from "./banco-teste";
import { bancoQuestoes } from "./banco-questoes-teste";
import { registrarTentativa } from "../src/db/questoes";
import * as fc from "../src/db/flashcards";
import * as d from "../src/db/desempenho";
import type { Cand } from "../src/db/materias";

const agora = new Date(2026, 11, 13, 15, 0, 0);
const diasAtras = (n: number) => new Date(agora.getTime() - n * 86400000);
const t = (ref: string, acertou: boolean, caminhos: string[], dias = 0): d.Tentativa => ({ ref, acertou, resposta: acertou ? "A" : "B", quando: diasAtras(dias), caminhos });

describe("monitor de desempenho", () => {
  it("classifica os temas em fortes, fracos, a melhorar e pouco treinados", () => {
    const sinc = "Cardiologia › Síncope", valv = "Cardiologia › Valvopatias", pre = "Obstetrícia › Pré-natal", ic = "Cardiologia › Insuficiência cardíaca";
    const tentativas = [
      ...[true, true, true, true].map((ok, i) => t(`v${i}`, ok, [valv], 1)),
      ...[false, false, true].map((ok, i) => t(`s${i}`, ok, [sinc], 2)),
      ...[true, false, true].map((ok, i) => t(`p${i}`, ok, [pre], 3)),
      t("x", true, [ic], 0),
    ];
    const r = d.calcularRelatorio({ tentativas, revisoes: [] }, { agora });
    expect(r.questoes).toEqual({ feitas: 11, acertos: 8 });
    expect(r.fortes.map((x) => x.caminho)).toEqual([valv]);
    expect(r.fracos.map((x) => x.caminho)).toEqual([sinc]);
    expect(r.melhorar.map((x) => x.caminho)).toEqual([pre]);
    expect(r.pouco.map((x) => x.caminho)).toEqual([ic]);
    expect(r.fracos[0].erradas).toEqual(["s0", "s1"]);
    expect(r.areas.find((a) => a.nome === "Cardiologia")).toMatchObject({ feitas: 8, acertos: 6 });
  });

  it("um tema forte que caiu muito nas últimas semanas vai para a melhorar", () => {
    const c = "Pediatria › Asma";
    const tentativas = [...Array(8)].map((_, i) => t(`a${i}`, true, [c], 30)).concat([t("b1", false, [c], 1), t("b2", true, [c], 1)]);
    const r = d.calcularRelatorio({ tentativas, revisoes: [] }, { agora });
    expect(r.temas[0].tendencia).toBe(-50);
    expect(r.temas[0].classe).toBe("melhorar");
  });

  it("no semestre, só conta os temas das matérias e mostra os ainda não treinados", () => {
    const tentativas = [t("1", false, ["Cardiologia › Síncope"]), t("2", true, ["Pediatria › Asma"])];
    const r = d.calcularRelatorio({ tentativas, revisoes: [] }, { agora, caminhos: ["Cardiologia › Síncope", "Cardiologia › Arritmias"] });
    expect(r.questoes).toEqual({ feitas: 1, acertos: 0 });
    expect(r.temas).toHaveLength(2);
    expect(r.pouco.map((x) => x.caminho)).toEqual(["Cardiologia › Arritmias", "Cardiologia › Síncope"]);
  });

  it("usa os cards quando o tema ainda não tem questões suficientes", () => {
    const revisoes: d.Revisao[] = [1, 1, 1, 3, 1, 3].map((nota, i) => ({ cardId: i, guid: `g${i}`, nota, quando: diasAtras(1), caminho: "Nefrologia › DRC" }));
    const r = d.calcularRelatorio({ tentativas: [], revisoes }, { agora });
    expect(r.fracos[0]).toMatchObject({ caminho: "Nefrologia › DRC", cards: { revisoes: 6, lembrou: 2 } });
    expect(r.cards).toMatchObject({ revisoes: 6, lembrou: 2, distintos: 6 });
  });

  it("conta dias seguidos e monta os últimos 30 dias", () => {
    const tentativas = [t("1", true, [], 0), t("2", true, [], 1), t("3", false, [], 2), t("4", true, [], 5)];
    const r = d.calcularRelatorio({ tentativas, revisoes: [] }, { agora });
    expect(r.sequencia).toBe(3);
    expect(r.porDia).toHaveLength(30);
    expect(r.diasAtivos30).toBe(4);
    expect(r.semana).toEqual({ feitas: 4, acertos: 3 });
    // Sem estudo hoje, a sequência que terminou ontem ainda vale.
    expect(d.diasSeguidos(new Set(["2026-12-12", "2026-12-11"]), agora)).toBe(2);
    expect(d.diasSeguidos(new Set(["2026-12-10"]), agora)).toBe(0);
  });

  it("a série divide pelos pesos, traz as erradas primeiro e intercala os temas", () => {
    const cand = (ref: string, caminho: string): Cand => ({ id: Number(ref.replace(/\D/g, "")) || 0, ref, banca: "", especialidade: caminho.split(" › ")[0], caminho });
    const cands = [...Array(10)].map((_, i) => cand(`a${i}`, "A › Um")).concat([...Array(10)].map((_, i) => cand(`b${i}`, "B › Dois")));
    const pesos = new Map([["A › Um", 0.75], ["B › Dois", 0.25]]);
    const erradas = new Set(["a1", "a2", "a3", "a4", "a5"]);
    const ultimaVez = new Map([["a1", agora], ["a2", agora], ["a3", agora], ["a4", agora], ["a5", agora], ["a9", diasAtras(1)]]);
    const s = d.montarSerie(cands, pesos, 8, { erradas, ultimaVez, aleatorio: () => 0.5 });
    expect(s).toHaveLength(8);
    const doA = s.filter((c) => c.caminho === "A › Um");
    expect(doA).toHaveLength(6);
    // Até 40% da cota do tema (6 → 3) são erradas; a já acertada (a9) só entra se faltar.
    expect(doA.filter((c) => erradas.has(c.ref))).toHaveLength(3);
    expect(doA.some((c) => c.ref === "a9")).toBe(false);
    expect(s[0].caminho).toBe("A › Um");
    expect(s[1].caminho).toBe("B › Dois");
    // Tema sem questões suficientes: a sobra vai para o outro.
    expect(d.montarSerie(cands.slice(0, 12), pesos, 12, { aleatorio: () => 0.5 })).toHaveLength(12);
  });

  it("lê o histórico com os temas e gera cards dos erros", async () => {
    const db = bancoDeTeste();
    const banco = bancoQuestoes();
    await db.execute("INSERT INTO topicos (id, nome, pai_id) VALUES (900, 'Cardiologia', NULL), (901, 'Síncope', 900)");
    for (const ok of [true, false]) await registrarTentativa(db, { ref: "400001", banca: null, especialidade: "Cardiologia", resposta: ok ? "B" : "C", acertou: ok, modo: "tema" });
    const h = await d.lerHistorico(db, banco);
    expect(h.tentativas[0].caminhos.sort()).toEqual(["Cardiologia › Síncope", "Cardiologia › Valvopatias"]);
    const r = d.calcularRelatorio(h);
    const sinc = r.temas.find((x) => x.caminho === "Cardiologia › Síncope")!;
    expect(sinc.erradas).toEqual(["400001"]);
    const g = await d.gerarCardsDosErros(db, banco, [sinc], new Map([["400001", "C"]]));
    expect(g.criados).toBe(1);
    const [card] = await db.select<fc.Card>("SELECT * FROM cards");
    expect(card.topico_id).toBe(901);
    expect(card.verso).not.toContain("Você marcou");   // padrão Osler: só a resposta certa no verso
    // De novo: não duplica, mas devolve o card que já existe.
    expect(await d.gerarCardsDosErros(db, banco, [sinc], new Map())).toEqual({ criados: 0, guids: [card.guid] });
    expect((await d.cardsDosTemas(db, ["cardiologia › sincope"])).map((c) => c.id)).toEqual([card.id]);
  });

  it("a fila de reforço traz vencidos, depois os mais esquecidos, e não repete os já vistos", async () => {
    const db = bancoDeTeste();
    const b = await fc.criarBaralho(db, "X");
    for (const f of ["um", "dois", "tres"]) await fc.criarCards(db, b, { frente: f, verso: "v" }, diasAtras(10));
    const cards = await db.select<fc.Card>("SELECT * FROM cards ORDER BY id");
    await fc.responder(db, cards[0].id, 1, diasAtras(5)); // "um": errado, venceu
    const atual = await db.select<fc.Card>("SELECT * FROM cards ORDER BY id");
    const fila = d.filaDeReforco(atual, { agora });
    expect(fila[0].frente).toBe("um");
    expect(fila).toHaveLength(3);
    const depois = d.filaDeReforco(atual.slice(1), { agora, vistos: new Set([atual[1].id]) });
    expect(depois.map((c) => c.frente)).toEqual(["tres"]);
  });
});
