import { useCallback, useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "installing"
  | "error";

export interface UpdaterController {
  currentVersion: string;
  status: UpdateStatus;
  availableVersion: string | null;
  releaseNotes: string | null;
  downloadPercent: number | null;
  downloadedBytes: number;
  totalBytes: number | null;
  error: string | null;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;
}

/**
 * Manages Tauri application update checks, downloads, and restarts via GitHub Releases.
 */
export function useUpdater(
  settingsLoaded: boolean,
  autoCheckEnabled: boolean
): UpdaterController {
  const [currentVersion, setCurrentVersion] = useState("0.1.1");
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [releaseNotes, setReleaseNotes] = useState<string | null>(null);
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingUpdateRef = useRef<Update | null>(null);
  const didAutoCheckRef = useRef(false);

  useEffect(() => {
    void getVersion()
      .then((v) => setCurrentVersion(v))
      .catch(() => {});

    return () => {
      const stale = pendingUpdateRef.current;
      pendingUpdateRef.current = null;
      if (stale) {
        void stale.close().catch(() => {});
      }
    };
  }, []);

  const checkForUpdates = useCallback(async (silent = false) => {
    setStatus("checking");
    if (!silent) {
      setError(null);
    }

    try {
      const update = await check();
      if (pendingUpdateRef.current && pendingUpdateRef.current !== update) {
        void pendingUpdateRef.current.close().catch(() => {});
      }
      pendingUpdateRef.current = update;

      if (update) {
        setAvailableVersion(update.version);
        setReleaseNotes(update.body?.trim() || null);
        setDownloadedBytes(0);
        setTotalBytes(null);
        setStatus("available");
      } else {
        setAvailableVersion(null);
        setReleaseNotes(null);
        setStatus(silent ? "idle" : "up-to-date");
      }
    } catch (err) {
      if (silent) {
        setStatus("idle");
      } else {
        setError(String(err));
        setStatus("error");
      }
    }
  }, []);

  useEffect(() => {
    if (!settingsLoaded || !autoCheckEnabled || didAutoCheckRef.current) {
      return;
    }
    didAutoCheckRef.current = true;
    const timer = window.setTimeout(() => {
      void checkForUpdates(true);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [settingsLoaded, autoCheckEnabled, checkForUpdates]);

  const installUpdate = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update) return;

    setStatus("downloading");
    setError(null);
    setDownloadedBytes(0);
    setTotalBytes(null);

    try {
      let accumulated = 0;
      await update.downloadAndInstall(
        (event) => {
          if (event.event === "Started") {
            accumulated = 0;
            setTotalBytes(event.data.contentLength ?? null);
          } else if (event.event === "Progress") {
            accumulated += event.data.chunkLength;
            setDownloadedBytes(accumulated);
          } else if (event.event === "Finished") {
            setStatus("installing");
          }
        },
        { restartAfterInstall: true }
      );
      await relaunch();
    } catch (err) {
      setError(String(err));
      setStatus("error");
    }
  }, []);

  const downloadPercent =
    totalBytes && totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : null;

  return {
    currentVersion,
    status,
    availableVersion,
    releaseNotes,
    downloadPercent,
    downloadedBytes,
    totalBytes,
    error,
    checkForUpdates,
    installUpdate,
  };
}
