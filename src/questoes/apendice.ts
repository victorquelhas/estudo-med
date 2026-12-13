/**
 * Apêndices do banco de questões: arquivos .sqlite pequenos, com questões extras (por exemplo as
 * inéditas geradas por IA), que se somam ao banco instalado sem substituí-lo. O progresso do usuário
 * (tentativas, flashcards) fica no estudo.db e não é tocado; as questões que o usuário importou e as
 * correções que fez no banco também continuam.
 *
 * Formato (versão 1) do arquivo do apêndice:
 *   apendice_info(chave, valor)                — nome, versao, descricao
 *   questoes(id, codigo_ext NOT NULL, enunciado, tipo, gabarito, banca, ano, area, tem_imagem, origem, revisada)
 *   alternativas(questao_id, letra, texto)
 *   questao_topicos(questao_id, materia, topico, confianca)   — por nome, como no banco principal
 *   comentarios(questao_id, autor, texto)
 *   questao_sementes(questao_id, semente_codigo, semente_id)   — a questão real de origem, pelo código
 *   verificacoes(questao_id, metodo, resposta, concordou, confianca, observacao)   — opcional
 *   imagens(questao_id, ordem, local, mime, dados BLOB)        — opcional
 * O codigo_ext é estável (ex.: "ia:46505"): é ele que liga as tentativas e os cards à questão.
 */
import type { Database as SqlJsDb } from "sql.js";
import type { Db } from "../db/tipos";
import { acharDuplicada } from "../db/questoes";

