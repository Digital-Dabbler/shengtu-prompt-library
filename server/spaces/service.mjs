// 隔离演练专用。账号和本库负责人由服务端会话绑定，不能来自操作参数。
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { apply, undo, undoIntake, restoreIntakeTerm, restorePlan } from './ledger.mjs';
import { executeBatch } from './batch72.mjs';
import { personal } from './personal.mjs';
import { review,undoPublication } from './review.mjs';
import { exampleQueue,submitText } from './submissions.mjs';
import { organize,finished,reverseRecord } from './organize.mjs';
import { attach,authorizeImage,publishImages,readImage,readSubmissionImage,planCover } from './media.mjs';
import { planFields,privatePlanFields } from './plans.mjs';
import { prepareTerms,promptTitle,termEditFields } from './smart-terms.mjs';
import catalog from '../../data/categories.json' with {type:'json'};
import { fingerprint } from '../../shared/adjust.mjs';
import { samples } from '../../shared/samples.mjs';

export const categoryNames=catalog.categories.map(x=>x.name);

// JSON 请求不能构造此操作；只供会话层在本人批准服务端预览后调用。
const approved=Symbol('approvedBatch');
export const approvedBatch=(run,items)=>run({op:approved,scope:'mine',items});
export const undoApprovedBatch=(run,batch,ids)=>approvedBatch(run,[{action:'undo',batch,ids}]);

const queuePath = 'submissions/queue.json';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function check(ok, message='无权访问或内容不存在') {
  if (!ok) throw new Error(message);
}
function paths(account) {
  return account ? [`members/${account}/data/assets.json`, `history/members/${account}/events.json`]
    : ['data/assets.json', 'history/public/events.json'];
}
function content({kind,title,text}) {
  check(['term','plan','prompt'].includes(kind),'请选择有效类型');
  check(typeof title==='string' && title.trim() && [...title.trim()].length <= (kind==='term'?24:120), '标题不能为空，小词最多24字，其他最多120字');
  check(typeof text==='string' && text.trim() && text.length<=20000,'正文不能为空或超过两万字');
  return {kind,title:title.trim(),text:kind==='term'?text.trim():text};
}
// 编译模拟库的可见视图，不读取旧库的原料、不向浏览器下发内部追溯信息。
function view(assets,scope,includeCover=true) {
  const ids=new Set(assets.map(x=>x.id));
  check(ids.size===assets.length,'资产编号重复');
  return assets.map(x=>{
    check(uuid.test(x.id) && uuid.test(x.version) && x.refs.every(id=>ids.has(id)),'资产版本或引用无效');
    const category=x.browseCategory?{browseCategory:x.browseCategory}:{};
    const cover=x.kind==='plan' && includeCover && scope==='mine' && x.cover ? {cover:x.cover}:{};
    const fields=scope==='mine'?privatePlanFields(x):planFields(x);
    return {...content(x),...fields,...cover,...category,id:x.id,version:x.version,scope,refs:x.refs,snapshots:(x.snapshots??[]).map(content)};
  });
}
function commit(store, changes) {
  store.commit(changes,()=>{
    for(const [file,data] of Object.entries(changes)) {
      const actual=store.read(file,null);
      check(isDeepStrictEqual(actual,data),'写入后核对不一致');
      if(file.endsWith('/assets.json')) view(actual,file.startsWith('members/')?'mine':'public');
    }
  });
}
function markItem(panel,{id,seen,star}){
  const mark=(panel[id]??={});
  if(seen===true)mark.seen=true;
  if(typeof star==='boolean')mark.star=star;
}
const termOrigins=new Set(['手动新增','文字提词','图片反推','小库新增','小库拆词']);
// 只装饰本人可见的词条；列表不传引文，也不根据名称或公共副本补链接。
function addTermMetadata(row,asset,prompts,detail){
  const {source,status,visualRole}=asset;
  const quote=typeof source?.quote==='string'?source.quote:'';
  row.termMetadata=true;
  row.visualRole=visualRole??'';
  row.termStatus=status??'';
  row.termOrigin=termOrigins.has(source?.origin)?source.origin:'';
  row.hasQuote=!!quote.trim();
  if(detail)row.termQuote=quote;
  if(typeof source?.promptTitle==='string')row.sourceTitle=source.promptTitle;
  if(prompts.has(source?.promptId)){
    row.promptId=source.promptId;
    if(source.promptVersion)row.sourcePromptVersion=source.promptVersion;
  }
}
function prepare(item,mine,shared,editTerm) {
  const previous=mine.find(x=>x.id===item.id);
  if(item.id!==undefined) check(previous && previous.kind===item.kind);
  check(previous?.kind!=='prompt','完整提示词保留原文，请到详情修改标题或图片');
  const refs=item.refs??[];
  check(Array.isArray(refs) && (!refs.length || item.kind==='plan'),'只有方案能引用小词');
  const asset={...content(item),...privatePlanFields(item,previous),refs:[],snapshots:[...(previous?.snapshots??[])]};
  if(item.kind==='plan') {
    const cover=item.cover===undefined?previous?.cover:planCover(item.cover);
    if(cover) asset.cover=cover;
    if(refs.length&&!item.frozen&&!['avoid','usage','styleText'].some(k=>k in item)){
      const terms=new Map([...mine,...shared].filter(x=>x.kind==='term').map(t=>[t.id,t.text]));
      check(refs.every(id=>terms.has(id)&&item.text.includes(terms.get(id))),'旧方案缺少可核实的正文，请先核对固定内容');
    }
    if(previous?.refs?.length){
      if(item.frozen!==true)asset.refs=[...previous.refs];
      else {
        const local=new Map(mine.filter(x=>x.kind==='term').map(t=>[t.id,t]));
        check(Array.isArray(item.refVersions)&&item.refVersions.length===previous.refs.length&&
          previous.refs.every((id,i)=>local.has(id)&&local.get(id).version===item.refVersions[i]),
          '旧方案的小词版本已变化，请重新打开并核对固定内容');
      }
    }
  }
  if(previous) Object.assign(asset,{id:item.id,version:item.version});
  if(previous?.kind==='term') {
    Object.assign(asset,termEditFields(editTerm?item:{},previous));
    if(previous.aliases)asset.aliases=previous.aliases;
  }
  if(previous?.source) asset.source=previous.source;
  if(previous?.status){
    const changed=['title','text','browseCategory','visualRole'].some(k=>asset[k]!==previous[k]);
    asset.status=changed?'machine-only':previous.status;
  }
  return asset;
}

