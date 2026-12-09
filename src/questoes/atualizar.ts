/**
 * Links do banco de questões na internet (Google Drive, GitHub Releases ou qualquer link direto)
 * e comparação de versões.
 */

/** Id do arquivo num link do Google Drive, ou null se não for do Drive. */
export function idDoDrive(url: string): string | null {
  let u: URL;
  try { u = new URL(url.trim()); } catch { return null; }
  if (!/(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$|^drive\.usercontent\.google\.com$/.test(u.hostname)) return null;
  const m = u.pathname.match(/\/(?:file\/)?d\/([\w-]{10,})/);
  return m?.[1] ?? u.searchParams.get("id");
}

/**
 * Link que baixa o arquivo direto. No Drive, o link de compartilhamento abre uma página;
 * este outro baixa o arquivo e pula o aviso de "arquivo grande demais para verificar vírus".
 */
export function linkDireto(url: string): string {
  const id = idDoDrive(url);
  if (id) return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
  return url.trim();
}

/** A versão é a primeira linha não vazia do arquivo de versão (ex.: "2026-12-09"). */
export function lerVersao(texto: string): string | null {
  const v = texto.replace(/^﻿/, "").split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  if (!v || v.length > 40 || /[<>]/.test(v)) return null; // HTML no lugar do texto: link errado
  return v;
}

/** A versão remota é mais nova que a instalada? Compara números por partes ("2026-12-10" > "2026-12-9"). */
export function ehMaisNova(remota: string, instalada: string | null): boolean {
  if (!instalada) return true;
  const partes = (v: string) => v.split(/[^0-9a-z]+/i).filter(Boolean);
  const a = partes(remota), b = partes(instalada);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? "", y = b[i] ?? "";
    const nx = Number(x), ny = Number(y);
    const c = x !== "" && y !== "" && !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
    if (c !== 0) return c > 0;
  }
  return false;
}
