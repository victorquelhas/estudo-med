import { describe, expect, it } from "vitest";
import { bancoDeTeste } from "./banco-teste";
import embutido from "../src/videoaulas/catalogo.json";
import { carregarCatalogo, catalogoAtual, doTema, ordenarAulas, temAula, validarCatalogo, duracaoTexto, type Aula, type Catalogo } from "../src/videoaulas/catalogo";
import * as va from "../src/db/videoaulas";
import topicosSeed from "../src/db/topicos-seed.json";

const aula = (id: string, o: Partial<Aula> = {}): Aula => ({ id: id.padEnd(11, "x"), titulo: id, canal: "C", idioma: "pt", duracaoMin: 30, cursinho: true, temas: ["Cirurgia › Choque"], ordem: 1, obs: null, ...o });

describe("catálogo embutido", () => {
  const c = validarCatalogo(embutido);

  it("é válido e não repete aulas", () => {
    expect(c.aulas.length).toBeGreaterThanOrEqual(40);
    expect(new Set(c.aulas.map((a) => a.id)).size).toBe(c.aulas.length);
  });

  it("todo caminho existe na árvore de temas do app", () => {
    const caminhos = new Set<string>();
    for (const e of topicosSeed as { especialidade: string; topicos: string[] }[]) for (const t of e.topicos) caminhos.add(`${e.especialidade} › ${t}`.normalize("NFC"));
    const usados = [...new Set([...c.aulas.flatMap((a) => a.temas), ...c.temas.flatMap((t) => t.caminhos)])];
    expect(usados.filter((u) => !caminhos.has(u.normalize("NFC")))).toEqual([]);
  });

  it("toda aula tem tema no catálogo, e todo tema tem aula", () => {
    const dosTemas = new Set(c.temas.flatMap((t) => t.caminhos));
    for (const a of c.aulas) for (const t of a.temas) expect(dosTemas.has(t)).toBe(true);
    for (const t of c.temas) expect(t.caminhos.some((cam) => doTema(cam, c).aulas.length > 0)).toBe(true);
  });

  it("depoisDe aponta para aula do mesmo tema", () => {
    for (const a of c.aulas.filter((x) => x.depoisDe)) {
      const antes = c.aulas.find((x) => x.id === a.depoisDe);
      expect(antes).toBeTruthy();
      expect(antes!.temas.some((t) => a.temas.includes(t))).toBe(true);
    }
  });

  it("acha o tema sem ligar para acento, maiúscula ou espaço no separador", () => {
    expect(temAula("Ginecologia › Climatério", c)).toBe(true);
    expect(temAula("ginecologia›climaterio", c)).toBe(true);
    expect(temAula("Ginecologia › Tema que não existe", c)).toBe(false);
  });
});

describe("validarCatalogo", () => {
  it("recusa o que não é catálogo", () => {
    expect(() => validarCatalogo({ formato: "outro" })).toThrow();
    expect(() => validarCatalogo({ formato: "estudo-med/videoaulas", versao: "1", temas: [], aulas: [{ id: "curto", titulo: "x", temas: [] }] })).toThrow(/id inválido/);
  });
});

describe("ordenarAulas", () => {
  it("parte 1 sobe para logo antes da parte 2", () => {
    const p1 = aula("p1", { ordem: 3 }), p2 = aula("p2", { ordem: 1, depoisDe: "p1".padEnd(11, "x") }), outra = aula("ou", { ordem: 2 });
    expect(ordenarAulas([p2, outra, p1]).map((a) => a.titulo)).toEqual(["p1", "p2", "ou"]);
  });
  it("tira as escondidas e desce as de nota negativa", () => {
    const a = aula("a", { ordem: 1 }), b = aula("b", { ordem: 2 }), d = aula("d", { ordem: 3 });
    const r = ordenarAulas([a, b, d], { ocultas: new Set([d.id]), nota: new Map([[a.id, -0.5], [b.id, 1]]) });
    expect(r.map((x) => x.titulo)).toEqual(["b", "a"]);
  });
});

describe("duracaoTexto", () => {
  it("formata minutos e horas", () => {
    expect(duracaoTexto(45)).toBe("45 min");
    expect(duracaoTexto(60)).toBe("1 h");
    expect(duracaoTexto(75)).toBe("1 h 15");
    expect(duracaoTexto(null)).toBe("");
  });
});

