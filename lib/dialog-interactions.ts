type ScrollLock={count:number;x:number;y:number;previous:Partial<CSSStyleDeclaration>};
const locks=new WeakMap<Document,ScrollLock>();
export function containDialogTab(dialog:HTMLDialogElement,event:Pick<KeyboardEvent,"key"|"shiftKey"|"preventDefault">){
  if(event.key!=="Tab")return;
  const doc=dialog.ownerDocument;
  // Only the top modal owns the keyboard when dialogs are nested.
  if(Array.from(doc.querySelectorAll("dialog[open]")).at(-1)!==dialog)return;
  const candidates=Array.from(dialog.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]'))
    .filter(node=>node.tabIndex>=0&&!node.matches(":disabled")&&!node.closest("[inert]")&&!!node.getClientRects().length);
  const stops=candidates.filter(node=>{
    if(!(node instanceof HTMLInputElement)||node.type!=="radio"||!node.name)return true;
    const group=candidates.filter((other):other is HTMLInputElement=>other instanceof HTMLInputElement&&other.type==="radio"&&other.name===node.name&&other.form===node.form);
    return node===(group.find(other=>other.checked)??group[0]);
  });
  const first=stops[0],last=stops.at(-1),active=doc.activeElement;
  if(!first){event.preventDefault();dialog.focus();}
  else if(!dialog.contains(active)||active===dialog||(event.shiftKey?active===first:active===last)){
    event.preventDefault();(event.shiftKey?last:first)?.focus();
  }
}
export function lockDialogScroll(doc:Document,view:Window){
  const prior=locks.get(doc);
  if(prior){prior.count++;return;}
  const body=doc.body;
  const previous={overflow:body.style.overflow,position:body.style.position,top:body.style.top,left:body.style.left,right:body.style.right,width:body.style.width};
  locks.set(doc,{count:1,x:view.scrollX,y:view.scrollY,previous});
  Object.assign(body.style,{overflow:"hidden",position:"fixed",top:`-${view.scrollY}px`,left:"0",right:"0",width:"100%"});
}
export function unlockDialogScroll(doc:Document,view:Window){
  const lock=locks.get(doc);if(!lock)return;
  if(--lock.count)return;
  locks.delete(doc);Object.assign(doc.body.style,lock.previous);
  view.scrollTo({left:lock.x,top:lock.y,behavior:"instant"});
}
export function restoreDialogFocus(doc:Document,opener:HTMLElement|null){
  const visible=(node:HTMLElement)=>!!node.getClientRects().length&&!node.closest("[inert]")&&!node.matches(":disabled");
  const dialogs=Array.from(doc.querySelectorAll<HTMLDialogElement>("dialog[open]"));
  const top=dialogs.at(-1);
  if(opener?.isConnected&&visible(opener)&&(!top||top.contains(opener))){opener.focus({preventScroll:true});return;}
  const candidates=top
    ? Array.from(top.querySelectorAll<HTMLElement>("[data-dialog-initial-focus], button, [tabindex]"))
    : [...Array.from(doc.querySelectorAll<HTMLElement>('[aria-current="page"], [data-dialog-focus-fallback]')),...Array.from(doc.querySelectorAll<HTMLElement>("main h1, main h2")),...Array.from(doc.querySelectorAll<HTMLElement>("main"))];
  const fallback=candidates.find(visible);
  if(fallback){if(!fallback.hasAttribute("tabindex"))fallback.tabIndex=-1;fallback.focus({preventScroll:true});}
}
