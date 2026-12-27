import type { BrowserContext } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";

/** For specs that count their own feed leads: the demo seed without its samples. */
export async function startWithEmptyInbox(context: BrowserContext) {
  const tables = { ...buildDemoTables(), feed_items: [] };
  await context.addInitScript((seed) => {
    if (!localStorage.getItem("rq_demo_tables_v1")) localStorage.setItem("rq_demo_tables_v1", seed);
  }, JSON.stringify(tables));
}
