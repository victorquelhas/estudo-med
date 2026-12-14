/**
 * PDF de um simulado: resumo na primeira página e, depois, cada questão com a resposta do usuário,
 * o gabarito, os comentários e as figuras. Inéditas (IA) aparecem marcadas.
 */
import type { Questao } from "../db/questoes";
import { ehInedita, NOME_DO_AVISO } from "../db/questoes";

export interface ItemPdf {
  numero: number;
  questao: Questao;
  /** null = em branco (ou discursiva). undefined = não chegou a ser respondida. */
  resposta: string | null | undefined;
  acertou: boolean;
  /** Figuras já em data URL (PNG ou JPEG). */
  figuras: { local: string; dataUrl: string }[];
  /** Para inéditas: as questões reais de base, ex. "USP RP 2022". */
  baseadaEm?: string[];
}

export interface InfoPdf { titulo: string; data: Date; porEspecialidade: [string, { feitas: number; acertos: number }][] }

const VERDE = "#2F7D4F", VERMELHO = "#B3410C", CINZA = "#66655F";

type No = Record<string, unknown> | string;

const imagens = (it: ItemPdf, local: string): No[] =>
  it.figuras.filter((f) => f.local.toUpperCase() === local.toUpperCase()).map((f) => ({ image: f.dataUrl, fit: [460, 300], margin: [0, 6, 0, 6] }));

function cabecalho(it: ItemPdf): No {
  const q = it.questao;
  const origem = ehInedita(q)
    ? { text: "Inédita (IA)", color: VERMELHO, bold: true }
    : { text: `${q.banca ?? (q.bancaProvavel ? `${q.bancaProvavel.banca} (provável)` : "Banca não informada")}${q.ano ? ` · ${q.ano}` : q.bancaProvavel ? ` · ${q.bancaProvavel.ano}` : ""}`, bold: true };
  const situacao = it.resposta === undefined ? { text: "não respondida", color: CINZA }
    : !q.gabarito ? { text: "sem gabarito", color: CINZA }
    : it.acertou ? { text: "acertou", color: VERDE, bold: true } : { text: "errou", color: VERMELHO, bold: true };
  return { text: [{ text: `Questão ${it.numero}  ·  `, bold: true }, origem, "  ·  ", situacao], fontSize: 11, margin: [0, 0, 0, 2] };
}

function alternativas(it: ItemPdf): No[] {
  const q = it.questao;
  return q.alternativas.map((a) => {
    const certa = a.letra === q.gabarito;
    const marcada = a.letra === it.resposta;
    const nota = certa && marcada ? "  — sua resposta (correta)" : certa ? "  — gabarito" : marcada ? "  — sua resposta" : "";
    return {
      text: [{ text: `${a.letra}) `, bold: true }, a.texto, nota ? { text: nota, bold: true } : ""],
      color: certa ? VERDE : marcada ? VERMELHO : undefined,
      margin: [8, 2, 0, 2],
    };
  });
}

