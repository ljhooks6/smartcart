import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {loader} from './helpers/load-ts.mjs';
const require=createRequire(import.meta.url);
function load(file,overrides={}){
 const loaded={exports:{}};
 const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',code)(name=>{
  if(name in overrides)return overrides[name];
  if(name.startsWith('.')||name.startsWith('@/')){const base=name.startsWith('@/')?path.resolve(name.slice(2)):path.resolve(path.dirname(file),name);return load(/\.tsx?$/.test(base)?base:existsSync(base+'.tsx')?base+'.tsx':base+'.ts',overrides);}
  return require(name);
 },loaded,loaded.exports);
 return loaded.exports;
}
const noop=()=>{};
test('all confirmation variants use a labelled, described native modal, safe initial focus and real opt-out checkbox',()=>{
 const {SmartCartFeedback}=load(path.resolve('components/smart-cart-feedback.tsx'));
 for(const title of ['Cooked This Meal?','Save This Meal to the Vault?','Permanently Delete This Meal?','Reset Workspace?','Add This Meal to This Week?']){
  const html=renderToStaticMarkup(React.createElement(SmartCartFeedback,{confirmOpen:true,confirmTitle:title,confirmBody:'This action changes only your selected synthetic meal.',confirmOptOutLabel:'Do not show this reminder again',onToggleConfirmOptOut:noop,onCancelConfirm:noop,onConfirm:noop,toastTone:'info'}));
  assert.match(html,/<dialog[^>]+aria-labelledby="[^"]+"[^>]+aria-describedby="[^"]+"/);
  assert.match(html,/data-dialog-initial-focus/);assert.match(html,/type="checkbox"/);assert.match(html,/Do not show this reminder again/);assert.match(html,/overflow-y-auto/);assert.match(html,/max-h-\[92dvh\]/);
 }
});
test('busy confirmations disable close, cancel, opt-out and commit actions',()=>{
 const {SmartCartFeedback}=load(path.resolve('components/smart-cart-feedback.tsx'));
 const html=renderToStaticMarkup(React.createElement(SmartCartFeedback,{confirmOpen:true,confirmBusy:true,confirmTitle:'Delete?',confirmBody:'Synthetic only.',confirmOptOutLabel:'Do not ask again',onToggleConfirmOptOut:noop,onCancelConfirm:noop,onConfirm:noop,toastTone:'info'}));
 assert.match(html,/aria-busy="true"/);assert.equal((html.match(/disabled=""/g)||[]).length,4);
});
function element({connected=true,shown=true,disabled=false}={}){return {isConnected:connected,tabIndex:0,getClientRects:()=>shown?[{}]:[],closest:()=>null,matches:()=>disabled,hasAttribute:()=>false,focus(){this.focused=true;}};}
test('focus returns to trigger; removed trigger falls back to current task and hidden targets are excluded',()=>{
 const api=loader()('lib/dialog-interactions.ts'),opener=element(),hidden=element({shown:false}),current=element();
 const doc={querySelectorAll:selector=>selector==='dialog[open]'?[]:selector.includes('aria-current')?[hidden,current]:[]};
 api.restoreDialogFocus(doc,opener);assert.equal(opener.focused,true);
 api.restoreDialogFocus(doc,element({connected:false}));assert.equal(current.focused,true);assert.equal(hidden.focused,undefined);assert.equal(current.tabIndex,-1);
});
test('nested dialogs retain scroll lock until last dismissal and focus never escapes a remaining modal',()=>{
 const api=loader()('lib/dialog-interactions.ts'),style={overflow:'auto',position:'',top:'',left:'',right:'',width:''},scrolls=[];
 const child=element(),opener=element();const top={contains:n=>n===child,querySelectorAll:()=>[child]};
 const doc={body:{style},querySelectorAll:selector=>selector==='dialog[open]'?[top]:[]},view={scrollX:0,scrollY:120,scrollTo:where=>scrolls.push(where)};
 api.lockDialogScroll(doc,view);api.lockDialogScroll(doc,view);api.unlockDialogScroll(doc,view);assert.equal(style.position,'fixed');assert.equal(scrolls.length,0);
 api.restoreDialogFocus(doc,opener);assert.equal(opener.focused,undefined);assert.equal(child.focused,true);
 api.unlockDialogScroll(doc,view);assert.equal(style.position,'');assert.equal(style.overflow,'auto');assert.equal(scrolls.length,1);assert.equal(scrolls[0].top,120);
});
test('rapid double activation commits one confirmation and one scheduling operation',()=>{
 let calls=0;const hooks={...React,useRef:v=>({current:v})};
 const {SmartCartFeedback}=load(path.resolve('components/smart-cart-feedback.tsx'),{react:hooks});
 const tree=SmartCartFeedback({confirmOpen:true,confirmTitle:'Remove?',confirmBody:'Synthetic',onCancelConfirm:noop,onConfirm:()=>calls++,toastTone:'info'});
 const buttons=[];function visit(v){if(!v||typeof v!=='object')return;if(v.type==='button')buttons.push(v);const children=v.props?.children;for(const child of Array.isArray(children)?children:[children])visit(child);}
 visit(tree);const confirm=buttons.find(b=>b.props.children==='Confirm');assert.ok(confirm);confirm.props.onClick();confirm.props.onClick();assert.equal(calls,1);
 const scheduleHooks={...hooks,useState:v=>[v,noop]};
 const {SmartCartScheduleDialog}=load(path.resolve('components/smart-cart-schedule-dialog.tsx'),{react:scheduleHooks});
 const scheduled=SmartCartScheduleDialog({meal:{day:'Day 1',name:'Synthetic dinner',type:'dinner'},meals:[],onClose:noop,onAdd:()=>calls++});
 buttons.length=0;visit(scheduled);const add=buttons.find(b=>b.props.children==='Add to This Week');assert.ok(add);add.props.onClick();add.props.onClick();assert.equal(calls,2);
});

