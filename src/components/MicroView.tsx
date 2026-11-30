import { Clock, Play } from "lucide-react";
import { useIslandStore } from "../store/useIslandStore";

export function MicroView() {
  const activeSession = useIslandStore((s) => s.activeSession);

  if (activeSession) {
    return (
      <div
        title={`${activeSession.task_title} (Running)`}
        className="flex h-[24px] w-[40px] items-center justify-center gap-1 px-2"
      >
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10B981]" />
        </span>
        <Play className="h-2.5 w-2.5 fill-[#10B981] text-[#10B981]" />
      </div>
    );
  }

  return (
    <div
      title="Idle - Hover or click to open tasks"
      className="flex h-[22px] w-[34px] items-center justify-center px-2"
    >
      <Clock className="h-3 w-3 text-[#60A5FA]" />
    </div>
  );
}