export function documentoDoSimulado(itens: ItemPdf[], info: InfoPdf): Record<string, unknown> {
  const respondidas = itens.filter((i) => i.resposta !== undefined);
  const acertos = itens.filter((i) => i.acertou).length;
  const ineditas = itens.filter((i) => ehInedita(i.questao)).length;
  const conteudo: No[] = [
    { text: info.titulo, style: "titulo" },
    { text: info.data.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" }), color: CINZA, margin: [0, 0, 0, 12] },
    { text: [{ text: `${acertos} ${acertos === 1 ? "acerto" : "acertos"}`, bold: true }, ` em ${respondidas.length} ${respondidas.length === 1 ? "respondida" : "respondidas"} (${respondidas.length ? Math.round((acertos / respondidas.length) * 100) : 0}%)`,
      itens.length > respondidas.length ? ` · ${itens.length - respondidas.length} sem resposta` : "", ineditas ? ` · ${ineditas} ${ineditas === 1 ? "inédita" : "inéditas"} (IA)` : ""], fontSize: 13, margin: [0, 0, 0, 10] },
  ];
  if (info.porEspecialidade.length) {
    conteudo.push({
      table: { headerRows: 1, widths: ["*", 60, 50], body: [
        [{ text: "Especialidade", bold: true }, { text: "Acertos", bold: true, alignment: "right" }, { text: "%", bold: true, alignment: "right" }],
        ...info.porEspecialidade.map(([e, x]) => [e || "Sem especialidade", { text: `${x.acertos}/${x.feitas}`, alignment: "right" }, { text: `${x.feitas ? Math.round((x.acertos / x.feitas) * 100) : 0}%`, alignment: "right" }]),
      ] },
      layout: "lightHorizontalLines", margin: [0, 0, 0, 10],
    });
  }
  conteudo.push({ text: "Gabarito rápido", style: "secao" });
  conteudo.push({ columns: [0, 1, 2, 3].map((c) => ({ stack: itens.filter((_, k) => k % 4 === c).map((i) => ({
    text: [`${i.numero}. `, { text: i.questao.gabarito ?? "—", bold: true }, i.resposta !== undefined && i.questao.gabarito ? { text: `  (você: ${i.resposta ?? "—"})`, color: i.acertou ? VERDE : VERMELHO } : ""],
    fontSize: 9 })) })), margin: [0, 0, 0, 6] });

  itens.forEach((it, k) => {
    const q = it.questao;
    conteudo.push({ stack: [
      cabecalho(it),
      { text: (q.topicos.length ? q.topicos : [q.area ?? ""]).filter(Boolean).join("  ·  "), fontSize: 8, color: CINZA, margin: [0, 0, 0, 6] },
      { text: q.enunciado, margin: [0, 0, 0, 4] },
      ...imagens(it, "enunciado"),
      ...alternativas(it),
      ...q.alternativas.flatMap((a) => imagens(it, a.letra)),
      ...(q.alternativas.length === 0 ? [{ text: `Gabarito: ${q.gabarito ?? "—"}`, bold: true, margin: [0, 4, 0, 0] }] : []),
      ...(q.aviso ? [{ text: [{ text: `${NOME_DO_AVISO[q.aviso.tipo]}: `, bold: true }, q.aviso.motivo, ...(q.aviso.fonte ? [` Fonte: ${q.aviso.fonte}`] : [])], fontSize: 8, color: "#B3410C", margin: [0, 4, 0, 4] }] : []),
      ...imagens(it, "comentario"),
      ...(q.comentarios?.length ? [{ text: "Comentário", style: "secao" }, ...q.comentarios.flatMap((c) => [
        { text: c.texto, margin: [0, 0, 0, c.fonte ? 1 : 4] },
        ...(c.fonte ? [{ text: [{ text: "Fonte: ", bold: true }, c.fonte.url ? { text: c.fonte.titulo, link: c.fonte.url, color: "#1F6F5C", decoration: "underline" } : c.fonte.titulo], fontSize: 8, color: CINZA, margin: [0, 0, 0, 4] }] : []),
      ])] : []),
      ...(it.baseadaEm?.length ? [{ text: `Baseada em: ${it.baseadaEm.join(", ")}`, fontSize: 8, color: CINZA, margin: [0, 2, 0, 0] }] : []),
    ], pageBreak: k === 0 ? "before" : undefined, margin: [0, 0, 0, 16], unbreakable: false });
    if (k < itens.length - 1) conteudo.push({ canvas: [{ type: "line", x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 0.5, lineColor: "#DAD8D2" }], margin: [0, 0, 0, 12] });
  });

  return {
    info: { title: info.titulo, creator: "Estudo Med" },
    pageSize: "A4",
    pageMargins: [40, 44, 40, 44],
    defaultStyle: { fontSize: 10, lineHeight: 1.25 },
    styles: { titulo: { fontSize: 20, bold: true }, secao: { fontSize: 9, bold: true, color: CINZA, margin: [0, 6, 0, 4] } },
    footer: (pagina: number, total: number) => ({ text: `${info.titulo} · ${pagina}/${total}`, alignment: "center", fontSize: 8, color: CINZA, margin: [0, 16, 0, 0] }),
    content: conteudo,
  };
}

/** Gera o PDF (o pdfmake só é carregado aqui, na hora). */
export async function gerarPdf(doc: Record<string, unknown>): Promise<Uint8Array> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfMake: any = (await import("pdfmake/build/pdfmake")).default;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vfs: any = (await import("pdfmake/build/vfs_fonts")).default;
  pdfMake.addVirtualFileSystem?.(vfs);
  pdfMake.setUrlAccessPolicy?.(() => false); // nada de baixar recursos da internet
  const buf = await pdfMake.createPdf(doc).getBuffer();
  return new Uint8Array(buf);
}

export const dataUrl = (bytes: Uint8Array, mime: string) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(s)}`;
};
