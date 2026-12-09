import { imagensDoHtml } from "../src/flashcards/html";
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import initSqlJs from "sql.js";
import { midiasDoApkg, lerApkg } from "../src/anki/importar";
import { exportarApkg } from "../src/anki/exportar";
import * as f from "../src/db/flashcards";
import { bancoDeTeste } from "./banco-teste";

const SQL = await initSqlJs();
const FIX = (n: string) => new URL(`./fixtures/${n}`, import.meta.url);

describe("Anki", () => {
  for (const nome of ["anki-novo.apkg", "anki-antigo.apkg"]) {
    it(`lê ${nome} (feito pelo próprio Anki)`, () => {
      const notas = lerApkg(SQL, new Uint8Array(readFileSync(FIX(nome))));
      expect(notas).toHaveLength(2);
      const basico = notas.find((n) => !n.lacuna)!;
      const lacuna = notas.find((n) => n.lacuna)!;
      expect(basico).toMatchObject({ frente: "Droga da <b>FA</b>?", verso: "Anticoagular", baralho: "Medicina::Cardio", tags: "cardio" });
      expect(lacuna.frente).toContain("{{c2::eclâmpsia}}");
      expect(lacuna.verso).toBe("extra");
    });
  }

  it("importa no app (lacuna vira 2 cards) e não duplica ao importar de novo", async () => {
    const db = bancoDeTeste();
    const notas = lerApkg(SQL, new Uint8Array(readFileSync(FIX("anki-novo.apkg"))));
    expect(await f.importarNotasAnki(db, notas)).toMatchObject({ notas: 2, cards: 3, puladas: 0, baralhos: ["Medicina::Cardio"] });
    expect(await f.importarNotasAnki(db, notas)).toMatchObject({ notas: 0, puladas: 2 });
  });

  it("exporta .apkg que o app lê de volta (o Anki é conferido fora dos testes)", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "Obstetrícia");
    await f.criarCards(db, b, { frente: "Droga da eclâmpsia?", verso: "Sulfato de magnésio", tags: "go" });
    await f.criarCards(db, b, { frente: "{{c1::MgSO4}} previne {{c2::convulsão}}", verso: "Pritchard ou Zuspan" });
    const apkg = await exportarApkg(SQL, [{ nome: "Obstetrícia", cards: await f.listarCards(db, b) }]);
    if (existsSync("/tmp/anki")) writeFileSync("/tmp/anki/exportado.apkg", apkg);
    const notas = lerApkg(SQL, apkg);
    expect(notas).toHaveLength(2);
    expect(notas.map((n) => n.lacuna)).toEqual([false, true]);
    expect(notas[0]).toMatchObject({ frente: "Droga da eclâmpsia?", verso: "Sulfato de magnésio", baralho: "Obstetrícia", tags: "go" });
  });

  it("leva e traz as imagens dos cards no .apkg", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "Imagens");
    await f.criarCards(db, b, { frente: 'Qual o ritmo? <img src="ecg 1.png">', verso: "FA" });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 7]);
    const apkg = await exportarApkg(SQL, [{ nome: "Imagens", cards: await f.listarCards(db, b) }], new Date(), [{ nome: "ecg 1.png", bytes: png }]);
    expect(midiasDoApkg(apkg)).toEqual([{ nome: "ecg 1.png", bytes: png }]);
    expect(imagensDoHtml(lerApkg(SQL, apkg)[0].frente)).toEqual(["ecg 1.png"]);
  });
});
