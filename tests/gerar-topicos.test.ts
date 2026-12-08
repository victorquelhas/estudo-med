import { describe, expect, it } from "vitest";
// @ts-expect-error script em JS puro
import { limparNome } from "../scripts/gerar-topicos.mjs";

describe("limparNome", () => {
  it("tira extensão, sufixo de cópia e corrige nomes cortados", () => {
    expect(limparNome("Choque_1.pdf")).toBe("Choque");
    expect(limparNome("Fibrilação e Flutter Atria.pdf")).toBe("Fibrilação e Flutter Atrial");
    expect(limparNome("HAS  Parte I.pdf")).toBe("HAS Parte I");
  });
});