export interface QuestaoApendice {
  codigo: string; enunciado: string; tipo: string; gabarito: string | null; banca: string | null; ano: number | null;
  area: string | null; temImagem: number; origem: string; revisada: number;
  alternativas: { letra: string; texto: string }[];
  topicos: { materia: string; topico: string; confianca: string }[];
  comentarios: { autor: string; texto: string; tipo?: string | null; fonteTitulo?: string | null; fonteUrl?: string | null; fonteConsultada?: number | null }[];
  sementes: { codigo: string | null; id: number | null }[];
  verificacoes: { metodo: string; resposta: string | null; concordou: number; confianca: string | null; observacao: string | null }[];
  imagens: { ordem: number | null; local: string; mime: string; base64: string }[];
}
/** Grava um comentário; a fonte só vai se o banco já tiver as colunas (bancos antigos não têm). */
async function inserirComentario(banco: Db, id: number, c: QuestaoApendice["comentarios"][number]) {
  const autor = AUTORES.has(c.autor) ? c.autor : "web";
  if (c.fonteTitulo || c.fonteUrl) {
    const ok = await banco.execute("INSERT INTO comentarios (questao_id, autor, texto, tipo, fonte_titulo, fonte_url, fonte_consultada) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [id, autor, c.texto, c.tipo ?? null, c.fonteTitulo ?? null, c.fonteUrl ?? null, c.fonteConsultada ?? null]).then(() => true, () => false);
    if (ok) return;
  }
  await banco.execute("INSERT INTO comentarios (questao_id, autor, texto) VALUES (?, ?, ?)", [id, autor, c.texto]);
}

export interface Apendice { nome: string; versao: string; descricao: string; questoes: QuestaoApendice[] }

function linhas<T>(db: SqlJsDb, sql: string): T[] {
  let r;
  try { r = db.exec(sql); } catch { return []; } // tabela opcional ausente
  if (!r.length) return [];
  const { columns, values } = r[0];
  return values.map((v) => Object.fromEntries(columns.map((c, i) => [c, v[i]])) as T);
}

const paraBase64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const deBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Lê um arquivo de apêndice já aberto no sql.js. */
export function lerApendice(db: SqlJsDb): Apendice {
  const info = Object.fromEntries(linhas<{ chave: string; valor: string }>(db, "SELECT chave, valor FROM apendice_info").map((x) => [x.chave, x.valor]));
  if (!info.nome) throw new Error("Este arquivo não é um apêndice do banco de questões (falta a tabela apendice_info).");
  const qs = linhas<{ id: number; codigo_ext: string | null; enunciado: string; tipo: string; gabarito: string | null; banca: string | null; ano: number | null; area: string | null; tem_imagem: number | null; origem: string | null; revisada: number | null }>(
    db, "SELECT id, codigo_ext, enunciado, tipo, gabarito, banca, ano, area, tem_imagem, origem, revisada FROM questoes ORDER BY id");
  const porQuestao = <T extends { questao_id: number }>(sql: string) => {
    const m = new Map<number, T[]>();
    for (const l of linhas<T>(db, sql)) m.set(l.questao_id, [...(m.get(l.questao_id) ?? []), l]);
    return m;
  };
  const alts = porQuestao<{ questao_id: number; letra: string; texto: string }>("SELECT questao_id, letra, texto FROM alternativas ORDER BY questao_id, letra");
  const tops = porQuestao<{ questao_id: number; materia: string; topico: string; confianca: string | null }>("SELECT questao_id, materia, topico, confianca FROM questao_topicos");
  type LinhaCom = { questao_id: number; autor: string; texto: string; tipo?: string | null; fonte_titulo?: string | null; fonte_url?: string | null; fonte_consultada?: number | null };
  const colsCom = new Set(linhas<{ name: string }>(db, "PRAGMA table_info(comentarios)").map((c) => c.name));
  const coms = porQuestao<LinhaCom>(colsCom.has("fonte_url")
    ? "SELECT questao_id, autor, texto, tipo, fonte_titulo, fonte_url, fonte_consultada FROM comentarios ORDER BY rowid"
    : "SELECT questao_id, autor, texto FROM comentarios ORDER BY rowid");
  const sems = porQuestao<{ questao_id: number; semente_codigo: string | null; semente_id: number | null }>("SELECT questao_id, semente_codigo, semente_id FROM questao_sementes");
  const vers = porQuestao<{ questao_id: number; metodo: string; resposta: string | null; concordou: number; confianca: string | null; observacao: string | null }>("SELECT questao_id, metodo, resposta, concordou, confianca, observacao FROM verificacoes");
  const imgs = porQuestao<{ questao_id: number; ordem: number | null; local: string | null; mime: string | null; dados: Uint8Array | null }>("SELECT questao_id, ordem, local, mime, dados FROM imagens ORDER BY questao_id, ordem");
  return {
    nome: info.nome, versao: info.versao ?? "1", descricao: info.descricao ?? "",
    questoes: qs.map((q) => {
      if (!q.codigo_ext) throw new Error(`A questão ${q.id} do apêndice não tem codigo_ext.`);
      return {
        codigo: q.codigo_ext, enunciado: q.enunciado, tipo: q.tipo, gabarito: q.gabarito, banca: q.banca, ano: q.ano, area: q.area,
        temImagem: q.tem_imagem ?? 0, origem: q.origem ?? "usuario", revisada: q.revisada ?? 0,
        alternativas: (alts.get(q.id) ?? []).map(({ letra, texto }) => ({ letra, texto })),
        topicos: (tops.get(q.id) ?? []).map(({ materia, topico, confianca }) => ({ materia, topico, confianca: confianca ?? "manual" })),
        comentarios: (coms.get(q.id) ?? []).map((c) => ({ autor: c.autor, texto: c.texto, ...(c.fonte_titulo || c.fonte_url ? { tipo: c.tipo ?? null, fonteTitulo: c.fonte_titulo ?? null, fonteUrl: c.fonte_url ?? null, fonteConsultada: c.fonte_consultada ?? null } : {}) })),
        sementes: (sems.get(q.id) ?? []).map((s) => ({ codigo: s.semente_codigo, id: s.semente_id })),
        verificacoes: (vers.get(q.id) ?? []).map(({ questao_id: _, ...v }) => v),
        imagens: (imgs.get(q.id) ?? []).filter((i) => i.dados).map((i) => ({ ordem: i.ordem, local: i.local ?? "enunciado", mime: i.mime ?? "image/png", base64: paraBase64(i.dados!) })),
      };
    }),
  };
}

/** Garante as tabelas que o apêndice usa (bancos antigos não têm todas). */
async function prepararBanco(banco: Db) {
  await banco.execute(`CREATE TABLE IF NOT EXISTS questao_sementes (questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
    semente_id INTEGER NOT NULL REFERENCES questoes(id), PRIMARY KEY (questao_id, semente_id))`);
  await banco.execute(`CREATE TABLE IF NOT EXISTS verificacoes (questao_id INTEGER NOT NULL REFERENCES questoes(id) ON DELETE CASCADE,
    metodo TEXT NOT NULL, resposta TEXT, concordou INTEGER NOT NULL, confianca TEXT, observacao TEXT, feita_em TEXT NOT NULL DEFAULT (datetime('now')))`);
  await banco.execute(`CREATE TABLE IF NOT EXISTS apendices (nome TEXT NOT NULL, versao TEXT NOT NULL, descricao TEXT, questoes INTEGER NOT NULL,
    aplicado_em TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (nome, versao))`);
}

/** Apêndices já somados a este banco. */
export async function apendicesDoBanco(banco: Db): Promise<{ nome: string; versao: string; descricao: string | null; questoes: number }[]> {
  return banco.select<{ nome: string; versao: string; descricao: string | null; questoes: number }>("SELECT nome, versao, descricao, questoes FROM apendices ORDER BY aplicado_em").catch(() => []);
}

async function idDoTopico(banco: Db, materia: string, topico: string): Promise<number> {
  await banco.execute("INSERT OR IGNORE INTO materias (nome) VALUES (?)", [materia]);
  const [{ id: m }] = await banco.select<{ id: number }>("SELECT id FROM materias WHERE nome = ?", [materia]);
  await banco.execute("INSERT OR IGNORE INTO topicos (materia_id, nome) VALUES (?, ?)", [m, topico]);
  const [{ id }] = await banco.select<{ id: number }>("SELECT id FROM topicos WHERE materia_id = ? AND nome = ?", [m, topico]);
  return id;
}

/** Liga a inédita às questões reais de origem: pelo código; sem código (questão da web), pelo id. */
async function ligarSementes(banco: Db, id: number, sementes: QuestaoApendice["sementes"]) {
  for (const s of sementes) {
    const [alvo] = s.codigo
      ? await banco.select<{ id: number }>("SELECT id FROM questoes WHERE codigo_ext = ?", [s.codigo])
      : s.id ? await banco.select<{ id: number }>("SELECT id FROM questoes WHERE id = ?", [s.id]) : [];
    if (alvo && alvo.id !== id) await banco.execute("INSERT OR IGNORE INTO questao_sementes (questao_id, semente_id) VALUES (?, ?)", [id, alvo.id]);
  }
}

const CONFIANCAS = new Set(["arquivo", "tag", "manual", "claude", "similaridade", "automatica"]);
const AUTORES = new Set(["usuario", "claude", "web"]);

/**
 * Soma o apêndice ao banco. Questões que já existem (mesmo código ou mesmo enunciado) ficam como estão.
 * Pode rodar de novo sem duplicar nada.
 */
export async function aplicarApendice(banco: Db, a: Apendice): Promise<{ novas: number; jaExistiam: number }> {
  await prepararBanco(banco);
  const assinatura = `apendice:${a.nome}:${a.versao}`;
  await banco.execute("INSERT OR IGNORE INTO fontes (tipo, arquivo, sha256) VALUES ('usuario', ?, ?)", [`apendice:${a.nome}`, assinatura]);
  const [{ id: fonte }] = await banco.select<{ id: number }>("SELECT id FROM fontes WHERE sha256 = ?", [assinatura]);
  const colsImg = new Set((await banco.select<{ name: string }>("PRAGMA table_info(imagens)").catch(() => [])).map((c) => c.name));
  let novas = 0, jaExistiam = 0;
  for (const [n, q] of a.questoes.entries()) {
    const [mesmo] = await banco.select<{ id: number }>("SELECT id FROM questoes WHERE codigo_ext = ?", [q.codigo]);
    if (mesmo) {
      // Versão nova do mesmo apêndice: atualiza as sementes (o resto da questão fica como está).
      if (q.sementes.length) {
        await banco.execute("DELETE FROM questao_sementes WHERE questao_id = ?", [mesmo.id]);
        await ligarSementes(banco, mesmo.id, q.sementes);
      }
      jaExistiam++; continue;
    }
    if (await acharDuplicada(banco, { enunciado: q.enunciado, codigoExt: q.codigo })) { jaExistiam++; continue; }
    await banco.execute(
      "INSERT INTO questoes (codigo_ext, enunciado, tipo, gabarito, banca, ano, area, tem_imagem, origem, revisada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [q.codigo, q.enunciado, q.tipo, q.gabarito, q.banca, q.ano, q.area, q.imagens.length ? 1 : q.temImagem, q.origem, q.revisada],
    );
    const [{ id }] = await banco.select<{ id: number }>("SELECT id FROM questoes WHERE codigo_ext = ?", [q.codigo]);
    for (const x of q.alternativas) await banco.execute("INSERT OR REPLACE INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)", [id, x.letra, x.texto]);
    for (const t of q.topicos) {
      await banco.execute("INSERT OR IGNORE INTO questao_topicos (questao_id, topico_id, confianca) VALUES (?, ?, ?)",
        [id, await idDoTopico(banco, t.materia, t.topico), CONFIANCAS.has(t.confianca) ? t.confianca : "manual"]);
    }
    for (const c of q.comentarios) await inserirComentario(banco, id, c);
    await ligarSementes(banco, id, q.sementes);
    for (const v of q.verificacoes) await banco.execute("INSERT INTO verificacoes (questao_id, metodo, resposta, concordou, confianca, observacao) VALUES (?, ?, ?, ?, ?, ?)", [id, v.metodo, v.resposta, v.concordou, v.confianca, v.observacao]);
    if (colsImg.has("dados")) {
      for (const [k, img] of q.imagens.entries()) {
        await banco.execute("INSERT INTO imagens (questao_id, fonte_id, pagina, ordem, local, mime, dados) VALUES (?, ?, 0, ?, ?, ?, ?)",
          [id, fonte, img.ordem ?? k, img.local, img.mime, deBase64(img.base64)]);
      }
    }
    await banco.execute("INSERT OR IGNORE INTO questao_fontes (questao_id, fonte_id, numero) VALUES (?, ?, ?)", [id, fonte, n + 1]);
    await banco.execute("INSERT INTO questoes_fts (rowid, enunciado, alternativas, tags) VALUES (?, ?, ?, '')", [id, q.enunciado, q.alternativas.map((x) => x.texto).join(" ")]).catch(() => undefined);
    novas++;
  }
  await banco.execute("INSERT OR REPLACE INTO apendices (nome, versao, descricao, questoes) VALUES (?, ?, ?, ?)", [a.nome, a.versao, a.descricao, a.questoes.length]);
  return { novas, jaExistiam };
}

// ---------- Guardados no estudo.db, para voltarem depois de uma atualização do banco ----------

export async function apendicesGuardados(db: Db): Promise<Apendice[]> {
  const [c] = await db.select<{ valor: string }>("SELECT valor FROM config WHERE chave = 'apendices'");
  return c ? (JSON.parse(c.valor) as Apendice[]) : [];
}

export async function guardarApendice(db: Db, a: Apendice): Promise<void> {
  const lista = (await apendicesGuardados(db)).filter((x) => x.nome !== a.nome);
  lista.push(a);
  await db.execute("INSERT INTO config (chave, valor) VALUES ('apendices', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [JSON.stringify(lista)]);
}

export async function removerApendiceGuardado(db: Db, nome: string): Promise<void> {
  const lista = (await apendicesGuardados(db)).filter((x) => x.nome !== nome);
  await db.execute("INSERT INTO config (chave, valor) VALUES ('apendices', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", [JSON.stringify(lista)]);
}

/** Na abertura: soma de novo os apêndices que um banco recém-atualizado ainda não tem. Devolve quantas questões voltaram. */
export async function reaplicarApendices(db: Db, banco: Db): Promise<number> {
  const guardados = await apendicesGuardados(db);
  if (!guardados.length) return 0;
  const ja = new Set((await apendicesDoBanco(banco)).map((x) => `${x.nome}|${x.versao}`));
  let n = 0;
  for (const a of guardados) if (!ja.has(`${a.nome}|${a.versao}`)) n += (await aplicarApendice(banco, a)).novas;
  return n;
}

export interface ApendiceInstalado {
  nome: string; versao: string; descricao: string | null; questoes: number;
  /** Quando foi somado a este banco (texto do SQLite, UTC); null se ainda não está no banco. */
  aplicadoEm: string | null;
  /** false: guardado no app, mas ainda não somado ao banco instalado (ex.: banco ausente ou recém-trocado). */
  noBanco: boolean;
}

/**
 * Todos os apêndices instalados: os que estão somados ao banco e os guardados no app que o banco
 * ainda não tem. Um por nome (a versão mais recente somada ao banco vale).
 */
export async function apendicesInstalados(db: Db, banco: Db | null): Promise<ApendiceInstalado[]> {
  const noBanco = banco
    ? await banco.select<{ nome: string; versao: string; descricao: string | null; questoes: number; aplicado_em: string | null }>(
      "SELECT nome, versao, descricao, questoes, aplicado_em FROM apendices ORDER BY aplicado_em").catch(() => [])
    : [];
  const porNome = new Map<string, ApendiceInstalado>();
  for (const x of noBanco) porNome.set(x.nome, { nome: x.nome, versao: x.versao, descricao: x.descricao, questoes: x.questoes, aplicadoEm: x.aplicado_em, noBanco: true });
  for (const g of await apendicesGuardados(db).catch(() => [] as Apendice[])) {
    if (!porNome.has(g.nome)) porNome.set(g.nome, { nome: g.nome, versao: g.versao, descricao: g.descricao, questoes: g.questoes.length, aplicadoEm: null, noBanco: false });
  }
  return [...porNome.values()];
}

/** Remove o apêndice do banco (se houver banco) e do app. Devolve quantas questões saíram do banco. */
export async function desinstalarApendice(db: Db, banco: Db | null, nome: string): Promise<number> {
  if (banco) return removerApendice(db, banco, nome);
  await removerApendiceGuardado(db, nome);
  return 0;
}

/**
 * Tira do banco as questões que o apêndice acrescentou (todas as versões com esse nome) e o esquece,
 * para não voltar na próxima atualização. Questões que já estavam no banco antes ficam. O histórico
 * de respostas (no estudo.db) não é apagado. Devolve quantas questões saíram.
 */
export async function removerApendice(db: Db, banco: Db, nome: string): Promise<number> {
  const fontes = (await banco.select<{ id: number }>("SELECT id FROM fontes WHERE arquivo = ?", [`apendice:${nome}`])).map((f) => f.id);
  let n = 0;
  if (fontes.length) {
    const marcas = fontes.map(() => "?").join(",");
    // Só as que vieram apenas do apêndice (nenhuma outra fonte).
    const ids = (await banco.select<{ questao_id: number }>(
      `SELECT questao_id FROM questao_fontes WHERE fonte_id IN (${marcas})
         AND questao_id NOT IN (SELECT questao_id FROM questao_fontes WHERE fonte_id NOT IN (${marcas}))`, [...fontes, ...fontes],
    )).map((r) => r.questao_id);
    const tabelas = new Set((await banco.select<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")).map((t) => t.name));
    for (const id of ids) {
      for (const t of ["alternativas", "questao_topicos", "comentarios", "verificacoes", "imagens", "questao_fontes", "questao_tags", "questao_banca_inferida"])
        if (tabelas.has(t)) await banco.execute(`DELETE FROM ${t} WHERE questao_id = ?`, [id]);
      if (tabelas.has("questao_sementes")) await banco.execute("DELETE FROM questao_sementes WHERE questao_id = ? OR semente_id = ?", [id, id]);
      await banco.execute("DELETE FROM questoes WHERE id = ?", [id]);
      n++;
    }
    await banco.execute(`DELETE FROM questao_fontes WHERE fonte_id IN (${marcas})`, fontes);
    await banco.execute(`DELETE FROM fontes WHERE id IN (${marcas})`, fontes);
  }
  await banco.execute("DELETE FROM apendices WHERE nome = ?", [nome]).catch(() => undefined);
  await removerApendiceGuardado(db, nome);
  return n;
}
