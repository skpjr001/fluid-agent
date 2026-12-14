import { cleanup, signal } from "nsh";
import { errText } from "./api";

/** The reloads of the loaders on screen, for pull-to-refresh. */
const live = new Set<() => Promise<void>>();

/** Reloads every loader on screen; resolves when all are done. */
export function reloadAll(): Promise<void> {
  return Promise.all([...live].map((r) => r())).then(() => undefined);
}

/** Loads `fn` now, and again on `reload()`: the data, the error and whether it is loading. */
export function loader<T>(fn: () => Promise<T>) {
  const data = signal<T | undefined>(undefined);
  const error = signal("");
  const loading = signal(false);
  let seq = 0;
  const reload = async () => {
    const mine = ++seq;
    loading.set(true);
    try {
      const v = await fn();
      if (mine !== seq) return; // a newer load won
      data.set(v);
      error.set("");
    } catch (e) {
      if (mine === seq) error.set(errText(e));
    } finally {
      if (mine === seq) loading.set(false);
    }
  };
  void reload();
  live.add(reload);
  cleanup(() => live.delete(reload));
  return { data, error, loading, reload };
}

/** Runs an action, reporting failure through `onError`; resolves true on success. */
export async function attempt(fn: () => Promise<unknown>, onError: (msg: string) => void): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    onError(errText(e));
    return false;
  }
}
