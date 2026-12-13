import { describe, expect, it } from "vitest";
import { bancoQuestoes } from "./banco-questoes-teste";
import { imagensDaQuestao, mimeDosBytes } from "../src/questoes/imagens";

const PNG = [0x89, 0x50, 0x4e, 0x47, 1, 2, 3];
const JPG = [0xff, 0xd8, 0xff, 9];

describe("imagens das questões", () => {
  it("lê o arquivo de caminho_png quando o banco não traz os bytes", async () => {
    const banco = bancoQuestoes();
    await banco.execute("INSERT INTO fontes (id, tipo, arquivo, sha256) VALUES (1, 'materia', 'x.pdf', 'h')");
    await banco.execute("INSERT INTO imagens (id, questao_id, fonte_id, pagina, caminho_png) VALUES (2, 1, 1, 1, 'imagens/400001_2.png'), (1, 1, 1, 1, 'imagens/400001_1.png')");
    const lidos: string[] = [];
    const r = await imagensDaQuestao(banco, 1, async (c) => { lidos.push(c); return new Uint8Array(PNG); });
    expect(lidos).toEqual(["imagens/400001_1.png", "imagens/400001_2.png"]);
    expect(r.map((x) => [x.id, x.local, x.mime])).toEqual([[1, "enunciado", "image/png"], [2, "enunciado", "image/png"]]);
    expect(await imagensDaQuestao(banco, 2, async () => new Uint8Array(PNG))).toEqual([]);
  });

  it("prefere os bytes da coluna dados e respeita local", async () => {
    const banco = bancoQuestoes();
    await banco.execute("ALTER TABLE imagens ADD COLUMN dados BLOB");
    await banco.execute("ALTER TABLE imagens ADD COLUMN local TEXT");
    await banco.execute("INSERT INTO fontes (id, tipo, arquivo, sha256) VALUES (1, 'materia', 'x.pdf', 'h')");
    await banco.execute("INSERT INTO imagens (id, questao_id, fonte_id, pagina, dados, local) VALUES (1, 1, 1, 1, ?, 'B')", [Buffer.from(JPG)]);
    const r = await imagensDaQuestao(banco, 1, async () => { throw new Error("não devia ler arquivo"); });
    expect(r).toHaveLength(1);
    expect(r[0].local).toBe("B");
    expect(r[0].mime).toBe("image/jpeg");
    expect([...r[0].bytes]).toEqual(JPG);
  });

  it("banco sem a tabela devolve lista vazia", async () => {
    const banco = bancoQuestoes();
    await banco.execute("DROP TABLE imagens");
    expect(await imagensDaQuestao(banco, 1, async () => new Uint8Array())).toEqual([]);
    expect(mimeDosBytes(new Uint8Array([0, 0]), "image/png")).toBe("image/png");
  });

  it("reconhece WebP e GIF pelos bytes", () => {
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
    expect(mimeDosBytes(webp)).toBe("image/webp");
    expect(mimeDosBytes(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBe("image/gif");
  });
});
