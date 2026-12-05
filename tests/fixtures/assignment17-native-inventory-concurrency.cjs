const {execFileSync,execFile}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const path=require('node:path');
const image='sha256:06ddc7962e11ab0f4f0334fd05671e97c30ea202f6e6a7113800bd3d6e416108';
const docker=process.env.MC_DOCKER_EXE ?? 'docker';
if(process.env.MC_DOCKER_EXE && !path.isAbsolute(docker))throw Error('Use an absolute MC_DOCKER_EXE path.');
const sync=(args,input)=>execFileSync(docker,args,{input,encoding:'utf8',timeout:20000,windowsHide:true,stdio:['pipe','pipe','pipe']}).trim();
const name='mc-a17-'+randomUUID().slice(0,12);
const receipt={syntheticOnly:true,image,tests:{}};
let id;
const owner='81818181-1111-4111-8111-818181818181';
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
const json=value=>literal(JSON.stringify(value));
const setup=`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key,confirmed_at timestamptz,is_anonymous boolean);
create function auth.uid() returns uuid as $f$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$ language sql;
create schema mealcaddie_private;
create table public.beta_access_configuration(singleton boolean,enabled boolean);
insert into public.beta_access_configuration values(true,false);
create function mealcaddie_private.beta_feature_plan(uuid) returns text as $f$select 'plus'::text$f$ language sql;
create function mealcaddie_private.product_access(uuid) returns jsonb as $f$select '{"allowed":true}'::jsonb$f$ language sql;
create function public.beta_product_access_allowed() returns boolean as $f$select true$f$ language sql;
create table public.pantry_inventory(user_id uuid not null,ingredient_name text not null,quantity numeric check(quantity>=0),quantity_unit text,is_owned boolean,stock_status text);
grant select,insert,update,delete on public.pantry_inventory to authenticated;
insert into auth.users values('${owner}',now(),false);
insert into pantry_inventory values('${owner}','Carrots',2,'each',true,'owned');
create function public.save_mealcaddie_week(meals jsonb,pantry jsonb default null) returns void as $f$
begin
 if pantry is not null then
  delete from public.pantry_inventory where user_id=auth.uid();
  insert into public.pantry_inventory select auth.uid(),l->>'name',(l->>'quantity')::numeric,l->>'unit',true,l->>'status' from jsonb_array_elements(pantry) l;
 end if;
end$f$ language plpgsql;
`;
const stock=(quantity)=>({name:'Carrots',quantity,unit:'each',status:'owned'});
const argv=()=>['exec','-i',id,'psql','-X','-qAt','-h','/lab','-d','postgres','-v','ON_ERROR_STOP=1'];
const query=sql=>sync(argv(),sql);
function concurrent(sql){
 return new Promise(resolve=>{
  const child=execFile(docker,argv(),{encoding:'utf8',timeout:12000,windowsHide:true},(error,stdout,stderr)=>resolve({success:!error,stdout,stderr}));
  child.stdin.end(sql);
 });
}
const cmd=(revision,quantity)=>({id:randomUUID(),revision,kind:'purchase',lines:[{source:randomUUID(),name:'Carrots',quantity,unit:'each'}]});
const sql=(command,previous,following)=>`set role service_role; select mealcaddie_commit_inventory('${owner}',${json(command)},${json([{before:stock(previous),after:stock(following)}])})->>'revision';`;
async function main(){
 const endpoint=process.env.DOCKER_HOST && !process.env.DOCKER_CONTEXT ? process.env.DOCKER_HOST : sync(['context','inspect','--format','{{.Endpoints.docker.Host}}']);
 assert.match(endpoint,/^(?:npipe|unix):\/\//,"A local Docker engine is required");
 assert.equal(sync(['image','inspect',image,'--format','{{.Id}}']),image);
 id=sync(['create','--pull=never','--name',name,'--label','com.mealcaddie.purpose=assignment17-synthetic','--network','none','--read-only','--user','postgres','--cap-drop','ALL','--security-opt','no-new-privileges','--pids-limit','96','--memory','1g','--memory-swap','1g','--tmpfs','/lab:rw,nosuid,nodev,size=268435456,mode=1777','--tmpfs','/tmp:rw,nosuid,nodev,size=16777216,mode=1777','--tmpfs','/var/lib/postgresql/data:rw,nosuid,nodev,size=16777216,mode=1777','--entrypoint','/bin/sh',image,'-c','while :; do sleep 1; done']);
 assert.match(id,/^[0-9a-f]{64}$/);
 const c=JSON.parse(sync(['inspect',id]))[0];
 assert.equal(c.Config.Labels['com.mealcaddie.purpose'],'assignment17-synthetic');
 assert.equal(c.HostConfig.NetworkMode,'none');
 assert.equal(c.HostConfig.ReadonlyRootfs,true);
 assert.equal(c.Config.User,'postgres');
 assert.equal(Object.keys(c.HostConfig.PortBindings??{}).length,0);
 assert.ok(c.Mounts.every(x=>x.Type==='tmpfs'));
 sync(['start',id]);
 assert.equal(sync(['exec',id,'cat','/sys/fs/cgroup/memory.swap.max']),'0');
 sync(['exec',id,'/bin/sh','-ec',"initdb -D /lab/db -A trust --no-locale >/lab/init.log; pg_ctl -D /lab/db -l /lab/pg.log -o \"-c listen_addresses='' -k /lab\" -w start"]);
 receipt.postgres=query('show server_version;');
 query(setup+readFileSync(path.resolve(__dirname,'../../supabase/migrations/20261205160000_transactional_pantry_inventory.sql'),'utf8'));
 const first=cmd(0,3);
 const duplicate=await Promise.all([concurrent('begin; '+sql(first,2,5)+' select pg_sleep(0.25); commit;'), concurrent(sql(first,2,5))]);
 assert.ok(duplicate.every(row=>row.success),JSON.stringify(duplicate));
 assert.equal(query("select quantity from pantry_inventory; select count(*) from mealcaddie_private.pantry_receipts;"),'5\n1');
 receipt.tests.concurrentSameOperation='PASS';
 const second=cmd(1,5);
 const competitor=cmd(1,7);
 const racers=await Promise.all([concurrent(sql(second,5,10)),concurrent(sql(competitor,5,12))]);
 assert.equal(racers.filter(row=>row.success).length,1);
 assert.match(racers.find(row=>!row.success).stderr,/Inventory revision changed/);
 let amount=Number(query('select quantity from pantry_inventory;'));
 const third=cmd(2,2);
 const edits=await Promise.all([concurrent(sql(third,amount,amount+2)), concurrent(`select set_config('request.jwt.claim.sub','${owner}',false); set role authenticated; select save_mealcaddie_week_revision('[]',${json([stock(15)])},2);`)]);
 assert.equal(edits.filter(row=>row.success).length,1);
 assert.match(edits.find(row=>!row.success).stderr,/revision changed|Pantry changed elsewhere/);
 amount=Number(query('select quantity from pantry_inventory;'));
 assert.ok([12,14,15].includes(amount));
 assert.equal(query('select revision from mealcaddie_private.pantry_revisions;'),'3');
 receipt.tests.conflictingConcurrentPurchases='PASS';
 receipt.tests.concurrentManualWeekSave='PASS';
 receipt.status='PASS';
}
main().catch(error=>{receipt.status='FAIL';receipt.error=error.stderr?.toString().split('\n').slice(0,4).join('\n')||error.message;process.exitCode=1;}).finally(()=>{
 if(id){try{sync(['rm','-f',id]);receipt.cleanup='PASS';}catch{receipt.cleanup='FAIL';process.exitCode=1;}}

 console.log(receipt);
});
