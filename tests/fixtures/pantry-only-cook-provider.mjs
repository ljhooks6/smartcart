// Assignment 02I only. Owner-started after all offline gates, never imported by
// the application. The real key stays inside this process, not child env/argv.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {startPantryLab} from './pantry-only-server.mjs';
import {seedCookReplay} from '../helpers/seed-cook-replay.mjs';
import {authorizeCook} from '../helpers/cook-provider-scope.mjs';
import {openAttemptBudget,createBoundedProvider,cookLimits} from '../helpers/provider-attempt-budget.mjs';
import {inventory} from './confirmed-stew.mjs';

const root=path.resolve(import.meta.dirname,'../..'),out=path.resolve(root,'..'),base=path.join(out,'assignment02i-runs');
const sha=b=>createHash('sha256').update(b).digest('hex');
async function listening(port){return new Promise(resolve=>{const s=net.connect({host:'127.0.0.1',port});s.setTimeout(1000);s.once('connect',()=>{s.destroy();resolve(true);});s.once('error',()=>resolve(false));s.once('timeout',()=>{s.destroy();resolve(false);});});}
async function hiddenKey(){
 if(!process.stdin.isTTY||!process.stdout.isTTY||!process.stdin.setRawMode)throw Error('PRIVATE_TTY_REQUIRED');
 process.stdout.write('Existing dedicated testing key (hidden; never paste into chat): ');
 return new Promise((resolve,reject)=>{let value='';process.stdin.setRawMode(true);process.stdin.resume();
  function finish(error){process.stdin.off('data',onData);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');if(error)reject(Error(error));else resolve(value);value='';}
  function onData(bytes){for(const c of bytes.toString('utf8')){if(c==='\u0003')return finish('OWNER_CANCELLED');if(c==='\r'||c==='\n')return finish();if(c==='\u007f'||c==='\b')value=value.slice(0,-1);else if(c.charCodeAt(0)>=32)value+=c;if(value.length>500)return finish('KEY_INPUT_INVALID');}}
  process.stdin.on('data',onData);
 });
}
async function main(){
 if(fs.existsSync(path.join(out,'assignment02i-active-run.json')))throw Error('ONE_SHOT_RUN_ALREADY_PREPARED');
 for(const port of [3052,3053])if(await listening(port))throw Error('PREVIOUS_LAB_STILL_ACTIVE');
 // No live test can start from unit-test success alone.
 const gates=JSON.parse(fs.readFileSync(path.join(out,'assignment02i-release-gates.json'),'utf8'));
 if(!gates.provenancePass||!gates.practicalMethodPass||!gates.mockBrowserPass||!gates.physicalRestartPass||!gates.buildPass||!gates.regressionsPass||gates.maxEstimatedUSD>5||gates.maxEstimatedUSD!==1.045275||Date.now()-Date.parse(gates.reviewedAt)>86400000)throw Error('OFFLINE_OR_BUDGET_GATE_MISSING');
 for(const [file,hash] of Object.entries(gates.runtimeHashes))if(sha(fs.readFileSync(path.join(root,file)))!==hash)throw Error('REVIEWED_SOURCE_CHANGED');
 for(const [file,hash] of Object.entries(gates.previousLedgers))if(sha(fs.readFileSync(file))!==hash)throw Error('PREVIOUS_LEDGER_CHANGED');
 for(const f of ['.env','.env.local','.env.development','.env.development.local','.env.production','.env.production.local'])if(fs.existsSync(path.join(root,f)))throw Error('HOSTED_ENV_FILE_PRESENT');
 if(process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0'||process.env.NODE_OPTIONS)throw Error('UNREVIEWED_TLS_OR_PRELOAD');
 const prompt=createInterface({input:process.stdin,output:process.stdout});
 const ack=await prompt.question('Approved 0 planning / 2 recipe / 2 total, estimated exposure below $5 ex tax. Type APPROVED-TWO-RECIPES-NO-PLANNING: ');prompt.close();
 if(ack!=='APPROVED-TWO-RECIPES-NO-PLANNING')throw Error('OWNER_ACKNOWLEDGEMENT_REQUIRED');
 let key=await hiddenKey();if(!/^sk-[A-Za-z0-9_-]{20,}$/.test(key))throw Error('TEST_KEY_FORMAT_INVALID');
 const directory=path.join(base,new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8));
 fs.mkdirSync(directory,{recursive:true});
 fs.writeFileSync(path.join(directory,'attempts.json'),JSON.stringify({version:1,state:'prepared',runId:path.basename(directory),syntheticDataOnly:true,limits:cookLimits,attempts:[]},null,2),{flag:'wx'});
 fs.writeFileSync(path.join(out,'assignment02i-active-run.json'),JSON.stringify({directory,syntheticDataOnly:true,startedAt:new Date().toISOString()},null,2),{flag:'wx'});
 const budget=openAttemptBudget(directory,cookLimits);let lab,app,stopping=false;const abort=new AbortController();
 async function stop(){
  if(stopping)return;stopping=true;abort.abort();
  if(app&&!app.killed)spawnSync('taskkill.exe',['/PID',String(app.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
  budget.close();if(lab)await lab.close();key='';
  console.log('STOPPED: isolated local services closed; ledger closed. No key file was written. Receipt: '+path.join(directory,'attempts.json'));
 }
 const bounded=createBoundedProvider({budget,authorize:prepared=>authorizeCook({budget,lab:lab.lab,prepared}),transport:request=>fetch('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(request),redirect:'error',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(40000)])})});
 try{
  lab=await startPantryLab({freeUserId:randomUUID(),pantry:inventory.map(i=>[i.name,i.quantity,i.unit]),installSignalHandlers:false,receiptPath:path.join(directory,'journey.json'),providerSummary:()=>{const d=budget.read();return {ledgerState:d.state,planningAttempts:d.attempts.filter(a=>a.kind==='planning').length,recipeAttempts:d.attempts.filter(a=>a.kind==='recipe').length,uncertainAttempts:d.attempts.filter(a=>['uncertain','dispatching'].includes(a.state)).length};},providerHandler:async body=>{
   const reply=await bounded(body);const attempts=budget.read().attempts;
   let parsed;try{parsed=JSON.parse(reply.body.choices?.[0]?.message?.content);}catch{/* Store only the sanitized non-JSON status. */}
   const file=path.join(directory,'synthetic-recipe-candidates.json'),prior=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[];
   prior.push({attempt:attempts.length,httpStatus:reply.status,syntheticDataOnly:true,generated:parsed??null,usage:reply.body.usage??null});fs.writeFileSync(file,JSON.stringify(prior,null,2));return reply;
  }});
  const replay=await seedCookReplay(lab.lab),person=lab.lab.people.find(p=>p.key==='free');
  lab.state.get(person.id).week=[{id:1,user_id:person.id,name:replay.selected.name,meal_title:replay.selected.name,type:'dinner',recipe_data:replay.selected,status:'active_week'}];
  fs.writeFileSync(path.join(directory,'replay.json'),JSON.stringify({source:'explicitly-clarified-six-dinner-replay',planningProviderCalls:0,jobId:replay.row.id,selected:replay.selected,inventory},null,2));
  budget.arm();
  const env={};for(const k of ['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP'])if(process.env[k])env[k]=process.env[k];
  Object.assign(env,{NEXT_TEST_WASM_DIR:'.\\node_modules\\@next\\swc-wasm-nodejs',NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:3053',NEXT_PUBLIC_SUPABASE_ANON_KEY:'local-test-anon-only',SUPABASE_SERVICE_ROLE_KEY:'local-test-service-only',NEXT_PUBLIC_APP_URL:'http://localhost:3052',OPENAI_API_KEY:'local-broker-not-provider-key',OPENAI_BASE_URL:'http://127.0.0.1:3053/openai/v1',BETA_PRODUCT_ACCESS_ENABLED:'true',BETA_ENTITLEMENTS_ENABLED:'false'});
  app=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p','3052'],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  for(const stream of [app.stdout,app.stderr])stream.on('data',bytes=>{if(/Ready in/.test(bytes.toString()))console.log('Next Ready. Open http://127.0.0.1:3053/fixture and choose Free. One replayed stew is saved; reconfirm its measured inventory before View Recipe.');});
  app.once('error',()=>void stop());app.once('exit',()=>void stop());process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
 }catch{await stop();throw Error('LOCAL_COOK_START_FAILED');}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error('STOP: '+(/^[A-Z0-9_]+$/.test(error.message)?error.message:'COOK_PREFLIGHT_FAILED')+'. No automatic retry.');process.exitCode=1;});
