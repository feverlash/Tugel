import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { motion } from "framer-motion";
import { useIslandStore } from "../store/useIslandStore";
import { MicroView } from "./MicroView";
import { IdleView } from "./IdleView";
import { CompactTrackingView } from "./CompactTrackingView";
import { ExpandedPanel } from "./ExpandedPanel";

const ISLAND_SPRING = {
  type: "spring" as const,
  stiffness: 440,
  damping: 32,
  mass: 0.75,
};

export function IslandShell() {
  const activeSession = useIslandStore((s) => s.activeSession);
  const expanded = useIslandStore((s) => s.expanded);
  const pinned = useIslandStore((s) => s.pinned);
  const inputFocused = useIslandStore((s) => s.inputFocused);
  const settings = useIslandStore((s) => s.settings);
  const tasks = useIslandStore((s) => s.tasks);
  const setExpanded = useIslandStore((s) => s.setExpanded);
  const setPinned = useIslandStore((s) => s.setPinned);
  const setInputFocused = useIslandStore((s) => s.setInputFocused);
  const startTimer = useIslandStore((s) => s.startTimer);
  const stopTimer = useIslandStore((s) => s.stopTimer);
  const syncBounds = useIslandStore((s) => s.syncBounds);

  const [hovered, setHovered] = useState(false);
  const [isMicro, setIsMicro] = useState(false);
  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const dwellTimerRef = useRef<number | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const microTimerRef = useRef<number | null>(null);

  const clearHoverTimers = useCallback(() => {
    if (dwellTimerRef.current !== null) {
      window.clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  const collapseNow = useCallback(() => {
    clearHoverTimers();
    setPinned(false);
    setInputFocused(false);
    setExpanded(false);
    setHovered(false);
  }, [clearHoverTimers, setExpanded, setInputFocused, setPinned]);

  // Briefly wake from micro state when timer starts/stops so user gets visual confirmation
  useEffect(() => {
    setIsMicro(false);
  }, [activeSession?.entry_id]);

  // Shrink to icon-only micro pill after micro_delay_sec when untouched & collapsed.
  // Keeping `isMicro` untouched on hover prevents flashing through Medium before expanding.
  useEffect(() => {
    if (microTimerRef.current !== null) {
      window.clearTimeout(microTimerRef.current);
      microTimerRef.current = null;
    }

    if (expanded || pinned || settings.micro_delay_sec < 0) {
      setIsMicro(false);
      return;
    }

    if (hovered) {
      return;
    }

    const delayMs = settings.micro_delay_sec * 1000;
    microTimerRef.current = window.setTimeout(() => {
      setIsMicro(true);
    }, delayMs);

    return () => {
      if (microTimerRef.current !== null) {
        window.clearTimeout(microTimerRef.current);
      }
    };
  }, [expanded, hovered, pinned, activeSession?.entry_id, settings.micro_delay_sec]);

  // Sync target un-transformed layout hitbox coordinates + click-through state to Rust.
  // Using offset* avoids capturing Framer Motion's FLIP scale transform from the previous size.
  const pushBounds = useCallback(() => {
    const el = capsuleRef.current;
    if (!el) return;

    const width = el.offsetWidth || 36;
    const height = el.offsetHeight || 24;
    const left =
      el.offsetWidth > 0
        ? el.offsetLeft
        : Math.max(0, (window.innerWidth - width) / 2);
    const top =
      el.offsetHeight > 0
        ? el.offsetTop
        : settings.position_anchor === "bottom"
          ? Math.max(0, window.innerHeight - 4 - height)
          : 4;
    const shouldIgnoreCursor = !expanded && !hovered && !pinned;

    syncBounds(left, top, width, height, shouldIgnoreCursor);
  }, [expanded, hovered, pinned, settings.position_anchor, syncBounds]);

  useEffect(() => {
    const el = capsuleRef.current;
    if (!el) return;

    pushBounds();
    const ro = new ResizeObserver(() => pushBounds());
    ro.observe(el);
    return () => ro.disconnect();
  }, [pushBounds, expanded, hovered, pinned, isMicro, activeSession]);

  // Auto-collapse when input blurs and pointer is outside
  useEffect(() => {
    if (expanded && !pinned && !inputFocused && !hovered) {
      collapseTimerRef.current = window.setTimeout(() => {
        setExpanded(false);
      }, 350);
    }
    return () => {
      if (collapseTimerRef.current !== null) {
        window.clearTimeout(collapseTimerRef.current);
      }
    };
  }, [expanded, pinned, inputFocused, hovered, setExpanded]);

  // Guarded keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!expanded) return;

      if (e.key === "Escape") {
        e.preventDefault();
        collapseNow();
        return;
      }

      if (e.key === " " || e.code === "Space") {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName ?? "";
        const isEditable =
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          Boolean(target?.isContentEditable);

        if (!isEditable) {
          e.preventDefault();
          if (activeSession) {
            void stopTimer();
          } else if (tasks.length > 0) {
            void startTimer(tasks[0].id);
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded, activeSession, tasks, collapseNow, startTimer, stopTimer]);

  const handleMouseEnter = () => {
    setHovered(true);
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }

    if (!expanded && settings.trigger_mode === "hover") {
      dwellTimerRef.current = window.setTimeout(() => {
        setIsMicro(false);
        setExpanded(true);
      }, settings.hover_dwell_ms);
    }
  };

  const handleMouseLeave = useCallback(() => {
    setHovered(false);
    if (dwellTimerRef.current !== null) {
      window.clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }

    if (expanded && !pinned && !inputFocused) {
      collapseTimerRef.current = window.setTimeout(() => {
        setExpanded(false);
      }, 350);
    }
  }, [expanded, pinned, inputFocused, setExpanded]);

  // Clear stale hover state if cursor leaves or capsule shrinks out from under cursor
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen("island://cursor-left", () => {
      if (!disposed) {
        handleMouseLeave();
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [handleMouseLeave]);

  const handlePillClick = () => {
    if (!expanded) {
      clearHoverTimers();
      setIsMicro(false);
      setExpanded(true);
      setPinned(true);
    }
  };

  const radius = expanded ? 24 : 9999;
  const anchorClass =
    settings.position_anchor === "bottom" ? "items-end pb-1" : "items-start pt-1";

  return (
    <div className={`flex h-full w-full justify-center ${anchorClass}`}>
      <motion.div
        ref={capsuleRef}
        layout
        transition={ISLAND_SPRING}
        onLayoutAnimationComplete={pushBounds}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handlePillClick}
        onContextMenu={(e) => {
          e.preventDefault();
          void invoke("show_island_context_menu");
        }}
        style={{
          borderRadius: radius,
          backgroundColor: "var(--surface-island)",
          boxShadow: isMicro ? "var(--micro-shadow)" : "var(--island-shadow)",
          backdropFilter: "blur(24px)",
        }}
        className={`relative overflow-hidden border border-[var(--border-default)] ${
          !expanded ? "cursor-pointer" : ""
        }`}
      >
        {expanded ? (
          <ExpandedPanel onClose={collapseNow} />
        ) : isMicro ? (
          <MicroView />
        ) : activeSession ? (
          <CompactTrackingView />
        ) : (
          <IdleView />
        )}
      </motion.div>
    </div>
  );
}