function collect({items,sample,confirmed},mine,shared) {
  check(confirmed===true && samples.some(x=>x.id===sample),'请确认本次演练内容');
  check(Array.isArray(items) && items.length && items.length<=10,'每批请确认1至10条内容');
  const seen=new Set([...mine,...shared].map(fingerprint));
  const additions=[];
  for(const item of items){
    const {key,browseCategory,visualRole}=item;
    check(typeof key==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(key),'请重新选择来源');
    const asset={...content(item),refs:[],snapshots:[],source:{sample,key},status:'approved'};
    if(asset.kind==='term') {
      check(categoryNames.includes(browseCategory),'小词缺少有效分类');
      check(typeof visualRole==='string' && visualRole.trim() && visualRole.trim()!==browseCategory && visualRole.length<=500,'小词缺少独立的视觉职责');
      Object.assign(asset,{browseCategory,visualRole:visualRole.trim()});
    } else check(asset.kind==='prompt' && key==='prompt','只能收录小词或完整提示词');
    const signature=fingerprint(asset);
    if(!seen.has(signature)) additions.push(asset);
    seen.add(signature);
  }
  return additions;
}

const policyPath='submissions/policy.json';
function reverseProgress(request,state,entries) {
  const {id,version,terms,selected}=request.progress;
  const prompt=state.assets.find(x=>x.kind==='prompt' && x.id===id && x.version===version && x.source?.sample===request.sample);
  check(prompt && Array.isArray(terms) && terms.length<=100 && Array.isArray(selected),'请刷新后重新核对反推来源');
  const validated=[];
  for(let i=0;i<terms.length;i+=10) {
    const items=terms.slice(i,i+10);
    const rows=collect({...request,items},[],[]);
    check(rows.length===items.length);
    rows.forEach(({kind,title,text,browseCategory,visualRole,source},j)=>{
      check(kind==='term');
      validated.push({key:source.key,title,text,browseCategory,visualRole,recommended:items[j].recommended===true});
    });
  }
  const keys=new Set(validated.map(t=>t.key));
  check(keys.size===terms.length && selected.every(k=>keys.has(k)) && validated.length>0);
  for(const entry of entries) {
    check(entry.kind==='term' && validated.some(t=>t.key===entry.source.key && t.text===entry.text));
    entry.source.promptId=id;
  }
  return {prompt,terms:validated,selected};
}
function favoriteEntry({text,title='',quick,webHost}) {
  check(typeof text==='string' && typeof title==='string','请填写提示词');
  const name=title.trim()||[...text.trim().replace(/\s+/gu,' ')].slice(0,32).join('');
  const entry={...content({kind:'prompt',title:name,text}),refs:[],snapshots:[],status:'approved',
    source:{origin:quick===true?'网页收录（模拟）':'外部收录'}};
  if(typeof webHost==='string') {
    check(webHost.length<=253 && /^[a-z0-9.-]*$/i.test(webHost),'来源只接受域名');
    entry.source={origin:webHost?`网页收录 · ${webHost}`:'网页收录',sourceHost:webHost};
  }
  return entry;
}

