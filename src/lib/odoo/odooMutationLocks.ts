const DEFAULT_LOCAL_MUTATION_LOCK_MS = 120_000; // 2 minutos de imunidade contra reversão por sync concorrente

interface GlobalOdooMutationLockState {
  activeLocalBoardWrites: number;
  recentOrderMutationLocks: Map<string, number>;
}

function getLockState(): GlobalOdooMutationLockState {
  const g = globalThis as unknown as {
    __totemOdooMutationLockSingleton?: GlobalOdooMutationLockState;
  };
  if (!g.__totemOdooMutationLockSingleton) {
    g.__totemOdooMutationLockSingleton = {
      activeLocalBoardWrites: 0,
      recentOrderMutationLocks: new Map(),
    };
  }
  return g.__totemOdooMutationLockSingleton;
}

/**
 * Registra uma escrita local ativa (arrastar card, reordenar coluna ou editar status)
 * para que nenhuma sincronização automática com o Odoo inicie no meio da gravação.
 */
export function beginLocalBoardWrite(): () => void {
  const st = getLockState();
  st.activeLocalBoardWrites += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    st.activeLocalBoardWrites = Math.max(0, st.activeLocalBoardWrites - 1);
  };
}

/**
 * Bloqueia temporariamente (por padrão 2 minutos) um pedido recém-movido localmente
 * para impedir que qualquer snapshot do Odoo (mesmo já em andamento) reverta sua coluna/posição.
 */
export function recordLocalOrderMutationLock(
  keys: Array<string | number | null | undefined>,
  durationMs: number = DEFAULT_LOCAL_MUTATION_LOCK_MS
): void {
  const st = getLockState();
  const now = Date.now();
  const until = now + Math.max(5_000, durationMs);
  for (const [k, exp] of st.recentOrderMutationLocks.entries()) {
    if (exp <= now) st.recentOrderMutationLocks.delete(k);
  }
  for (const raw of keys) {
    const clean = String(raw ?? "").trim();
    if (!clean) continue;
    st.recentOrderMutationLocks.set(clean, until);
  }
}

export function isOrderLockedByRecentLocalMutation(
  keys: Array<string | number | null | undefined>
): boolean {
  const st = getLockState();
  const now = Date.now();
  for (const raw of keys) {
    const clean = String(raw ?? "").trim();
    if (!clean) continue;
    const exp = st.recentOrderMutationLocks.get(clean);
    if (exp && exp > now) return true;
    if (exp && exp <= now) st.recentOrderMutationLocks.delete(clean);
  }
  return false;
}

export async function waitForLocalBoardWritesToSettle(maxWaitMs = 4000): Promise<void> {
  const st = getLockState();
  if (st.activeLocalBoardWrites <= 0) return;
  const deadline = Date.now() + Math.max(200, maxWaitMs);
  while (st.activeLocalBoardWrites > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 80));
  }
}
