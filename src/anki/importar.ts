import type { Database, SqlJsStatic } from "sql.js";
import { unzipSync, strFromU8 } from "fflate";
import { decompress } from "fzstd";

export interface NotaAnki { guid: string; baralho: string; frente: string; verso: string; tags: string; lacuna: boolean }

const ZSTD = [0x28, 0xb5, 0x2f, 0xfd];
const ehZstd = (b: Uint8Array) => ZSTD.every((x, i) => b[i] === x);

function consulta<T>(db: Database, sql: string): T[] {
  const r = db.exec(sql)[0];
  if (!r) return [];
  return r.values.map((v) => Object.fromEntries(r.columns.map((c, i) => [c, v[i]])) as T);
}

function tabelaExiste(db: Database, nome: string) {
  return consulta<{ n: number }>(db, `SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name='${nome}'`)[0].n > 0;
}

/**
 * Lê um .apkg (ou .colpkg) de qualquer versão do Anki: collection.anki21b (zstd, Anki 2.1.50+),
 * collection.anki21 ou collection.anki2. Cada nota vira frente (1º campo) e verso (demais campos);
 * notas de lacuna mantêm o {{c1::…}}.
 */
export function lerApkg(SQL: SqlJsStatic, arquivo: Uint8Array): NotaAnki[] {
  const zip = unzipSync(arquivo);
  let bytes: Uint8Array = zip["collection.anki21b"] ?? zip["collection.anki21"] ?? zip["collection.anki2"];
  if (!bytes) throw new Error("Esse arquivo não parece ser um baralho do Anki (.apkg).");
  if (ehZstd(bytes)) bytes = decompress(bytes);
  let db = new SQL.Database(bytes);
  if (tabelaExiste(db, "notetypes")) {
    // O formato novo usa uma collation própria do Anki ("unicase") que o sql.js não conhece.
    // Tira essa collation do esquema numa cópia em memória (só leitura; o arquivo original não muda).
    db.run("PRAGMA writable_schema=ON; UPDATE sqlite_master SET sql = replace(sql, 'COLLATE unicase', '') WHERE sql LIKE '%unicase%'; PRAGMA writable_schema=OFF;");
    const copia = db.export();
    db.close();
    db = new SQL.Database(copia);
  }
  try {
    // Tipos de nota: no formato novo ficam na tabela notetypes; no antigo, em col.models (JSON).
    const modelos = new Map<number, { lacuna: boolean; campos: string[] }>();
    const baralhos = new Map<number, string>();
    if (tabelaExiste(db, "notetypes")) {
      const campos = consulta<{ ntid: number; ord: number; name: string }>(db, "SELECT ntid, ord, name FROM fields");
      const modelosLacuna = new Set(consulta<{ ntid: number; cfg: string }>(db, "SELECT ntid, CAST(config AS TEXT) AS cfg FROM templates")
        .filter((t) => /cloze:/.test(t.cfg)).map((t) => t.ntid));
      for (const n of consulta<{ id: number; name: string }>(db, "SELECT id, name FROM notetypes")) {
        const nomes = campos.filter((c) => c.ntid === n.id).sort((a, b) => a.ord - b.ord).map((c) => c.name);
        modelos.set(n.id, { lacuna: modelosLacuna.has(n.id) || /cloze|omiss/i.test(n.name), campos: nomes });
      }
      for (const d of consulta<{ id: number; name: string }>(db, "SELECT id, name FROM decks")) baralhos.set(d.id, d.name.split("\x1f").join("::"));
    } else {
      const [col] = consulta<{ models: string; decks: string }>(db, "SELECT models, decks FROM col");
      for (const m of Object.values(JSON.parse(col.models) as Record<string, { id: number; type: number; flds: { name: string }[] }>))
        modelos.set(Number(m.id), { lacuna: m.type === 1, campos: m.flds.map((f) => f.name) });
      for (const d of Object.values(JSON.parse(col.decks) as Record<string, { id: number; name: string }>)) baralhos.set(Number(d.id), d.name);
    }
    const notas = consulta<{ id: number; guid: string; mid: number; tags: string; flds: string; did: number }>(
      db, "SELECT n.id, n.guid, n.mid, n.tags, n.flds, (SELECT did FROM cards c WHERE c.nid = n.id ORDER BY ord LIMIT 1) AS did FROM notes n ORDER BY n.id");
    return notas.map((n) => {
      const campos = n.flds.split("\x1f");
      const m = modelos.get(n.mid);
      const lacuna = (m?.lacuna ?? false) || /\{\{c\d+::/.test(campos[0] ?? "");
      return {
        guid: n.guid,
        baralho: baralhos.get(n.did) ?? "Importado do Anki",
        frente: campos[0] ?? "",
        verso: campos.slice(1).filter((x) => x.trim()).join("<br>"),
        tags: n.tags.trim(),
        lacuna,
      };
    }).filter((n) => n.frente.trim() || n.verso.trim());
  } finally {
    db.close();
  }
}

/** Lê o índice de mídia novo (Anki 2.1.50+): protobuf MediaEntries { repeated MediaEntry entries = 1 { string name = 1; ... } }. */
function nomesDoProtobuf(b: Uint8Array): string[] {
  const nomes: string[] = [];
  let i = 0;
  const varint = () => { let v = 0, m = 1; for (;;) { const x = b[i++]; v += (x & 0x7f) * m; if (x < 0x80) return v; m *= 128; } };
  while (i < b.length) {
    const chave = varint(), tipo = chave & 7;
    if (tipo !== 2) { if (tipo === 0) varint(); else if (tipo === 5) i += 4; else if (tipo === 1) i += 8; else break; continue; }
    const fim = i + varint();
    let nome = "";
    if ((chave >> 3) === 1) {
      // Dentro de cada entrada, o campo 1 é o nome do arquivo.
      while (i < fim) {
        const k = varint(), t = k & 7;
        if (t === 2) { const n = varint(); if ((k >> 3) === 1) nome = strFromU8(b.subarray(i, i + n)); i += n; }
        else if (t === 0) varint(); else if (t === 5) i += 4; else if (t === 1) i += 8; else break;
      }
    }
    nomes.push(nome);
    i = fim;
  }
  return nomes;
}

/**
 * Imagens e outros arquivos de mídia do .apkg: o índice "media" (JSON nos formatos antigos,
 * protobuf com zstd no novo) diz o nome de cada arquivo "0", "1", ...
 */
export function midiasDoApkg(arquivo: Uint8Array): { nome: string; bytes: Uint8Array }[] {
  const zip = unzipSync(arquivo);
  const indice = zip["media"];
  if (!indice) return [];
  let mapa: Record<string, string> = {};
  try {
    if (ehZstd(indice)) nomesDoProtobuf(decompress(indice)).forEach((n, k) => { if (n) mapa[String(k)] = n; });
    else mapa = JSON.parse(strFromU8(indice));
  } catch { return []; }
  const saida = [];
  for (const [chave, nome] of Object.entries(mapa)) {
    let bytes: Uint8Array = zip[chave];
    if (!bytes || !nome) continue;
    if (ehZstd(bytes)) bytes = decompress(bytes);
    saida.push({ nome, bytes });
  }
  return saida;
}
