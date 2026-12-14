import { describe, expect, it } from "vitest";
import { alternarMateria, alternarTema, escolhaParaLista } from "../src/questoes/EscolhaDeTemas";

describe("escolha de matérias e temas no treino rápido", () => {
  it("marca a matéria inteira e desmarca", () => {
    expect(alternarMateria({}, 1)).toEqual({ 1: "toda" });
    expect(alternarMateria({ 1: [5] }, 1)).toEqual({});
  });
  it("temas soltos, de uma ou várias matérias; todos marcados viram a matéria inteira", () => {
    let e = alternarTema({}, 1, 10, [10, 11]);
    expect(e).toEqual({ 1: [10] });
    e = alternarTema(e, 2, 20, [20, 21, 22]);
    expect(escolhaParaLista(e)).toEqual([{ materiaId: 1, topicoIds: [10] }, { materiaId: 2, topicoIds: [20] }]);
    expect(alternarTema(e, 1, 11, [10, 11])[1]).toBe("toda");
    expect(alternarTema({ 1: "toda" }, 1, 10, [10, 11])).toEqual({ 1: [11] });
    expect(alternarTema({ 1: [10] }, 1, 10, [10, 11])).toEqual({});
  });
});