function smartSource(request) {
  const source={};
  for(const key of ['sourceId','group','jobId']) {
    if(request[key]==null) continue;
    check(typeof request[key]==='string' && request[key].trim(),'请重新核对收录来源');
    source[key]=request[key];
  }
  return source;
}

function smartSave(request,state,actor,shared,mine,present,persist) {
  const {terms,sourceId,text,title,image,parent}=request;
  check(typeof sourceId==='string' && sourceId.trim() && Array.isArray(terms) && terms.every(t=>t?.kind==='term' && t.status==='machine-only'),'请重新核对整理任务');
  const source=smartSource(request);
  if(['手动新增','文字提词','图片反推'].includes(request.termOrigin))source.origin=request.termOrigin;
  const {items,duplicates,rejected}=prepareTerms(terms,[...state.assets,...shared],{manual:true});
  check(!rejected,'请核对小词正文、分类和视觉职责');
  const entries=items.map(({quote,status,...term})=>({...term,status,source:{...source,quote},refs:[],snapshots:[]}));
  const extra={};
  let prompt,renamed=false;
  if(parent!=null){
    const event=state.events.find(e=>e.id===parent && e.account===actor.account && e.executor==='person');
    const first=event?.changes[0];
    prompt=mine.find(x=>x.id===first?.id);
    check(prompt && !first.before && !first.undone && first.after?.source?.origin && isDeepStrictEqual(prompt,first.after),
      '原提示词已变化、撤销或不可用，请刷新后重试');
    const name=promptTitle(title);
    if(name && name!==prompt.title && prompt.source.sourceId===sourceId){
      // 只补完未改动的原始收藏，同时更新创建快照，仍然一次撤销。
      Object.assign(prompt,{title:name,version:randomUUID()});
      first.title=name;first.after=structuredClone(prompt);renamed=true;
    }
  } else if(text){
    const entry=favoriteEntry({text,title});
    prompt=mine.find(x=>x.text.trim()===entry.text.trim());
    if(!prompt){
      entry.source={...source,origin:'智能收录'};
      entry.status='machine-only';
      if(image!==undefined) attach(entry,image,actor.account,extra);
      entries.unshift(entry);
    }
  }
  const reused=!!prompt;
  let batch=parent??null;
  let newTerms=[];
  if(entries.length){
    const next=apply(state,actor,entries);
    const event=next.events.at(-1);
    newTerms=event.changes.filter(c=>c.after.kind==='term').map(({id,title})=>({id,title}));
    if(parent!=null){
      // 本次只创建新词，未改旧项；沿用原收藏的批次号和撤销保护。
      next.events.pop();
      const original=next.events.find(e=>e.id===parent);
      original.changes=original.changes.concat(event.changes);
    } else batch=event.id;
    if(text && !prompt) prompt=event.changes[0].after;
    // 账本和当前内容各自持有快照，关联新分配的提示词编号时保持两份一致。
    if(prompt) for(const row of [...next.assets.slice(state.assets.length),...event.changes.map(c=>c.after)]) {
      if(row.kind==='term') Object.assign(row.source,{promptId:prompt.id,promptVersion:prompt.version,promptTitle:prompt.title});
    }
    persist(next,extra);
  } else if(renamed) persist(state);
  return {item:prompt?present(prompt):null,batch,reused,added:items.length,reusedTerms:duplicates,newTerms};
}

