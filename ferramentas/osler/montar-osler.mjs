#!/usr/bin/env node
// Monta os flashcards Osler dentro do banco de questões (questoes.sqlite), já classificados
// nos temas das questões. O app lê daí quando o usuário marca "usar flashcards Osler pré-feitos".
//
//   node ferramentas/osler/montar-osler.mjs "<Osler.apkg ou collection.anki21b>" "<questoes.sqlite>" [--midia] [--lado-max 1000]
//
// Com --midia, as imagens usadas pelos cards entram na tabela osler_midia, reduzidas
// (WebP, lado maior até 1000 px; GIF animado vira WebP animado) com o ImageMagick ou o ffmpeg.
// Nada do baralho original é alterado. O relatório vai para a saída padrão.
import Database from "better-sqlite3";
import { abrirApkg, imagensDoHtml, mimeDosBytes } from "./apkg.mjs";
import { classificarTodas, pontuar } from "./classificar.mjs";
import { REGRAS, TEMAS_NOVOS } from "./mapa-baralhos.mjs";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const opcoesComValor = new Set(["--lado-max"].map((f) => valor(f)).filter(Boolean));
const [fonte, bancoCaminho] = args.filter((a) => !a.startsWith("--") && !opcoesComValor.has(a));
const ladoMax = Number(valor("--lado-max")) || 1000;
if (!fonte || !bancoCaminho) {
  console.error('Uso: node ferramentas/osler/montar-osler.mjs "<Osler.apkg>" "<questoes.sqlite>" [--midia]');
  process.exit(1);
}
const apkg = abrirApkg(fonte);

// ---------- principal ----------
const { notas, modelos } = apkg.notas();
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
  const insM = banco.prepare("INSERT OR REPLACE INTO osler_midia (nome, mime, dados) VALUES (?, ?, ?)");
  let lote = [];
  const gravar = () => { banco.transaction(() => { for (const m of lote) insM.run(m.nome, mimeDosBytes(m.bytes, m.nome), m.bytes); })(); lote = []; };
  const n = apkg.imagens([...usadas].filter((x) => !ja.has(x)), ladoMax, (m) => { lote.push(m); if (lote.length >= 300) gravar(); },
    (f, t) => process.stdout.write(`\r  imagens: ${f}/${t}`));
  process.stdout.write("\n");
  gravar();
  console.log(`${usadas.size} imagens usadas nos cards; ${n} guardadas agora.`);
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
apkg.limpar();
