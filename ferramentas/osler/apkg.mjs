// Leitura de um .apkg do Anki para as ferramentas do Osler, sem carregar o arquivo inteiro na
// memória (o Osler completo tem 2,7 GB): o `unzip` do sistema tira só o que é pedido.
import Database from "better-sqlite3";
import { decompress } from "fzstd";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ZSTD = [0x28, 0xb5, 0x2f, 0xfd];
export const ehZstd = (b) => ZSTD.every((x, i) => b[i] === x);

export const imagensDoHtml = (h) => [...String(h).matchAll(/<img[^>]*src=["']?([^"'>]+)["']?/gi)]
  .map((m) => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } })
  .filter((s) => !/^(https?:|data:)/i.test(s));

/** Tipo da imagem pelos primeiros bytes (o nome pode dizer .png de um arquivo já convertido em JPEG). */
export function mimeDosBytes(b, nome = "") {
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return "image/webp";
  if (/\.svg$/i.test(nome)) return "image/svg+xml";
  return "application/octet-stream";
}

/**
 * Reduz a imagem para WebP (lado maior até `ladoMax`, qualidade 60; GIF animado vira WebP animado,
 * até 480 px e 10 quadros/s). Devolve null se não houver ferramenta ou se não ficar menor.
 * As imagens do Osler completo somam 2,7 GB; assim ficam em cerca de 420 MB.
 */
export function reduzir(arquivo, ladoMax = 1000) {
  const original = readFileSync(arquivo);
  const mime = mimeDosBytes(original);
  if (original[0] === 0x3c) return null; // SVG (texto) fica como está
  const saida = `${arquivo}.reduzida.webp`;
  const tentativas = mime === "image/gif"
    ? [["ffmpeg", ["-v", "error", "-y", "-i", arquivo, "-vf", "fps=10,scale=min(480\\,iw):-2", "-c:v", "libwebp_anim", "-quality", "40", "-loop", "0", saida]],
       ["convert", [arquivo, "-coalesce", "-resize", "480x480>", "-quality", "40", saida]]]
    : [["convert", [`${arquivo}[0]`, "-resize", `${ladoMax}x${ladoMax}>`, "-strip", "-quality", "60", saida]],
       ["cwebp", ["-quiet", "-q", "60", "-resize", "0", "0", arquivo, "-o", saida]]];
  for (const [cmd, a] of tentativas) {
    try {
      execFileSync(cmd, a, { stdio: "pipe", timeout: 120_000 });
      const b = readFileSync(saida);
      rmSync(saida, { force: true });
      return b.length < original.length ? b : null;
    } catch { rmSync(saida, { force: true }); /* tenta a próxima */ }
  }
  return null;
}

export function abrirApkg(fonte) {
  const tmp = mkdtempSync(join(tmpdir(), "osler-"));
  const ehZip = /\.(apkg|colpkg|zip)$/i.test(fonte);
  const unzip = (...a) => execFileSync("unzip", ["-o", "-q", fonte, ...a, "-d", tmp], { stdio: "pipe", maxBuffer: 1 << 26 });
  const noZip = (nome) => { try { unzip(nome); return readFileSync(join(tmp, nome)); } catch { return null; } };

  /** Coleção (formato novo ou antigo) aberta só para leitura, sem a collation "unicase" do Anki. */
  function colecao() {
    let bytes = ehZip ? noZip("collection.anki21b") ?? noZip("collection.anki21") ?? noZip("collection.anki2") : readFileSync(fonte);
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

  /** Notas: frente (1º campo), verso (demais campos), tags, baralho ("A::B") e se é lacuna. */
  function notas() {
    const col = colecao();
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
    const linhas = col.prepare("SELECT n.id, n.guid, n.mid, n.tags, n.flds, (SELECT did FROM cards c WHERE c.nid = n.id ORDER BY ord LIMIT 1) AS did FROM notes n ORDER BY n.id").all();
    col.close();
    return {
      modelos,
      notas: linhas.map((n) => {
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

  /** Índice de mídia (número do arquivo no zip → nome): JSON no formato antigo; protobuf com zstd no novo. */
  function indiceDeMidia() {
    let b = noZip("media");
    if (!b) return {};
    if (!ehZstd(b)) return JSON.parse(Buffer.from(b).toString("utf8"));
    b = decompress(b);
    const nomes = []; let i = 0;
    const varint = () => { let v = 0, m = 1; for (;;) { const x = b[i++]; v += (x & 0x7f) * m; if (x < 0x80) return v; m *= 128; } };
    while (i < b.length) {
      const k = varint(), t = k & 7;
      if (t !== 2) { if (t === 0) varint(); else if (t === 5) i += 4; else if (t === 1) i += 8; else break; continue; }
      const tam = varint(), fim = i + tam; let nome = "";
      if ((k >> 3) === 1) while (i < fim) {
        const k2 = varint(), t2 = k2 & 7;
        if (t2 === 2) { const n = varint(); if ((k2 >> 3) === 1) nome = Buffer.from(b.subarray(i, i + n)).toString("utf8"); i += n; }
        else if (t2 === 0) varint(); else if (t2 === 5) i += 4; else if (t2 === 1) i += 8; else break;
      }
      nomes.push(nome); i = fim;
    }
    return Object.fromEntries(nomes.map((n, k) => [String(k), n]).filter(([, n]) => n));
  }

  /**
   * Tira do zip as imagens pedidas (por nome), reduz e entrega uma a uma a `aoLer({ nome, bytes })`.
   * Devolve quantas achou.
   */
  function imagens(nomes, ladoMax, aoLer, aoAvancar) {
    const quero = new Set(nomes);
    const lista = Object.entries(indiceDeMidia()).filter(([, nome]) => quero.has(nome));
    let achadas = 0;
    for (let i = 0; i < lista.length; i += 300) {
      const lote = lista.slice(i, i + 300);
      try { unzip(...lote.map(([k]) => k)); } catch { /* algum arquivo faltando: segue com os outros */ }
      for (const [k, nome] of lote) {
        const arq = join(tmp, k);
        if (!existsSync(arq)) continue;
        let b = readFileSync(arq);
        if (ehZstd(b)) { b = Buffer.from(decompress(b)); writeFileSync(arq, b); }
        aoLer({ nome, bytes: reduzir(arq, ladoMax) ?? b });
        rmSync(arq, { force: true });
        achadas++;
      }
      aoAvancar?.(Math.min(i + 300, lista.length), lista.length);
    }
    return achadas;
  }

  return { tmp, notas, indiceDeMidia, imagens, limpar: () => rmSync(tmp, { recursive: true, force: true }) };
}

