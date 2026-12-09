import type { Area, BancaIrma, Destaque, PerfilProva } from "../simulado/perfil";
import { pesosPorEspecialidade } from "../simulado/planejar";
import { normalizar } from "../db/repo";

/** Formato dos arquivos de preset que o app lê e grava (o mesmo que a skill do Claude gera). */
export const FORMATO = "estudo-med/presets-provas";
export const VERSAO = 1;

export interface Leitura { presets: PerfilProva[]; avisos: string[] }

const slug = (s: string) => normalizar(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "prova";
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Number(v.replace("%", "").replace(",", ".")) : NaN);
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Lê um arquivo de presets. Aceita { formato, presets: [...] }, { presets: [...] }, uma lista
 * de presets ou um preset sozinho. Cada preset pode vir com `areas` (como os do app) ou só
 * com `pesos` ({ "Cardiologia": 8, ... } em % da prova) e `temas` por especialidade.
 * Especialidades são casadas com as do app sem ligar para acento/maiúscula; o que não casar vira aviso.
 */
export function lerArquivoPresets(conteudo: string, especialidades: string[]): Leitura {
  let dados: unknown;
  try { dados = JSON.parse(conteudo); } catch { throw new Error("O arquivo não é um JSON válido."); }
  const obj = dados as Record<string, unknown>;
  const brutos = Array.isArray(dados) ? dados : Array.isArray(obj?.presets) ? obj.presets as unknown[] : obj && typeof obj === "object" ? [obj] : [];
  if (!brutos.length) throw new Error("Nenhum preset no arquivo.");
  if (typeof obj?.versao === "number" && obj.formato === FORMATO && obj.versao > VERSAO) throw new Error("Este arquivo é de uma versão mais nova do app. Atualize o app.");

  const porNome = new Map(especialidades.map((e) => [normalizar(e), e]));
  const avisos: string[] = [];
  const presets: PerfilProva[] = [];

  brutos.forEach((b, i) => {
    const p = (b ?? {}) as Record<string, unknown>;
    const nome = texto(p.nome);
    const rot = nome || `preset ${i + 1}`;
    if (!nome) { avisos.push(`${rot}: sem nome, ignorado.`); return; }
    const esp = (v: unknown, onde: string) => {
      const e = porNome.get(normalizar(texto(v)));
      if (!e && texto(v)) avisos.push(`${rot}: especialidade "${texto(v)}" (${onde}) não existe no app e foi ignorada.`);
      return e ?? null;
    };

    const areas: Area[] = [];
    // Atalho: pesos por especialidade (uma área por especialidade).
    if (p.pesos && typeof p.pesos === "object") {
      for (const [k, v] of Object.entries(p.pesos as Record<string, unknown>)) {
        const e = esp(k, "pesos"); const w = num(v);
        if (e && w > 0) areas.push({ area: e, peso: w, especialidades: [e], temas: [], assuntosTop: [] });
      }
    }
    for (const a of lista(p.areas)) {
      const r = (a ?? {}) as Record<string, unknown>;
      const ess = lista(r.especialidades).map((x) => esp(x, `área ${texto(r.area)}`)).filter((x): x is string => !!x);
      if (!ess.length) { avisos.push(`${rot}: área "${texto(r.area) || "sem nome"}" sem especialidade conhecida, ignorada.`); continue; }
      const peso = num(r.peso);
      areas.push({
        area: texto(r.area) || ess.join(", "),
        peso: peso >= 0 ? peso : 0,
        especialidades: [...new Set(ess)],
        temas: lista(r.temas).map((t) => {
          const x = (t ?? {}) as Record<string, unknown>;
          const e = x.especialidade ? esp(x.especialidade, `tema ${texto(x.nome)}`) : null;
          return { nome: texto(x.nome), percentual: num(x.percentual), ...(e ? { especialidade: e } : {}) };
        }).filter((t) => t.nome && t.percentual >= 0),
        assuntosTop: lista(r.assuntosTop).map(texto).filter(Boolean),
      });
    }
    // Temas soltos (no atalho de pesos): entram numa área de peso 0, só para puxar esses temas.
    for (const t of lista(p.temas)) {
      const x = (t ?? {}) as Record<string, unknown>;
      const e = esp(x.especialidade, `tema ${texto(x.nome)}`);
      const pc = num(x.percentual);
      if (!e || !texto(x.nome) || !(pc >= 0)) continue;
      let a = areas.find((y) => y.peso === 0 && y.especialidades.length === 1 && y.especialidades[0] === e);
      if (!a) { a = { area: `Temas de ${e}`, peso: 0, especialidades: [e], temas: [], assuntosTop: [] }; areas.push(a); }
      a.temas.push({ nome: texto(x.nome), percentual: pc, especialidade: e });
    }
    if (!areas.some((a) => a.peso > 0)) { avisos.push(`${rot}: sem pesos de especialidade, ignorado.`); return; }

    const destaques: Destaque[] = lista(p.destaques).flatMap((d) => {
      const x = (d ?? {}) as Record<string, unknown>;
      const e = esp(x.especialidade, `destaque ${texto(x.nome)}`);
      const tipo = x.tipo === "acimaMedia" || x.tipo === "menosIncidente" ? x.tipo : "incidencia";
      const valor = num(x.valor);
      if (!e || !texto(x.nome) || !(valor >= 0)) return [];
      const palavras = lista(x.palavras).map((w) => normalizar(texto(w)));
      return [{ nome: texto(x.nome), especialidade: e, palavras: palavras.length ? palavras : [normalizar(texto(x.nome))], tipo, valor }];
    });
    const bancasIrmas: BancaIrma[] = lista(p.bancasIrmas).flatMap((b) => {
      const x = (b ?? {}) as Record<string, unknown>;
      const sigla = texto(x.sigla).toUpperCase();
      if (!sigla) return [];
      const s = num(x.similaridade);
      return [{ sigla, nome: texto(x.nome) || sigla, similaridade: Number.isFinite(s) ? s : null, motivo: texto(x.motivo) }];
    });
    const pesoBase = p.pesoBase && typeof p.pesoBase === "object"
      ? Object.fromEntries(Object.entries(p.pesoBase as Record<string, unknown>).map(([k, v]) => [porNome.get(normalizar(k)), num(v)]).filter(([k, v]) => k && (v as number) >= 0))
      : undefined;

    presets.push({
      id: slug(texto(p.id) || nome),
      nome,
      instituicao: texto(p.instituicao),
      siglasNoBanco: lista(p.siglasNoBanco).map((s) => texto(s).toUpperCase()).filter(Boolean),
      fontes: lista(p.fontes).map((f) => { const x = (f ?? {}) as Record<string, unknown>; return { titulo: texto(x.titulo), periodo: texto(x.periodo), arquivo: texto(x.arquivo) }; }).filter((f) => f.titulo),
      areas, destaques, bancasIrmas,
      notas: lista(p.notas).map(texto).filter(Boolean),
      ...(pesoBase && Object.keys(pesoBase).length ? { pesoBase } : {}),
    });
    if (!presets[presets.length - 1].siglasNoBanco.length) avisos.push(`${nome}: sem siglas da banca no banco de questões; o simulado vai usar só as bancas irmãs e as outras.`);
  });
  if (!presets.length) throw new Error(avisos.join(" ") || "Nenhum preset válido no arquivo.");
  return { presets, avisos };
}

