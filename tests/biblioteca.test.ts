import { describe, expect, it } from "vitest";
import * as b from "../src/db/biblioteca";
import * as repo from "../src/db/repo";
import { markdownParaHtml } from "../src/biblioteca/markdown";
import { bancoDeTeste } from "./banco-teste";

describe("biblioteca", () => {
  it("cria, liga a temas e matérias, busca sem acento e apaga", async () => {
    const db = bancoDeTeste();
    const cardio = await repo.criarTopico(db, "Cardiologia", null);
    const ic = await repo.criarTopico(db, "Insuficiência Cardíaca", cardio);
    const sem = await repo.criarSemestre(db, "2027.1");
    const mat = await repo.criarMateria(db, sem, "Clínica I", cardio);
    await repo.ligarTopico(db, mat, ic);

    const pdf = await b.criarMaterial(db, { titulo: "Aula IC", tipo: "arquivo", arquivo: "aula.pdf", nome_original: "aula.pdf", tamanho: 10, texto: "Classificação NYHA e fração de ejeção" });
    const res = await b.criarMaterial(db, { titulo: "Resumo de síncope", tipo: "resumo", conteudo: "## Síncope\n- vasovagal" });
    const lk = await b.criarMaterial(db, { titulo: "Diretriz", tipo: "link", url: "https://exemplo.org/ic" });
    await expect(b.criarMaterial(db, { titulo: "x", tipo: "link", url: "exemplo.org" })).rejects.toThrow(/http/);

    await b.ligarTema(db, pdf, ic);
    await b.ligarMateria(db, lk, mat);
    expect((await b.listarMateriais(db, { materiaId: mat })).map((m) => m.id).sort()).toEqual([pdf, lk].sort());
    expect((await b.listarMateriais(db, { termo: "fracao ejecao" })).map((m) => m.id)).toEqual([pdf]);
    expect((await b.listarMateriais(db, { termo: "sincope" })).map((m) => m.id)).toEqual([res]);
    expect((await b.listarMateriais(db, { tipo: "link" })).map((m) => m.id)).toEqual([lk]);
    const [m] = await b.listarMateriais(db, { topicoIds: [ic] });
    expect(m.temas[0].caminho).toBe("Cardiologia › Insuficiência Cardíaca");

    await b.editarMaterial(db, res, { conteudo: "novo" });
    expect((await b.obterMaterial(db, res))?.conteudo).toBe("novo");
    expect(await b.apagarMaterial(db, pdf)).toBe("aula.pdf");
    expect(await b.obterMaterial(db, pdf)).toBeNull();
  });

  it("pasta Sem matéria mostra só o que não está em nenhuma matéria", async () => {
    const db = bancoDeTeste();
    const sem = await repo.criarSemestre(db, "2027.1");
    const m = await repo.criarMateria(db, sem, "Cardio", null);
    const a = await b.criarMaterial(db, { titulo: "Na pasta", tipo: "resumo", conteudo: "" });
    await b.criarMaterial(db, { titulo: "Solto", tipo: "resumo", conteudo: "" });
    await b.ligarMateria(db, a, m);
    expect((await b.listarMateriais(db, { semMateria: true })).map((x) => x.titulo)).toEqual(["Solto"]);
    expect((await b.listarMateriais(db, { materiaId: m })).map((x) => x.titulo)).toEqual(["Na pasta"]);
  });

  it("markdown escapa HTML e faz listas, negrito, tabelas", () => {
    const h = markdownParaHtml("# IC\n**NYHA** <script>x</script>\n\n- I\n- II\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n==alto== e *leve*");
    expect(h).toContain("<h1>IC</h1>");
    expect(h).toContain("<strong>NYHA</strong> &lt;script&gt;");
    expect(h).toContain("<ul><li>I</li><li>II</li></ul>");
    expect(h).toContain("<td>1</td>");
    expect(h).toContain("<mark>alto</mark> e <em>leve</em>");
    expect(h).not.toContain("<script>");
  });
});

describe("markdown enquanto digita", () => {
  it("não trava com linhas pela metade", () => {
    for (const t of ["|", "| Tipo", "#", "1.", ">", "-", "**", "|a|\n|", "| a |\n| b"]) expect(typeof markdownParaHtml(t)).toBe("string");
  });
});
