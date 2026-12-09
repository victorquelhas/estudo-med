import { invoke } from "@tauri-apps/api/core";

/** Lê um arquivo do Mac escolhido na janela de abrir (o caminho vem do diálogo). */
export async function readFile(caminho: string): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>("ler_arquivo", { caminho }));
}
