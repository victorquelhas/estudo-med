import { baixarImagem, guardarMidia, lerMidia } from "../db/tauri";
import { mimeDosBytes } from "../questoes/imagens";

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg" };

/** Nome pelo conteúdo: a mesma imagem colada duas vezes vira um arquivo só. */
export async function nomeDaImagem(bytes: Uint8Array, mime: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes as BufferSource));
  const hex = [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `img-${hex}.${EXT[mime] ?? EXT[mimeDosBytes(bytes, mime)] ?? "png"}`;
}

/** Guarda a imagem na pasta de mídia e devolve a tag para pôr no campo do card. */
export async function guardarImagem(bytes: Uint8Array, mime: string): Promise<string> {
  const nome = await guardarMidia(await nomeDaImagem(bytes, mime), bytes);
  return `<img src="${nome}">`;
}

/** URLs das imagens já carregadas nesta sessão (nome → blob:). */
const urls = new Map<string, Promise<string | null>>();
export function urlDaMidia(nome: string): Promise<string | null> {
  let u = urls.get(nome);
  if (!u) {
    u = lerMidia(nome).then((b) => URL.createObjectURL(new Blob([b as BlobPart], { type: mimeDosBytes(b, /\.jpe?g$/i.test(nome) ? "image/jpeg" : "image/png") }))).catch(() => null);
    urls.set(nome, u);
  }
  return u;
}

/** Imagem de dentro de um HTML colado: data: vira bytes; http(s) é baixada. */
export async function imagemDoHtmlColado(html: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const m = /<img[^>]*?\bsrc\s*=\s*["']([^"']+)["']/i.exec(html);
  if (!m) return null;
  const src = m[1].replace(/&amp;/g, "&");
  const dados = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(src);
  if (dados) {
    const bin = atob(dados[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, mime: dados[1].toLowerCase() };
  }
  if (/^https?:\/\//i.test(src)) {
    const bytes = await baixarImagem(src);
    return { bytes, mime: mimeDosBytes(bytes, "image/jpeg") };
  }
  return null;
}
