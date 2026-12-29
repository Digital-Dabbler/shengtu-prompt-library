// 整合演练：公共部分只接收本人授权的文字。来源编号只用于本人查询，不出现在预审或公共素材中。
import {randomUUID} from 'node:crypto';
import {planFields} from './plans.mjs';

const clean=text=>text.trim().replace(/\s+/gu,' ');
import {signature} from '../../prototype7/share-key.mjs';
export {signature};
export const collected=(entry,keys)=>keys.has(signature(entry))||keys.has(entry.matchedKey);
export const waiting=x=>!x.withdrawn&&!x.rejected&&!x.published;
export function copyText(x) {
  const {kind,title,text,browseCategory}=x;
  return {kind,title,text,...planFields(x),...(kind==='term'&&browseCategory?{browseCategory}:{})};
}

function present(x,publicKeys) {
  const status=x.published?'已共享':x.rejected?'未通过':x.withdrawn?'已撤回':collected(x,publicKeys)?'已收录':'待审核';
  return {...copyText(x),id:x.id,version:x.revision??x.version,source:x.source,sourceVersion:x.version,status,reason:x.rejected?.reason??''};
}

export function submitText(request,queue,assets,shared,account,content) {
  const mine=queue.filter(x=>x.author===account);
  const {op,id,version}=request;
  // 从公共现状派生，保留原申请；最后一份匹配内容撤销后自动重新待审。
  const publicKeys=new Set(shared.map(signature));
  if(op==='submissions') return {result:{items:mine.map(x=>present(x,publicKeys)).reverse()}};
  const result={ok:true};
  const prior=mine.find(x=>x.id===id && (x.revision??x.version)===version);
  if(op==='withdraw') {
    if(!prior || !waiting(prior)||collected(prior,publicKeys)) throw Error('申请已变化，不能撤回');
    return {result,queue:queue.map(x=>x===prior?{...x,withdrawn:true,revision:randomUUID()}:x)};
  }
  const retry=op==='retry';
  if(retry && (!prior?.rejected || mine.findLast(x=>x.source===prior.source)!==prior)) throw Error('请重新核对退回记录');
  const choices=retry?[{id:prior.source,version:prior.version}]:request.items;
  if(!Array.isArray(choices)||!choices.length||choices.length>100) throw Error('请每次选择1至100条素材');
  const index=new Map(assets.map(x=>[x.id,x]));
  const pending=mine.filter(x=>waiting(x)&&!collected(x,publicKeys));
  const taken=new Set(pending.map(x=>x.source));
  const seen=new Set(pending.map(signature));
  let existingCount=0,skipped=0;
  const additions=[];
  for(const choice of choices) {
    const source=index.get(choice?.id);
    if(!source || source.version!==choice.version) throw Error('原件已变化，请重新核对');
    if(source.refs?.length||source.snapshots?.length) throw Error('含私人引用，请先整理为独立的公开文字');
    const copy=copyText(retry?prior:source);
    if(retry) {
      Object.assign(copy,content({kind:copy.kind,title:request.title??copy.title,text:request.text}));
      if(clean(copy.text)===clean(prior.text)) throw Error('请先修改投稿正文');
    }
    const key=signature(copy);
    if(publicKeys.has(key)){existingCount++;continue;}
    if(taken.has(source.id)||seen.has(key)){
      if(choices.length===1)throw Error('已有相同申请正在审核');
      skipped++;continue;
    }
    if(!retry){
      const latest=mine.findLast(x=>x.source===source.id && x.version===source.version);
      if(latest && !latest.withdrawn){
        if(waiting(latest)&&collected(latest,publicKeys)){existingCount++;continue;}
        if(choices.length===1)throw Error('此版本已投稿，请查看我的共享');
        skipped++;continue;
      }
    }
    seen.add(key);
    taken.add(source.id);
    additions.push({...copy,id:randomUUID(),source:source.id,version:source.version,author:account,revision:randomUUID()});
  }
  Object.assign(result,{submitted:additions.length,collected:existingCount,skipped});
  return additions.length?{result,queue:[...queue,...additions]}:{result};
}

export function precheck(entry,assets) {
  const pool=assets.filter(x=>x.kind===entry.kind);
  const key=signature(entry);
  const same=pool.find(x=>signature(x)===key);
  if(same) return {category:'duplicate',reason:'正文和避免项与公共内容一致，不再发布。',reference:copyText(same)};
  const near=pool.find(x=>x.title===entry.title || (Math.min(x.title.length,entry.title.length)>1 &&
    (entry.title.includes(x.title)||x.title.includes(entry.title))));
  if(near) return {category:'similar',reason:'名称相近，正文或避免项不同，请对照。',reference:copyText(near)};
  const text=entry.kind==='term'?clean(entry.text).replace(/^(?:非常)+(?:漂亮|好看|美丽)的/u,'').trim():entry.text;
  if(text && text!==entry.text) return {category:'edit',reason:'建议精简主观修饰或多余空白。',suggestion:text};
  return {category:'ready',reason:'未发现同文或近名内容，请人工确认。'};
}

export function exampleQueue(queue,assets) {
  if(queue.some(x=>x.example)) return queue;
  // 旧演练库已含一份与首条公共词完全相同的待审稿；改用另一条，避免样例并入旧组。
  const pending=new Set(queue.filter(waiting).map(signature));
  const base=assets.find(x=>x.kind==='term' && [...x.title].length<=22 && !pending.has(signature(x)));
  if(!base) throw Error('请先发布一条短标题公共小词作为演练对照');
  const term=(title,text)=>({kind:'term',title,text});
  const silver=term('雾面银箔','银箔表面细密的哑光纹理');
  const rows=[silver,silver,term('水波玻璃','玻璃表面起伏的波纹'),term('珠母光泽','非常非常漂亮的贝壳内壁虹彩'),
    term(base.title+'变体','浅色背景下的柔和反光'),copyText(base)];
  return [...queue,...rows.map(row=>({...row,id:randomUUID(),example:true}))];
}
