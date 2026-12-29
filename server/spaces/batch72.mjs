// 仅接收服务端已确认的预览。原件、来源、配图和引用始终以本人账本为准。
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {apply} from './ledger.mjs';
import {planFields} from './plans.mjs';
import {prepareTerms} from './smart-terms.mjs';
import {submitText} from './submissions.mjs';

function check(ok,message='无权操作或素材已变化，请重新核对') {
  if(!ok) throw Error(message);
}

function writeItem(item,current,content,categoryNames) {
  const {kind,title=current?.title,text=current?.text,browseCategory}=item;
  const fields={...content({kind,title,text}),...planFields(item,current)};
  if(browseCategory!==undefined){
    check(kind==='term'&&categoryNames.includes(browseCategory),'小词分类无效');
    fields.browseCategory=browseCategory;
  }
  const entry={...(current??{refs:[],snapshots:[]}),...fields};
  check(!isDeepStrictEqual(entry,current),'素材没有变化');
  if(current?.source) entry.status='machine-only';
  return entry;
}

export function executeBatch(items,{state,actor,shared,content,categoryNames,queue,verifyImage}) {
  check(Array.isArray(items)&&items.length>0&&items.length<=100,'每批请确认1至100项');
  const assets=new Map(state.assets.map(x=>[x.id,x]));
  const seen=new Set(),restores=new Map(),shares=new Map(),choices=[];
  const additions=[],entries=items.map(item=>{
    const {action,scope,kind,id,version}=item;
    check(scope===undefined||scope==='mine');
    if(action==='save'){
      check(id===undefined&&version===undefined);
      if(kind==='term'){
        check(typeof item.quote==='string'&&item.quote.length<=20000,'请核对小词引文');
        const term={};
        additions.push({item,term});
        return term;
      }
      return writeItem(item,null,content,categoryNames);
    }
    check(!seen.has(id),'同一批次不能重复操作同一条内容');
    seen.add(id);
    const current=assets.get(id);
    if(action==='restore'){
      check(!current&&version===undefined&&typeof id==='string');
      restores.set(id,item.batch);
      return {id,kind};
    }
    check(current&&current.kind===kind&&current.version===version);
    if(action==='restoreVersion'){
      const event=state.events.find(e=>e.id===item.batch&&e.account===actor.account);
      const old=event?.changes.find(c=>c.id===id&&!c.undone&&c.after)?.before;
      check(old&&old.id===id&&old.kind===kind);
      return {...old,version};
    }
    if(action==='share'){
      choices.push({id,version});
      return {choice:choices.length-1};
    }
    if(action==='delete') return {id,version,delete:true};
    check(action==='edit');
    return writeItem(item,current,content,categoryNames);
  });
  if(additions.length){
    const prepared=prepareTerms(additions.map(x=>x.item),[...state.assets,...shared]);
    check(!prepared.duplicates,'已有相同的小词，请直接复用');
    check(prepared.items.length===additions.length,'请核对小词、分类、视觉职责和引文');
    prepared.items.forEach(({quote,...term},i)=>Object.assign(additions[i].term,term,{
      source:{sourceId:randomUUID(),quote},refs:[],snapshots:[],
    }));
  }
  let updatedQueue;
  if(choices.length){
    const submitted=submitText({op:'share',items:choices},queue,state.assets,shared,actor.account,content);
    check(submitted.result.submitted===choices.length,'已有相同的申请或公共内容，请重新核对');
    updatedQueue=submitted.queue;
    for(const entry of entries) if(entry.choice!==undefined){
      const copy=updatedQueue[queue.length+entry.choice];
      shares.set(copy.id,copy);
      entry.id=copy.id;
    }
  }
  const next=apply(state,{...actor,executor:'assistant'},entries,{restores,shares});
  const event=next.events.at(-1);
  for(const change of event.changes) if(change.after?.imageId) verifyImage(change.after);
  const results=event.changes.map(({id,title},i)=>({id,title,kind:items[i].kind,action:items[i].action}));
  return {next,updatedQueue,result:{ok:true,batch:event.id,items:results,undoable:true}};
}
