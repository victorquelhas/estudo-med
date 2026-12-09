import { describe, expect, it } from "vitest";
import { ehMaisNova, idDoDrive, lerVersao, linkDireto } from "../src/questoes/atualizar";

describe("atualização do banco", () => {
  it("transforma links do Drive em download direto", () => {
    const id = "1TOBr40PWI8FC-SF289dy6bchGaMo5Ft2";
    for (const u of [`https://drive.google.com/file/d/${id}/view?usp=sharing`, `https://drive.google.com/open?id=${id}`, `https://drive.google.com/uc?id=${id}&export=download`]) {
      expect(idDoDrive(u)).toBe(id);
      expect(linkDireto(u)).toBe(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`);
    }
    const gh = "https://github.com/x/y/releases/latest/download/questoes.sqlite";
    expect(linkDireto(` ${gh} `)).toBe(gh);
    expect(idDoDrive("não é link")).toBeNull();
  });

  it("lê a versão e compara", () => {
    expect(lerVersao("﻿\n 2026-12-09 \nnotas")).toBe("2026-12-09");
    expect(lerVersao("<!DOCTYPE html><html>")).toBeNull();
    expect(ehMaisNova("2026-12-10", "2026-12-09")).toBe(true);
    expect(ehMaisNova("2026-12-10", "2026-12-9")).toBe(true);
    expect(ehMaisNova("2026-12-09", "2026-12-09")).toBe(false);
    expect(ehMaisNova("2026-11-30", "2026-12-01")).toBe(false);
    expect(ehMaisNova("v2", null)).toBe(true);
  });
});
