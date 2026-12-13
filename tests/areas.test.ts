import { describe, expect, it } from "vitest";
import { agruparPorArea, areaDaEspecialidade } from "../src/curriculo/areas";
import seed from "../src/db/topicos-seed.json";

describe("grandes áreas", () => {
  it("toda especialidade da árvore tem área", () => {
    const sem = (seed as { especialidade: string }[]).map((e) => e.especialidade).filter((e) => areaDaEspecialidade(e) === "Outras");
    expect(sem).toEqual([]);
  });
  it("agrupa na ordem das áreas e deixa as desconhecidas em Outras", () => {
    const g = agruparPorArea(["Pediatria", "Fisiologia", "Minha optativa", "Cardiologia"], (x) => x);
    expect(g.map((x) => x.area)).toEqual(["Ciclo básico", "Clínica médica", "Pediatria", "Outras"]);
  });
  it("ignora acentos e caixa", () => expect(areaDaEspecialidade("obstetricia")).toBe("Ginecologia e Obstetrícia"));
});
