import { describe, expect, it } from "vitest";
import * as bq from "../src/db/questoes";
import * as repo from "../src/db/repo";
import { bancoQuestoes } from "./banco-questoes-teste";
import { bancoDeTeste } from "./banco-teste";
import { documentoDoSimulado } from "../src/questoes/pdf";

function comAvisos() {
  const banco = bancoQuestoes();
  return banco.execute(`INSERT INTO questao_avisos (questao_id, tipo, motivo, fonte) VALUES
    (1, 'gabarito_desatualizado', 'Calendário vacinal mudou em 2024.', 'https://exemplo.gov.br/calendario'),
    (3, 'gabarito_discutivel', 'Ambígua frente à FEBRASGO 2025.', NULL)`).then(() => banco);
}

describe("avisos de gabarito e questões ocultas", () => {
  it("a questão traz o aviso; banco antigo sem a tabela não quebra", async () => {
    const banco = await comAvisos();
    expect((await bq.obterQuestao(banco, 1))!.aviso).toEqual({ tipo: "gabarito_desatualizado", motivo: "Calendário vacinal mudou em 2024.", fonte: "https://exemplo.gov.br/calendario" });
    expect((await bq.obterQuestao(banco, 2))!.aviso).toBeNull();
    const antigo = bancoQuestoes();
    await antigo.execute("DROP TABLE questao_avisos");
    expect((await bq.obterQuestao(antigo, 1))!.aviso).toBeNull();
    expect((await bq.refsComAviso(antigo)).size).toBe(0);
  });

  it("por padrão aparecem; os Ajustes ocultam por tipo e o botão oculta uma a uma", async () => {
    const banco = await comAvisos();
    const db = bancoDeTeste();
    const cands = await bq.listarCandidatas(banco);
    const refs = async () => (await bq.semOcultas(db, banco, cands)).map((c) => c.ref);
    expect(await refs()).toEqual(["400001", "400002", "id:3", "400004"]);

    await repo.salvarAjustes(db, { ocultarDesatualizadas: true });
    expect(await refs()).toEqual(["400002", "id:3", "400004"]);
    await repo.salvarAjustes(db, { ocultarDiscutiveis: true });
    expect(await refs()).toEqual(["400002", "400004"]);
    await repo.salvarAjustes(db, { ocultarDesatualizadas: false, ocultarDiscutiveis: false });

    await bq.ocultarQuestao(db, "400004");
    expect(await refs()).toEqual(["400001", "400002", "id:3"]);
    await bq.ocultarQuestao(db, "400004", false);
    expect(await refs()).toHaveLength(4);
    await bq.ocultarQuestao(db, "400002");
    await bq.ocultarQuestao(db, "400001");
    expect(await bq.questoesOcultadas(db)).toEqual(["400002", "400001"]);
    await bq.reexibirTodas(db);
    expect(await refs()).toHaveLength(4);
  });

  it("o PDF do simulado traz o aviso", async () => {
    const banco = await comAvisos();
    const q = (await bq.obterQuestao(banco, 1))!;
    const doc = documentoDoSimulado([{ numero: 1, questao: q, resposta: "A", acertou: false, figuras: [] }], { titulo: "S", data: new Date(2026, 11, 14), porEspecialidade: [] });
    expect(JSON.stringify(doc)).toContain("Gabarito desatualizado: ");
  });
});