test('Tab wraps within the top dialog, skips disabled and hidden controls, and contains an empty modal',()=>{
 const previous=global.HTMLInputElement;global.HTMLInputElement=class {};
 try{
  const api=loader()('lib/dialog-interactions.ts'),first=element(),last=element(),hidden=element({shown:false}),disabled=element({disabled:true});
  const doc={activeElement:last,querySelectorAll:()=>[dialog]};
  const dialog={ownerDocument:doc,querySelectorAll:()=>[first,hidden,disabled,last],contains:n=>[first,last].includes(n),focus(){this.focused=true;}};
  let prevented=0;const event={key:'Tab',shiftKey:false,preventDefault:()=>prevented++};
  api.containDialogTab(dialog,event);assert.equal(first.focused,true);assert.equal(prevented,1);
  doc.activeElement=first;api.containDialogTab(dialog,{...event,shiftKey:true});assert.equal(last.focused,true);assert.equal(prevented,2);
  doc.querySelectorAll=()=>[dialog,{}];api.containDialogTab(dialog,event);assert.equal(prevented,2);
  doc.querySelectorAll=()=>[dialog];dialog.querySelectorAll=()=>[hidden,disabled];api.containDialogTab(dialog,event);assert.equal(dialog.focused,true);assert.equal(prevented,3);
 }finally{global.HTMLInputElement=previous;}
});

test('a radio group contributes its checked control rather than every radio to dialog Tab order',()=>{
 const previous=global.HTMLInputElement;global.HTMLInputElement=class {};
 try{
  const api=loader()('lib/dialog-interactions.ts');
  const radio=checked=>Object.assign(new global.HTMLInputElement(),element(),{type:'radio',name:'day',form:null,checked});
  const unchecked=radio(false),checked=radio(true),last=element(),doc={activeElement:checked,querySelectorAll:()=>[dialog]};
  const dialog={ownerDocument:doc,querySelectorAll:()=>[unchecked,checked,last],contains:()=>true};
  let prevented=false;api.containDialogTab(dialog,{key:'Tab',shiftKey:true,preventDefault:()=>prevented=true});
  assert.equal(prevented,true);assert.equal(last.focused,true);assert.equal(unchecked.focused,undefined);
 }finally{global.HTMLInputElement=previous;}
});

test('an asynchronous confirmation stays mounted and busy until the removed trigger is gone',async()=>{
 const source=readFileSync('components/smart-cart-app.fixed.tsx','utf8');
 const ast=ts.createSourceFile('app.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let handler;
 function visit(node){if(ts.isFunctionDeclaration(node)&&node.name?.text==='handleConfirmDialogConfirm')handler=node;ts.forEachChild(node,visit);}visit(ast);assert.ok(handler);
 const events=[],pending={current:false};let release,removed=false;
 const context={confirmPending:pending,confirmDialog:{kind:'stashToVault',meal:{name:'Synthetic dinner'}},confirmDontShowAgain:false,setConfirmBusy:v=>events.push(['busy',v]),setConfirmDialog:v=>events.push(['dialog',v,removed]),setConfirmDontShowAgain:noop,setActionGuidance:noop,performArchiveMeal:async()=>{await new Promise(resolve=>release=resolve);removed=true;},performClearForm:noop,performPermanentDelete:noop,performRemoveFromWeeklyMenu:noop,performSaveToWeeklyMenu:noop};
 const code=ts.transpileModule(handler.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const confirm=new Function(...Object.keys(context),code+';return handleConfirmDialogConfirm;')(...Object.values(context));
 const first=confirm();await confirm();assert.deepEqual(events,[['busy',true]]);assert.equal(pending.current,true);
 release();await first;assert.deepEqual(events,[['busy',true],['dialog',null,true],['busy',false]]);assert.equal(pending.current,false);
});
