const {execFile}=require("node:child_process");
const {once}=require("node:events");
const {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync}=require("node:fs");
const {createServer}=require("node:http");
const path=require("node:path");
const {promisify}=require("node:util");
const assert=require("node:assert/strict");
const ts=require("typescript");

const root=path.resolve(__dirname,"../..");
const chrome=process.env.MC_CHROME_EXE, output=process.env.MC_RESTART_EVIDENCE_DIRECTORY;
if(!chrome||!output||!path.isAbsolute(chrome)||!path.isAbsolute(output))throw Error("Absolute Chrome and evidence locations required");
const runFile=promisify(execFile), evidence=realpathSync(output);
const profile=mkdtempSync(path.join(evidence,"disposable-chrome-"));
const receipt={syntheticOnly:true,isolatedProfile:true,processes:[]};

// Bundle the same device-store and pending-operation modules used by the app.
// The test page runs only against this fresh Chrome profile and a loopback origin.
const modules=new Map();
function bundle(file) {
  const key=path.relative(root,file).split(path.sep).join("/");
  if(modules.has(key))return key;
  modules.set(key,"");
  let js=ts.transpileModule(readFileSync(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  js=js.replace(/require\("([^"]+)"\)/g,(_text,dependency)=>{
    assert.ok(dependency.startsWith("."));
    const base=path.resolve(path.dirname(file),dependency);
    return `load(${JSON.stringify(bundle(base.endsWith(".ts")?base:base+".ts"))})`;
  });
  modules.set(key,js);
  return key;
}
const device=bundle(path.join(root,"lib/inventory-device.ts"));
const pending=bundle(path.join(root,"lib/inventory-pending.ts"));
const testJs=`
const definitions={${[...modules].map(([key,content])=>`${JSON.stringify(key)}:function(load,module,exports){${content}}`).join(",\n")}};
const cache={};
function load(key){if(cache[key])return cache[key].exports;const mod=cache[key]={exports:{}};definitions[key](load,mod,mod.exports);return mod.exports;}
const store=load(${JSON.stringify(device)}),pending=load(${JSON.stringify(pending)});
const phase=new URLSearchParams(location.search).get("phase"),owner="synthetic-restart-owner",other="synthetic-other-owner";
const assert=(ok,stage)=>{if(!ok)throw Error(stage);};
function report(message){
  document.getElementById("result").textContent=message;
  void fetch("/result?phase="+phase,{method:"POST",body:message});
}
async function oldVersionDenied(){
  return new Promise(resolve=>{
    const request=indexedDB.open("mealcaddie-inventory-v1",2);
    request.onerror=()=>resolve(request.error?.name==="VersionError");
    request.onsuccess=()=>{request.result.close();resolve(false);};
  });
}
async function run(){
  if(phase==="seed"){
    const recipe={name:"Synthetic carrots",version:"probe-source",verified:true,pantryOnly:true,servings:2,
      ingredients:[{name:"Carrots",amount:"1 each"}],originalDiet:"",avoid:"",occurrence:"probe-occurrence"};
    const operation={kind:"cook",id:crypto.randomUUID(),session:crypto.randomUUID(),revision:0,recipe,
      usage:[{index:0,source:"pantry",quantity:1,unit:"each"}],yield:{prepared:3,eaten:1,stored:2,discarded:0},
      preparedAt:new Date().toISOString(),storage:"refrigerated",promptlyStored:true};
    const result=await store.commitDeviceInventory(owner,[{name:"Carrots",quantity:4,unit:"each",status:"owned"}],operation);
    assert(result.entries[0].quantity===3,"seed-stock");
    assert(result.kitchen.batches[0].remaining===2,"seed-prepared");
    const next={kind:"leftover",id:crypto.randomUUID(),revision:1,batch:operation.id,action:"eat",portions:1};
    pending.rememberPendingInventory(localStorage,owner,"kitchen-device",next);
    assert(await oldVersionDenied(),"seed-old-version");
    report("SEED_PASS");
  }else{
    const current=await store.readDeviceInventory(owner);
    assert(current?.revision===1&&current.entries[0].quantity===3,"stock-after-restart");
    assert(current.kitchen.batches[0].remaining===2&&current.kitchen.completed.includes("probe-occurrence"),"prepared-after-restart");
    assert(await store.readDeviceInventory(other)===null,"foreign-owner");
    assert(!store.deviceStockNeedsMeasurement(current),"current-measurement");
    assert(store.deviceStockNeedsMeasurement({...current,recordedAt:Date.now()-8*86400000}),"old-measurement");
    assert(await oldVersionDenied(),"version-after-restart");
    const recovered=pending.readPendingRecord(localStorage,owner,"kitchen-device");
    assert(recovered?.operation?.kind==="leftover","pending-after-restart");
    const saved=await store.commitDeviceInventory(owner,[],recovered.operation);
    const replay=await store.commitDeviceInventory(owner,[],recovered.operation);
    assert(saved.kitchen.batches[0].remaining===1&&saved.entries[0].quantity===3,"resume");
    assert(replay.receipt.id===saved.receipt.id&&replay.revision===2,"replay-did-not-apply");
    pending.clearPendingInventory(localStorage,owner,"kitchen-device",recovered.operation.id);
    report("RESTART_PASS");
  }
}
run().catch(error=>report("FAIL_"+(error.message.match(/^[a-z-]+$/)?.[0]||error.name)));
`;

