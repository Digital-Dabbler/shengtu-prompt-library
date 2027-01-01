// 仅接收服务端已确认的预览。只接受受检的图片内容，不能指定已有媒体文件编号。
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {apply,restorePlan} from './ledger.mjs';
import {privatePlanFields} from './plans.mjs';
import {prepareTerms,termEditFields} from './smart-terms.mjs';
import {submitText} from './submissions.mjs';
import {planCover,attach} from './media.mjs';

function check(ok,message='无权操作或素材已变化，请重新核对') {
  if(!ok) throw Error(message);
}

function writeItem(item,current,content,account,extra) {
  const {kind,title=current?.title,text=current?.text}=item;
  const fields={...content({kind,title,text}),...privatePlanFields(item,current)};
  if(kind==='term')Object.assign(fields,termEditFields(item,current));
  else check(item.browseCategory===undefined&&item.visualRole===undefined,'只有小词可以设置分类和画面作用');
  const entry={...(current??{refs:[],snapshots:[]}),...fields};
  if(item.media!==undefined){
    check(item.media===null?!!current:typeof item.media==='string'&&!!item.media,'请指定有效的图片');
    if(kind==='plan'){
      if(item.media===null)delete entry.cover;
      else entry.cover=planCover(item.media);
    }else attach(entry,item.media,account,extra);
  }
  check(!isDeepStrictEqual(entry,current),'素材没有变化');
  if(current?.source&&Object.keys(fields).some(k=>fields[k]!==current[k]))entry.status='machine-only';
  return entry;
}

export function executeBatch(items,{state,actor,shared,content,queue,verifyImage,extra}) {
  check(Array.isArray(items)&&items.length>0&&items.length<=100,'每批请确认1至100项');
  const assets=new Map(state.assets.map(x=>[x.id,x]));
  const seen=new Set(),restores=new Map(),shares=new Map(),choices=[];
  const additions=[],entries=items.map(item=>{
    const {action,scope,kind,id,version}=item;
    check(scope===undefined||scope==='mine');
    if(item.media!==undefined)check(['save','edit'].includes(action)&&['plan','prompt'].includes(kind));
    if(action==='save'){
      check(id===undefined&&version===undefined);
      if(kind==='term'){
        check(typeof item.quote==='string'&&item.quote.length<=20000,'请核对小词引文');
        const term={};
        additions.push({item,term});
        return term;
      }
      return writeItem(item,null,content,actor.account,extra);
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
      const change=event?.changes.find(c=>c.id===id&&!c.undone&&c.after);
      const old=change&&restorePlan(change,assets);
      check(old&&old.id===id&&old.kind===kind);
      return {...old,version};
    }
    if(action==='share'){
      choices.push({id,version});
      return {choice:choices.length-1};
    }
    if(action==='delete') return {id,version,delete:true};
    check(action==='edit');
    return writeItem(item,current,content,actor.account,extra);
  });
  if(additions.length){
    const prepared=prepareTerms(additions.map(x=>x.item),[...state.assets,...shared]);
    check(!prepared.duplicates,'已有相同的小词，请直接复用');
    check(prepared.items.length===additions.length,'请核对小词、分类、视觉职责和引文');
    prepared.items.forEach(({quote,...term},i)=>{
      const {sourcePromptId:promptId,sourcePromptVersion}=additions[i].item;
      const source={sourceId:randomUUID(),quote,origin:promptId===undefined?'小库新增':'小库拆词'};
      if(promptId!==undefined){
        const prompt=assets.get(promptId);
        check(prompt?.kind==='prompt'&&prompt.version===sourcePromptVersion&&prompt.text.includes(quote)&&
          !items.some(x=>x.id===promptId&&x.action!=='share'),'来源提示词已变化，请重新提取');
        source.promptId=promptId;
        source.promptVersion=sourcePromptVersion;
        source.promptTitle=prompt.title;
      }
      Object.assign(additions[i].term,term,{source,refs:[],snapshots:[]});
    });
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
