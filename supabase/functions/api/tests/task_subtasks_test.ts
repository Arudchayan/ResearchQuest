import { validateEntityPayload } from "../routes/entities.ts";

Deno.test("tasks gateway preserves structured subtasks and rejects invalid limits", () => {
  const item = { id: "one", title: "Read methods", done: true };
  const valid = validateEntityPayload("tasks", { title: "Research", subtasks: [item] }, "create");
  if (!valid.ok || JSON.stringify(valid.payload.subtasks) !== JSON.stringify([item])) {
    throw new Error("valid checklist was not included");
  }
  for (const subtasks of [null, [item, item], [{ ...item, title: "x".repeat(201) }], Array(51).fill(item)]) {
    if (validateEntityPayload("tasks", { subtasks }, "update").ok) throw new Error("invalid checklist accepted");
  }
});
