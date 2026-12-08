import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { useState } from "react";

export function Botao({ variante = "primario", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: "primario" | "secundario" | "perigo" | "fantasma" }) {
  const estilos = {
    primario: "bg-marca text-white hover:brightness-110",
    secundario: "bg-white border border-stone-300 hover:bg-stone-100",
    perigo: "bg-white border border-red-300 text-red-700 hover:bg-red-50",
    fantasma: "text-stone-600 hover:bg-stone-200/60",
  }[variante];
  return <button {...p} className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-40 ${estilos} ${className}`} />;
}

export function Campo({ className = "", ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={`rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 ${className}`} />;
}

export function Selecao({ className = "", ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={`rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-marca ${className}`} />;
}

export function Erro({ mensagem }: { mensagem: string | null }) {
  if (!mensagem) return null;
  return <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{mensagem}</p>;
}

/** Botão de apagar que pede um segundo clique, sem janelas de confirmação. */
export function BotaoApagar({ aoConfirmar, rotulo = "Apagar", aviso }: { aoConfirmar: () => void; rotulo?: string; aviso?: ReactNode }) {
  const [armado, setArmado] = useState(false);
  if (!armado) return <Botao variante="fantasma" onClick={() => setArmado(true)}>{rotulo}</Botao>;
  return (
    <span className="inline-flex items-center gap-2">
      {aviso && <span className="text-xs text-stone-500">{aviso}</span>}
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
