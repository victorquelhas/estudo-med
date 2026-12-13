import { describe, expect, it } from "vitest";
import { lerUltimaRelease, partesDaVersao, versaoMaior } from "../src/atualizacao/versao";

describe("versão do app", () => {
  it("compara versões", () => {
    expect(partesDaVersao("v0.1.42")).toEqual([0, 1, 42]);
    expect(partesDaVersao("abc")).toBeNull();
    expect(versaoMaior("0.1.10", "0.1.9")).toBe(true);
    expect(versaoMaior("v0.2.0", "0.1.99")).toBe(true);
    expect(versaoMaior("0.1.9", "0.1.9")).toBe(false);
    expect(versaoMaior("0.1.8", "0.1.9")).toBe(false);
    expect(versaoMaior("lixo", "0.1.9")).toBe(false);
  });

  it("lê a última release do GitHub", () => {
    expect(lerUltimaRelease(JSON.stringify({ tag_name: "v0.1.12", html_url: "https://github.com/x/y/releases/tag/v0.1.12" })))
      .toEqual({ versao: "0.1.12", pagina: "https://github.com/x/y/releases/tag/v0.1.12" });
    expect(lerUltimaRelease(JSON.stringify({ tag_name: "v0.1.12", draft: true }))).toBeNull();
    expect(lerUltimaRelease("<html>")).toBeNull();
  });
});
