// Usado pelo GitHub Actions antes de gerar os instaladores de uma versão.
// node scripts/preparar-release.mjs <versão> [--atualizador]
// Grava a versão no tauri.conf.json e, com --atualizador, liga os arquivos de atualização automática
// (assinados com a chave do segredo TAURI_SIGNING_PRIVATE_KEY).
import { readFileSync, writeFileSync } from "node:fs";

const [versao, ...resto] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(versao ?? "")) { console.error("Versão inválida:", versao); process.exit(1); }
const caminho = new URL("../src-tauri/tauri.conf.json", import.meta.url);
const conf = JSON.parse(readFileSync(caminho, "utf8"));
conf.version = versao;
conf.bundle.createUpdaterArtifacts = resto.includes("--atualizador");
writeFileSync(caminho, JSON.stringify(conf, null, 2) + "\n");
console.log(`versão ${versao}, atualizador ${conf.bundle.createUpdaterArtifacts ? "ligado" : "desligado"}`);
