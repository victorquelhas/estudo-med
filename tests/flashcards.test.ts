import { describe, expect, it } from "vitest";
import * as f from "../src/db/flashcards";
import { frenteDaLacuna, numerosDasLacunas, versoDaLacuna } from "../src/flashcards/lacuna";
import { bancoDeTeste } from "./banco-teste";

const D = (s: string) => new Date(s);

describe("lacunas", () => {
  const t = "O {{c1::sulfato de magnésio}} previne {{c2::convulsão::o quê?}} na pré-eclâmpsia grave.";
  it("acha as lacunas e monta frente e verso", () => {
    expect(numerosDasLacunas(t)).toEqual([1, 2]);
    expect(frenteDaLacuna(t, 1)).toBe('O <b class="lacuna">[...]</b> previne convulsão na pré-eclâmpsia grave.');
    expect(frenteDaLacuna(t, 2)).toContain("[o quê?]");
    expect(versoDaLacuna(t, 1)).toContain('<b class="lacuna">sulfato de magnésio</b>');
  });
});

describe("baralhos e cards", () => {
  it("básico vira 1 card; lacuna vira 1 card por cN; não duplica a mesma nota", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "Obstetrícia");
    expect(await f.criarBaralho(db, "obstetrícia")).toBe(b);
    expect(await f.criarCards(db, b, { frente: "Droga da eclâmpsia?", verso: "Sulfato de magnésio" })).toHaveLength(1);
    const ids = await f.criarCards(db, b, { frente: "{{c1::MgSO4}} e {{c2::hidralazina}}", guid: "g1" });
    expect(ids).toHaveLength(2);
    expect(await f.criarCards(db, b, { frente: "{{c1::MgSO4}} e {{c2::hidralazina}}", guid: "g1" })).toHaveLength(0);
    const [bar] = await f.listarBaralhos(db);
    expect(bar).toMatchObject({ total: 3, novos: 3, vencidos: 0 });
    await expect(f.criarCards(db, b, { frente: "sem verso" })).rejects.toThrow(/verso/);
  });

  it("editar a nota de lacuna cria e apaga cards conforme as lacunas", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "X");
    await f.criarCards(db, b, { frente: "{{c1::a}} {{c2::b}}", guid: "g" });
    await f.editarNota(db, "g", "{{c1::a}} {{c3::c}}", "");
    expect((await f.listarCards(db, b)).map((c) => c.ord).sort()).toEqual([0, 2]);
  });
});

describe("revisão com FSRS", () => {
  it("novo → responder Bom agenda para depois; Errei volta logo; fila respeita o limite de novos", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "Cardio");
    for (let i = 0; i < 5; i++) await f.criarCards(db, b, { frente: `P${i}`, verso: `R${i}` }, D("2026-12-01T10:00:00Z"));
    const agora = D("2026-12-09T12:00:00Z");
    let fila = await f.filaDeRevisao(db, b, agora, 3);
    expect(fila).toHaveLength(3);
    const prev = f.previsao(fila[0], agora);
    expect(prev[1]).toMatch(/min/);
    const c = await f.responder(db, fila[0].id, 3, agora);
    expect(new Date(c.vence_em).getTime()).toBeGreaterThan(agora.getTime());
    fila = await f.filaDeRevisao(db, b, agora, 3);
    // Em aprendizado (volta em minutos) ele continua na sessão; 1 novo já visto hoje conta no limite.
    expect(fila[fila.length - 1].id).toBe(c.id);     // fica para o fim da sessão
    expect(fila.filter((x) => JSON.parse(x.fsrs).state === 0)).toHaveLength(2);
    // Um dia depois ele vence de novo.
    const amanha = D("2026-12-11T12:00:00Z");
    expect((await f.filaDeRevisao(db, b, amanha, 0)).map((x) => x.id)).toContain(c.id);
    // Desfazer devolve o estado de novo.
    expect(await f.desfazerUltima(db)).toBe(c.id);
    expect((await f.filaDeRevisao(db, b, agora, 3)).filter((x) => JSON.parse(x.fsrs).state === 0)).toHaveLength(3);
  });
});

describe("cards dos erros", () => {
  const erro = { ref: "400001", enunciado: "Qual a droga?", banca: "USP RP", ano: 2022, caminho: "Obstetrícia › Pré-eclâmpsia",
    alternativas: [{ letra: "A", texto: "Hidralazina" }, { letra: "B", texto: "Sulfato de magnésio" }], gabarito: "B", resposta: "A" };
  it("monta frente e verso e cria uma vez só no baralho de erros", async () => {
    const card = f.cardDoErro(erro);
    expect(card.frente).toContain("Pré-eclâmpsia");
    expect(card.frente).toContain("USP RP 2022");
    expect(card.frente).not.toContain("{{c1::");                    // padrão Osler: card básico
    expect(card.verso).toContain("Sulfato de magnésio");
    expect(card.verso).not.toContain("Hidralazina");
    const db = bancoDeTeste();
    expect(await f.criarCardDoErro(db, erro)).not.toBeNull();
    expect(await f.criarCardDoErro(db, erro)).toBeNull();
    expect((await f.listarBaralhos(db))[0].nome).toBe("Erros de questões");
  });
});

describe("revisão de uma matéria", () => {
  it("filtra a fila pelas notas da matéria", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "Misto");
    for (let i = 0; i < 4; i++) await f.criarCards(db, b, { frente: `P${i}`, verso: `R${i}` }, D("2026-12-01T10:00:00Z"));
    const todos = await f.listarCards(db, b);
    const guids = [todos[1].guid, todos[3].guid];
    const fila = await f.filaDeRevisao(db, null, D("2026-12-09T12:00:00Z"), 20, guids);
    expect(fila.map((c) => c.guid).sort()).toEqual([...guids].sort());
    expect(await f.filaDeRevisao(db, null, D("2026-12-09T12:00:00Z"), 20, [])).toEqual([]);
  });
});

describe("árvore de baralhos", () => {
  it("monta a árvore pelos nomes com ::, soma os filhos, move e apaga ramos", async () => {
    const db = bancoDeTeste();
    const cardio = await f.criarSubbaralho(db, "Medicina::Clínica", "Cardio");
    await f.criarBaralho(db, "Medicina");
    const pneumo = await f.criarSubbaralho(db, "Medicina", "Pneumo");
    await f.criarCards(db, cardio, { frente: "a", verso: "b" });
    await f.criarCards(db, pneumo, { frente: "c", verso: "d" });
    let arv = f.montarArvoreBaralhos(await f.listarBaralhos(db));
    expect(arv.map((n) => n.nome)).toEqual(["Medicina"]);
    expect(arv[0].total).toBe(2);
    expect(arv[0].filhos.map((n) => n.nome)).toEqual(["Clínica", "Pneumo"]);
    expect(arv[0].filhos[0].baralho).toBeNull();            // "Medicina::Clínica" só existe pelos filhos
    expect((await f.filaDeRevisao(db, arv[0].ids)).length).toBe(2);
    await f.moverRamo(db, "Medicina::Clínica", "Clínica Médica");
    arv = f.montarArvoreBaralhos(await f.listarBaralhos(db));
    expect(arv.map((n) => n.caminho)).toEqual(["Clínica Médica", "Medicina"]);
    expect(arv[0].filhos[0].caminho).toBe("Clínica Médica::Cardio");
    await expect(f.moverRamo(db, "Medicina", "Medicina::X")).rejects.toThrow();
    await f.apagarRamo(db, "Medicina");
    expect((await f.listarBaralhos(db)).map((b) => b.nome)).toEqual(["Clínica Médica::Cardio"]);
  });
});
