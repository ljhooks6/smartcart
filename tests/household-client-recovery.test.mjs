import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './helpers/load-ts.mjs';
function hookFixture(){
 const state=[],refs=[];let si=0,ri=0,fail=false,resolve;
 const metadata={preferences:{restrictions:'Milk allergy'},revision:'synthetic-revision',malformed:false,present:true};
 let wait=false;
 const load=loader({react:{useCallback:fn=>fn,useEffect:()=>{},useRef:value=>{const i=ri++;return refs[i]??(refs[i]={current:value});},useState:value=>{const i=si++;if(!(i in state))state[i]=value;return[state[i],change=>{state[i]=typeof change==='function'?change(state[i]):change;}];}},'../lib/account-client':{accountRequest:async(_path,_body,_method,owner)=>{if(fail)throw Error('synthetic unavailable');if(wait)await new Promise(r=>resolve=r);return{owner,...metadata};}}});
 const executeHook=load('hooks/use-household-settings.ts').useHouseholdSettings;
 return{render:owner=>{si=0;ri=0;return executeHook(owner);},fail:()=>fail=true,wait:()=>wait=true,resolve:()=>resolve()};
}
test('unavailable refresh retains last checked restrictions for the same owner and reports error',async()=>{
 const f=hookFixture();await f.render('a').refresh();const previous=f.render('a').snapshot;assert.equal(previous.preferences.restrictions,'Milk allergy');
 f.fail();assert.equal(await f.render('a').refresh(),null);const result=f.render('a');assert.equal(result.snapshot,previous);assert.match(result.error,/could not be checked/);
});
test('account switching hides prior settings and rejects an old owner response arriving later',async()=>{
 const f=hookFixture();await f.render('a').refresh();f.wait();const pending=f.render('a').refresh();
 assert.equal(f.render('b').snapshot,null);f.resolve();assert.equal(await pending,null);assert.equal(f.render('b').snapshot,null);
});
