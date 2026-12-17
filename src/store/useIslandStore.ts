import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invokeWithStateRetry } from "../utils/tauri";
import type {
  ActiveSession,
  AppSettings,
  DailySummary,
  InitialData,
  IslandTab,
  ManagerTab,
  Project,
  SleepGapPayload,
  TaskDto,
  TickPayload,
  TimeEntryDto,
} from "../types/island";

interface IslandStore {
  tasks: TaskDto[];
  taskHistory: TaskDto[];
  projects: Project[];
  activeSession: ActiveSession | null;
  elapsedSeconds: number;
  activeTaskTodaySeconds: number;
  todayTotalSeconds: number;
  dailySummary: DailySummary;
  todayEntries: TimeEntryDto[];
  settings: AppSettings;
  sleepPrompt: SleepGapPayload | null;

  expanded: boolean;
  pinned: boolean;
  inputFocused: boolean;
  activeTab: IslandTab;
  error: string | null;
  initialised: boolean;

  init: () => Promise<() => void>;
  refreshData: () => Promise<void>;
  refreshEntries: () => Promise<void>;

  setExpanded: (expanded: boolean) => void;
  setPinned: (pinned: boolean) => void;
  setInputFocused: (focused: boolean) => void;
  setActiveTab: (tab: IslandTab) => void;
  clearError: () => void;

  startTimer: (taskId: string) => Promise<void>;
  stopTimer: () => Promise<void>;
  resolveSleepGap: (entryId: string, action: "keep" | "discard") => Promise<void>;

  createTask: (title: string, projectId: string | null, autoStart: boolean) => Promise<void>;
  updateTask: (taskId: string, title: string, projectId: string | null) => Promise<void>;
  toggleTaskComplete: (taskId: string, isCompleted: boolean) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;

  updateTimeEntry: (entryId: string, startTs: number, endTs: number | null) => Promise<string | null>;
  deleteTimeEntry: (entryId: string) => Promise<void>;

  openManager: (tab?: ManagerTab) => Promise<void>;
  syncBounds: (
    left: number,
    top: number,
    width: number,
    height: number,
    ignoreCursor: boolean
  ) => void;
}

export const DEFAULT_SETTINGS: AppSettings = {
  trigger_mode: "hover",
  hover_dwell_ms: 150,
  micro_delay_sec: 4,
  position_anchor: "top",
  auto_hide_fullscreen: true,
  autostart: false,
  ignored_apps: [],
  sleep_behavior: "ask",
  hotkey: "Ctrl+Shift+Space",
  offset_x: 0,
  offset_y: 4,
  monitor_index: 0,
  data_dir: "",
  theme: "system",
  auto_check_updates: true,
};

