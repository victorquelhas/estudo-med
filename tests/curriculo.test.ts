import { describe, expect, it } from "vitest";
import * as repo from "../src/db/repo";
import * as cur from "../src/curriculo/preset";
import { bancoDeTeste } from "./banco-teste";

const UFMG = cur.PRESETS_DO_APP[0];
const periodo = (n: number) => UFMG.periodos.find((p) => p.numero === n)!;

async function preparar() {
  const db = bancoDeTeste();
  await repo.semearTopicosSeVazio(db);
  const s = await repo.criarSemestre(db, "2027.1");
  return { db, s };
}

describe("currículo da UFMG (arquivo do app)", () => {
  it("tem 80 disciplinas obrigatórias em 12 períodos e todo tema existe na árvore de temas", async () => {
    expect(UFMG.periodos.map((p) => p.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(UFMG.periodos.flatMap((p) => p.disciplinas)).toHaveLength(80);
    const { db } = await preparar();
    const temas = cur.disciplinasDoPreset(UFMG).flatMap((d) => d.temas);
    const conhecidos = await cur.temasConhecidos(db, temas);
    expect(temas.filter((t) => !conhecidos.includes(t)).map((t) => t.tema)).toEqual([]);
  });

  it("o 7º período traz Clínica Médica IV com temas principais e de apoio", () => {
    const clm = periodo(7).disciplinas.find((d) => d.codigo === "CLM148")!;
    expect(clm.nome).toBe("Clínica Médica IV");
    expect(clm.temas.some((t) => t.papel === "principal" && t.tema === "Cardiologia › HAS Parte I")).toBe(true);
    expect(clm.temas.some((t) => t.papel === "apoio")).toBe(true);
  });

  it("lê o próprio arquivo exportado sem perder nada", () => {
    const lido = cur.lerArquivoPeriodos(cur.arquivoDePeriodos(UFMG));
    expect(lido.periodos).toEqual(UFMG.periodos);
    expect(lido.optativas.length).toBe(UFMG.optativas.length);
  });

  it("recusa JSON inválido, outro formato e preset sem disciplinas", () => {
    expect(() => cur.lerArquivoPeriodos("{")).toThrow(/JSON/);
    expect(() => cur.lerArquivoPeriodos(JSON.stringify({ formato: "estudo-med/presets-provas" }))).toThrow(/outro tipo/);
    expect(() => cur.lerArquivoPeriodos(JSON.stringify({ curriculo: { instituicao: "X" }, periodos: [] }))).toThrow(/nenhum período/);
  });
});

describe("aplicar um período", () => {
  it("cria as matérias com código e temas principais; os de apoio viram sugestão", async () => {
    const { db, s } = await preparar();
    const clm = periodo(7).disciplinas.find((d) => d.codigo === "CLM148")!;
    const [id] = await cur.aplicarDisciplinas(db, s, UFMG.curriculo.id, [{ disciplina: clm, dividir: false }]);
    const m = (await repo.obterMateria(db, id))!;
    expect(m).toMatchObject({ nome: "Clínica Médica IV", codigo: "CLM148", curriculo: "ufmg-medicina-2024-2", grupo: null });
    const ligados = (await repo.listarTopicosDaMateria(db, id)).map((t) => t.caminho);
    expect(ligados.length).toBe(clm.temas.filter((t) => t.papel === "principal").length);
    const sugeridos = await cur.sugestoesDaMateria(db, id);
    expect(sugeridos.map((x) => x.caminho).sort()).toEqual(clm.temas.filter((t) => t.papel === "apoio").map((t) => t.tema).sort());
    // Ligar uma sugestão tira ela da lista.
    await repo.ligarTopico(db, id, sugeridos[0].topicoId);
    expect(await cur.sugestoesDaMateria(db, id)).toHaveLength(sugeridos.length - 1);
  });

  it("divide Clínica Médica V em uma matéria por rodízio", async () => {
    const { db, s } = await preparar();
    const clm5 = periodo(8).disciplinas.find((d) => d.codigo === "CLM149")!;
    const ids = await cur.aplicarDisciplinas(db, s, UFMG.curriculo.id, [{ disciplina: clm5, dividir: true }]);
    expect(ids).toHaveLength(clm5.submaterias!.length);
    const ms = await repo.listarMaterias(db, s);
    expect(ms.map((m) => m.nome)).toContain("Clínica Médica V – Cardiologia");
    expect(new Set(ms.map((m) => m.grupo))).toEqual(new Set(["CLM149 Clínica Médica V"]));
    const cardio = ms.find((m) => m.nome.endsWith("Cardiologia"))!;
    expect(cardio.especialidade_nome).toBe("Cardiologia");
    expect((await repo.listarTopicosDaMateria(db, cardio.id)).every((t) => t.caminho.startsWith("Cardiologia ›"))).toBe(true);
  });

  it("guarda o semestre personalizado como preset do usuário, que substitui o do app na lista", async () => {
    const { db, s } = await preparar();
    await cur.aplicarDisciplinas(db, s, UFMG.curriculo.id, periodo(7).disciplinas.map((d) => ({ disciplina: d, dividir: false })));
    await repo.criarMateria(db, s, "Optativa de ECG", null);
    const meu = await cur.presetDoSemestre(db, s, { ...UFMG.curriculo, id: "meu-ufmg", nome: "Minha UFMG" }, 7);
    expect(meu.periodos[0].disciplinas.map((d) => d.nome)).toContain("Optativa de ECG");
    await cur.salvarPresetPeriodos(db, meu);
    const lista = await cur.listarPresetsPeriodos(db);
    expect(lista.map((p) => [p.curriculo.id, p.origem])).toEqual([["meu-ufmg", "usuario"], ["ufmg-medicina-2024-2", "app"]]);
    await cur.apagarPresetPeriodos(db, "meu-ufmg");
    expect((await cur.listarPresetsPeriodos(db)).map((p) => p.origem)).toEqual(["app"]);
  });
});

describe("semente de temas v3", () => {
  it("quem já tinha a v2 ganha o ciclo básico sem perder nada", async () => {
    const db = bancoDeTeste();
    await repo.semearTopicosSeVazio(db);
    const antes = (await repo.listarTopicos(db)).length;
    await db.execute("DELETE FROM topicos WHERE pai_id IN (SELECT id FROM topicos WHERE nome = 'Fisiologia') OR nome = 'Fisiologia'");
    await db.execute("UPDATE config SET valor = '2' WHERE chave = 'semente_versao'");
    expect(await repo.acrescentarTemasNovos(db)).toBeGreaterThan(0);
    expect((await repo.listarTopicos(db)).length).toBe(antes);
    expect((await repo.listarEspecialidades(db)).map((e) => e.nome)).toEqual(expect.arrayContaining(["Bioquímica", "Fisiologia", "Farmacologia", "Urgência e Emergência"]));
  });
});

describe("mesclarComBase", () => {
  it("guarda o período do usuário mantendo ementa e temas de apoio da base", () => {
    const base = cur.PRESETS_DO_APP[0];
    const d = cur.disciplinasDoPreset(base).find((x) => x.codigo === "CLM148")!;
    const principal = d.temas.filter((t) => t.papel === "principal").slice(0, 2);
    const novo = cur.mesclarComBase(base, { numero: 7, disciplinas: [{ codigo: "CLM148", nome: "Minha CM", tipo: "livre", temas: principal }] });
    const p7 = novo.periodos.find((p) => p.numero === 7)!;
    expect(p7.disciplinas).toHaveLength(1);
    const m = p7.disciplinas[0];
    expect(m.nome).toBe("Minha CM");
    expect(m.ementa).toBe(d.ementa);
    expect(m.temas.filter((t) => t.papel === "apoio").length).toBe(d.temas.filter((t) => t.papel === "apoio").length);
    expect(novo.periodos).toHaveLength(base.periodos.length);
  });
});
