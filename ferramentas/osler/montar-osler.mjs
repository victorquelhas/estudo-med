#!/usr/bin/env node
// Monta os flashcards Osler dentro do banco de questões (questoes.sqlite), já classificados
// nos temas das questões. O app lê daí quando o usuário marca "usar flashcards Osler pré-feitos".
//
//   node ferramentas/osler/montar-osler.mjs "<Osler.apkg ou collection.anki21b>" "<questoes.sqlite>" [--midia] [--lado-max 1200]
//
// Com --midia, as imagens usadas pelos cards entram na tabela osler_midia, reduzidas
// (lado maior até 1200 px, JPEG) com o ImageMagick (convert) ou, no Mac, com o sips.
// Nada do baralho original é alterado. O relatório vai para a saída padrão.
import Database from "better-sqlite3";
import { decompress } from "fzstd";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classificarTodas, pontuar } from "./classificar.mjs";
import { REGRAS, TEMAS_NOVOS } from "./mapa-baralhos.mjs";

const ZSTD = [0x28, 0xb5, 0x2f, 0xfd];
const ehZstd = (b) => ZSTD.every((x, i) => b[i] === x);

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const [fonte, bancoCaminho] = args.filter((a) => !a.startsWith("--") && !/^\d+$/.test(a));
const ladoMax = Number(args[args.indexOf("--lado-max") + 1]) || 1200;
if (!fonte || !bancoCaminho) {
  console.error('Uso: node ferramentas/osler/montar-osler.mjs "<Osler.apkg>" "<questoes.sqlite>" [--midia]');
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), "osler-"));
const unzip = (...a) => execFileSync("unzip", ["-o", "-q", fonte, ...a, "-d", tmp], { stdio: "pipe" });
const noZip = (nome) => { try { unzip(nome); return readFileSync(join(tmp, nome)); } catch { return null; } };

/** Abre a coleção (formato novo ou antigo) num SQLite em memória sem a collation "unicase". */
function abrirColecao() {
  let bytes;
  if (/\.(apkg|colpkg|zip)$/i.test(fonte)) bytes = noZip("collection.anki21b") ?? noZip("collection.anki21") ?? noZip("collection.anki2");
  else bytes = readFileSync(fonte);
  if (!bytes) throw new Error("Não achei a coleção dentro do arquivo.");
  if (ehZstd(bytes)) bytes = Buffer.from(decompress(bytes));
  const arq = join(tmp, "colecao.sqlite");
  writeFileSync(arq, bytes);
  const db = new Database(arq);
  db.unsafeMode(true);
  db.pragma("writable_schema = ON");
  db.prepare("UPDATE sqlite_master SET sql = replace(sql, 'COLLATE unicase', '') WHERE sql LIKE '%unicase%'").run();
  db.pragma("writable_schema = OFF");
  db.close();
  return new Database(arq, { readonly: true });
}

