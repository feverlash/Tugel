import { useEffect, useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useTheme } from "./hooks/useTheme";
import { useIslandStore } from "./store/useIslandStore";
import { IslandShell } from "./components/IslandShell";
import { ManagerApp } from "./pages/ManagerApp";

function detectIsManagerRoute(): boolean {
  if (window.location.hash.startsWith("#/manager")) {
    return true;
  }
  try {
    return getCurrentWebviewWindow().label === "manager";
  } catch {
    return false;
  }
}

function IslandRoot() {
  const init = useIslandStore((s) => s.init);
  const theme = useIslandStore((s) => s.settings.theme);

  useTheme(theme);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void init().then((fn) => {
      if (disposed) {
        fn();
      } else {
        cleanup = fn;
      }
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [init]);

  return <IslandShell />;
}

export default function App() {
  const [isManager, setIsManager] = useState<boolean>(detectIsManagerRoute);

  useEffect(() => {
    const syncRoute = () => setIsManager(detectIsManagerRoute());
    window.addEventListener("hashchange", syncRoute);
    return () => window.removeEventListener("hashchange", syncRoute);
  }, []);

  useEffect(() => {
    document.body.style.backgroundColor = isManager ? "var(--surface-window)" : "transparent";
  }, [isManager]);

  return isManager ? <ManagerApp /> : <IslandRoot />;
}
