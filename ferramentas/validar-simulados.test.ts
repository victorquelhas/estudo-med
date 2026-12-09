import { it } from "vitest";
import { existsSync } from "node:fs";
import { homedir } from "node:os";

// Roda só onde houver o banco instalado. Caminho: variável BANCO ou a pasta do app no Linux/Mac.
const BANCO = process.env.BANCO ?? [`${homedir()}/.config/med.estudo.app/questoes.db`, `${homedir()}/Library/Application Support/med.estudo.app/questoes.db`].find(existsSync) ?? "";
import BetterSqlite3 from "better-sqlite3";
import { listarCandidatas } from "../src/db/questoes";
import presets from "../src/db/presets-provas.json";
import type { PerfilProva } from "../src/simulado/perfil";
import { montarSimulado, pesosPorEspecialidade, grandeArea, provasCompletas, areaDaQuestao } from "../src/simulado/planejar";


const grande = (e: string) => grandeArea(e);

it.skipIf(!BANCO)("simulados x prova real mais recente", { timeout: 900000 }, async () => {
  const s = new BetterSqlite3(BANCO, { readonly: true });
  const db = { execute: async () => ({ rowsAffected: 0 }), select: async (q: string, p: unknown[] = []) => s.prepare(q).all(...p) } as never;
  const cands = await listarCandidatas(db);
  for (const p of (presets as { presets: PerfilProva[] }).presets) {
    const proprias = provasCompletas(p, cands, { anos: 4 });
    if (!proprias.length) { console.log(p.id, "sem questões próprias no banco"); continue; }
    const anosTodos = [...new Set(proprias.map((c) => c.ano ?? 0))].sort((a, b) => b - a);
    const Y = anosTodos[0];
    const reais = proprias.filter((c) => c.ano === Y);
    const dist = (xs: { especialidade: string }[], f: (e: string) => string) => { const m: Record<string, number> = {}; for (const x of xs) m[f(x.especialidade)] = (m[f(x.especialidade)] ?? 0) + 1 / xs.length; return m; };
    const tv = (a: Record<string, number>, b: Record<string, number>) => 0.5 * [...new Set([...Object.keys(a), ...Object.keys(b)])].reduce((s2, k) => s2 + Math.abs((a[k] ?? 0) - (b[k] ?? 0)), 0);
    const id = (e: string) => e;
    const pct = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}`).join(", ");
    // Base: a prova do ano anterior como "chute" para este ano (quanto a própria banca varia).
    const anterior = proprias.filter((c) => c.ano === anosTodos[1]);
    console.log(`\n${p.id} · prova ${Y}: ${reais.length} questões no banco; calibrado com ${anosTodos.slice(1, 4).join(", ")}`);
    const distA = (xs0: { area?: string | null; especialidade: string }[]) => { const xs = xs0.filter((x) => areaDaQuestao(x)); const m: Record<string, number> = {}; for (const x of xs) { const a = areaDaQuestao(x)!; m[a] = (m[a] ?? 0) + 1 / xs.length; } return m; };
    console.log("  real (área do banco):", pct(distA(reais)));
    console.log(`  variação natural (${anosTodos[1]} vs ${Y}): áreas ${(tv(distA(anterior), distA(reais)) * 100).toFixed(0)}% · especialidades ${(tv(dist(anterior.filter((r) => r.especialidade), id), dist(reais.filter((r) => r.especialidade), id)) * 100).toFixed(0)}%`);
    for (const [nome, calibrar] of [["só o guia", false], ["calibrado", { ateAno: Y - 1 }]] as const) {
      let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const sims: { especialidade: string; caminho: string }[] = [];
      const t0 = Date.now();
      for (let k = 0; k < 10; k++) sims.push(...montarSimulado(p, cands, { total: 100, aleatorio: rnd, calibrar }).questoes);
      const ms = (Date.now() - t0) / 10;
      const tR = dist(reais.filter((r) => r.especialidade).map((c) => ({ especialidade: c.caminho })), id), tS = dist(sims.map((c) => ({ especialidade: c.caminho })), id);
      const cob = Object.entries(tR).filter(([k]) => (tS[k] ?? 0) > 0).reduce((s2, [, v]) => s2 + v, 0);
      console.log(`  ${nome}: ${pct(dist(sims, grande))} · diferença áreas ${(tv(distA(reais), dist(sims, grande)) * 100).toFixed(0)}% · especialidades ${(tv(dist(reais.filter((r) => r.especialidade), id), dist(sims, id)) * 100).toFixed(0)}% · temas da prova cobertos ${(cob * 100).toFixed(0)}% · ${ms.toFixed(0)} ms/simulado`);
    }
    void pesosPorEspecialidade;
  }
});
