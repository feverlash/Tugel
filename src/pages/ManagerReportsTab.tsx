import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, FileText } from "lucide-react";
import type { ReportSummary } from "../types/island";
import { daysAgoDateStr, formatCompactDuration } from "../utils/format";

export function ManagerReportsTab({ refreshTick }: { refreshTick: number }) {
  const [startDate, setStartDate] = useState(daysAgoDateStr(6));
  const [endDate, setEndDate] = useState(daysAgoDateStr(0));
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    const res = await invoke<ReportSummary>("get_report_summary", {
      startDate,
      endDate,
    });
    setReport(res);
  }, [startDate, endDate]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, refreshTick]);

  const handleExport = async (fmt: "csv" | "json" | "pdf") => {
    try {
      const savedPath = await invoke<string | null>("export_report_dialog", {
        format: fmt,
        startDate,
        endDate,
      });
      if (!savedPath) return;
      setStatusMsg(`Saved ${fmt.toUpperCase()} to ${savedPath}`);
      window.setTimeout(() => setStatusMsg(null), 4000);
    } catch (err) {
      setStatusMsg(String(err));
    }
  };

  const maxDaySeconds = Math.max(
    1,
    ...(report?.by_day.map((d) => d.total_seconds) ?? [1])
  );

  const avgSeconds =
    report && report.by_day.length > 0
      ? Math.round(report.total_seconds / report.by_day.length)
      : 0;

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Range & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setStartDate(daysAgoDateStr(0));
              setEndDate(daysAgoDateStr(0));
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-[var(--text-secondary)] hover:border-[#3B82F6]/60"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => {
              setStartDate(daysAgoDateStr(6));
              setEndDate(daysAgoDateStr(0));
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-card)] px-2.5 py-1.5 text-[var(--text-secondary)] hover:border-[#3B82F6]/60"
          >
            Last 7 Days
          </button>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
          />
          <span className="text-[var(--text-muted)]">-</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--surface-input)] px-2 text-[var(--text-primary)] outline-none"
          />
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => void handleExport("csv")}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => void handleExport("json")}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => void handleExport("pdf")}
            className="flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 font-medium text-white hover:bg-[#2563EB]"
          >
            <FileText className="h-3.5 w-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-3 py-2 text-xs text-[var(--accent-blue-text)]">
          {statusMsg}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Total Tracked</div>
          <div className="tabular-nums-mono mt-1 text-xl font-bold text-[var(--text-primary)]">
            {formatCompactDuration(report?.total_seconds ?? 0)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Daily Average</div>
          <div className="tabular-nums-mono mt-1 text-xl font-bold text-[var(--accent-blue-text)]">
            {formatCompactDuration(avgSeconds)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Projects Active</div>
          <div className="tabular-nums-mono mt-1 text-xl font-bold text-[var(--text-primary)]">
            {report?.by_project.length ?? 0}
          </div>
        </div>
      </div>

      {/* Daily Chart + Project Breakdown */}
      <div className="grid flex-1 grid-cols-1 gap-4 overflow-hidden md:grid-cols-2">
        {/* Daily Breakdown Bars */}
        <div className="flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Daily Activity
          </h3>
          <div className="island-scroll flex flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
            {report?.by_day.map((day) => {
              const widthPct = Math.max(
                day.total_seconds > 0 ? 4 : 0,
                Math.round((day.total_seconds / maxDaySeconds) * 100)
              );
              return (
                <div key={day.date_label} className="flex items-center gap-2 text-xs">
                  <span className="tabular-nums-mono w-16 shrink-0 text-[11px] text-[var(--text-muted)]">
                    {day.date_label}
                  </span>
                  <div className="flex h-4 flex-1 overflow-hidden rounded-md bg-[var(--surface-elevated)]">
                    {day.total_seconds > 0 && (
                      <div
                        className="flex h-full overflow-hidden rounded-md"
                        style={{ width: `${widthPct}%` }}
                      >
                        {day.by_project.map((seg) => (
                          <div
                            key={seg.project_id ?? "none"}
                            title={`${seg.project_name}: ${formatCompactDuration(seg.total_seconds)}`}
                            style={{
                              width: `${(seg.total_seconds / day.total_seconds) * 100}%`,
                              backgroundColor: seg.project_color,
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="tabular-nums-mono w-14 shrink-0 text-right text-[11px] text-[var(--text-secondary)]">
                    {formatCompactDuration(day.total_seconds)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Project Breakdown Table */}
        <div className="flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-3.5">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            By Project
          </h3>
          <div className="island-scroll flex flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
            {(report?.by_project.length ?? 0) === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                No tracked hours in selected date range.
              </div>
            ) : (
              report?.by_project.map((proj) => {
                const pct =
                  report.total_seconds > 0
                    ? Math.round((proj.total_seconds / report.total_seconds) * 100)
                    : 0;
                return (
                  <div key={proj.project_id ?? "none"} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: proj.project_color }}
                        />
                        <span className="font-medium text-[var(--text-primary)]">
                          {proj.project_name}
                        </span>
                      </div>
                      <span className="tabular-nums-mono text-[var(--text-secondary)]">
                        {formatCompactDuration(proj.total_seconds)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: proj.project_color,
                        }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
