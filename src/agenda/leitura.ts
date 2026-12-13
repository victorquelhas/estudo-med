import { linkDaAgenda } from "./ics";
import { lerTextoUrl } from "../db/tauri";

const CACHE = "agenda-ics";

/** Texto da agenda: baixa no máximo a cada 30 min; sem internet, usa a última cópia. */
export async function textoDaAgenda(url: string, forcar = false): Promise<{ texto: string; quando: number } | null> {
  const guardado = JSON.parse(localStorage.getItem(CACHE) ?? "null") as { url: string; texto: string; quando: number } | null;
  const valido = guardado?.url === url ? guardado : null;
  if (valido && !forcar && Date.now() - valido.quando < 30 * 60000) return valido;
  try {
    const texto = await lerTextoUrl(linkDaAgenda(url));
    if (!/BEGIN:VCALENDAR/.test(texto)) throw new Error("O link não devolveu uma agenda (.ics). Use o \"Endereço secreto no formato iCal\".");
    const novo = { url, texto, quando: Date.now() };
    localStorage.setItem(CACHE, JSON.stringify(novo));
    return novo;
  } catch (e) {
    if (valido && !forcar) return valido;
    throw e;
  }
}