const phaseResults=new Map(), pendingImages=new Map();
const server=createServer((req,res)=>{
  const url=new URL(req.url,"http://127.0.0.1");
  res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'");
  if(url.pathname==="/probe.js"){res.setHeader("Content-Type","application/javascript");return res.end(testJs);}
  const phase=url.searchParams.get("phase");
  if(phase!=="seed"&&phase!=="reopen"){res.statusCode=404;return res.end();}
  if(url.pathname==="/done.gif"){
    if(phaseResults.has(phase)){res.statusCode=204;return res.end();}
    pendingImages.set(phase,res);
    res.statusCode=204;
    res.on("close",()=>pendingImages.delete(phase));
    return;
  }
  if(url.pathname==="/result"&&req.method==="POST"){
    let result="";
    req.on("data",bytes=>{
      result+=bytes;
      if(result.length>100)req.destroy();
    });
    req.on("end",()=>{
      if(/^[A-Za-z_-]+$/.test(result))phaseResults.set(phase,result);
      pendingImages.get(phase)?.end();
      res.statusCode=204;
      res.end();
    });
    return;
  }
  res.setHeader("Content-Type","text/html; charset=utf-8");
  // Hold the page load open until the real IndexedDB callbacks finish. A
  // virtual clock can run out before Chromium finishes its physical disk I/O.
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Synthetic browser restart</title><h1>Device inventory proof</h1><p id="result" role="status">PENDING</p><img src="/done.gif?phase=${phase}" alt="" width="1" height="1"><script src="/probe.js"></script>`);
});
async function main(){
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const port=server.address().port;
  for(const [phase,expected] of [["seed","SEED_PASS"],["reopen","RESTART_PASS"]]){
    const options=["--headless=new","--no-first-run","--no-default-browser-check","--disable-background-networking","--disable-sync",
      "--disable-component-update","--dump-dom","--timeout=12000",`--user-data-dir=${profile}`,`http://127.0.0.1:${port}/?phase=${phase}`];
    const child=runFile(chrome,options,{windowsHide:true,timeout:22000});
    const {stdout}=await child;
    const result=stdout.match(/id="result" role="status">([A-Z_a-z-]+)</)?.[1]??"NO_RESULT";
    receipt.processes.push({phase,result,exited:true});
    if(result!==expected||phaseResults.get(phase)!==expected)throw Error(`BROWSER_${phase.toUpperCase()}_${result}`);
  }
  receipt.status="PASS";
}
main().catch(error=>{receipt.status="FAIL";receipt.error=error.code??error.message.split("\n")[0].slice(0,120);process.exitCode=1;}).finally(()=>{
  server.close();
  try{
    const resolved=realpathSync(profile);
    if(path.dirname(resolved)!==evidence||!path.basename(resolved).startsWith("disposable-chrome-"))throw Error("INVALID_PROFILE_PATH");
    rmSync(resolved,{recursive:true,force:true});
    receipt.cleanup="PASS";
  }catch{receipt.cleanup="FAIL";process.exitCode=1;}
  writeFileSync(path.join(evidence,"browser-process-restart.json"),JSON.stringify(receipt,null,2),{flag:"wx"});
  console.log(receipt);
});
