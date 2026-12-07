import { expect, test, type Page, type BrowserContext } from "@playwright/test";
import { enableDemoMode } from "./a11y";

const paperId="paper-0004";
const originalTitle="Attention Is All You Need";
const aTitle="Tab A title only";
const b={authors:["Synthetic Author B"],abstract:"Synthetic abstract saved in tab B",status:"Reading"};
const url="/papers/"+paperId;
const panel=(page:Page)=>page.getByRole("dialog",{name:"Paper Details"});
const edit=(page:Page)=>panel(page).getByRole("button",{name:"Edit paper",exact:true});
const save=(page:Page)=>panel(page).getByRole("button",{name:"Save changes",exact:true});
const title=(page:Page)=>panel(page).getByRole("textbox",{name:"Paper title"});
const stored=(page:Page)=>page.evaluate(id=>{
  const x=JSON.parse(localStorage.getItem("rq_demo_tables_v1")??"{}").papers?.find((row:{id:string})=>row.id===id);
  return x&&{title:x.title,authors:x.authors,abstract:x.abstract,status:x.status};
},paperId);
const writes=(page:Page)=>page.evaluate(()=>Reflect.get(window,"qa928").writes);
test.use({timezoneId:"UTC",reducedMotion:"reduce",viewport:{width:1440,height:900}});

async function installFixture(context: BrowserContext) {
  await enableDemoMode(context);
  await context.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/,r=>r.abort());
  await context.route("**/papers/"+paperId,async r=>{
    if(r.request().resourceType()!=="document") return r.continue();
    const requestHeaders = r.request().headers();
    delete requestHeaders["if-none-match"];
    delete requestHeaders["if-modified-since"];
    const response = await r.fetch({ url: new URL("/", r.request().url()).href, headers: { ...requestHeaders, "cache-control": "no-cache" } });
    const html = await response.text();
    const entry=/<script\b[^>]*src="\/src\/main\.tsx(?:\?[^"]*)?"[^>]*><\/script>/;
    if(!entry.test(html)) throw new Error(`Local Vite entry missing (HTTP ${response.status()}, ${html.length} bytes)`);
    const fixture=`<script type="module">
      import {demoSupabase,reloadDemoTablesFromStorage} from "/src/lib/demoSupabase.ts";
      import {useShellStore} from "/src/store/shellStore.ts";
      import {useLibraryStore} from "/src/store/libraryStore.ts";
      const from=demoSupabase.from.bind(demoSupabase);
      const state=window.qa928={writes:[], selected(){return useLibraryStore.getState().selectedPaper}, readLatest(){
        if(!reloadDemoTablesFromStorage()) throw Error("No synthetic backend data");
        return useShellStore.getState().retryDataSync("papers");
      }};
      demoSupabase.from=(table)=>{
        const query=from(table);
        if(table==="papers"){
          const update=query.update.bind(query);
          query.update=payload=>{
            // Both tabs share one synthetic backend. Read its latest row before
            // applying the real application's patch, even if A's UI is stale.
            reloadDemoTablesFromStorage();
            state.writes.push(structuredClone(payload));
            return update(payload);
          };
        }
        return query;
      };
      await import("/src/main.tsx");
    </script>`;
    await r.fulfill({ response, headers: { ...response.headers(), "cache-control": "no-store" }, body: html.replace(entry,fixture) });
  });
}

for (const deliver of [true,false]) test(`#928 two tabs with B's update ${deliver?"delivered":"delayed until A saves"}`,async({context,page:a})=>{
  await installFixture(context);
  await a.goto(url);
  await expect(panel(a).getByRole("heading",{name:originalTitle,exact:true})).toBeVisible();
  const tabB=await context.newPage();
  await tabB.goto(url);
  await expect(edit(tabB)).toBeVisible();
  await edit(a).press("Enter");
  await title(a).fill(aTitle);
  await edit(tabB).press("Enter");
  await panel(tabB).getByRole("textbox",{name:"Authors",exact:true}).fill(b.authors[0]);
  await panel(tabB).getByPlaceholder("Enter or paste the paper's abstract...").fill(b.abstract);
  await panel(tabB).locator("select").filter({has:tabB.locator('option[value="Read"]')}).first().selectOption(b.status);
  await save(tabB).press("Enter");
  await expect(panel(tabB).getByText(b.abstract,{exact:true})).toBeVisible();
  expect(await stored(a)).toEqual({title:originalTitle,...b});
  expect(await writes(tabB)).toHaveLength(1);

  if (deliver) {
    await a.evaluate(() => Reflect.get(window, "qa928").readLatest());
    await expect.poll(() => a.evaluate(() => Reflect.get(window, "qa928").selected())).toMatchObject(b);
    await expect(title(a)).toHaveValue(aTitle);
    expect(await writes(a)).toEqual([]);
  }
  await save(a).press("Enter");
  await expect(panel(a).getByRole("heading", { name: aTitle, exact: true })).toBeVisible();
  expect(await writes(a)).toEqual([{ title: aTitle }]);
  await a.reload();
  await expect(panel(a).getByRole("heading", { name: aTitle, exact: true })).toBeVisible();
  expect(await stored(a)).toEqual({ title: aTitle, ...b });
});

test("an explicitly cleared abstract survives another tab’s status update", async ({ context, page: a }) => {
  await installFixture(context);
  await a.goto(url);
  await expect(edit(a)).toBeVisible();
  const tabB = await context.newPage();
  await tabB.goto(url);
  await expect(edit(tabB)).toBeVisible();
  await edit(a).press("Enter");
  const abstractA = panel(a).getByPlaceholder("Enter or paste the paper's abstract...");
  await abstractA.fill("");
  await edit(tabB).press("Enter");
  await panel(tabB).locator("select").filter({ has: tabB.locator('option[value="Read"]') }).first().selectOption("Reading");
  await save(tabB).press("Enter");
  await expect.poll(async () => (await stored(a))?.status).toBe("Reading");
  expect(await writes(tabB)).toEqual([{ status: "Reading" }]);
  await a.evaluate(() => Reflect.get(window, "qa928").readLatest());
  await expect(abstractA).toHaveValue("");
  await expect.poll(() => a.evaluate(() => Reflect.get(window, "qa928").selected())).toMatchObject({ status: "Reading" });
  await save(a).press("Enter");
  await expect(edit(a)).toBeVisible();
  expect(await writes(a)).toEqual([{ abstract: null }]);
  await a.reload();
  await expect(edit(a)).toBeVisible();
  expect(await stored(a)).toMatchObject({ abstract: null, status: "Reading" });
});