describe("carregarCatalogo", () => {
  const remoto = (versao: string): Catalogo => ({ ...(embutido as unknown as Catalogo), versao });

  it("troca pelo da internet quando é mais novo e só checa uma vez por dia", async () => {
    const db = bancoDeTeste();
    let chamadas = 0;
    const ler = async () => { chamadas++; return JSON.stringify(remoto("2099-01-01")); };
    const r = await carregarCatalogo(db, ler, { agora: new Date("2026-12-14T12:00:00Z") });
    expect(r).toEqual({ versao: "2099-01-01", mudou: true });
    expect(catalogoAtual().versao).toBe("2099-01-01");
    await carregarCatalogo(db, ler, { agora: new Date("2026-12-14T20:00:00Z") });
    expect(chamadas).toBe(1);
    // Guardado: sem internet, continua o mais novo.
    const r2 = await carregarCatalogo(db, async () => { throw new Error("sem rede"); }, { agora: new Date("2026-12-15T12:00:00Z") });
    expect(r2.versao).toBe("2099-01-01");
  });

  it("ignora versão mais velha e arquivo estragado", async () => {
    const db = bancoDeTeste();
    await carregarCatalogo(db, async () => JSON.stringify(remoto("2000-01-01")));
    expect(catalogoAtual().versao).toBe((embutido as { versao: string }).versao);
    await expect(carregarCatalogo(db, async () => "<html>", { forcar: true })).rejects.toThrow();
    expect(catalogoAtual().versao).toBe((embutido as { versao: string }).versao);
  });
});

describe("opiniões e progresso", () => {
  it("guarda a maior fração vista, mesmo voltando o vídeo", async () => {
    const db = bancoDeTeste();
    await va.registrarAbertura(db, "abcdefghijk");
    await va.registrarProgresso(db, "abcdefghijk", 900, 1000);
    await va.registrarProgresso(db, "abcdefghijk", 100, 1000);
    const v = (await va.vistas(db)).get("abcdefghijk")!;
    expect(v.fracao).toBeCloseTo(0.9);
    expect(v.posicao).toBe(100);
  });

  it("pondera a opinião pelo quanto foi visto", () => {
    expect(va.pesoDaOpiniao(0.9)).toBe(1);
    expect(va.pesoDaOpiniao(0.5)).toBe(0.5);
    expect(va.pesoDaOpiniao(0.1)).toBe(0.2);
    const n = va.notasPonderadas([{ video_id: "a", nota: 1, fracao: 0.1 }, { video_id: "a", nota: -1, fracao: 0.9 }, { video_id: "b", nota: 1, fracao: 0.5 }]);
    expect(n.get("a")).toBeCloseTo(-0.8);
    expect(n.get("b")).toBeCloseTo(0.5);
  });

  it("Aula ruim esconde e registra opinião negativa; restaurar traz de volta", async () => {
    const db = bancoDeTeste();
    await va.marcarRuim(db, "abcdefghijk", "Desatualizada", { caminho: "Cirurgia › Choque", fracao: 0.4 });
    expect((await va.ocultas(db)).map((o) => o.motivo)).toEqual(["Desatualizada"]);
    expect((await va.opinioes(db))[0]).toMatchObject({ nota: -1, motivo: "Desatualizada", fracao: 0.4 });
    await va.restaurar(db, "abcdefghijk");
    expect(await va.ocultas(db)).toEqual([]);
  });

  it("exporta aulas e o acerto antes e depois da primeira aula do tema", async () => {
    const db = bancoDeTeste();
    const c = validarCatalogo(embutido);
    const a = c.aulas.find((x) => x.temas.includes("Cirurgia › Choque"))!;
    await va.registrarAbertura(db, a.id);
    await db.execute("UPDATE videoaulas_vistas SET aberta_em = '2026-12-10 12:00:00'");
    await va.registrarProgresso(db, a.id, 600, 1000);
    await va.opinar(db, a.id, 1, { caminho: "Cirurgia › Choque", fracao: 0.6 });
    const t = (q: string, acertou: boolean) => ({ ref: q, acertou, resposta: null, quando: new Date(q), caminhos: ["Cirurgia › Choque"] });
    const x = await va.exportarOpinioes(db, c, [t("2026-12-01T00:00:00Z", false), t("2026-12-02T00:00:00Z", true), t("2026-12-11T00:00:00Z", true)]);
    expect(x.formato).toBe("estudo-med/opinioes-videoaulas");
    expect(x.aulas).toHaveLength(1);
    expect(x.aulas[0]).toMatchObject({ id: a.id, fracaoVista: 0.6, notaPonderada: 0.5, escondida: null });
    expect(x.temas).toEqual([{ caminho: "Cirurgia › Choque", primeiraAulaEm: "2026-12-10T12:00:00.000Z", antes: { feitas: 2, acertos: 1 }, depois: { feitas: 1, acertos: 1 } }]);
  });
});
