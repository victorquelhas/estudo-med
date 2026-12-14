import { useState } from "react";
import * as bq from "../db/questoes";
import { useBanco } from "../contexto";
import { abrirLink } from "../db/tauri";

/** Selo curto, para o cabeçalho da questão e a lista do resultado. */
export function SeloAviso({ aviso, pequeno = false }: { aviso: bq.AvisoGabarito; pequeno?: boolean }) {
  return (
    <span title="O gabarito desta questão não bate com as fontes atuais. Veja o motivo depois de responder."
      className={`rounded-full border border-acento/40 bg-acento/10 font-semibold text-acento-texto ${pequeno ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm"}`}>
      ⚠ {bq.NOME_DO_AVISO[aviso.tipo]}
    </span>
  );
}

/**
 * Aviso de gabarito desatualizado ou discutível, com o botão de ocultar a questão.
 * O motivo pode entregar a resposta, então só aparece com `detalhes` (depois de responder).
 */
export function AvisoGabarito({ aviso, questaoRef, detalhes }: { aviso: bq.AvisoGabarito; questaoRef: string; detalhes: boolean }) {
  const db = useBanco();
  const [oculta, setOculta] = useState(false);
  const alternar = async () => { await bq.ocultarQuestao(db, questaoRef, !oculta); setOculta(!oculta); };
  const ehLink = !!aviso.fonte && /^https?:\/\//i.test(aviso.fonte);
  return (
    <div className="mt-4 rounded-lg border border-acento/30 bg-acento/5 px-4 py-3 text-sm">
      <p className="font-semibold text-acento-texto">{bq.NOME_DO_AVISO[aviso.tipo]}</p>
      {detalhes ? (
        <>
          <p className="mt-1 whitespace-pre-line">{aviso.motivo}</p>
          {aviso.fonte && (
            <p className="mt-1 text-xs text-apagado">
              <span className="font-medium text-tinta-2">Fonte: </span>
              {ehLink
                ? <button className="text-left underline decoration-dotted underline-offset-2 hover:text-tinta" onClick={() => void abrirLink(aviso.fonte!)}>{aviso.fonte} ↗</button>
                : aviso.fonte}
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-apagado">O gabarito oficial pode não valer mais hoje. O motivo aparece depois que você responder.</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        {oculta ? (
          <>
            <span className="text-apagado">Ocultada: não volta nas próximas listas, simulados e revisões.</span>
            <button className="underline underline-offset-2 hover:text-tinta" onClick={() => void alternar()}>Desfazer</button>
          </>
        ) : (
          <button className="rounded-full border border-linha bg-superficie px-3 py-1 font-medium hover:bg-realce" onClick={() => void alternar()}>Ocultar esta questão</button>
        )}
      </div>
    </div>
  );
}
