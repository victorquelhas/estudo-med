import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import type { Db } from "./tipos";

let conexao: Promise<Db> | null = null;

/** Abre (uma vez) o banco local. As migrações rodam no lado Rust, ao carregar. */
export function abrirBanco(): Promise<Db> {
  conexao ??= Database.load("sqlite:estudo.db").then((d) => ({
    execute: (sql, params) => d.execute(sql, params as unknown[]),
    select: (sql, params) => d.select(sql, params as unknown[]),
  }));
  return conexao;
}


let conexaoBanco: Promise<Db> | null = null;

export const bancoInstalado = () => invoke<boolean>("banco_instalado");

/** Copia o arquivo escolhido para a pasta do app. Só antes de abrir o banco (primeira instalação). */
export const instalarBanco = (origem: string) => invoke<number>("instalar_banco", { origem });

/** Abre o banco de questões (questoes.db, ao lado do estudo.db). */
export function abrirBancoQuestoes(): Promise<Db> {
  conexaoBanco ??= Database.load("sqlite:questoes.db").then((d) => ({
    execute: (sql, params) => d.execute(sql, params as unknown[]),
    select: (sql, params) => d.select(sql, params as unknown[]),
  }));
  return conexaoBanco;
}

export const salvarArquivo = (caminho: string, dados: Uint8Array) => invoke<void>("salvar_arquivo", { caminho, dados: Array.from(dados) });

let sqlJs: Promise<import("sql.js").SqlJsStatic> | null = null;
/** sql.js (SQLite no navegador) para ler e gerar arquivos do Anki. O .wasm vai junto com o app. */
export function carregarSqlJs() {
  sqlJs ??= (async () => {
    const [{ default: init }, { default: wasm }] = await Promise.all([import("sql.js"), import("sql.js/dist/sql-wasm.wasm?url")]);
    return init({ locateFile: () => wasm });
  })();
  return sqlJs;
}

/** Copia um arquivo para a biblioteca do app; devolve [nome guardado, tamanho]. */
export const guardarMaterial = (origem: string) => invoke<[string, number]>("guardar_material", { origem });
export const lerMaterial = async (nome: string) => new Uint8Array(await invoke<ArrayBuffer>("ler_material", { nome }));
export const abrirMaterial = (nome: string) => invoke<void>("abrir_material", { nome });
export const apagarArquivoMaterial = (nome: string) => invoke<void>("apagar_material", { nome });
export const abrirPdf = (caminho: string) => invoke<void>("abrir_pdf", { caminho });
export const abrirLink = (url: string) => invoke<void>("abrir_link", { url });
/** Guarda na biblioteca um arquivo arrastado (sem caminho, só os bytes). */
export const guardarMaterialBytes = (nome: string, dados: Uint8Array) =>
  invoke<[string, number]>("guardar_material_bytes", dados, { headers: { nome: encodeURIComponent(nome) } });
/** Figura de questão guardada em imagens/ ao lado do banco de questões. */
export const lerImagemBanco = async (caminho: string) => new Uint8Array(await invoke<ArrayBuffer>("ler_imagem_banco", { caminho }));
/** Imagens dos flashcards (pasta de mídia do app, como a collection.media do Anki). */
export const guardarMidia = (nome: string, dados: Uint8Array) =>
  invoke<string>("guardar_midia", dados, { headers: { nome: encodeURIComponent(nome) } });
export const lerMidia = async (nome: string) => new Uint8Array(await invoke<ArrayBuffer>("ler_midia", { nome }));
export const baixarImagem = async (url: string) => new Uint8Array(await invoke<ArrayBuffer>("baixar_imagem", { url }));
/** Imagem copiada no sistema (PNG), ou vazio se não houver. */
export const imagemCopiada = async () => new Uint8Array(await invoke<ArrayBuffer>("imagem_copiada"));

// ---------- Atualização do banco de questões ----------
/** Texto de um link (o arquivo de versão do banco). */
export const lerTextoUrl = (url: string) => invoke<string>("ler_texto_url", { url });
/** Baixa o banco novo; ele substitui o atual quando o app reinicia. Devolve o tamanho. */
export const baixarBanco = (url: string) => invoke<number>("baixar_banco", { url });
export const bancoBaixadoAteAgora = () => invoke<number>("banco_baixado_ate_agora");
export const reiniciarApp = () => invoke<void>("reiniciar_app");
/** Troca o banco por um arquivo do computador; vale quando o app reinicia. */
export const trocarBancoPorArquivo = (origem: string) => invoke<number>("trocar_banco_por_arquivo", { origem });

/** Porta do servidor local que entrega a página do player das videoaulas (null se não subiu). */
export const portaPlayer = () => invoke<number | null>("porta_player");
