/**
 * Leitura de agenda no formato iCal (.ics), como o "endereço secreto" da Google Agenda.
 * Só o necessário para mostrar as próximas aulas: eventos únicos e repetições diárias ou semanais
 * (RRULE com FREQ, INTERVAL, BYDAY, UNTIL e COUNT), com EXDATE e eventos remarcados (RECURRENCE-ID).
 */

export interface EventoAgenda {
  uid: string;
  titulo: string;
  local: string;
  /** Início e fim no horário do computador. */
  inicio: Date;
  fim: Date | null;
  diaInteiro: boolean;
}

interface Bruto {
  uid: string; titulo: string; local: string; inicio: Date; fim: Date | null; diaInteiro: boolean;
  rrule: Record<string, string> | null; exdates: number[]; recorrenciaDe: number | null; cancelado: boolean;
}

/** Junta as linhas dobradas (continuação começa com espaço ou tab). */
function linhas(texto: string): string[] {
  return texto.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function desescapar(v: string): string {
  return v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

/** Data do iCal: 20261209, 20261209T080000 (hora local ou do TZID) ou 20261209T110000Z. */
export function lerData(valor: string, params: Record<string, string> = {}): { data: Date; diaInteiro: boolean } {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(valor.trim());
  if (!m) throw new Error(`Data do calendário inválida: ${valor}`);
  const [, a, me, d, h, mi, s, z] = m;
  if (!h) return { data: new Date(+a, +me - 1, +d), diaInteiro: true };
  if (z) return { data: new Date(Date.UTC(+a, +me - 1, +d, +h, +mi, +(s ?? 0))), diaInteiro: false };
  const tz = params.TZID;
  if (tz) {
    // Hora "de parede" num fuso: acha o instante que nesse fuso mostra essa hora.
    const alvo = Date.UTC(+a, +me - 1, +d, +h, +mi, +(s ?? 0));
    let t = alvo;
    for (let i = 0; i < 3; i++) t += alvo - paredeNoFuso(t, tz);
    return { data: new Date(t), diaInteiro: false };
  }
  return { data: new Date(+a, +me - 1, +d, +h, +mi, +(s ?? 0)), diaInteiro: false };
}

function paredeNoFuso(instante: number, tz: string): number {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(instante)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  } catch {
    return instante; // fuso desconhecido: usa como se fosse UTC
  }
}

function lerEventos(texto: string): Bruto[] {
  const evs: Bruto[] = [];
  let atual: Partial<Bruto> & { exdates?: number[] } | null = null;
  for (const l of linhas(texto)) {
    if (l === "BEGIN:VEVENT") { atual = { exdates: [], rrule: null, recorrenciaDe: null, cancelado: false, titulo: "", local: "", fim: null }; continue; }
    if (l === "END:VEVENT") {
      if (atual?.inicio) evs.push({ uid: atual.uid ?? `${evs.length}`, ...atual } as Bruto);
      atual = null; continue;
    }
    if (!atual) continue;
    const i = l.indexOf(":");
    if (i < 0) continue;
    const [nome, ...ps] = l.slice(0, i).split(";");
    const params = Object.fromEntries(ps.map((p) => { const [k, v = ""] = p.split("="); return [k.toUpperCase(), v.replace(/^"|"$/g, "")]; }));
    const valor = l.slice(i + 1);
    try {
      switch (nome.toUpperCase()) {
        case "UID": atual.uid = valor.trim(); break;
        case "SUMMARY": atual.titulo = desescapar(valor); break;
        case "LOCATION": atual.local = desescapar(valor); break;
        case "STATUS": atual.cancelado = valor.trim().toUpperCase() === "CANCELLED"; break;
        case "DTSTART": { const d = lerData(valor, params); atual.inicio = d.data; atual.diaInteiro = d.diaInteiro; break; }
        case "DTEND": atual.fim = lerData(valor, params).data; break;
        case "RRULE": atual.rrule = Object.fromEntries(valor.split(";").map((p) => p.split("=") as [string, string]).map(([k, v]) => [k.toUpperCase(), v])); break;
        case "EXDATE": for (const v of valor.split(",")) atual.exdates!.push(lerData(v, params).data.getTime()); break;
        case "RECURRENCE-ID": atual.recorrenciaDe = lerData(valor, params).data.getTime(); break;
      }
    } catch { /* linha que não entendemos: ignora */ }
  }
  return evs;
}

const DIAS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Ocorrências de um evento que se repete, entre de e ate (limita a 2000 passos). */
function repeticoes(e: Bruto, de: Date, ate: Date): Date[] {
  const r = e.rrule!;
  const freq = r.FREQ;
  const intervalo = Math.max(1, Number(r.INTERVAL ?? 1));
  const ateRegra = r.UNTIL ? lerData(r.UNTIL).data : null;
  const contagem = r.COUNT ? Number(r.COUNT) : Infinity;
  const fim = ateRegra && ateRegra < ate ? ateRegra : ate;
  const saida: Date[] = [];
  const hora = [e.inicio.getHours(), e.inicio.getMinutes(), e.inicio.getSeconds()] as const;
  const emDia = (base: Date, somaDias: number) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + somaDias, ...hora);
  let n = 0;
  if (freq === "DAILY") {
    for (let i = 0; i < 2000 && n < contagem; i += intervalo) {
      const d = emDia(e.inicio, i);
      if (d > fim) break;
      n++;
      if (d >= de) saida.push(d);
    }
  } else if (freq === "WEEKLY") {
    const dias = r.BYDAY ? r.BYDAY.split(",").map((x) => DIAS.indexOf(x.slice(-2))).filter((x) => x >= 0).sort() : [e.inicio.getDay()];
    const domingo = emDia(e.inicio, -e.inicio.getDay());
    for (let semana = 0; semana < 2000 && n < contagem; semana += intervalo) {
      let passou = false;
      for (const dia of dias) {
        const d = emDia(domingo, semana * 7 + dia);
        if (d < e.inicio) continue;
        if (d > fim) { passou = true; break; }
        if (n++ >= contagem) break;
        if (d >= de) saida.push(d);
      }
      if (passou) break;
    }
  } else {
    if (e.inicio >= de && e.inicio <= ate) saida.push(e.inicio); // outras frequências: só a primeira
  }
  return saida;
}

