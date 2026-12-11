const {execFileSync,execFile}=require('node:child_process');
const {readFileSync,writeFileSync}=require('node:fs');
const {createHash,randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const path=require('node:path');
const image='sha256:06ddc7962e11ab0f4f0334fd05671e97c30ea202f6e6a7113800bd3d6e416108';
const docker=process.env.MC_DOCKER_EXE;
if(!docker||!path.isAbsolute(docker))throw Error('Absolute Docker executable required');
const sync=(args,input)=>execFileSync(docker,args,{input,encoding:'utf8',timeout:20000,windowsHide:true,stdio:['pipe','pipe','pipe']}).trim();
const name='mc-a19-'+randomUUID().slice(0,12);
const receipt={syntheticOnly:true,image,tests:{}};
let id;
const owner='81818181-1111-4111-8111-818181818181';
const other='91919191-1111-4111-8111-919191919191';
const roleSql='create role anon; create role authenticated; create role service_role bypassrls;';
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
const json=value=>literal(JSON.stringify(value));
const setup=`
${roleSql}
create schema auth; create table auth.users(id uuid primary key,confirmed_at timestamptz,is_anonymous boolean);
create function auth.uid() returns uuid as $f$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$ language sql;
grant usage on schema auth to authenticated;
create schema mealcaddie_private;
create table public.beta_access_configuration(singleton boolean,enabled boolean);
insert into public.beta_access_configuration values(true,false);
create table public.synthetic_entitlements(user_id uuid primary key references auth.users, plan text not null);
create function mealcaddie_private.beta_feature_plan(uuid) returns text as $f$select plan from public.synthetic_entitlements where user_id=$1$f$ language sql;
create function mealcaddie_private.product_access(uuid) returns jsonb as $f$select '{"allowed":true}'::jsonb$f$ language sql;
create function public.beta_product_access_allowed() returns boolean as $f$select true$f$ language sql;
create table public.pantry_inventory(user_id uuid not null,ingredient_name text not null,quantity numeric check(quantity>=0),quantity_unit text,is_owned boolean,stock_status text);
create table public.weekly_menus(user_id uuid not null references auth.users,meal_title text,status text,recipe_data jsonb,id uuid primary key default gen_random_uuid());
create table public.archived_meals(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users,name text,recipe_data jsonb);
alter table public.weekly_menus enable row level security;
alter table public.archived_meals enable row level security;
create policy week_owner on public.weekly_menus for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy vault_owner on public.archived_meals for select to authenticated using(user_id=auth.uid());
grant select,insert,update,delete on public.weekly_menus to authenticated;
grant select on public.archived_meals to authenticated;
grant select,insert,update,delete on public.pantry_inventory to authenticated;
insert into auth.users values('${owner}',now(),false),('${other}',now(),false);
insert into public.synthetic_entitlements values('${owner}','plus'),('${other}','plus');
insert into pantry_inventory values('${owner}','Carrots',2,'each',true,'owned');
create function public.save_mealcaddie_week(meals jsonb,pantry jsonb default null) returns void security definer as $f$
begin
 update public.weekly_menus set status='archived' where user_id=auth.uid() and status='active_week';
 insert into public.weekly_menus(user_id,meal_title,status,recipe_data)
 select auth.uid(), m->>'meal_title', 'active_week', m->'recipe_data' from jsonb_array_elements(meals) m;
 if pantry is not null then
  delete from public.pantry_inventory where user_id=auth.uid();
  insert into public.pantry_inventory select auth.uid(),l->>'name',(l->>'quantity')::numeric,l->>'unit',true,l->>'status' from jsonb_array_elements(pantry) l;
 end if;
end$f$ language plpgsql;
`;
const stock=(quantity)=>({name:'Carrots',quantity,unit:'each',status:'owned'});
const argv=(socket='/lab')=>['exec','-i',id,'psql','-X','-qAt','-h',socket,'-d','postgres','-v','ON_ERROR_STOP=1'];
const query=(sql,socket)=>sync(argv(socket),sql);
const revision=(socket)=>Number(query("select coalesce((select revision from mealcaddie_private.pantry_revisions where user_id="+literal(owner)+"),0);",socket));
const balance=(socket)=>Number(query("select quantity from pantry_inventory where user_id="+literal(owner)+";",socket));
const asOwner=(sql,user=owner)=>`select set_config('request.jwt.claim.sub',${literal(user)},false); set role authenticated; ${sql}`;
function concurrent(sql){
 return new Promise(resolve=>{
  const child=execFile(docker,argv(),{encoding:'utf8',timeout:12000,windowsHide:true},(error,stdout,stderr)=>resolve({success:!error,stdout,stderr}));
  child.stdin.end(sql);
 });
}
const cmd=(revision,quantity)=>({id:randomUUID(),revision,kind:'purchase',lines:[{source:randomUUID(),name:'Carrots',quantity,unit:'each'}]});
const sql=(command,previous,following)=>`set role service_role; select mealcaddie_commit_inventory('${owner}',${json(command)},${json([{before:stock(previous),after:stock(following)}])})->>'revision';`;
const cook=(revision,quantity)=>{
 const id=randomUUID(),preparedAt=new Date().toISOString(),version=randomUUID();
 const command={id,revision,session:randomUUID(),kind:'cook',recipe:{version,name:'Carrot dinner',servings:2,verified:true,pantryOnly:true,
  ingredients:[{name:'Carrots',amount:'1 each'}],originalDiet:'',avoid:''},usage:[{index:0,source:'pantry',quantity,unit:'each'}],
  yield:{prepared:4,eaten:2,stored:2,discarded:0},preparedAt,storage:'refrigerated',promptlyStored:true};
 const batch={id,recipeVersion:version,name:'Carrot dinner',verified:true,ingredients:['Carrots'],originalDiet:'',avoid:'',
  prepared:4,initialStored:2,remaining:2,preparedAt,storage:'refrigerated',promptlyStored:true};
 return {command,batch};
};
const kitchen=(command,changes,batch,week)=>`set role service_role; select mealcaddie_commit_kitchen('${owner}',${json(command)},${json(changes)},${batch?json(batch):'null'},${week?json(week):'null'})->>'revision';`;
const deduction=(qty,amount)=>[{before:stock(qty),after:stock(qty-amount)}];
const manual=(rev)=>asOwner(`select save_mealcaddie_week_revision('[]',${json([stock(15)])},${rev});`);
const raceFailure=result=>assert.match(result.stderr,/revision changed|Pantry changed elsewhere|occurrence changed/i);
async function race(name,left,right) {
 const started=performance.now();
 const results=await Promise.all([concurrent(left),concurrent(right)]);
 assert.equal(results.filter(result=>result.success).length,1,results.map(result=>result.stderr).join("\n"));
 raceFailure(results.find(result=>!result.success));
 receipt.tests[name]='PASS';
 (receipt.raceWallMs??={})[name]=Math.round(performance.now()-started);
 return results;
}
const migration=(file)=>readFileSync(path.join(__dirname,'../../supabase/migrations',file));
function state(socket){
 return query(`
 select jsonb_build_object(
   'auth',(select jsonb_agg(id order by id) from auth.users),
   'stock',(select jsonb_agg(to_jsonb(i) order by user_id,ingredient_name) from public.pantry_inventory i),
   'week',(select jsonb_agg(to_jsonb(w) order by id) from public.weekly_menus w),
   'vault',(select jsonb_agg(to_jsonb(v) order by id) from public.archived_meals v),
   'entitlements',(select jsonb_agg(to_jsonb(e) order by user_id) from public.synthetic_entitlements e),
   'revisions',(select jsonb_agg(to_jsonb(r) order by user_id) from mealcaddie_private.pantry_revisions r),
   'claims',(select jsonb_agg(to_jsonb(c) order by user_id,collection_id) from mealcaddie_private.pantry_purchase_sources c),
   'sessions',(select jsonb_agg(to_jsonb(s) order by user_id,session_id) from mealcaddie_private.cooking_sessions s),
   'batches',(select jsonb_agg(to_jsonb(b) order by user_id,batch_id) from mealcaddie_private.prepared_batches b),
   'receipts',(select jsonb_agg(to_jsonb(r) order by user_id,revision) from mealcaddie_private.pantry_receipts r));
 `,socket);
}
async function main(){
 assert.equal(sync(['image','inspect',image,'--format','{{.Id}}']),image);
 id=sync(['create','--pull=never','--name',name,'--label','com.mealcaddie.purpose=assignment19-synthetic','--network','none','--read-only','--user','postgres','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','96','--memory','1g','--memory-swap','1g','--tmpfs','/lab:rw,nosuid,nodev,size=268435456,mode=1777','--tmpfs','/tmp:rw,nosuid,nodev,size=16777216,mode=1777','--tmpfs','/var/lib/postgresql/data:rw,nosuid,nodev,size=16777216,mode=1777','--entrypoint','/bin/sh',image,'-c','while :; do sleep 1; done']);
 assert.match(id,/^[0-9a-f]{64}$/);
 const c=JSON.parse(sync(['inspect',id]))[0];
 assert.equal(c.Config.Labels['com.mealcaddie.purpose'],'assignment19-synthetic');
 assert.equal(c.HostConfig.NetworkMode,'none');
 assert.equal(c.HostConfig.ReadonlyRootfs,true);
 assert.equal(c.Config.User,'postgres');
 assert.equal(Object.keys(c.HostConfig.PortBindings??{}).length,0);
 assert.ok(c.Mounts.every(x=>x.Type==='tmpfs'));
 sync(['start',id]);
 assert.equal(sync(['exec',id,'cat','/sys/fs/cgroup/memory.max']),'1073741824');
 assert.equal(sync(['exec',id,'cat','/sys/fs/cgroup/memory.swap.max']),'0');
 assert.equal(sync(['exec',id,'cat','/sys/fs/cgroup/memory.swap.current']),'0');
 sync(['exec',id,'/bin/sh','-ec',"initdb -D /lab/db -A trust --no-locale >/lab/init.log; pg_ctl -D /lab/db -l /lab/pg.log -o \"-c listen_addresses='' -k /lab\" -w start"]);
 receipt.postgres=query('show server_version;');
 query(setup);
 const occurrence=randomUUID(),beforeWeek={name:'Carrot dinner',occurrenceId:occurrence,servings:2};
 const meal=[{meal_title:beforeWeek.name,recipe_data:beforeWeek}];
 query(asOwner(`select save_mealcaddie_week(${json(meal)},null);`));
 const legacyRow=query("select id from weekly_menus where status='active_week';");
 const scopes=[
  ['20261205160000_transactional_pantry_inventory.sql','95beebd860c97186ba469cf30ee84c26608c1d1f1ab1740d69167d8983158149'],
  ['20261205180000_cooking_and_prepared_batches.sql','fd0f58590986d897aad5e16df907d6c6c343e573bb9b1dc2a7ca8dad39fd5289'],
  ['20261210210000_guard_legacy_week_completion.sql'],
 ];
 const encrypted=process.argv.includes('--encrypted');
 if(encrypted)scopes.push(['20261210214227_inventory_write_maintenance.sql']);
 receipt.migrations={};
 for(const [file,expected] of scopes){
  const body=migration(file);
  const hash=createHash('sha256').update(body.toString().replace(/\r\n/g,'\n')).digest('hex');
  if(expected)assert.equal(hash,expected);
  query(body.toString());receipt.migrations[file]=hash;
 }
 assert.equal(balance(),2);
 assert.equal(query("select id from weekly_menus where status='active_week';"),legacyRow);
 const purchase=cmd(0,10);
 const purchaseSQL=sql(purchase,2,12);
 const buyReplay=await Promise.all([concurrent('begin; '+purchaseSQL+' select pg_sleep(0.25); commit;'),concurrent(purchaseSQL)]);
 assert.ok(buyReplay.every(row=>row.success));
 assert.equal(balance(),12);
 assert.equal(revision(),1);
 receipt.tests.duplicatePurchase='PASS';
 const first=cook(1,1);first.command.recipe.occurrence=occurrence;
 const firstSQL=kitchen(first.command,deduction(12,1),{before:null,after:first.batch},beforeWeek);
 const oldWeekSave=asOwner(`select save_mealcaddie_week(${json([{meal_title:beforeWeek.name,recipe_data:{...beforeWeek,occurrenceId:undefined,dbId:legacyRow}}])},null);`);
 // An older tab waits for the scheduled cooking commit and then submits
 // its original Week while another device repeats the exact cook.
 const thirdConnection=concurrent('begin; '+firstSQL+' select pg_sleep(1.5); commit;');
 const limitedWait=async()=>{
  for(let attempt=0;attempt<8;attempt++){
   await new Promise(resolve=>setTimeout(resolve,80));
   if(query("select count(*) from pg_stat_activity where wait_event='PgSleep' and pid<>pg_backend_pid();")==='1')return;
  }
  throw Error("Could not synchronize Week and scheduled cooking race");
 };
 await limitedWait();
 const weekRace=await Promise.all([thirdConnection,concurrent(oldWeekSave),concurrent(firstSQL)]);
 assert.ok(weekRace.every(row=>row.success),weekRace.map(r=>r.stderr).join("\n"));
 assert.equal(query("select count(*) from weekly_menus where status='active_week';"),'0');
 assert.equal(balance(),11);
 assert.equal(revision(),2);
 receipt.tests.weekSaveVsCookingAndDuplicate='PASS';
 const current=()=>revision();
 const amounts=()=>balance();
 const cooking=(rev,amount)=>{
  const next=cook(rev,1);return kitchen(next.command,deduction(amount,1),{before:null,after:next.batch});
 };
 await race('twoPurchases',sql(cmd(current(),2),amounts(),amounts()+2),sql(cmd(current(),5),amounts(),amounts()+5));
 await race('twoCookingSessions',cooking(current(),amounts()),cooking(current(),amounts()));
 await race('purchaseVsCooking',sql(cmd(current(),3),amounts(),amounts()+3),cooking(current(),amounts()));
 await race('manualSaveVsPurchase',manual(current()),sql(cmd(current(),2),amounts(),amounts()+2));
 await race('manualSaveVsCooking',manual(current()),cooking(current(),amounts()));
 const after={before:first.batch,after:{...first.batch,remaining:0}};
 const use=(action)=>({id:randomUUID(),kind:'leftover',revision:current(),batch:first.batch.id,action,portions:2});
 const amount=amounts();
 await race('eatVsDispose',kitchen(use('eat'),[],after),kitchen(use('discard'),[],after));
 assert.equal(amounts(),amount);
 assert.equal(query(`select remaining from mealcaddie_private.prepared_batches where batch_id='${first.batch.id}';`),'0');
 const portionRaceBatch=cook(current(),1);
 query(kitchen(portionRaceBatch.command,deduction(amounts(),1),{before:null,after:portionRaceBatch.batch}));
 const portionRaceState={before:portionRaceBatch.batch,after:{...portionRaceBatch.batch,remaining:1}};
 const eatOne=()=>kitchen({id:randomUUID(),kind:'leftover',revision:current(),batch:portionRaceBatch.batch.id,action:'eat',portions:1},[],portionRaceState);
 await race('concurrentLeftoverConsumption',eatOne(),eatOne());
 assert.equal(query(`select remaining from mealcaddie_private.prepared_batches where batch_id='${portionRaceBatch.batch.id}';`),'1');
 const restoredOwner='authenticated';
 assert.throws(()=>query(asOwner(`select mealcaddie_kitchen_inventory('${owner}');`,other)),/permission denied|privilege/);
 assert.equal(query(`set role service_role; select mealcaddie_kitchen_inventory('${other}','${first.command.id}')->'receipt';`),'null');
 assert.equal(query(`select has_table_privilege('${restoredOwner}','public.weekly_menus','UPDATE');`),'f');
 // An interrupted transaction drops its connection without COMMIT.
 const beforeInterrupt=state();
 const interrupted=cmd(current(),2);
 query('begin; '+sql(interrupted,amounts(),amounts()+2));
 assert.equal(state(),beforeInterrupt);
 receipt.tests.interruptedBeforeCommit='PASS';
 // Commit, discard the result, and then retry the exact same operation.
 const lost=cmd(current(),2),lostSQL=sql(lost,amounts(),amounts()+2);
 query(lostSQL);
 const durable=state();
 query(lostSQL);
 assert.equal(state(),durable);
 assert.throws(()=>query(sql({...lost,lines:[{...lost.lines[0],quantity:3}]},amounts(),amounts()+3)),/already used/i);
 receipt.tests.lostResponseAndChangedReplay='PASS';
 query(`update mealcaddie_private.pantry_receipts set created_at=now()-interval '91 days' where operation_id='${lost.id}';`);
 query(sql(cmd(current(),1),amounts(),amounts()+1));
 assert.equal(query(`select command is null from mealcaddie_private.pantry_receipts where operation_id='${lost.id}';`),'t');
 assert.throws(()=>query(lostSQL),/Recovery period|expired|cannot be recovered/i);
 receipt.tests.retiredReplay='PASS';
 query(`insert into archived_meals(user_id,name,recipe_data) values('${owner}','Legacy soup','{"instructions":["Synthetic recipe"]}');`);
 const recoveredState=state();
 // Source and destination are distinct PostgreSQL clusters. Both the archive
 // and the two cluster directories stay in this container's bounded tmpfs.
 sync(['exec',id,'/bin/sh','-ec',"mkdir /lab/recovery; initdb -D /lab/recovery/db -A trust --no-locale >/lab/recovery/init.log; pg_ctl -D /lab/recovery/db -l /lab/recovery/pg.log -o \"-c listen_addresses='' -k /lab/recovery\" -w start"]);
 query(roleSql,'/lab/recovery');
 const restoreStarted=performance.now();
 if(encrypted)require('./assignment20-encrypted-recovery.cjs').restoreEncryptedFixture({docker,container:id,receipt});
 else {
  sync(['exec',id,'pg_dump','-h','/lab','-Fc','-f','/lab/recovery.dump','postgres']);
  receipt.archiveSHA256=sync(['exec',id,'sha256sum','/lab/recovery.dump']).split(' ')[0];
  sync(['exec',id,'pg_restore','-h','/lab/recovery','--exit-on-error','--single-transaction','-d','postgres','/lab/recovery.dump']);
 }
 receipt.restoreWallMs=Math.round(performance.now()-restoreStarted);
 assert.equal(state('/lab/recovery'),recoveredState);
 receipt.stateSHA256=createHash('sha256').update(recoveredState).digest('hex');
 assert.equal(query(`select has_function_privilege('authenticated','mealcaddie_commit_kitchen(uuid,jsonb,jsonb,jsonb,jsonb)','EXECUTE');`,'/lab/recovery'),'f');
 query(firstSQL,'/lab/recovery');
 assert.equal(state('/lab/recovery'),recoveredState);
 query(oldWeekSave,'/lab/recovery');
 assert.equal(query("select count(*) from weekly_menus where status='active_week';",'/lab/recovery'),'0');
 const n=revision('/lab/recovery'),q=balance('/lab/recovery');
 if(encrypted){
  query('update mealcaddie_private.inventory_release_control set paused=true;','/lab/recovery');
  query(firstSQL,'/lab/recovery');
  assert.throws(()=>query(sql(cmd(n,1),q,q+1),'/lab/recovery'),/temporarily paused/);
  assert.equal(revision('/lab/recovery'),n);
  query('update mealcaddie_private.inventory_release_control set paused=false;','/lab/recovery');
  receipt.tests.maintenanceReceiptReplayAndResume='PASS';
 }
 query(sql(cmd(n,1),q,q+1),'/lab/recovery');
 assert.equal(balance('/lab/recovery'),q+1);
 assert.equal(revision('/lab/recovery'),n+1);
 receipt.tests.restoredStockReceiptsClaimsAndWrite='PASS';
 receipt.status='PASS';
}
main().catch(error=>{receipt.status='FAIL';receipt.error=error.stderr?.toString().split('\n').slice(0,4).join('\n')||error.message;process.exitCode=1;}).finally(()=>{
 if(id){try{sync(['rm','-f',id]);receipt.cleanup='PASS';}catch{receipt.cleanup='FAIL';process.exitCode=1;}}
 if(process.env.MC_ASSIGNMENT19_RECEIPT)writeFileSync(process.env.MC_ASSIGNMENT19_RECEIPT,JSON.stringify(receipt,null,2),{flag:'wx'});
 console.log(receipt);
});
