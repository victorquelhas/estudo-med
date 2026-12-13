// Tira do Osler completo (.apkg de ~2,7 GB) só as imagens que os cards usam, já em WebP reduzido,
// em partes .zip de até ~350 MB (cada uma com indice.json: arquivo no zip → nome da imagem na nota).
// Depois, ferramentas/osler/importar-midia.mjs grava as partes no banco de questões.
//
// Não depende do resto do repositório: dá para copiar só este arquivo para a máquina onde está o .apkg.
// Precisa de node, unzip, zip, zstd e ImageMagick (convert). Roda em pedaços, para caber em sessões curtas;
// o progresso fica em ~/osler-estado.json e os arquivos de trabalho em ~/osler-tmp.
//
//   node extrair-midia.mjs "<Osler.apkg>" usadas.txt <pasta de saída> <início> <fim> [fechar]
//
// usadas.txt: um nome de imagem por linha (as que aparecem nas notas de osler_notas).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [apkg, lista, saida] = process.argv.slice(2);
const tmp = join(process.env.HOME, "osler-tmp");
mkdirSync(tmp, { recursive: true });
mkdirSync(saida, { recursive: true });
const unzip = (...a) => execFileSync("unzip", ["-o", "-q", apkg, ...a, "-d", tmp], { stdio: "pipe", maxBuffer: 1 << 26 });
const zstdD = (arq) => { execFileSync("zstd", ["-d", "-q", "-f", arq, "-o", arq + ".d"]); renameSync(arq + ".d", arq); };
const ehZstd = (b) => b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;

// Índice de mídia: JSON no formato antigo; protobuf (às vezes com zstd) no novo.
unzip("media");
let b = readFileSync(join(tmp, "media"));
if (ehZstd(b)) { zstdD(join(tmp, "media")); b = readFileSync(join(tmp, "media")); }
let indice = {};
if (b[0] !== 0x7b) {
  const nomes = [];
  let i = 0;
  const varint = () => { let v = 0, m = 1; for (;;) { const x = b[i++]; v += (x & 0x7f) * m; if (x < 0x80) return v; m *= 128; } };
  const pular = (t) => { if (t === 0) varint(); else if (t === 5) i += 4; else if (t === 1) i += 8; else return false; return true; };
  while (i < b.length) {
    const k = varint(), t = k & 7;
    if (t !== 2) { if (!pular(t)) break; continue; }
    const tam = varint(), fim = i + tam;
    let nome = "";
    if ((k >> 3) === 1) while (i < fim) {
      const k2 = varint(), t2 = k2 & 7;
      if (t2 === 2) { const n = varint(); if ((k2 >> 3) === 1) nome = b.subarray(i, i + n).toString("utf8"); i += n; }
      else if (!pular(t2)) break;
    }
    nomes.push(nome);
    i = fim;
  }
  nomes.forEach((n, k) => { if (n) indice[String(k)] = n; });
} else indice = JSON.parse(b.toString("utf8"));

const quero = new Set(readFileSync(lista, "utf8").split("\n").filter(Boolean));
const entradas = Object.entries(indice).filter(([, n]) => quero.has(n));
console.log(`índice ${Object.keys(indice).length}, usadas ${quero.size}, achadas ${entradas.length}`);

/** WebP: foto/figura até 1000 px, qualidade 60; GIF animado até 480 px, qualidade 40. SVG fica como está. */
function reduzir(arq, orig) {
  if (orig[0] === 0x3c) return orig;
  const gif = orig[0] === 0x47 && orig[1] === 0x49;
  const args = gif
    ? [arq, "-coalesce", "-resize", "480x480>", "-quality", "40", arq + ".webp"]
    : [arq + "[0]", "-resize", "1000x1000>", "-strip", "-quality", "60", arq + ".webp"];
  try {
    execFileSync("convert", args, { stdio: "pipe", timeout: 90_000 });
    const r = readFileSync(arq + ".webp");
    return r.length < orig.length ? r : orig;
  } catch { return orig; } finally { rmSync(arq + ".webp", { force: true }); }
}

const LIMITE = 350 * 1024 * 1024;
const estadoArq = join(process.env.HOME, "osler-estado.json");
let est = existsSync(estadoArq) ? JSON.parse(readFileSync(estadoArq, "utf8")) : { parte: 1, tamanho: 0, mapa: {} };
const pasta = join(tmp, "parte");
mkdirSync(pasta, { recursive: true });
const salvar = () => writeFileSync(estadoArq, JSON.stringify(est));
const fechar = () => {
  if (!Object.keys(est.mapa).length) return;
  writeFileSync(join(pasta, "indice.json"), JSON.stringify(est.mapa));
  const nomeZip = `osler-midia-${String(est.parte).padStart(2, "0")}.zip`, local = join(process.env.HOME, nomeZip);
  // O zip é montado fora da pasta de saída e só então copiado: pastas montadas não deixam o zip trocar o arquivo.
  rmSync(local, { force: true });
  execFileSync("zip", ["-q", "-0", "-r", local, "."], { cwd: pasta });
  execFileSync("cp", [local, join(saida, nomeZip)]);
  rmSync(local, { force: true });
  rmSync(pasta, { recursive: true, force: true });
  mkdirSync(pasta, { recursive: true });
  console.log(`parte ${est.parte}: ${Object.keys(est.mapa).length} imagens`);
  est = { parte: est.parte + 1, tamanho: 0, mapa: {} };
  salvar();
};

const inicio = Number(process.argv[5] ?? 0), fimLote = Math.min(Number(process.argv[6] ?? entradas.length), entradas.length);
for (let i = inicio; i < fimLote; i += 100) {
  const lote = entradas.slice(i, Math.min(i + 100, fimLote));
  try { unzip(...lote.map(([k]) => k)); } catch { /* entradas que faltam no zip ficam de fora */ }
  for (const [k, nome] of lote) {
    const arq = join(tmp, k);
    if (!existsSync(arq)) continue;
    if (ehZstd(readFileSync(arq).subarray(0, 4))) zstdD(arq);
    const dados = reduzir(arq, readFileSync(arq));
    if (est.tamanho + dados.length > LIMITE) fechar();
    writeFileSync(join(pasta, k), dados);
    est.mapa[k] = nome;
    est.tamanho += dados.length;
    rmSync(arq, { force: true });
  }
  salvar();
}
console.log(`feito até ${fimLote} de ${entradas.length}; parte ${est.parte} com ${Object.keys(est.mapa).length} imagens, ${(est.tamanho / 1e6).toFixed(0)} MB`);
if (process.argv[7] === "fechar" || fimLote === entradas.length) fechar();