/** Eventos do calendário que começam entre de e ate, já com as repetições, em ordem. */
export function eventosEntre(texto: string, de: Date, ate: Date): EventoAgenda[] {
  const brutos = lerEventos(texto);
  // Ocorrências remarcadas ou canceladas substituem a da regra.
  const trocadas = new Set(brutos.filter((b) => b.recorrenciaDe !== null).map((b) => `${b.uid}|${b.recorrenciaDe}`));
  const saida: EventoAgenda[] = [];
  for (const b of brutos) {
    const duracao = b.fim ? b.fim.getTime() - b.inicio.getTime() : null;
    const datas = b.rrule && b.recorrenciaDe === null ? repeticoes(b, de, ate) : b.inicio >= de && b.inicio <= ate ? [b.inicio] : [];
    for (const d of datas) {
      if (b.cancelado) continue;
      if (b.rrule && b.recorrenciaDe === null && (b.exdates.includes(d.getTime()) || trocadas.has(`${b.uid}|${d.getTime()}`))) continue;
      saida.push({ uid: b.uid, titulo: b.titulo, local: b.local, inicio: d, fim: duracao !== null ? new Date(d.getTime() + duracao) : null, diaInteiro: b.diaInteiro });
    }
  }
  return saida.sort((a, b) => a.inicio.getTime() - b.inicio.getTime());
}

/** Aceita o link do Google ("webcal://…" ou "https://…basic.ics") e devolve um https baixável. */
export function linkDaAgenda(url: string): string {
  return url.trim().replace(/^webcal:\/\//i, "https://");
}