export const useIslandStore = create<IslandStore>((set, get) => ({
  tasks: [],
  taskHistory: [],
  projects: [],
  activeSession: null,
  elapsedSeconds: 0,
  activeTaskTodaySeconds: 0,
  todayTotalSeconds: 0,
  dailySummary: { total_seconds: 0, by_project: [] },
  todayEntries: [],
  settings: DEFAULT_SETTINGS,
  sleepPrompt: null,

  expanded: false,
  pinned: false,
  inputFocused: false,
  activeTab: "tasks",
  error: null,
  initialised: false,

  init: async () => {
    await get().refreshData();
    const unlisteners: UnlistenFn[] = [];

    unlisteners.push(
      await listen<TickPayload>("island://tick", (event) => {
        const {
          entry_id,
          elapsed_seconds,
          active_task_today_seconds,
          today_total_seconds,
        } = event.payload;
        const current = get().activeSession;
        if (current && current.entry_id === entry_id) {
          set({
            elapsedSeconds: elapsed_seconds,
            activeTaskTodaySeconds: active_task_today_seconds,
            todayTotalSeconds: today_total_seconds,
          });
        }
      })
    );

    unlisteners.push(
      await listen<ActiveSession>("island://timer-started", (event) => {
        const session = event.payload;
        const now = Math.floor(Date.now() / 1000);
        const task = get().tasks.find((item) => item.id === session.task_id);
        set({
          activeSession: session,
          elapsedSeconds: Math.max(0, now - session.start_ts),
          activeTaskTodaySeconds: task?.today_seconds ?? 0,
          sleepPrompt: null,
        });
      })
    );

    unlisteners.push(
      await listen("island://timer-stopped", () => {
        set({ activeSession: null, elapsedSeconds: 0, activeTaskTodaySeconds: 0 });
      })
    );

    unlisteners.push(
      await listen<SleepGapPayload>("island://sleep-detected", (event) => {
        set({
          sleepPrompt: event.payload,
          expanded: true,
          pinned: true,
          activeTab: "tasks",
        });
        get().syncBounds(20, 4, 420, 380, false);
      })
    );

    unlisteners.push(
      await listen("tasks-changed", () => {
        void get().refreshData();
        if (get().activeTab === "logs") {
          void get().refreshEntries();
        }
      })
    );

    unlisteners.push(
      await listen<AppSettings>("island://settings-updated", (event) => {
        set({ settings: event.payload });
      })
    );

    unlisteners.push(
      await listen("island://toggle-pin", () => {
        const { expanded, pinned } = get();
        const nextOpen = !(expanded && pinned);
        set({
          expanded: nextOpen,
          pinned: nextOpen,
          activeTab: nextOpen ? get().activeTab : "tasks",
        });
      })
    );

    set({ initialised: true });
    return () => {
      for (const u of unlisteners) {
        u();
      }
    };
  },

  refreshData: async () => {
    try {
      const [data, allTasks] = await Promise.all([
        invokeWithStateRetry<InitialData>("get_initial_data"),
        invokeWithStateRetry<TaskDto[]>("get_all_tasks", { includeCompleted: true }),
      ]);
      const now = Math.floor(Date.now() / 1000);
      const elapsed = data.active_session
        ? Math.max(0, now - data.active_session.start_ts)
        : 0;

      const activeTaskToday = data.active_session
        ? (data.tasks.find((item) => item.id === data.active_session?.task_id)?.today_seconds ??
            elapsed)
        : 0;

      set((state) => ({
        tasks: data.tasks,
        taskHistory: allTasks,
        projects: data.projects,
        activeSession: data.active_session,
        elapsedSeconds: elapsed,
        activeTaskTodaySeconds: activeTaskToday,
        todayTotalSeconds: data.daily_summary.total_seconds,
        dailySummary: data.daily_summary,
        settings: data.settings,
        sleepPrompt: data.recovery_gap ?? state.sleepPrompt,
        expanded: data.recovery_gap ? true : state.expanded,
        pinned: data.recovery_gap ? true : state.pinned,
        error: null,
      }));
    } catch (err) {
      set({ error: String(err) });
    }
  },

  refreshEntries: async () => {
    try {
      const entries = await invoke<TimeEntryDto[]>("get_today_entries");
      set({ todayEntries: entries });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  setExpanded: (expanded) => set({ expanded }),
  setPinned: (pinned) => set({ pinned }),
  setInputFocused: (inputFocused) => set({ inputFocused }),
  setActiveTab: (activeTab) => {
    set({ activeTab });
    if (activeTab === "logs") {
      void get().refreshEntries();
    }
  },
  clearError: () => set({ error: null }),

  startTimer: async (taskId) => {
    try {
      const session = await invoke<ActiveSession>("start_timer", { taskId });
      const task = get().tasks.find((item) => item.id === taskId);
      set({
        activeSession: session,
        elapsedSeconds: 0,
        activeTaskTodaySeconds: task?.today_seconds ?? 0,
        sleepPrompt: null,
        error: null,
      });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  stopTimer: async () => {
    try {
      await invoke("stop_timer");
      set({
        activeSession: null,
        elapsedSeconds: 0,
        activeTaskTodaySeconds: 0,
        error: null,
      });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  resolveSleepGap: async (entryId, action) => {
    try {
      const session = await invoke<ActiveSession | null>("resolve_sleep_gap", {
        entryId,
        action,
      });
      const now = Math.floor(Date.now() / 1000);
      set({
        activeSession: session,
        elapsedSeconds: session ? Math.max(0, now - session.start_ts) : 0,
        sleepPrompt: null,
        error: null,
      });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  createTask: async (title, projectId, autoStart) => {
    try {
      await invoke("create_task", { title, projectId, autoStart });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  updateTask: async (taskId, title, projectId) => {
    try {
      await invoke("update_task", { taskId, title, projectId });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  toggleTaskComplete: async (taskId, isCompleted) => {
    try {
      await invoke("toggle_task_complete", { taskId, isCompleted });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  deleteTask: async (taskId) => {
    try {
      await invoke("delete_task", { taskId });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  updateTimeEntry: async (entryId, startTs, endTs) => {
    try {
      await invoke("update_time_entry", { entryId, startTs, endTs });
      set({ error: null });
      return null;
    } catch (err) {
      const message = String(err);
      set({ error: message });
      return message;
    }
  },

  deleteTimeEntry: async (entryId) => {
    try {
      await invoke("delete_time_entry", { entryId });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  openManager: async (tab) => {
    try {
      await invoke("open_manager", { tab: tab ?? null });
    } catch (err) {
      set({ error: String(err) });
    }
  },

  syncBounds: (left, top, width, height, ignoreCursor) => {
    void invoke("set_pill_bounds", {
      left,
      top,
      width,
      height,
      ignoreCursor,
    }).catch(() => {});
  },
}));
