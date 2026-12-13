import { describe, expect, it } from "vitest";
import { ASPECTOS, aspectoDaTag, aspectosDasTags } from "../src/curriculo/aspectos";

describe("aspectos das tags", () => {
  it("junta as grafias diferentes no mesmo aspecto", () => {
    for (const t of ["Quadro clínico", "Quadro Clínico", "Apresentação clínica", "Manifestações Clínicas", "Sinais e sintomas"]) expect(aspectoDaTag(t)).toBe("Quadro clínico");
    for (const t of ["Tratamento", "Tratamento medicamentoso", "Tratamento cirúrgico", "Indicações", "Contraindicações"]) expect(aspectoDaTag(t)).toBe("Tratamento");
    for (const t of ["Diagnóstico", "Exames complementares", "Critérios diagnósticos", "Estadiamento"]) expect(aspectoDaTag(t)).toBe("Diagnóstico");
    expect(aspectoDaTag("Fatores de Risco")).toBe("Epidemiologia e fatores de risco");
    expect(aspectoDaTag("Política Nacional de Atenção Básica PNAB")).toBe("Saúde pública e políticas");
  });
  it("especialidades e assuntos específicos ficam sem aspecto", () => {
    for (const t of ["Cirurgia", "Pediatria", "Artrite reumatoide AR", "COVID 19"]) expect(aspectoDaTag(t)).toBeNull();
  });
  it("lista os aspectos de uma questão na ordem fixa", () => {
    expect(aspectosDasTags(["Tratamento", "Cirurgia", "Etiologia"])).toEqual(["Tratamento", "Etiologia e fisiopatologia"]);
    expect(ASPECTOS).toHaveLength(10);
  });
});
