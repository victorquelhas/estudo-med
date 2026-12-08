// Gera src/db/topicos-seed.json a partir das pastas por matéria do banco da Estratégia MED.
// Uso: node scripts/gerar-topicos.mjs "<pasta EstrategiaMED-Banco de Questoes por MATÉRIA>"
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Nomes de arquivo que vieram cortados ou abreviados na origem.
const CORRECOES = {
  "Doença Arterial Coronariana Estáve": "Doença Arterial Coronariana Estável",
  "Fibrilação e Flutter Atria": "Fibrilação e Flutter Atrial",
  "Derma. infecciosas": "Dermatoses infecciosas",
  "Leishmaniose teg": "Leishmaniose tegumentar",
  "Lesões Ele. e Hist": "Lesões elementares e histologia",
  "Síndrome do Olho Vermelh": "Síndrome do Olho Vermelho",
  "HIPERCORTISOLISMO": "Hipercortisolismo",
  "HIPOCALCEMIA": "Hipocalcemia",
  "TIREOTOXICOSE": "Tireotoxicose",
  "OBESIDADE E SÍNDROME METABÓLICA": "Obesidade e Síndrome Metabólica",
  "endometriose": "Endometriose",
  "introdução a reumatologia": "Introdução à reumatologia",
  "manifestações reumatologicas de doenças sistêmicas": "Manifestações reumatológicas de doenças sistêmicas",
};

export function limparNome(arquivo) {
  const base = arquivo.replace(/\.pdf$/i, "").replace(/_\d+$/, "").replace(/\s+/g, " ").trim();
  return CORRECOES[base] ?? base;
}

export function gerarSeed(pasta) {
  return readdirSync(pasta)
    .filter((d) => statSync(join(pasta, d)).isDirectory())
    .sort((a, b) => a.localeCompare(b, "pt-BR"))
    .map((especialidade) => ({
      especialidade: especialidade === "Obstetricia" ? "Obstetrícia" : especialidade === "Otorrinologia" ? "Otorrinolaringologia" : especialidade,
      topicos: [...new Set(readdirSync(join(pasta, especialidade)).filter((f) => /\.pdf$/i.test(f)).map(limparNome))].sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
    }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pasta = process.argv[2];
  if (!pasta) {
    console.error("Informe a pasta do banco por matéria.");
    process.exit(1);
  }
  const seed = gerarSeed(pasta);
  const destino = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "db", "topicos-seed.json");
  writeFileSync(destino, JSON.stringify(seed, null, 2) + "\n");
  console.log(`${seed.length} especialidades, ${seed.reduce((n, e) => n + e.topicos.length, 0)} tópicos → ${destino}`);
}
