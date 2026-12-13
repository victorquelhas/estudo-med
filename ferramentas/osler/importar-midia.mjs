// Grava no banco de questões as imagens do Osler que vêm em partes .zip (cada uma com indice.json:
// arquivo dentro do zip → nome da imagem na nota). As partes saem do Osler completo, já reduzidas
// para WebP (ferramentas/osler/extrair-midia.mjs, que roda onde o .apkg de 2,7 GB está).
//
//   node ferramentas/osler/importar-midia.mjs "<questoes.sqlite>" osler-midia-01.zip [osler-midia-02.zip ...]
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { mimeDosBytes, reduzir } from "./apkg.mjs";

const [caminhoBanco, ...partes] = process.argv.slice(2);
if (!caminhoBanco || !partes.length) {
  console.error('Uso: node ferramentas/osler/importar-midia.mjs "<questoes.sqlite>" <parte.zip>...');
  process.exit(1);
}
const banco = new Database(caminhoBanco);
banco.exec("CREATE TABLE IF NOT EXISTS osler_midia (nome TEXT PRIMARY KEY, mime TEXT NOT NULL, dados BLOB NOT NULL)");
const ins = banco.prepare("INSERT OR REPLACE INTO osler_midia (nome, mime, dados) VALUES (?, ?, ?)");
let total = 0;
for (const parte of partes) {
  const pasta = mkdtempSync(join(tmpdir(), "osler-midia-"));
  try {
    execFileSync("unzip", ["-o", "-q", parte, "-d", pasta]);
    const indice = JSON.parse(readFileSync(join(pasta, "indice.json"), "utf8"));
    const gravar = banco.transaction(() => {
      for (const [arq, nome] of Object.entries(indice)) {
        if (arq.includes("/") || arq.includes("..")) continue;
        let dados = readFileSync(join(pasta, arq));
        // GIF animado (vídeos de ultrassom chegam a 80 MB) vira WebP animado.
        if (mimeDosBytes(dados) === "image/gif") dados = reduzir(join(pasta, arq)) ?? dados;
        ins.run(nome, mimeDosBytes(dados, nome), dados);
        total++;
      }
    });
    gravar();
    console.log(`${parte}: ${Object.keys(indice).length} imagens`);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}
banco.prepare("INSERT OR REPLACE INTO osler_info (chave, valor) VALUES ('imagens', ?)").run(String(banco.prepare("SELECT COUNT(*) AS n FROM osler_midia").get().n));
console.log(`${total} imagens gravadas; osler_midia tem ${banco.prepare("SELECT COUNT(*) AS n FROM osler_midia").get().n}.`);
banco.close();
