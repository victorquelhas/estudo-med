import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { abrirBancoQuestoes, bancoInstalado } from "./db/tauri";
import type { Db } from "./db/tipos";

export const BancoContexto = createContext<Db | null>(null);

export function useBanco(): Db {
  const db = useContext(BancoContexto);
  if (!db) throw new Error("Banco não carregado");
  return db;
}

/** Roda uma ação no banco e guarda a mensagem de erro para mostrar na tela. */
export function useAcao() {
  const [erro, setErro] = useState<string | null>(null);
  const rodar = useCallback(async (fn: () => Promise<unknown>) => {
    setErro(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, []);
  return { erro, setErro, rodar };
}


/** O banco de questões, se já foi instalado (null enquanto abre ou se não houver). */
export function useBancoQuestoes(): Db | null {
  const [banco, setBanco] = useState<Db | null>(null);
  useEffect(() => {
    let vivo = true;
    void bancoInstalado().then(async (ok) => { if (ok && vivo) setBanco(await abrirBancoQuestoes()); }).catch(() => undefined);
    return () => { vivo = false; };
  }, []);
  return banco;
}
