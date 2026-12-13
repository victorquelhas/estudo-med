// Monta o latest.json que o app lê para se atualizar sozinho.
// node scripts/montar-latest-json.mjs <versão> <pasta com os .sig> <repo dono/nome>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [versao, pasta, repo] = process.argv.slice(2);
const base = `https://github.com/${repo}/releases/download/v${versao}`;
const sig = (fim) => {
  const nome = readdirSync(pasta).find((n) => n.endsWith(fim));
  if (!nome) throw new Error(`Falta o arquivo *${fim} na release`);
  return { signature: readFileSync(join(pasta, nome), "utf8").trim(), url: `${base}/${nome.slice(0, -".sig".length)}` };
};
const mac = sig("_universal.app.tar.gz.sig");
const win = sig("_x64-setup.exe.sig");
const latest = {
  version: versao,
  notes: `Estudo Med ${versao}`,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  // O app do Mac é universal: o mesmo arquivo serve para Intel e Apple Silicon.
  platforms: { "darwin-x86_64": mac, "darwin-aarch64": mac, "windows-x86_64": win },
};
writeFileSync(join(pasta, "latest.json"), JSON.stringify(latest, null, 2) + "\n");
console.log(JSON.stringify(latest.platforms, null, 2));