// data 仅由账号内的 smart.dispatch 提供。凭据只记逐词撤回的批次和时间，不保存或接受客户端快照。
function smartTerm({action,id,termId,data},state,actor,shared,persist) {
  const job=data.jobs.find(j=>j.id===id);
  const now=Date.now();
  data.removedTerms=(data.removedTerms??[]).filter(r=>now>=Date.parse(r.at)&&now-Date.parse(r.at)<8000);
  let next;
  if(action==='removeTerm') {
    const batch=state.events.find(e=>e.id===job.batch && e.account===actor.account && e.executor==='person');
    const term=state.assets.find(x=>x.id===termId && x.kind==='term' && x.source?.sourceId===id);
    check(batch && term && batch.changes.some(c=>c.id===termId&&!c.before),'只能撤回这次收录新增的小词。');
    next=undo(state,actor,batch.id,[termId]);
    const change=next.events.find(e=>e.id===batch.id).changes.find(c=>c.id===termId);
    data.removedTerms.push({jobId:id,termId,batch:batch.id,at:change.undoneAt});
  } else {
    const receipt=data.removedTerms.find(r=>r.jobId===id && r.termId===termId);
    check(action==='restoreTerm' && receipt,'只能在撤回小词后的 8 秒内恢复。');
    check(job.savedId && !job.undone && (job.batch===receipt.batch || job.reused && !job.batch), '原收录已撤回，不能恢复。');
    next=restoreIntakeTerm(state,actor,receipt,job);
    const term=next.assets.find(x=>x.id===termId);
    check(prepareTerms([term],[...state.assets,...shared],{manual:true}).items.length,'词库已有相同的小词，不能重复恢复。');
    job.batch=receipt.batch;
    data.removedTerms=data.removedTerms.filter(r=>r!==receipt);
  }
  job.newTerms=next.assets.filter(x=>x.kind==='term'&&x.source?.sourceId===id).map(({id,title})=>({id,title}));
  job.added=job.newTerms.length;
  if(job.reused&&!job.added)job.batch=null;
  // 撤回凭据、词和账本一起提交，历史使用记录不参与判断。
  persist(next,{[`members/${actor.account}/data/smart.json`]:data});
  return {items:next.assets};
}

