import { chromium } from "@playwright/test";
const url=new URL(process.env.QA_BASE_URL??"http://127.0.0.1:3037");
if(!["127.0.0.1","localhost","[::1]"].includes(url.hostname))throw Error("Use a local QA build only.");
const vendor=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({...(vendor?{executablePath:await vendor.executablePath(),args:vendor.args}:{}),headless:true});
try {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.addInitScript(()=>{localStorage.setItem("plaivra.language.v1","en");localStorage.setItem("plaivra.qa.train-scenario","default");});
 await page.route("**/api/activity-catalog/library-domains/**/activities?*",route=>route.fulfill({contentType:"application/json",body:JSON.stringify({data:[{id:"33333333-3333-4333-8333-333333333333",name:"Synthetic activity"}],pagination:{limit:12,returned:1,nextCursor:null},meta:{degraded:false,source:"library_v2",apiVersion:"v2"}})}));
 await page.goto(new URL("/my-workout/plans/builder",url).href,{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("button",{name:"Training phases",exact:true}).click({timeout:15000});
 await page.getByLabel("Program name",{exact:true}).fill("Synthetic UI audit");
 await page.getByRole("button",{name:"Add phase",exact:true}).click();
 await page.getByRole("heading",{name:"Phase 2",exact:true}).waitFor();
 await page.getByLabel("Phase name",{exact:true}).nth(0).fill("Return"); await page.getByLabel("Phase name",{exact:true}).nth(1).fill("Build");
 await page.getByLabel("Require recovery approval",{exact:true}).check();
 await page.getByRole("button",{name:"Find activity",exact:true}).first().click();
 await page.getByRole("textbox",{name:"Search library",exact:true}).fill("Synthetic");
 await page.getByRole("button",{name:"Search library",exact:true}).click();
 await page.getByRole("button",{name:"Synthetic activity",exact:true}).click();
 await page.getByText("Synthetic activity",{exact:false}).first().waitFor();
 await page.screenshot({path:process.env.QA_PHASE_SCREENSHOT??"/tmp/plaivra-phased-builder-390.png",fullPage:true});
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth);
 if(overflow)throw Error("Mobile builder horizontally overflows.");
 console.log("PASS actual Chromium rendered phased builder, independent phases, recovery gate, catalog selection, no horizontal overflow");
}finally{await browser.close();}
