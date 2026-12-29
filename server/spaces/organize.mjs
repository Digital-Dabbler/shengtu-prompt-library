// 仅供演练：按预设和原文中确实出现的短语分析。不发起远程调用，不把图片写进记录。
import {createHash,randomUUID} from 'node:crypto';
import {samples} from '../../extension/spaces/samples.mjs';
import {mark,fingerprint} from '../../extension/spaces/adjust.mjs';
import {apply} from './ledger.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
const dictionary=[
  ['柔光',/\bsoft light\b|柔光/i,'光线','让照明的明暗过渡变柔和'],
  ['轮廓光',/\brim light\b|轮廓光/i,'光线','用亮边勾勒主体轮廓'],
  ['浅景深',/\bshallow depth of field\b|浅景深/i,'镜头','缩小清晰成像的纵深范围'],
  ['广角镜头',/\bwide[- ]angle\b|广角镜头/i,'镜头','扩大镜头视角'],
  ['对称构图',/\bsymmetrical composition\b|对称构图/i,'构图','使画面元素围绕中轴对称排列'],
  ['拉丝金属',/\bbrushed metal\b|拉丝金属/i,'材质','表现金属表面有方向的磨纹'],
  ['暖色调',/\bwarm tones?\b|暖色调/i,'色彩','控制画面整体偏暖'],
  ['水彩',/\bwatercolou?r\b|水彩/i,'成像','表现水彩颜料的晕染方式'],
  ['胶片颗粒',/\bfilm grain\b|胶片颗粒/i,'成像','强调胶片感光颗粒的纹理'],
  ['逆光',/\bbacklight\b|逆光/i,'光线','指定光源位于主体后方'],
];

function extract(prompt){
  const text=prompt.text;
  const exact=samples.find(s=>s.prompt===text.trim());
  if(exact) return exact.terms.map(t=>({...t,excerpt:exact.prompt}));
  const hits=[];
  function match(index,excerpt,term){
    hits.push({index,end:index+excerpt.length,term:{...term,text:excerpt,excerpt}});
  }
  for(const [i,[title,rule,browseCategory,visualRole]] of dictionary.entries()){
    const found=rule.exec(text);
    if(found) match(found.index,found[0],{key:`phrase-${i}`,title,browseCategory,visualRole,recommended:true});
  }
  for(const s of samples) for(const t of s.terms){
    const excerpt=text.includes(t.text)?t.text:t.title;
    const index=text.indexOf(excerpt);
    if(index>=0) match(index,excerpt,t);
  }
  // 原文片段重叠时取最长的一项，例如“逆光雨丝”不再重复提取“逆光”。
  hits.sort((a,b)=>a.index-b.index || b.end-a.end);
  let end=0;
  return hits.filter(hit=>{
    if(hit.index<end) return false;
    end=hit.end;return true;
  }).map(hit=>hit.term);
}

function project(raw,mine,shared){
  const visible=[...mine.map(x=>({...x,scope:'mine'})),...shared.map(x=>({...x,scope:'public'}))];
  const byText=new Map();
  for(const term of visible) if(term.kind==='term' && !byText.has(fingerprint(term))) byText.set(fingerprint(term),term);
  const selected=new Set(raw.selected),expected=new Set(raw.expected);
  let added=0,reused=0,missing=false;
  const terms=mark(raw.terms,visible).map(t=>{
    const asset=byText.get(fingerprint(t));
    if(asset){
      t.termId=asset.id;
      if(asset.scope==='mine' && asset.source?.promptId===raw.id){t.status='新增';added++;}
      else reused++;
    } else if(expected.has(t.key)) missing=true;
    return {...t,selected:!asset && (selected.has(t.key)||expected.has(t.key))};
  });
  // 只有会改变审核内容的操作才使本次选择失效，包括另一窗口收录或撤销同一条词。
  const revision=digest(JSON.stringify([raw.nonce,terms]));
  return {revision,terms,done:raw.done&&!missing,at:raw.at,added,reused};
}

export function reverseRecord(prompt,terms,selected,mine,shared){
  const raw={id:prompt.id,digest:digest(prompt.text),nonce:randomUUID(),at:new Date().toISOString(),
    terms,selected,expected:[],done:!selected.length};
  raw.expected=project(raw,mine,shared).terms.filter(t=>t.termId).map(t=>t.key);
  return raw;
}

export function finished(asset,records,mine,shared){
  const raw=records?.[asset.id];
  if(asset.kind!=='prompt' || !raw?.done || raw.digest!==digest(asset.text)) return false;
  // 列表只判断已确认的小词是否仍存在，不重新做分析或生成整份结果。
  const expected=new Set(raw.expected);
  const missing=new Set(raw.terms.filter(t=>expected.has(t.key)).map(fingerprint));
  for(const assets of [mine,shared]){
    for(const item of assets){
      if(!missing.size) return true;
      if(item.kind==='term') missing.delete(fingerprint(item));
    }
  }
  return missing.size===0;
}

export function organize(request,{state,shared,actor,records,save}){
  const {op,id,version,confirmed,selected}=request;
  const prompt=[...state.assets,...shared].find(x=>x.kind==='prompt' && x.id===id);
  if(!prompt || actor.executor!=='person') throw Error('无法访问此提示词的个人整理记录');
  const key=digest(prompt.text);
  const raw=records[id]?.digest===key?records[id]:null;
  const current=raw?project(raw,state.assets,shared):null;
  if(op==='analysis') return {record:current};
  if(version!==prompt.version || (current?.revision??null)!==(request.revision??null)) throw Error('提示词或整理状态已变化，请重新打开查看');
  const now=new Date().toISOString();
  function persist(next,newState=state){
    const entry={...next,nonce:randomUUID()};
    const record=project(entry,newState.assets,shared);
    save(newState,{...records,[id]:entry});
    return {record,...(newState!==state?{batch:newState.events.at(-1).id}:{})};
  }
  if(op==='analyze'){
    if(raw && confirmed!==true) throw Error('已有分析结果，请确认是否重新分析');
    const next={id,digest:key,terms:extract(prompt),at:now,done:false,selected:[],expected:[]};
    next.selected=project(next,state.assets,shared).terms.filter(x=>x.status==='推荐').map(x=>x.key);
    return persist(next);
  }
  if(!current || current.done) throw Error('请先打开尚未完成的分析');
  const pending=current.terms.filter(t=>t.selected);
  const expected=current.terms.filter(t=>t.termId).map(t=>t.key);
  if(op==='selection'){
    const available=new Set(current.terms.filter(t=>!t.termId).map(t=>t.key));
    if(!Array.isArray(selected) || selected.some(k=>!available.delete(k))) throw Error('请选择未收录的小词');
    return persist({...raw,selected,expected,done:false});
  }
  if(confirmed!==true) throw Error('需要本人确认整理结果');
  if(op==='finish' && !pending.length) return persist({...raw,expected,selected:[],done:true,at:now});
  if(op!=='batch'||!pending.length) throw Error('请先确认勾选的内容，或取消勾选后完成');
  const entries=pending.slice(0,10).map(({title,text,browseCategory,visualRole,key})=>({
    kind:'term',title,text,browseCategory,visualRole,refs:[],snapshots:[],status:'approved',source:{promptId:id,key},
  }));
  const next=apply(state,actor,entries);
  const remaining=pending.slice(10).map(t=>t.key);
  return persist({...raw,expected:expected.concat(pending.slice(0,10).map(t=>t.key)),selected:remaining,
    done:remaining.length===0,at:now},next);
}
