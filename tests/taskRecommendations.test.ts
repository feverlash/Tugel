import test from "node:test";
import assert from "node:assert/strict";
import type { TaskDto } from "../src/types/island.ts";
import { getTaskRecommendations, stripProjectTags } from "../src/utils/taskRecommendations.ts";

function makeTask(partial: Partial<TaskDto> & { id: string; title: string }): TaskDto {
  return {
    project_id: null,
    project_name: null,
    project_color: null,
    is_completed: false,
    today_seconds: 0,
    total_seconds: 0,
    created_at: 1000,
    ...partial,
  };
}

test("stripProjectTags removes inline hashtags cleanly", () => {
  assert.equal(stripProjectTags("Internal Meeting #Ops"), "Internal Meeting");
  assert.equal(stripProjectTags("  #Dev   Bug Fix  "), "Bug Fix");
});

test("getTaskRecommendations prioritizes prefix matches and history usage", () => {
  const history: TaskDto[] = [
    makeTask({
      id: "1",
      title: "External Client Review",
      project_id: "p1",
      project_name: "Client",
      total_seconds: 3600,
    }),
    makeTask({
      id: "2",
      title: "Internal Meeting Weekly",
      project_id: "p2",
      project_name: "Ops",
      is_completed: true,
      total_seconds: 5400,
    }),
    makeTask({
      id: "3",
      title: "Prepare Internal Audit Doc",
      project_id: "p2",
      project_name: "Ops",
      total_seconds: 1200,
    }),
    makeTask({
      id: "4",
      title: "Internal Sync Design",
      total_seconds: 600,
    }),
  ];

  const results = getTaskRecommendations("internal", history);
  assert.equal(results.length, 3);
  assert.equal(results[0].title, "Internal Meeting Weekly");
  assert.equal(results[1].title, "Internal Sync Design");
  assert.equal(results[2].title, "Prepare Internal Audit Doc");

  const multiToken = getTaskRecommendations("int meet", history);
  assert.equal(multiToken.length, 1);
  assert.equal(multiToken[0].title, "Internal Meeting Weekly");

  assert.deepEqual(getTaskRecommendations("   ", history), []);
});

test("getTaskRecommendations deduplicates repeated tasks keeping higher history", () => {
  const history: TaskDto[] = [
    makeTask({ id: "old", title: "Internal Meeting", total_seconds: 0, created_at: 100 }),
    makeTask({ id: "used", title: "internal meeting", total_seconds: 1800, created_at: 200 }),
  ];

  const results = getTaskRecommendations("internal", history);
  assert.equal(results.length, 1);
  assert.equal(results[0].id, "used");
});