function lerNotas(col) {
  const existe = (t) => col.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name=?").get(t).n > 0;
  const modelos = new Map();
  const baralhos = new Map();
  if (existe("notetypes")) {
    const campos = col.prepare("SELECT ntid, ord, name FROM fields ORDER BY ntid, ord").all();
    const lacuna = new Set(col.prepare("SELECT ntid, CAST(config AS TEXT) AS cfg FROM templates").all().filter((t) => /cloze:/.test(t.cfg)).map((t) => t.ntid));
    for (const n of col.prepare("SELECT id, name FROM notetypes").all())
      modelos.set(n.id, { nome: n.name, lacuna: lacuna.has(n.id) || /cloze|omiss/i.test(n.name), campos: campos.filter((c) => c.ntid === n.id).map((c) => c.name) });
    for (const d of col.prepare("SELECT id, name FROM decks").all()) baralhos.set(d.id, d.name.split("\x1f").join("::"));
  } else {
    const c = col.prepare("SELECT models, decks FROM col").get();
    for (const m of Object.values(JSON.parse(c.models))) modelos.set(Number(m.id), { nome: m.name, lacuna: m.type === 1, campos: m.flds.map((f) => f.name) });
    for (const d of Object.values(JSON.parse(c.decks))) baralhos.set(Number(d.id), d.name);
  }
  const notas = col.prepare("SELECT n.id, n.guid, n.mid, n.tags, n.flds, (SELECT did FROM cards c WHERE c.nid = n.id ORDER BY ord LIMIT 1) AS did FROM notes n ORDER BY n.id").all();
  return {
    modelos,
    notas: notas.map((n) => {
      const campos = n.flds.split("\x1f");
      const m = modelos.get(n.mid);
      const lacuna = (m?.lacuna ?? false) || /\{\{c\d+::/.test(campos[0] ?? "");
      return {
        guid: n.guid, modelo: m?.nome ?? "", baralho: baralhos.get(n.did) ?? "Osler",
        frente: campos[0] ?? "", verso: campos.slice(1).filter((x) => x.trim()).join("<br>"),
        tags: n.tags.trim(), lacuna,
      };
    }).filter((n) => n.frente.trim() || n.verso.trim()),
  };
}

const imagensDoHtml = (h) => [...String(h).matchAll(/<img[^>]*src=["']?([^"'>]+)["']?/gi)].map((m) => decodeURIComponent(m[1])).filter((s) => !/^(https?:|data:)/i.test(s));

/** Índice de mídia: JSON no formato antigo; protobuf (zstd) no novo. */
function indiceDeMidia() {
  let b = noZip("media");
  if (!b) return {};
  if (ehZstd(b)) {
    b = decompress(b);
    const nomes = []; let i = 0;
    const varint = () => { let v = 0, m = 1; for (;;) { const x = b[i++]; v += (x & 0x7f) * m; if (x < 0x80) return v; m *= 128; } };
    while (i < b.length) {
      const k = varint(), t = k & 7;
      if (t !== 2) { if (t === 0) varint(); else if (t === 5) i += 4; else if (t === 1) i += 8; else break; continue; }
      const fim = i + varint(); let nome = "";
      if ((k >> 3) === 1) while (i < fim) {
        const k2 = varint(), t2 = k2 & 7;
        if (t2 === 2) { const n = varint(); if ((k2 >> 3) === 1) nome = Buffer.from(b.subarray(i, i + n)).toString("utf8"); i += n; }
        else if (t2 === 0) varint(); else if (t2 === 5) i += 4; else if (t2 === 1) i += 8; else break;
      }
      nomes.push(nome); i = fim;
    }
    return Object.fromEntries(nomes.map((n, k) => [String(k), n]).filter(([, n]) => n));
  }
  return JSON.parse(Buffer.from(b).toString("utf8"));
}

function reduzir(arquivo) {
  const saida = `${arquivo}.jpg`;
  try { execFileSync("convert", [arquivo + "[0]", "-resize", `${ladoMax}x${ladoMax}>`, "-strip", "-quality", "72", "-background", "white", "-flatten", saida], { stdio: "pipe" }); return readFileSync(saida); } catch { /* sem ImageMagick */ }
  try { execFileSync("sips", ["-Z", String(ladoMax), "-s", "format", "jpeg", "-s", "formatOptions", "72", arquivo, "--out", saida], { stdio: "pipe" }); return readFileSync(saida); } catch { /* sem sips */ }
  return null;
}

// ---------- principal ----------
const col = abrirColecao();
const { notas, modelos } = lerNotas(col);
col.close();
console.log(`${notas.length} notas lidas (${[...modelos.values()].map((m) => m.nome).join(", ")}).`);

const banco = new Database(bancoCaminho);

// Temas novos que o Osler cobre e o banco não tinha (não duplica se já existirem).
let criados = 0;
banco.transaction(() => {
  for (const [materia, temas] of Object.entries(TEMAS_NOVOS)) {
    banco.prepare("INSERT OR IGNORE INTO materias (nome) VALUES (?)").run(materia);
    const { id } = banco.prepare("SELECT id FROM materias WHERE nome = ?").get(materia);
    for (const t of temas) criados += banco.prepare("INSERT OR IGNORE INTO topicos (materia_id, nome) VALUES (?, ?)").run(id, t).changes;
  }
})();
if (criados) console.log(`${criados} temas novos criados no banco.`);

// Toda regra precisa apontar para um tema que existe (um nome errado passaria em silêncio).
const existe = banco.prepare("SELECT 1 FROM topicos t JOIN materias m ON m.id = t.materia_id WHERE m.nome = ? AND t.nome = ?");
const faltando = REGRAS.flatMap(([, m, t]) => (t ? [t].flat() : []).filter((x) => !existe.get(m, x)).map((x) => `${m} › ${x}`));
if (faltando.length) { console.error("Regras com tema que não existe no banco:", faltando); process.exit(1); }

console.time("classificação");
const { resultado, modelo } = classificarTodas(notas, banco);
console.timeEnd("classificação");
const porTema = new Map(), porConf = new Map(), semTemaBaralho = new Map();
const linhas = notas.map((n, i) => {
  const c = resultado[i];
  porConf.set(c.confianca, (porConf.get(c.confianca) ?? 0) + 1);
  if (c.topicoId) porTema.set(c.topicoId, (porTema.get(c.topicoId) ?? 0) + 1);
  else semTemaBaralho.set(n.baralho, (semTemaBaralho.get(n.baralho) ?? 0) + 1);
  return { ...n, ...c };
});

// Questões dos temas novos: uma questão cuja especialidade ganhou temas novos passa a um tema novo
// quando o texto dela fica claramente mais perto dele do que dos temas antigos. As ligações das
// planilhas da Estratégia ("arquivo", "tag", "manual") ficam; as automáticas daquela especialidade saem.
const novos = new Set();
for (const [materia, temas] of Object.entries(TEMAS_NOVOS)) for (const t of temas) {
  const r = banco.prepare("SELECT t.id FROM topicos t JOIN materias m ON m.id = t.materia_id WHERE m.nome = ? AND t.nome = ?").get(materia, t);
  if (r) novos.add(r.id);
}
const materiasComNovos = new Set(modelo.temas.filter((t) => novos.has(t.id)).map((t) => t.materia));
const questoes = banco.prepare(`SELECT q.id, q.enunciado, m.nome AS materia, group_concat(qt.topico_id || ':' || qt.confianca) AS ligacoes
    FROM questoes q JOIN questao_topicos qt ON qt.questao_id = q.id JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id
   GROUP BY q.id, m.id`).all().filter((q) => materiasComNovos.has(q.materia));
// Questões que o banco ainda não ligou a tema nenhum concorrem entre todos os temas.
const soltas = banco.prepare("SELECT q.id, q.enunciado, NULL AS materia, '' AS ligacoes FROM questoes q WHERE NOT EXISTS (SELECT 1 FROM questao_topicos x WHERE x.questao_id = q.id)").all();
const ligar = banco.prepare("INSERT OR IGNORE INTO questao_topicos (questao_id, topico_id, confianca, margem) VALUES (?, ?, 'similaridade', ?)");
const desligar = banco.prepare("DELETE FROM questao_topicos WHERE questao_id = ? AND topico_id = ? AND confianca IN ('automatica','similaridade')");
const alt = banco.prepare("SELECT group_concat(texto, ' ') AS t FROM alternativas WHERE questao_id = ?");
const redistribuidas = new Map();
banco.transaction(() => {
  for (const q of [...questoes, ...soltas]) {
    const concorrem = q.materia ? modelo.temas.filter((t) => t.materia === q.materia) : modelo.temas;
    const [p, seg] = pontuar(`${q.enunciado} ${alt.get(q.id)?.t ?? ""}`, modelo, concorrem);
    const margem = p ? p.s - (seg?.s ?? 0) : 0;
    if (!p || !novos.has(p.t.id) || p.s < 0.08 || margem < 0.015) continue;
    ligar.run(q.id, p.t.id, Number(margem.toFixed(4)));
    for (const l of q.ligacoes.split(",").filter(Boolean)) { const [id] = l.split(":"); if (Number(id) !== p.t.id) desligar.run(q.id, Number(id)); }
    redistribuidas.set(p.t.id, (redistribuidas.get(p.t.id) ?? 0) + 1);
  }
})();

banco.exec(`
  DROP TABLE IF EXISTS osler_notas;
  CREATE TABLE osler_notas (
    guid       TEXT PRIMARY KEY,           -- guid da nota no Anki (mantido)
    frente     TEXT NOT NULL,
    verso      TEXT NOT NULL DEFAULT '',
    lacuna     INTEGER NOT NULL DEFAULT 0,
    tags       TEXT NOT NULL DEFAULT '',   -- tags originais do Osler
    baralho    TEXT NOT NULL DEFAULT '',   -- caminho do baralho no Osler
    materia    TEXT,                       -- especialidade do banco (materias.nome)
    topico_id  INTEGER REFERENCES topicos(id),
    confianca  TEXT NOT NULL,              -- tag | texto | manual | sem_tema
    margem     REAL
  );
  CREATE INDEX ix_osler_topico ON osler_notas(topico_id);
  CREATE TABLE IF NOT EXISTS osler_midia (nome TEXT PRIMARY KEY, mime TEXT NOT NULL, dados BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS osler_info (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
`);
const ins = banco.prepare("INSERT OR REPLACE INTO osler_notas (guid, frente, verso, lacuna, tags, baralho, materia, topico_id, confianca, margem) VALUES (?,?,?,?,?,?,?,?,?,?)");
banco.transaction(() => { for (const l of linhas) ins.run(l.guid, l.frente, l.verso, l.lacuna ? 1 : 0, l.tags, l.baralho, l.materia, l.topicoId, l.confianca, l.margem); })();

if (flags.has("--midia")) {
  const usadas = new Set(linhas.flatMap((l) => [...imagensDoHtml(l.frente), ...imagensDoHtml(l.verso)]));
  const ja = new Set(banco.prepare("SELECT nome FROM osler_midia").all().map((r) => r.nome));
  const indice = Object.entries(indiceDeMidia()).filter(([, nome]) => usadas.has(nome) && !ja.has(nome));
  console.log(`${usadas.size} imagens usadas nos cards; ${indice.length} a guardar.`);
  const insM = banco.prepare("INSERT OR REPLACE INTO osler_midia (nome, mime, dados) VALUES (?, ?, ?)");
  for (let i = 0; i < indice.length; i += 300) {
    const lote = indice.slice(i, i + 300);
    try { unzip(...lote.map(([k]) => k)); } catch { /* algum arquivo faltando: segue com os outros */ }
    banco.transaction(() => {
      for (const [k, nome] of lote) {
        const arq = join(tmp, k);
        if (!existsSync(arq)) continue;
        let b = readFileSync(arq);
        if (ehZstd(b)) { b = Buffer.from(decompress(b)); writeFileSync(arq, b); }
        const svg = /\.svg$/i.test(nome);
        const menor = svg ? null : reduzir(arq);
        if (menor && menor.length < b.length) insM.run(nome, "image/jpeg", menor);
        else insM.run(nome, svg ? "image/svg+xml" : /\.png$/i.test(nome) ? "image/png" : /\.gif$/i.test(nome) ? "image/gif" : /\.webp$/i.test(nome) ? "image/webp" : "image/jpeg", b);
        rmSync(arq, { force: true }); rmSync(`${arq}.jpg`, { force: true });
      }
    })();
    process.stdout.write(`\r  imagens: ${Math.min(i + 300, indice.length)}/${indice.length}`);
  }
  console.log();
}
banco.prepare("INSERT OR REPLACE INTO osler_info (chave, valor) VALUES ('montado_em', ?), ('fonte', ?), ('notas', ?)").run(new Date().toISOString(), fonte.split(/[\\/]/).pop(), String(banco.prepare("SELECT COUNT(*) AS n FROM osler_notas").get().n));

// ---------- relatório ----------
const nomes = new Map(modelo.temas.map((t) => [t.id, `${t.materia} › ${t.nome}`]));
console.log("Classificação:", Object.fromEntries(porConf));
console.log("Temas com mais cards:");
for (const [id, n] of [...porTema].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${String(n).padStart(6)}  ${nomes.get(id)}`);
console.log(`Temas sem nenhum card: ${modelo.temas.filter((t) => !porTema.has(t.id)).length} de ${modelo.temas.length}`);
console.log("Questões levadas aos temas novos:");
for (const [id, n] of [...redistribuidas].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(6)}  ${nomes.get(id)}`);
console.log("Baralhos com mais notas sem tema:");
for (const [t, n] of [...semTemaBaralho].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${String(n).padStart(6)}  ${t}`);
banco.close();
rmSync(tmp, { recursive: true, force: true });
