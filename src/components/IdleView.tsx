import { useIslandStore } from "../store/useIslandStore";
import { formatCompactDuration } from "../utils/format";

export function IdleView() {
  const todayTotalSeconds = useIslandStore((s) => s.todayTotalSeconds);

  return (
    <div className="flex h-[30px] w-[190px] items-center justify-between px-3.5 text-[11px] font-medium text-[var(--text-secondary)]">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-[#3B82F6] shadow-[0_0_8px_rgba(59,130,246,0.75)]" />
        <span className="tracking-tight text-[var(--text-primary)]">Ready to Focus</span>
      </div>
      <span className="tabular-nums-mono text-[10px] text-[var(--text-muted)]">
        {formatCompactDuration(todayTotalSeconds)}
      </span>
    </div>
  );
}
