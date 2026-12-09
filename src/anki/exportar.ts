import type { SqlJsStatic } from "sql.js";
import { zipSync, strToU8 } from "fflate";
import type { Card } from "../db/flashcards";
import { textoPuro } from "../flashcards/html";
import { ESQUEMA_ANKI2, baralhoAnki, modelos, opcoesDeBaralho } from "./formato";

/** Converte o texto das lacunas para o formato do Anki (é o mesmo: {{c1::…}}). */
async function checksum(texto: string): Promise<number> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(textoPuro(texto))));
  return ((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3];
}

/**
 * Gera um .apkg com os baralhos dados. Cards de lacuna da mesma nota (mesmo guid) viram uma nota de lacuna.
 * Os cards entram como novos no Anki (o agendamento do FSRS daqui não é levado).
 */
export async function exportarApkg(SQL: SqlJsStatic, baralhos: { nome: string; cards: Card[] }[], agora = new Date(), midias: { nome: string; bytes: Uint8Array }[] = []): Promise<Uint8Array> {
  const db = new SQL.Database();
  db.run(ESQUEMA_ANKI2);
  const ms = agora.getTime(), seg = Math.floor(ms / 1000);
  const idBasico = 1700000000001, idLacuna = 1700000000002;
  const decks: Record<number, unknown> = { 1: baralhoAnki(1, "Default", seg) };
  let proximoId = ms;
  const ids = (n: number) => { proximoId += n; return proximoId; };

  let posNovo = 0;
  for (const [i, b] of baralhos.entries()) {
    const did = ms + 1000 + i;
    decks[did] = baralhoAnki(did, b.nome, seg);
    const porNota = new Map<string, Card[]>();
    for (const c of b.cards) porNota.set(c.guid, [...(porNota.get(c.guid) ?? []), c]);
    for (const [guid, cs] of porNota) {
      const c0 = cs[0];
      const nid = ids(1);
      const flds = [c0.frente, c0.verso].join("\x1f");
      db.run("INSERT INTO notes VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [nid, guid, c0.tipo === "lacuna" ? idLacuna : idBasico, seg, -1, c0.tags ? ` ${c0.tags.trim()} ` : "", flds, textoPuro(c0.frente), await checksum(c0.frente), 0, ""]);
      for (const c of cs) {
        db.run("INSERT INTO cards VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          [ids(1), nid, did, c.ord, seg, -1, 0, 0, ++posNovo, 0, 0, 0, 0, 0, 0, 0, 0, ""]);
      }
    }
  }
  const conf = { activeDecks: [1], curDeck: 1, newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, curModel: String(idBasico), nextPos: posNovo + 1, sortType: "noteFld", sortBackwards: false, addToCur: true };
  db.run("INSERT INTO col VALUES (1,?,?,?,11,0,0,0,?,?,?,?,?)",
    [seg, ms, ms, JSON.stringify(conf), JSON.stringify(modelos(seg, idBasico, idLacuna)), JSON.stringify(decks), JSON.stringify(opcoesDeBaralho(seg)), "{}"]);
  const colecao = db.export();
  db.close();
  // Mídia: arquivos "0", "1", ... e o índice "media" com o nome de cada um (formato que todo Anki lê).
  const arquivos: Record<string, Uint8Array> = { "collection.anki2": colecao };
  const indice: Record<string, string> = {};
  midias.forEach((m, i) => { arquivos[String(i)] = m.bytes; indice[String(i)] = m.nome; });
  arquivos.media = strToU8(JSON.stringify(indice));
  return zipSync(arquivos);
}
