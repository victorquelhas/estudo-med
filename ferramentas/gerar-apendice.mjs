#!/usr/bin/env node
// Gera um apêndice do banco de questões (formato em src/questoes/apendice.ts) a partir do banco completo.
// Uso: node ferramentas/gerar-apendice.mjs --banco questoes.sqlite --saida ineditas-ia.sqlite \
//        --nome "Inéditas (IA)" --versao 2026-12-09 --onde "origem = 'claude'" [--descricao "..."]
// Questões sem codigo_ext ganham "ia:<id>" (o mesmo código que o banco completo deve usar).
import Database from "better-sqlite3";
import { existsSync, rmSync } from "node:fs";

const arg = (n, padrao) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : padrao; };
const origem = arg("banco"), saida = arg("saida"), nome = arg("nome"), versao = arg("versao", new Date().toISOString().slice(0, 10));
const onde = arg("onde", "origem = 'claude'"), descricao = arg("descricao", "");
if (!origem || !saida || !nome) { console.error("Faltam --banco, --saida ou --nome."); process.exit(1); }

const b = new Database(origem, { readonly: true });
if (existsSync(saida)) rmSync(saida);
const s = new Database(saida);
s.exec(`
  CREATE TABLE apendice_info (chave TEXT PRIMARY KEY, valor TEXT);
  CREATE TABLE questoes (id INTEGER PRIMARY KEY, codigo_ext TEXT NOT NULL UNIQUE, enunciado TEXT NOT NULL, tipo TEXT NOT NULL, gabarito TEXT,
    banca TEXT, ano INTEGER, area TEXT, tem_imagem INTEGER NOT NULL DEFAULT 0, origem TEXT NOT NULL, revisada INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE alternativas (questao_id INTEGER NOT NULL, letra TEXT NOT NULL, texto TEXT NOT NULL, PRIMARY KEY (questao_id, letra));
  CREATE TABLE questao_topicos (questao_id INTEGER NOT NULL, materia TEXT NOT NULL, topico TEXT NOT NULL, confianca TEXT);
  CREATE TABLE comentarios (questao_id INTEGER NOT NULL, autor TEXT NOT NULL, texto TEXT NOT NULL);
  CREATE TABLE questao_sementes (questao_id INTEGER NOT NULL, semente_codigo TEXT, semente_id INTEGER);
  CREATE TABLE verificacoes (questao_id INTEGER NOT NULL, metodo TEXT NOT NULL, resposta TEXT, concordou INTEGER NOT NULL, confianca TEXT, observacao TEXT);
  CREATE TABLE imagens (questao_id INTEGER NOT NULL, ordem INTEGER, local TEXT, mime TEXT, dados BLOB);
`);
const tem = (t) => !!b.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t);
const info = s.prepare("INSERT INTO apendice_info VALUES (?, ?)");
info.run("nome", nome); info.run("versao", versao); info.run("descricao", descricao); info.run("formato", "1");

const qs = b.prepare(`SELECT * FROM questoes WHERE ${onde} ORDER BY id`).all();
s.transaction(() => {
  for (const q of qs) {
    s.prepare("INSERT INTO questoes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(q.id, q.codigo_ext ?? `ia:${q.id}`, q.enunciado, q.tipo, q.gabarito, q.banca, q.ano, q.area, q.tem_imagem, q.origem, q.revisada);
    for (const a of b.prepare("SELECT letra, texto FROM alternativas WHERE questao_id = ?").all(q.id)) s.prepare("INSERT INTO alternativas VALUES (?, ?, ?)").run(q.id, a.letra, a.texto);
    for (const t of b.prepare("SELECT m.nome AS materia, t.nome AS topico, qt.confianca FROM questao_topicos qt JOIN topicos t ON t.id = qt.topico_id JOIN materias m ON m.id = t.materia_id WHERE qt.questao_id = ?").all(q.id))
      s.prepare("INSERT INTO questao_topicos VALUES (?, ?, ?, ?)").run(q.id, t.materia, t.topico, t.confianca);
    for (const c of b.prepare("SELECT autor, texto FROM comentarios WHERE questao_id = ? ORDER BY id").all(q.id)) s.prepare("INSERT INTO comentarios VALUES (?, ?, ?)").run(q.id, c.autor, c.texto);
    if (tem("questao_sementes")) for (const x of b.prepare("SELECT q.id, q.codigo_ext FROM questao_sementes qs JOIN questoes q ON q.id = qs.semente_id WHERE qs.questao_id = ?").all(q.id))
      s.prepare("INSERT INTO questao_sementes VALUES (?, ?, ?)").run(q.id, x.codigo_ext, x.id);
    if (tem("verificacoes")) for (const v of b.prepare("SELECT metodo, resposta, concordou, confianca, observacao FROM verificacoes WHERE questao_id = ?").all(q.id))
      s.prepare("INSERT INTO verificacoes VALUES (?, ?, ?, ?, ?, ?)").run(q.id, v.metodo, v.resposta, v.concordou, v.confianca, v.observacao);
    for (const i of b.prepare("SELECT ordem, local, mime, dados FROM imagens WHERE questao_id = ? AND dados IS NOT NULL").all(q.id))
      s.prepare("INSERT INTO imagens VALUES (?, ?, ?, ?, ?)").run(q.id, i.ordem, i.local, i.mime, i.dados);
  }
})();
s.exec("VACUUM");
console.log(`${qs.length} questões em ${saida}`);
