import { Square } from "lucide-react";
import { useIslandStore } from "../store/useIslandStore";
import { formatStopwatch } from "../utils/format";

export function CompactTrackingView() {
  const activeSession = useIslandStore((s) => s.activeSession);
  const elapsedSeconds = useIslandStore((s) => s.elapsedSeconds);
  const stopTimer = useIslandStore((s) => s.stopTimer);

  if (!activeSession) return null;

  return (
    <div className="flex h-[34px] w-[340px] items-center justify-between gap-2 px-3 text-xs">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10B981]" />
        </span>
        <span className="truncate font-medium text-[var(--text-primary)]">
          {activeSession.task_title}
        </span>
        {activeSession.project_name && (
          <span className="max-w-[90px] shrink-0 truncate text-[11px] text-[var(--accent-blue-text)]">
            {activeSession.project_name}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="tabular-nums-mono text-[11px] font-semibold text-[#10B981]">
          {formatStopwatch(elapsedSeconds)}
        </span>
        <button
          type="button"
          title="Stop Timer"
          onClick={(e) => {
            e.stopPropagation();
            void stopTimer();
          }}
          className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-red-bg)] text-[var(--accent-red-text)] transition-colors hover:opacity-90"
        >
          <Square className="h-2.5 w-2.5 fill-current" />
        </button>
      </div>
    </div>
  );
}