/** Arquivo para compartilhar ou guardar presets. */
export function arquivoDePresets(perfis: PerfilProva[]): string {
  return JSON.stringify({ formato: FORMATO, versao: VERSAO, exportadoEm: new Date().toISOString().slice(0, 10), presets: perfis }, null, 2);
}

/**
 * Perfil a partir do editor: pesos finais por especialidade (em %), mantendo os temas e
 * assuntos do perfil original em áreas de peso 0 (eles só puxam temas, não mudam a conta).
 */
export function perfilDoEditor(base: PerfilProva | null, campos: { id?: string; nome: string; instituicao: string; siglasNoBanco: string[]; pesos: Record<string, number>; bancasIrmas: BancaIrma[]; notas: string[] }): PerfilProva {
  const areas: Area[] = Object.entries(campos.pesos).filter(([, w]) => w > 0).map(([e, w]) => ({ area: e, peso: w, especialidades: [e], temas: [], assuntosTop: [] }));
  for (const a of base?.areas ?? []) if (a.temas.length || a.assuntosTop.length) areas.push({ ...a, peso: 0 });
  return {
    id: campos.id ?? slug(campos.nome),
    nome: campos.nome.trim(),
    instituicao: campos.instituicao.trim(),
    siglasNoBanco: campos.siglasNoBanco,
    fontes: base?.fontes ?? [],
    areas,
    // Destaques de especialidade inteira já estão nos pesos mostrados no editor; os de tema continuam.
    destaques: (base?.destaques ?? []).filter((d) => !(d.palavras.length === 1 && d.palavras[0] === "")),
    bancasIrmas: campos.bancasIrmas,
    notas: campos.notas,
  };
}

/** Pesos em % por especialidade, como o simulado usa (para abrir no editor). */
export function pesosEmPercentual(perfil: PerfilProva): Record<string, number> {
  return Object.fromEntries(Object.entries(pesosPorEspecialidade(perfil)).map(([e, w]) => [e, Math.round(w * 1000) / 10]));
}
