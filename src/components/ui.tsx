import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { useState } from "react";

export function Botao({ variante = "primario", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: "acento" | "primario" | "secundario" | "perigo" | "fantasma" }) {
  // "acento" (laranja) é reservado para a única ação principal de uma tela.
  const estilos = {
    acento: "bg-acento text-tinta font-semibold hover:brightness-105",
    primario: "bg-tinta text-superficie hover:bg-tinta-2",
    secundario: "border border-contorno text-tinta hover:bg-realce",
    perigo: "border border-acento-texto text-acento-texto hover:bg-acento/10",
    fantasma: "text-tinta-2 hover:bg-realce hover:text-tinta",
  }[variante];
  return <button {...p} className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium disabled:opacity-40 ${estilos} ${className}`} />;
}

export function Campo({ className = "", ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={`h-9 rounded-lg border border-borda-campo bg-superficie px-3 text-sm text-tinta placeholder:text-apagado outline-none focus:border-tinta focus:ring-2 focus:ring-tinta/10 ${className}`} />;
}

export function Selecao({ className = "", ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={`h-9 rounded-lg border border-borda-campo bg-superficie px-2.5 text-sm text-tinta outline-none focus:border-tinta ${className}`} />;
}

export function Erro({ mensagem }: { mensagem: string | null }) {
  if (!mensagem) return null;
  return <p className="rounded-lg border border-acento-texto/30 bg-acento/10 px-3 py-2 text-sm text-acento-texto">{mensagem}</p>;
}

/** Botão de apagar que pede um segundo clique, sem janelas de confirmação. */
export function BotaoApagar({ aoConfirmar, rotulo = "Apagar", aviso }: { aoConfirmar: () => void; rotulo?: string; aviso?: ReactNode }) {
  const [armado, setArmado] = useState(false);
  if (!armado) return <Botao variante="fantasma" onClick={() => setArmado(true)}>{rotulo}</Botao>;
  return (
    <span className="inline-flex items-center gap-2">
      {aviso && <span className="text-xs text-apagado">{aviso}</span>}
      <Botao variante="perigo" onClick={() => { setArmado(false); aoConfirmar(); }}>Confirmar</Botao>
      <Botao variante="fantasma" onClick={() => setArmado(false)}>Cancelar</Botao>
    </span>
  );
}

export function dataBr(iso: string | null): string {
  if (!iso) return "";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

/** Cartão branco com rótulo em cima (Início, Desempenho, matéria). */
export function Cartao({ titulo, acao, children, className = "" }: { titulo: ReactNode; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-linha bg-superficie p-5 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-2"><p className="lbl">{titulo}</p>{acao}</div>
      {children}
    </section>
  );
}

/** Barra fina de progresso (0 a 100). */
export function Barra({ valor, cor = "bg-tinta" }: { valor: number; cor?: string }) {
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-realce"><div className={`h-full rounded-full ${cor}`} style={{ width: `${Math.max(0, Math.min(100, valor))}%` }} /></div>;
}

/** Cor da taxa de acerto: abaixo de 50% laranja, até 75% grafite, acima verde. */
export const corDoAcerto = (p: number) => (p < 50 ? "bg-acento" : p < 75 ? "bg-tinta-2" : "bg-acerto");
