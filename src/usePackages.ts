import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type PackagesProgress } from "./api";
import { isBoolean, usePref } from "./prefs";

export interface Packages {
  /** Null unless downloading. */
  progress: PackagesProgress | null;
  /** Whether a download finished on this computer before. */
  ready: boolean;
  error: string | null;
  download: () => void;
  stop: () => void;
}

/** Downloading common LaTeX packages for working offline. */
export function usePackages(): Packages {
  const [progress, setProgress] = useState<PackagesProgress | null>(null);
  const [ready, setReady] = usePref("packages.ready", false, isBoolean);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const un = api.onPackagesProgress(setProgress);
    return () => void un.then((f) => f());
  }, []);

  const download = useCallback(async () => {
    setError(null);
    setProgress({ done: 0, total: 1, name: "Starting" });
    try {
      const { cancelled, failed } = await api.downloadPackages();
      if (failed.length > 0) {
        setError(`Not everything could be downloaded (${failed.join(", ")}). Check your internet connection, then try again.`);
      } else if (!cancelled) setReady(true);
    } catch (e) {
      setError(String(e));
    } finally {
      setProgress(null);
    }
  }, [setReady]);

  return useMemo(
    () => ({
      progress,
      ready,
      error,
      download: () => void download(),
      stop: () => void api.cancelPackages().catch(console.error),
    }),
    [download, error, progress, ready],
  );
}
