import { describe, expect, it } from "vitest";
import { bancoDeTeste } from "./banco-teste";
import { bancoQuestoes } from "./banco-questoes-teste";
import { registrarTentativa } from "../src/db/questoes";
import * as ini from "../src/db/inicio";
import * as repo from "../src/db/repo";

const t = (ref: string, acertou: boolean) => ({ ref, banca: null, especialidade: "Cardiologia", resposta: "A", acertou, modo: "tema" });

describe("início", () => {
  it("junta as tentativas por tema e acha os pontos fracos", async () => {
    const db = bancoDeTeste();
    const banco = bancoQuestoes();
    // Questão 1 (Síncope e Valvopatias): 1 de 3. Questão 2 (Valvopatias): 2 de 2. Questão 3 (Pré-natal, sem código): 0 de 3.
    for (const ok of [true, false, false]) await registrarTentativa(db, t("400001", ok));
    for (const ok of [true, true]) await registrarTentativa(db, t("400002", ok));
    for (const ok of [false, false, false]) await registrarTentativa(db, t("id:3", ok));
    const temas = await ini.desempenhoPorTema(db, banco);
    const por = Object.fromEntries(temas.map((x) => [x.caminho, [x.acertos, x.feitas]]));
    expect(por["Cardiologia › Síncope"]).toEqual([1, 3]);
    expect(por["Cardiologia › Valvopatias"]).toEqual([3, 5]);
    expect(por["Obstetrícia › Pré-natal"] ?? por["Obstetricia › Pré-natal"]).toEqual([0, 3]);
    const fracos = ini.pontosFracos(temas);
    expect(fracos.map((x) => x.caminho)[1]).toBe("Cardiologia › Síncope");
    expect(ini.pontosFracos(temas, { caminhos: ["cardiologia › sincope"] }).map((x) => x.caminho)).toEqual(["Cardiologia › Síncope"]);
    expect(ini.somarTemas(temas, ["Cardiologia › Síncope", "Cardiologia › Valvopatias"])).toEqual({ feitas: 8, acertos: 4 });
  });

  it("conta o que foi feito hoje", async () => {
    const db = bancoDeTeste();
    await registrarTentativa(db, t("400001", true));
    await registrarTentativa(db, t("400002", false));
    await db.execute("INSERT INTO tentativas (questao_ref, acertou, respondida_em) VALUES ('x', 1, '2000-01-01 10:00:00')");
    expect(await ini.feitoHoje(db)).toEqual({ questoes: 2, acertos: 1, cards: 0 });
  });

  it("guarda o modo e a meta nos ajustes", async () => {
    const db = bancoDeTeste();
    expect((await repo.obterAjustes(db)).modo).toBeNull();
    await repo.salvarAjustes(db, { modo: "treino", metaQuestoes: 40 });
    expect(await repo.obterAjustes(db)).toMatchObject({ modo: "treino", metaQuestoes: 40 });
  });
});
