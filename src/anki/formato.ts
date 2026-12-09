/** Esquema da coleção do Anki (formato .anki2, versão 11), aceito por todas as versões do Anki. */
export const ESQUEMA_ANKI2 = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);
`;

export const CSS_PADRAO = ".card { font-family: -apple-system, Helvetica, Arial, sans-serif; font-size: 20px; text-align: left; color: #1D1D1B; background-color: #FAFAF8; }\n.cloze { font-weight: bold; color: #B3410C; }";

export function modelos(agoraSeg: number, idBasico: number, idLacuna: number) {
  const campo = (name: string, ord: number) => ({ name, ord, sticky: false, rtl: false, font: "Arial", size: 20, media: [] });
  const base = { mod: agoraSeg, usn: -1, sortf: 0, did: 1, css: CSS_PADRAO, latexPre: "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n", latexPost: "\\end{document}", latexsvg: false, tags: [], vers: [] };
  return {
    [idBasico]: {
      ...base, id: idBasico, name: "Estudo Med – Básico", type: 0,
      flds: [campo("Frente", 0), campo("Verso", 1)],
      tmpls: [{ name: "Card 1", ord: 0, qfmt: "{{Frente}}", afmt: "{{FrontSide}}<hr id=answer>{{Verso}}", did: null, bqfmt: "", bafmt: "" }],
      req: [[0, "any", [0]]],
    },
    [idLacuna]: {
      ...base, id: idLacuna, name: "Estudo Med – Lacuna", type: 1,
      flds: [campo("Texto", 0), campo("Extra", 1)],
      tmpls: [{ name: "Lacuna", ord: 0, qfmt: "{{cloze:Texto}}", afmt: "{{cloze:Texto}}<br>{{Extra}}", did: null, bqfmt: "", bafmt: "" }],
    },
  };
}

export function baralhoAnki(id: number, nome: string, agoraSeg: number) {
  return { id, name: nome, desc: "", mod: agoraSeg, usn: -1, lrnToday: [0, 0], revToday: [0, 0], newToday: [0, 0], timeToday: [0, 0], collapsed: false, browserCollapsed: false, dyn: 0, conf: 1, extendNew: 0, extendRev: 0 };
}

export function opcoesDeBaralho(agoraSeg: number) {
  return {
    1: {
      id: 1, name: "Default", mod: agoraSeg, usn: -1, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
      new: { delays: [1, 10], ints: [1, 4, 7], initialFactor: 2500, order: 1, perDay: 20, bury: true, separate: true },
      lapse: { delays: [10], mult: 0, minInt: 1, leechFails: 8, leechAction: 0 },
      rev: { perDay: 200, ease4: 1.3, fuzz: 0.05, minSpace: 1, ivlFct: 1, maxIvl: 36500, bury: true, hardFactor: 1.2 },
    },
  };
}
