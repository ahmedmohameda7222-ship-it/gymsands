import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
const base=new URL(process.env.QA_BASE_URL??"http://127.0.0.1:3037");
if(!["127.0.0.1","localhost","[::1]"].includes(base.hostname))throw Error("Use a local QA build only.");
const vendor=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({...(vendor?{executablePath:await vendor.executablePath(),args:vendor.args}:{}),headless:true});
const contract=JSON.parse(await readFile(new URL("../../lib/fixtures/train-mock-contract.json",import.meta.url),"utf8"));
try{
 const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:"Europe/Berlin",reducedMotion:"reduce"});
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const date=new Date(today+"T12:00:00Z");date.setUTCDate(date.getUTCDate()-1);const previous=date.toISOString().slice(0,10);
 await context.addInitScript(()=>{localStorage.setItem("plaivra.language.v1","en");localStorage.setItem("plaivra.qa.train-scenario","scheduled");localStorage.setItem("plaivra.qa.train-variant","phased-moved");});
 let occurrenceReads=0;
 await context.route(/^https:\/\/[^/]+\.supabase\.co\//,async route=>{
  const url=new URL(route.request().url()),method=route.request().method();
  if(method==="GET"&&url.pathname.endsWith("/user_workout_sessions")&&url.searchParams.get("select")?.includes("program_phase_id")){
    occurrenceReads++;
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify([{id:"13000000-0000-4000-8000-000000000001",program_phase_id:"12000000-0000-4000-8000-000000000001",plan_day_id:contract.activeDayId,scheduled_date:today,status:"scheduled"}])});
  }
  const wantsObject=(route.request().headers().accept??"").includes("application/vnd.pgrst.object");
  if(method==="GET"&&url.pathname.endsWith("/user_app_settings")){
    const row={user_id:contract.userId,theme_id:"olive",theme:"light",accent_color:"olive",language:"en",week_starts_on:"monday",weight_unit:"kg",height_unit:"cm",distance_unit:"km",liquid_unit:"ml",energy_unit:"kcal",body_measurement_unit:"cm",compact_mode:false,reduce_animations:true,large_text_mode:false,quick_log_sections:["workout"]};
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(wantsObject?row:[row])});
  }
  return route.fulfill({status:method==="POST"?201:200,contentType:"application/json",body:JSON.stringify(wantsObject?{}:[])});
 });
 const page=await context.newPage();
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(new URL("/my-workout/plans",base).href,{waitUntil:"domcontentloaded"});
 await page.locator("[data-train-week]").waitFor({state:"visible",timeout:20000});
 assert.ok(occurrenceReads>0);
 const preview=page.locator("[data-selected-day-preview]");
 await preview.getByText("Moved Upper A",{exact:true}).waitFor();
 assert.equal(await page.locator(`#train-overview-week-tab-${today}`).getAttribute("aria-selected"),"true");
 assert.equal(await preview.getByRole("link",{name:"View Day",exact:false}).getAttribute("href"),`/my-workout/plans/${contract.planIds.active}?day=${encodeURIComponent(contract.activeDayId)}`);
 const priorTab=page.locator(`#train-overview-week-tab-${previous}`);
 if(await priorTab.count()){
  await priorTab.click();
  await preview.getByText("Rest Day",{exact:false}).first().waitFor();
  await page.locator(`#train-overview-week-tab-${today}`).click();
  await preview.getByText("Moved Upper A",{exact:true}).waitFor();
 }
 assert.deepEqual(errors,[]);
 await page.screenshot({path:process.env.QA_OCCURRENCE_SCREENSHOT??"/tmp/plaivra-moved-occurrence.png",fullPage:true});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
 console.log("PASS rendered This Week uses the real moved-date occurrence; the original template weekday is not falsely marked scheduled.");
 await context.close();
}finally{await browser.close();}
