/** Marca do app: a mesma cruz de cartões do ícone, com o cartão do centro no acento. */
export function Marca({ tamanho = 24 }: { tamanho?: number }) {
  const cartoes: [number, number][] = [[8.5, 0.5], [0.5, 8.5], [16.5, 8.5], [8.5, 16.5]];
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-tinta">
      {cartoes.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="7" height="7" rx="1.5" fill="currentColor" />)}
      <rect x="8.5" y="8.5" width="7" height="7" rx="1.5" fill="var(--color-acento)" />
    </svg>
  );
}
