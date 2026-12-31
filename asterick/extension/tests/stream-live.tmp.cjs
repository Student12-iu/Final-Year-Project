const {chromium}=require("playwright");
const path=require("node:path");
(async()=>{
 const ctx=await chromium.launchPersistentContext("",{executablePath:chromium.executablePath(),chromiumSandbox:true,ignoreDefaultArgs:["--disable-extensions"],args:["--enable-unsafe-extension-debugging"]});
 try{
 const cdp=await ctx.browser().newBrowserCDPSession();
 await cdp.send("Extensions.loadUnpacked",{path:process.cwd()});
 const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker");
 await worker.evaluate(()=>chrome.storage.local.set({"asterickFocusMode:YouTube":true}));
 const p=await ctx.newPage();
 await p.setViewportSize({width:1908,height:952});
 await p.route("**/*",r=>{
   const req=r.request(),url=new URL(req.url());
   if(["www.youtube.com","i.ytimg.com","i9.ytimg.com","yt3.ggpht.com","yt3.googleusercontent.com"].includes(url.hostname) &&
     !["media","font"].includes(req.resourceType())) return r.continue();
   return r.abort();
 });
 const info=async name=>{
   const state=await p.evaluate(()=>{
     const rect=s=>document.querySelector(s).getBoundingClientRect();
     return {topic:document.querySelector(".ay-accent").textContent,
       clear:rect(".ay-bar").top>=rect("ytd-masthead").bottom && rect(".ay-topics").top>=rect(".ay-bar").bottom,
       count:document.querySelector(".ay-count").textContent,
       offset:document.querySelector(".ay-rows").scrollTop,scrollY};
   });
   console.log(name,state);
   await p.screenshot({path:path.join(process.env.YT_QA,"screens","football-"+name+".png")});
   if(!state.clear) process.exitCode=1;
 };
 await p.goto("https://www.youtube.com/results?search_query=Football&sp=EgIQAQ%253D%253D#asterick-topic",{waitUntil:"domcontentloaded",timeout:35000});
 await p.waitForTimeout(3600);
 await info("initial");
 const rows=p.locator(".ay-rows");
 await rows.waitFor({timeout:6000});
 await rows.hover();
 for (const name of ["next","scroll","back"]){
   const dir=name==="back"?-1:1;
   for(let i=0;i<(dir===1?6:16);i++){
     await p.mouse.wheel(0,dir*850);
     await p.waitForTimeout(220);
   }
   await p.waitForTimeout(2400);
   await info(name);
 }
 await p.locator("a.ay-scope").filter({hasText:"Programming"}).click();
 await p.locator(".ay-accent").filter({hasText:"Programming"}).waitFor({timeout:18000});
 await p.waitForTimeout(2400);
 console.log("Topic switch",await p.locator(".ay-count").textContent());
 }finally{await ctx.close()}
})()
