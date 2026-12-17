import type { TaskDto } from "../types/island";

/** Removes trailing/inline `#project` tags from a task input for clean title matching. */
export function stripProjectTags(input: string): string {
  return input.replace(/#[^\s#]+/g, " ").replace(/\s+/g, " ").trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scoreTaskMatch(
  cleanQueryLower: string,
  tokens: string[],
  task: TaskDto
): number {
  const titleLower = task.title.trim().toLowerCase();
  if (!titleLower) return -1;

  let score = 0;
  if (titleLower === cleanQueryLower) {
    score += 2000;
  } else if (titleLower.startsWith(cleanQueryLower)) {
    score += 1200;
  } else if (new RegExp(`(^|\\s)${escapeRegExp(cleanQueryLower)}`).test(titleLower)) {
    score += 800;
  } else if (titleLower.includes(cleanQueryLower)) {
    score += 450;
  } else if (
    tokens.length > 1 &&
    tokens.every((tok) => titleLower.includes(tok))
  ) {
    score += 320;
  } else if (task.project_name && task.project_name.toLowerCase().includes(cleanQueryLower)) {
    score += 180;
  } else {
    return -1;
  }

  // Prefer tasks that have recorded time history within the same match tier
  if (task.total_seconds > 0) score += 80;
  return score;
}

/**
 * Returns deduplicated historical task suggestions ranked by relevance to what the user is typing.
 */
export function getTaskRecommendations(
  rawQuery: string,
  historyTasks: TaskDto[],
  limit = 5
): TaskDto[] {
  const cleanQuery = stripProjectTags(rawQuery).toLowerCase();
  if (!cleanQuery || historyTasks.length === 0 || limit <= 0) {
    return [];
  }

  const tokens = cleanQuery.split(/\s+/).filter(Boolean);
  const scoredByKey = new Map<string, { task: TaskDto; score: number }>();

  for (const task of historyTasks) {
    const score = scoreTaskMatch(cleanQuery, tokens, task);
    if (score < 0) continue;

    const dedupeKey = `${task.title.trim().toLowerCase()}::${task.project_id ?? ""}`;
    const existing = scoredByKey.get(dedupeKey);
    if (
      !existing ||
      score > existing.score ||
      (score === existing.score &&
        (task.total_seconds > existing.task.total_seconds ||
          task.created_at > existing.task.created_at))
    ) {
      scoredByKey.set(dedupeKey, { task, score });
    }
  }

  return Array.from(scoredByKey.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.task.today_seconds !== a.task.today_seconds) {
        return b.task.today_seconds - a.task.today_seconds;
      }
      if (b.task.total_seconds !== a.task.total_seconds) {
        return b.task.total_seconds - a.task.total_seconds;
      }
      return b.task.created_at - a.task.created_at;
    })
    .slice(0, limit)
    .map((entry) => entry.task);
}