export function connect(store,account,owner,executor='person',delegate,{integrated=false,autoRecommend=!integrated,smart=false}={}) {
  check(typeof account==='string' && uuid.test(account));
  const principal=account===owner && executor==='person';
  const memoryPath=`members/${account}/data/memory.json`;
  const actor={account,executor};
  return request=>{
    const {op,id,version,scope}=request;
    const isPublic=scope==='public';
    const panelPath=`members/${account}/data/panel.json`;
    if(op==='mark'||op==='panel') {
      check(executor==='person' && !isPublic);
      const panel=store.read(panelPath,{});
      if(op==='panel') {
        const {key,value}=request;
        check(['plans','creative','theme'].includes(key));
        if(value===undefined) return {value:panel[key]??null};
        if(key==='theme') check(['light','dark'].includes(value),'请选择浅色或深色');
        check(JSON.stringify(value).length<=20000,'偏好内容太长');
        if(isDeepStrictEqual(panel[key],value))return {ok:true};
        panel[key]=value;
      } else {
        check(uuid.test(id) && [account,null].some(a=>store.read(paths(a)[0],[]).some(x=>x.id===id)));
        const before={...panel[id]};
        markItem(panel,request);
        if(isDeepStrictEqual(before,panel[id]))return {ok:true};
      }
      commit(store,{[panelPath]:panel});return {ok:true};
    }
    if(['list','assistant','export','detail'].includes(op)) {
      check(['mine','public','all',undefined].includes(scope));
      const mine=isPublic?[]:store.read(paths(account)[0],[]);
      const items=view(mine,'mine',executor==='person' && ['list','detail'].includes(op) && request.cover!==false);
      if(scope!=='mine') {
        const shared=store.read(paths(null)[0],[]),rows=view(shared,'public');
        if(isPublic && integrated && op==='list' && executor==='person' && request.includeImages===true){
          rows.forEach((row,i)=>{if(row.kind==='prompt')Object.assign(row,{origin:'公共分享',hasImage:!!shared[i].imageId})});
        }
        items.push(...rows);
      }
      if(op==='list' && executor==='person') {
        const panel=store.read(panelPath,{});
        const dates=new Map(),edited=new Set();
        if(!isPublic) for(const e of store.read(paths(account)[1],[])) for(const c of e.changes){
          if(!c.before) dates.set(c.id,Date.parse(e.at));
          else if(integrated && c.after && !c.undone) edited.add(c.id);
        }
        for(const x of items){
          if(x.scope==='mine'&&edited.has(x.id)) x.hasVersions=true;
          if(panel[x.id]) Object.assign(x,panel[x.id]);
          if(dates.has(x.id)) x.added=dates.get(x.id);
        }
      }
      if(executor==='person'&&(op==='list'||op==='detail')){
        const prompts=new Set(mine.filter(x=>x.kind==='prompt').map(x=>x.id));
        mine.forEach((asset,i)=>{
          if(op==='detail'&&asset.id!==id)return;
          if(asset.kind==='term')addTermMetadata(items[i],asset,prompts,op==='detail');
          if(op==='list'&&asset.kind==='prompt'&&asset.source?.sample)items[i].reverseSample=asset.source.sample;
        });
      }
      if(op==='detail') {
        const found=items.find(x=>x.id===id); check(found); return found;
      }
      const q=String(request.q??'').trim().toLowerCase();
      return {items:items.filter(x=>[x.title,x.text,x.browseCategory,x.visualRole,x.avoid,x.usage,x.styleText].some(s=>s?.toLowerCase().includes(q)))};
    }
    // 每次请求重新核验，旧窗口持有的令牌不延长审核权。
    const policy=store.read(policyPath,{rule:'',delegate:null});
    const reviewer=principal || (executor==='person' && policy.delegate===account);
    if(op==='access') return {reviewer,owner:principal};
    if(op==='rule'||op==='delegate') {
      check(principal);
      if(op==='rule') {
        check(typeof request.text==='string' && request.text.length<=1000,'管理规则最多1000字');
        policy.rule=request.text.trim();
      } else {
        check(typeof request.enabled==='boolean' && typeof delegate==='string' && uuid.test(delegate));
        policy.delegate=request.enabled?delegate:null;
      }
      if(integrated) policy.version=randomUUID();
      commit(store,{[policyPath]:policy}); return {ok:true};
    }
    if(integrated) check(!['submit','publish','reviewImage'].includes(op),'整合演练只接受文字副本与带版本的审核');
    const reviewing=['report','decide','publish','candidates','reviewImage'].includes(op) ||
      (integrated && ['examples','undoPublish'].includes(op));
    const publicWrite=reviewing||isPublic;
    if(publicWrite) check(reviewer && (reviewing || op==='history' || (op==='undo' && principal)));
    if(op==='history'||op==='undo') check(['mine','public'].includes(scope));
    const [data,log]=paths(publicWrite?null:account);
    const state={assets:store.read(data,[]),events:store.read(log,[])};
    const persist=(next,extra={})=>{
      commit(store,{[data]:next.assets,[log]:next.events,...extra});
      return {ok:true};
    };
    const approvedUndo=op===approved&&Array.isArray(request.items)&&request.items.length===1&&request.items[0]?.action==='undo';
    if(op===approved){
      check(integrated&&executor==='person'&&scope==='mine');
      if(!approvedUndo){
        const {items}=request;
        check(Array.isArray(items)&&items.length>0&&items.length<=100,'每批请确认1至100项');
        const shared=store.read(paths(null)[0],[]),extra={},stars=new Set(),assets=[],results=[];
        // 收藏和偏好属于个人设置，不伪造素材版本。所有文件最终只提交一次。
        for(const item of items){
          const {action,id,kind,version,title,star}=item;
          if(action==='star'){
            check(!stars.has(item.id)&&!items.some(x=>x.id===item.id&&x.action==='delete'),'不能重复收藏或同时删除同一条素材');
            stars.add(id);
            const panel=extra[panelPath]??=store.read(panelPath,{});
            const asset=state.assets.find(x=>x.id===id)??shared.find(x=>x.id===id);
            check(asset&&asset.version===version&&asset.kind===kind&&typeof star==='boolean'&&
              item.before?.star===!!panel[id]?.star&&star!==item.before.star,'素材或收藏状态已变化，请重新核对');
            markItem(panel,{id,star});
            results.push({action,id,title,kind});
          }else if(action==='preference'){
            const memory=store.read(memoryPath,{});
            check(!extra[memoryPath]&&item.before?.text===(memory.preference??''),'偏好已变化或重复修改，请重新核对');
            extra[memoryPath]=personal({op:'preference',text:item.text},state,shared,[],memory,account,true).memory;
            results.push({action,title});
          }else{
            assets.push(item);results.push(null);
          }
        }
        if(!assets.length){
          commit(store,extra);
          return {ok:true,batch:null,items:results,undoable:false};
        }
        const staged={read:path=>extra[path]??store.read(path)};
        const {next,result,updatedQueue}=executeBatch(assets,{
          state,actor,shared,content,extra,
          queue:assets.some(x=>x.action==='share')?store.read(queuePath,[]):null,
          verifyImage:x=>readImage(staged,x,account),
        });
        if(updatedQueue)extra[queuePath]=updatedQueue;
        persist(next,extra);
        if(assets.length===items.length)return result;
        let index=0;
        return {...result,items:results.map(row=>row??result.items[index++]),undoable:false};
      }
      request=request.items[0];
      check(request.scope===undefined||request.scope==='mine');
    }
    if(integrated && ['submissions','withdraw','retry','share'].includes(op)) {
      check(!publicWrite && executor==='person');
      const next=submitText(request,store.read(queuePath,[]),state.assets,store.read(paths(null)[0],[]),account,content);
      if(next.queue) commit(store,{[queuePath]:next.queue});
      return next.result;
    }
    if(integrated && (op==='undoPublish' || (op==='undo' && isPublic))) {
      const next=undoPublication(request,store.read(queuePath,[]),state,actor);
      return persist(next.state,{[queuePath]:next.queue});
    }
    if(reviewing) {
      const queue=store.read(queuePath,[]);
      const options={integrated,policyVersion:policy.version};
      const report=()=>review({op:'report'},queue,state,actor,options).result;
      if(op==='examples') {
        const next=exampleQueue(queue,state.assets);
        if(next!==queue) commit(store,{[queuePath]:next});
        return {ok:true};
      }
      if(op==='reviewImage') {
        const entry=queue.find(x=>x.id===id && x.imageId);
        check(entry && report().items.some(x=>x.id===id && x.version===version && x.hasImage));
        return {image:readSubmissionImage(store,entry)};
      }
      if(op==='report') return {...report(),owner:principal,delegated:!!policy.delegate,rule:policy.rule};
      if(op==='candidates') return {items:report().items};
      let decisions=request.decisions;
      if(op==='publish') {
        const candidate=report().items.find(x=>x.id===id); check(candidate);
        decisions=[{id,version:candidate.version,action:'approve'}];
      }
      const next=review({op:'decide',decisions},queue,state,actor,options);
      const changes={[queuePath]:next.queue};
      publishImages(store,state.assets,next.state.assets,changes);
      persist(next.state,changes);
      return next.result;
    }
    const recommend=(input,source)=>personal(input,source,store.read(paths(null)[0],[]),
      store.read(queuePath,[]).filter(x=>x.author===account),store.read(memoryPath,{}),account,integrated);
    const autoMemory=next=>!integrated&&autoRecommend?recommend({op:'recommendations'},next).memory:null;
    const recordsPath=`members/${account}/data/records.json`;
    if(['analysis','selection','batch','analyze','finish'].includes(op)) {
      check(!publicWrite && executor==='person');
      return organize(request,{state,actor,shared:store.read(paths(null)[0],[]),records:store.read(recordsPath,{}),
        save(next,records) {
          const changes={[recordsPath]:records};
          if(next===state) return commit(store,changes);
          const memory=autoMemory(next);
          if(memory) changes[memoryPath]=memory;
          persist(next,changes);
        }});
    }
    if(['smartLinks','smartSave','smartUndo','smartTerm','smartFavorites'].includes(op)) {
      check(integrated && smart===true && executor==='person' && (scope===undefined || scope==='mine'));
      if(op==='smartFavorites'){
        // 一条一份撤销记录，整批与任务历史一起校验落盘。回调仅供内部使用。
        check(typeof request.history==='function' && request.entries.length>0 && request.entries.length<=30);
        const changes={},known=new Map();let next=state;
        for(const x of state.assets)if(x.kind==='prompt')known.set(x.text.trim(),x);
        const saved=request.entries.map(input=>{
          const entry=favoriteEntry(input),key=entry.text.trim();
          if(known.has(key))return {item:known.get(key),reused:true};
          Object.assign(entry.source,smartSource(input));
          if(input.image!==undefined)attach(entry,input.image,account,changes);
          next=apply(next,actor,[entry]);
          const event=next.events.at(-1),item=event.changes[0].after;
          known.set(key,item);
          return {item,batch:event.id,reused:false};
        });
        changes[`members/${account}/data/smart.json`]=request.history(saved);
        return persist(next,changes);
      }
      if(op==='smartLinks') return {items:state.assets};
      if(op==='smartTerm') return smartTerm(request,state,actor,store.read(paths(null)[0],[]),persist);
      if(op==='smartUndo') return persist(undoIntake(state,actor,request.batches));
    }
    if(['prompts','favorite','metadata','image','smartSave'].includes(op)) {
      check(executor==='person' && !publicWrite);
      const shared=store.read(paths(null)[0],[]);
      const records=op==='image'?{}:store.read(recordsPath,{});
      const present=(x,scope='mine')=>({...content(x),id:x.id,version:x.version,scope,
        origin:scope==='public'?'公共分享':x.source?.sample?'图片反推':x.source?.origin||'创作保存',
        hasImage:!!x.imageId,done:finished(x,records,state.assets,shared)});
      const prompts=assets=>assets.filter(x=>x.kind==='prompt').reverse();
      const mine=prompts(state.assets);
      if(op==='smartSave') return smartSave(request,state,actor,shared,mine,present,persist);
      if(op==='image') {
        const matches=x=>x.id===id && x.version===version;
        const local=mine.find(matches);
        const asset=local||prompts(shared).find(matches);
        check(asset);
        return {image:readImage(store,asset,local?account:null)};
      }
      if(op==='prompts') return {items:[...mine.map(x=>present(x)),...prompts(shared).map(x=>present(x,'public'))]};
      let entry;
      if(op==='favorite') {
        entry=favoriteEntry(request);
        if(integrated && smart===true) Object.assign(entry.source,smartSource(request));
        const previous=mine.find(x=>x.text.trim()===entry.text.trim());
        if(previous) return {item:present(previous),reused:true};
      } else {
        const asset=mine.find(x=>x.id===id && x.version===version);
        check(asset,'提示词已变化或不可用，请刷新后重试');
        const title=request.title??asset.title;
        check(typeof title==='string','标题格式不正确');
        entry={...asset,...content({...asset,title:title.trim()||[...asset.text.trim().replace(/\s+/gu,' ')].slice(0,32).join('')})};
      }
      const changes={};
      if(request.image!==undefined) attach(entry,request.image,account,changes);
      const next=apply(state,actor,[entry]);
      const memory=autoMemory(next);
      if(memory) changes[memoryPath]=memory;
      persist(next,changes);
      return {item:present(next.events.at(-1).changes[0].after),reused:false,...integrated&&{batch:next.events.at(-1).id}};
    }
    if(integrated&&op==='readPreference') {
      check(executor==='person');
      return {preference:store.read(memoryPath,{}).preference??''};
    }
    if(['recommendations','scan','later','ignore','submitBatch','preference'].includes(op)) {
      check(executor==='person');
      if(integrated&&op==='recommendations') return {notice:0,items:[]};
      check(!integrated||op==='preference','请从我的共享申请');
      const next=recommend(request,state);
      const changes={};
      if(next.memory) changes[memoryPath]=next.memory;
      if(next.queue) {
        const queue=store.read(queuePath,[]);
        const existing=new Set(queue.map(x=>x.id));
        changes[queuePath]=queue.concat(next.queue.filter(x=>!existing.has(x.id)));
      }
      if(Object.keys(changes).length) commit(store,changes);
      return next.result;
    }
    switch(approvedUndo?'undo':op) {
      case 'sourceImages': {
        check(integrated&&executor==='person'&&!publicWrite&&scope==='mine');
        const asset=state.assets.find(x=>x.id===id);
        check(asset,'只能查询本人素材');
        const {jobs}=store.read(`members/${account}/data/smart.json`,{jobs:[]});
        return {items:jobs.filter(j=>j.kind==='image'&&j.preview&&(j.id===asset.source?.sourceId||j.savedId===id)).map(j=>({jobId:j.id}))};
      }
      case 'trash':
      case 'versions':
      case 'restoreVersion': {
        check(integrated && executor==='person' && !publicWrite && (!scope||scope==='mine'));
        const current=state.assets.find(x=>x.id===id);
        const trash=op==='trash';
        if(!trash) check(current,'素材已不存在，请刷新');
        const items=[],byId=new Map(state.assets.map(x=>[x.id,x])),seen=new Set(byId.keys());
        for(const event of state.events.toReversed()) for(const c of event.changes){
          if(c.undone) continue;
          if(trash){
            if(seen.has(c.id))continue;
            seen.add(c.id);
            if(c.after!==null)continue;
          }else if(c.id!==id||!c.after)continue;
          const old=c.before;
          if(!old||old.id!==c.id||(!trash&&old.kind!==current.kind))continue;
          if(op==='restoreVersion'){
            if(event.id!==request.batch)continue;
            check(version===current.version,'素材已修改，请刷新后重试');
            if(old.imageId)readImage(store,old,account);
            // 按新修改写回，保留恢复前的版本，绝不采用客户端传来的快照。
            return persist(apply(state,actor,[{...restorePlan(c,byId),version}]));
          }
          if(request.batch!==undefined&&(event.id!==request.batch||c.id!==id))continue;
          const asset={...content(old),...privatePlanFields(old),id:old.id};
          if(old.kind==='plan'&&old.refs?.length){
            if(c.legacyWords)asset.legacyWords=c.legacyWords;
            try{restorePlan(c,byId)}catch(e){asset.restoreIssue=e.message}
          }
          if(request.cover!==false&&old.cover)asset.cover=old.cover;
          if(request.cover!==false&&old.imageId)asset.image=readImage(store,old,account);
          if(old.browseCategory)asset.browseCategory=old.browseCategory;
          if(old.kind==='term'&&old.visualRole)asset.visualRole=old.visualRole;
          items.push({batch:event.id,at:event.at,asset});
        }
        check(op!=='restoreVersion','找不到这个版本，请刷新');
        return {items};
      }
      case 'history': return {events:state.events.reverse().map(({id,changes,at,executor,account:by})=>({
        id,at,executor,...integrated&&isPublic&&{actor:by},changes:changes.map(({id,title,undone,before,after,share,restoredFrom})=>({
          id,title,undone:!!undone,...integrated&&(isPublic||request.details===true)&&{action:share?'share':restoredFrom?'restore':!before?'create':after?'edit':'delete'},
          ...integrated&&!isPublic&&request.details===true&&{kind:(after??before).kind}
        }))
      }))};
      case 'undo': {
        const batch=state.events.find(e=>e.id===request.batch);
        if(approvedUndo) check(batch?.account===account,'无权撤销或没有找到这个批次');
        const extra={};
        if(integrated&&!isPublic&&batch?.changes.some(c=>!c.share&&!c.before&&c.after?.kind==='term')){
          const path=`members/${account}/data/smart.json`;
          const jobs=store.read(path,{jobs:[]});
          // 复用的正文不随本批撤回，不能仅靠正文仍在来判断是否允许恢复。
          if(jobs.removedTerms?.some(r=>r.batch===batch.id) && batch.changes.every(c=>c.undone||!request.ids||request.ids.includes(c.id))){
            jobs.removedTerms=jobs.removedTerms.filter(r=>r.batch!==batch.id);
            extra[path]=jobs;
          }
        }
        check(executor==='person'||!batch?.changes.some(c=>c.before?.kind==='plan'||c.after?.kind==='plan'),'撤销方案需本人确认');
        const withdraw=entry=>{
          check(integrated&&!isPublic&&executor==='person');
          const queue=extra[queuePath]??store.read(queuePath,[]);
          const input={op:'withdraw',id:entry.id,version:entry.revision};
          extra[queuePath]=submitText(input,queue,state.assets,store.read(paths(null)[0],[]),account,content).queue;
        };
        const next=undo(state,approvedUndo?{account,executor:'assistant'}:actor,request.batch,request.ids,withdraw);
        if(!approvedUndo) return persist(next,extra);
        const items=batch.changes.filter(c=>!c.undone&&(!request.ids||request.ids.includes(c.id)))
          .map(({id,title,before,after})=>({id,title,kind:(after??before).kind,action:'undo'}));
        persist(next,extra);
        return {ok:true,batch:null,undone:batch.id,items,undoable:false};
      }
      case 'delete': {
        check(executor==='person'||!state.assets.some(x=>x.id===id && x.kind==='plan'),'删除方案需本人确认');
        const next=apply(state,actor,[{id,version,delete:true}]);
        return {...persist(next),...integrated&&{batch:next.events.at(-1).id}};
      }
      case 'collect':
      case 'save': {
        check(Array.isArray(request.items)&&request.items.length>0&&request.items.length<=100,'每批可保存1至100条');
        check(executor==='person'||!request.items.some(x=>x.kind==='plan'),'保存方案需本人确认');
        const shared=store.read(paths(null)[0],[]);
        if(op==='collect') check(!publicWrite && executor==='person');
        const entries=op==='collect'?collect(request,state.assets,shared):request.items.map(x=>prepare(x,state.assets,shared,executor==='person'&&!publicWrite));
        const reused=request.items.length-entries.length;
        if(!entries.length) return {items:[],batch:null,reused};
        const progress=op==='collect' && request.progress && reverseProgress(request,state,entries);
        const extra={};
        if(op==='collect' && request.image!==undefined){
          check(request.items.length===1 && entries[0].kind==='prompt','请为单条完整提示词配图');
          attach(entries[0],request.image,account,extra);
        }
        const next=apply(state,actor,entries);
        const changed=next.events.at(-1).changes.map(c=>c.after);
        const memory=autoMemory(next);
        if(memory) extra[memoryPath]=memory;
        if(progress) {
          const {prompt,terms,selected}=progress;
          extra[recordsPath]={...store.read(recordsPath,{}),[prompt.id]:reverseRecord(prompt,terms,selected,next.assets,shared)};
        }
        persist(next,extra);
        const items=view(next.assets,'mine').filter(x=>changed.some(y=>y.id===x.id));
        return op==='collect'?{items,reused,batch:next.events.at(-1).id}:{items,...integrated&&{batch:next.events.at(-1).id}};
      }
      case 'submit': {
        check(executor==='person');
        const source=state.assets.find(x=>x.id===id && x.version===version); check(source);
        check(!source.refs.length && !source.snapshots?.length,'方案含关联内容，请单独整理公开正文后提交');
        const queue=store.read(queuePath,[]);
        const existing=queue.find(x=>x.source===id && x.version===version && x.author===account);
        if(existing) {
          check(!!existing.imageId===(request.shareImage===true),'此版本已投稿，不能更改已提交副本的图片授权');
          return {id:existing.id};
        }
        const entry={id:randomUUID(),author:account,source:id,version,...content(source),...planFields(source)};
        const changes={[queuePath]:[...queue,entry]};
        if(request.shareImage===true) authorizeImage(store,source,account,entry,changes);
        commit(store,changes); return {id:entry.id};
      }
      default: throw new Error('不支持的操作');
    }
  };
}
