import {samples} from './samples.mjs';
import {quoteButton} from './prompts.mjs';
import {mark, propose, applyDraft, rollback} from './adjust.mjs';

// 不传预览图、草稿状态、相似词或其他账号信息。
export function payload({key,title,text,browseCategory,visualRole}) {
  return {kind:'term',key,title:title.trim(),text:text.trim(),browseCategory,visualRole};
}

export async function collectBatches({sample,items,api,confirm,active,done,source}) {
  for (let i=0; i<items.length && active(); i+=10) {
    const batch=items.slice(i,i+10);
    const part=items.length>10 ? `（第 ${i/10+1} / ${Math.ceil(items.length/10)} 批）` : '';
    const title=batch[0].kind==='prompt'?'保存完整提示词到我的词库？':`收录 ${batch.length} 个小词到我的词库？${part}`;
    const lines=batch.map(x=>x.kind==='term' ? `${x.title}（${x.browseCategory}）\n${x.text}\n视觉职责：${x.visualRole}` : `${x.title}\n${x.text}`);
    if (!await confirm(title,lines) || !active()) return false;
    const progress=source?{...source,selected:items.slice(i+10).map(t=>t.key)}:undefined;
    const result=await api({op:'collect',confirmed:true,sample,items:batch,...(progress?{progress}:{})});
    if (!active()) return false;
    done(result,batch);
  }
  return true;
}

function el(tag,text='',className='') {
  const node=document.createElement(tag);
  node.className=className;
  node.textContent=text;
  return node;
}
function button(label,run,style) {
  const node=el('button',label,style);
  node.type='button'; node.onclick=run;
  return node;
}
function row(...children) {
  const node=el('div','','row'); node.append(...children); return node;
}
function field(label,value,change,multi=false) {
  const node=el(multi?'textarea':'input');
  node.setAttribute('aria-label',label);
  node.autocomplete='off'; node.value=value;
  node.oninput=()=>change(node.value);
  return node;
}
const origins={mine:'我的词库',public:'公共词库',draft:'本次结果'};
const describe=x=>`${x.title}：${x.text}`;

import {suggest} from './suggest.mjs';
export function createReverse({api,confirm,addMaterial,savePlan,dismissed=[]}) {
  let host, generation=0, revision=0, library, draft, preview, locked=false;
  let message='', lastBatch=null;
  function unmount() {
    generation++; revision++;
    host?.remove(); host=null; locked=false;
  }
  function clear() {
    unmount();
    if(preview) URL.revokeObjectURL(preview);
    preview=draft=library=lastBatch=null; message='';
  }
  async function mount(container) {
    unmount();
    host=el('section','','reverse'); container.replaceChildren(host);
    host.append(el('div','','loading'));
    const id=generation;
    try {
      const {items}=await api({op:'list'});
      if(id!==generation) return;
      library=items;
      if(!draft) reset(samples[0]);
      render();
    } catch {
      if(id===generation) host.replaceChildren(el('p','无法查重，已暂停收录。草稿仍保留。'),button('重新读取',()=>mount(container)));
    }
  }
  function reset(sample) {
    revision++;
    draft={sample,prompt:sample.prompt,guide:'',changes:[],edits:new Map(),terms:sample.terms.map(x=>({...x}))};
    select('推荐'); message='';
  }
  function select(mode) {
    const marked=mark(draft.terms,library);
    draft.terms.forEach((x,i)=>x.selected=marked[i].status!=='已有' && (mode==='全部'||mode===marked[i].status));
  }
  function notify(text) {
    message=text;
    if(host) host.querySelector('.rv-notice').textContent=text;
  }
  async function run(work) {
    if(locked || !host) return;
    const id=generation;
    const active=()=>id===generation;
    locked=true; host.inert=true;
    try { await work(active); }
    catch(error) {
      if(active()) notify(error instanceof TypeError ? '连接中断，请刷新核对后再试。' : error.message);
    } finally {
      if(active()) { locked=false; host.inert=false; }
    }
  }
  function save(items) {
    if(!items.length || items.some(x=>!x.title||!x.text)) return notify('请补全名称和正文。');
    run(async active=>{
      let added=0,reused=0;
      const saved=items[0].kind==='term' && library.find(x=>x.kind==='prompt' && x.scope==='mine' && x.text.trim()===draft.prompt.trim() && x.reverseSample===draft.sample.id);
      const source=saved?{id:saved.id,version:saved.version,terms:mark(draft.terms,library).filter(t=>t.match?.scope!=='draft').map(t=>({...payload(t),recommended:!!t.recommended}))}:null;
      const finished=await collectBatches({sample:draft.sample.id,items,api,confirm,active,source,done(result,batch){
        added+=result.items.length; reused+=result.reused;
        if(result.batch) lastBatch={id:result.batch,items:result.items};
        const keys=new Set(batch.map(x=>x.key));
        for(const x of draft.terms) if(keys.has(x.key)) x.selected=false;
        library.push(...result.items.map(x=>({...x,scope:'mine'})));
        message=`已收录 ${added} 条，复用 ${reused} 条。`; render();
      }});
      if(!active()) return;
      if(!finished) notify(added || reused ? `已收录 ${added} 条，复用 ${reused} 条。其余选择已保留。` : '已取消，未收录。');
      if(added||reused) {
        const {items}=await api({op:'list'});
        if(active()) {library=items;render();}
      }
    });
  }
  function undo() {
    run(async active=>{
      const {id,items}=lastBatch;
      if(!await confirm('撤销最近一批私人收录？',items.map(describe))||!active())return;
      await api({op:'undo',scope:'mine',batch:id});
      if(!active())return;
      lastBatch=null;
      library=library.filter(x=>!items.some(y=>y.id===x.id));
      message='已撤销最近一批。其他条目可在「我的记录」中单独撤销。';render();
    });
  }
  async function copy(text) {
    const id=generation;
    if(!text.trim()) return notify('请先输入要复制的内容。');
    try {await navigator.clipboard.writeText(text);if(id===generation)notify('已复制。');}
    catch {if(id===generation)notify('浏览器未允许复制，请选中文字手动复制。');}
  }
  function choose(sample) {
    run(async active=>{
      if(!await confirm(sample===draft.sample?'全部重新反推？':'切换示例？',['将重置当前草稿、调整建议和勾选，已收录的内容不变。'])||!active())return;
      reset(sample);render();
    });
  }
  function originals() {
    const strip=el('div','','rv-strip');
    for(const sample of samples) {
      const b=button(sample.title,()=>choose(sample));
      const img=el('img');img.alt='';img.src=`/${sample.id}.svg`;
      b.prepend(img); b.setAttribute('aria-pressed',String(sample===draft.sample)); strip.append(b);
    }
    const image=el('img','','rv-image'); image.src=`/${draft.sample.id}.svg`;image.alt=draft.sample.title;
    const upload=el('input'); upload.type='file'; upload.accept='image/png,image/jpeg,image/webp'; upload.hidden=true;
    upload.onchange=()=>{
      const file=upload.files[0];
      if(!file)return;
      if(!['image/png','image/jpeg','image/webp'].includes(file.type))return notify('请选择 PNG、JPEG 或 WebP 图片。');
      if(preview)URL.revokeObjectURL(preview);
      preview=URL.createObjectURL(file);render();
    };
    host.append(strip,image,upload,row(button('预览本地图',()=>upload.click()),button('全部重新反推',()=>choose(draft.sample))));
    if(preview) {
      const local=el('img','','rv-image');local.src=preview;local.alt='本地预览';
      local.onerror=()=>notify('图片无法显示，请换一张图片。');
      host.append(local,row(el('small','仅在本机预览，不上传、不识别。'),button('移除预览',()=>{URL.revokeObjectURL(preview);preview=null;render();})));
    }
    host.append(el('small',`以下结果来自「${draft.sample.title}」预设示例，不是实时识别。`));
    const prompt=field('完整提示词',draft.prompt,value=>{
      draft.prompt=value;revision++;draft.changes=[];
      host.querySelector('.rv-plan')?.remove();
      host.querySelector('.rv-suggestions').replaceChildren();
    },true);
    prompt.rows=5;
    const actions=row(button('复制全文',()=>copy(draft.prompt)),button('保存完整提示词',()=>save([{kind:'prompt',key:'prompt',title:draft.sample.title,text:draft.prompt.trim()}])));
    const id=generation;
    if(addMaterial) actions.append(quoteButton(()=>{
      if(id!==generation || locked) return;
      if(!draft.prompt.trim()) return notify('请先输入要引用的提示词。');
      addMaterial({kind:'reverse',title:draft.sample.title,text:draft.prompt});
    }));
    host.append(el('h2','完整提示词'),prompt,actions);
    const tip=savePlan&&suggest({cards:[{text:draft.prompt}],items:library,reverse:true,dismissed});
    if(tip){
      const panel=el('details','','rv-plan');
      const hide=()=>{if(id===generation){dismissed.push(tip.key);panel.remove();}};
      panel.append(el('summary',tip.existing?'有相似方案，可直接复用':'这组效果可以尝试存为方案'),el('p',tip.reason));
      if(tip.existing&&addMaterial)panel.append(el('p',tip.existing.text),quoteButton(()=>{if(id===generation&&!locked){addMaterial(tip.existing);hide();}},'引用已有方案到小库'));
      panel.append(button('预览并保存',()=>{if(id===generation&&!locked)savePlan(tip,hide);}),button('暂不需要',hide));host.append(panel);
    }
  }

  function assistant() {
    const input=field('局部调整要求',draft.guide,value=>{draft.guide=value; revision++;draft.changes=[];result.replaceChildren();});
    input.placeholder='告诉小库哪里不准确、遗漏了什么，或者你想怎样调整……';
    const options=el('div','','row rv-examples');
    const result=el('div','','rv-suggestions');
    const ask=async()=>{
      if(draft.edits.size)return notify('请先应用或取消正在编辑的小词。');
      if(!draft.guide.trim()) return notify('请先描述要调整的部分。');
      const ticket=++revision;
      result.replaceChildren(el('small','正在生成模拟建议…'));
      draft.changes=[];
      await new Promise(resolve=>setTimeout(resolve,300));
      if(ticket!==revision || !result.isConnected || locked) return;
      try {
        draft.changes=propose(draft,draft.guide);
        if(!draft.changes.length) return result.replaceChildren(el('p','要改完整提示词、只改小词，还是两者一起？请说明具体细节。演练仅支持预设，原句已改或没有新建议时不会覆盖草稿。'));
        show();
      } catch { result.replaceChildren(el('p','没有可用的调整建议，草稿已保留。')); }
    };
    for(const text of ['重新分析材质','补充空间层次','精简完整提示词','合并光影小词']) options.append(button(text,()=>{
      draft.guide=input.value=text;return ask();
    }));
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)ask();};
    function applyChanges(chosen) {
      try {
        draft=applyDraft(draft,chosen);
        draft.changes=draft.changes.filter(x=>!chosen.includes(x));
        message=`已接受 ${chosen.length} 项调整。`; render();
      } catch {notify('原词已变化，请重新提出要求。');}
    }
    function show() {
      result.replaceChildren();
      if(!draft.changes.length)return;
      const patch=draft.changes.find(x=>x.type==='提示词');
      if(patch){
        const card=el('div','','rv-diff');
        card.append(el('strong','完整提示词调整'),el('p',patch.before?'原文：'+patch.before:'在提示词末尾补充'),
          el('p',patch.after?'建议：'+patch.after:'建议删除这段描述','rv-after'),button('接受提示词修改',()=>applyChanges([patch])));
        result.append(card);
      }
      const words=draft.changes.filter(x=>x!==patch);
      if(words.length) result.append(el('strong','关联小词'));
      for(const change of words) {
        const card=el('div','','rv-diff');
        card.append(el('strong',change.type));
        for(const item of change.before)card.append(el('p',(item.edited?'你编辑过：':'原词：')+describe(item)));
        if(change.after)card.append(el('p','建议：'+describe(change.after),'rv-after'));
        card.append(button('接受这项',()=>applyChanges([change])));
        result.append(card);
      }
      result.append(row(button('接受全部',()=>applyChanges(draft.changes)),button('放弃剩余建议',()=>{draft.changes=[]; show();})));
    }
    show();
    host.append(el('h2','让小库完善反推结果'),el('small','演练使用预设建议。先对照，接受后才会改动草稿。'),row(input,button('查看建议',ask)),options,result);
    if(draft.undo) host.append(button('撤销上次调整',()=>{
      if(draft.edits.size) return notify('请先应用或取消正在编辑的小词。');
      return run(async active=>{
        let next=rollback(draft);
        if(next.conflict){
          if(!await confirm('仍要撤销这次草稿调整？',[next.conflict,'本次调整涉及的其他小词也将恢复。已收录内容不变。'])||!active())return;
          next=rollback(draft,true);
        }
        draft=next;message='已撤销上次草稿调整，已收录内容不变。';render();
      });
    }));
    return ()=>{revision++;draft.changes=[];result.replaceChildren();};
  }

  function render() {
    revision++; host.replaceChildren();
    originals();
    const invalidate=assistant();
    const list=el('div');
    const notice=el('p',message,'rv-notice');notice.setAttribute('role','status');
    const saveButton=button('',()=>draft.edits.size ? notify('请先应用或取消正在编辑的小词。') : save(draft.terms.filter(x=>x.selected).map(payload)),'primary');
    const controls=row(saveButton);
    if(lastBatch)controls.append(button('撤销最近一批',undo));
    const footer=el('div','','rv-footer'); footer.append(notice,controls);
    const count=()=>{
      const n=draft.terms.filter(x=>x.selected).length;
      saveButton.disabled=!n;
      saveButton.textContent=`收录选中的 ${n} 个小词`;
    };
    const tools=row(el('h2',`全部小词 ${draft.terms.length}`));
    for(const [label,mode] of [['全选','全部'],['取消全选','无'],['恢复推荐','推荐']]) tools.append(button(label,()=>{select(mode);render();}));
    host.append(tools,list,footer);
    const marked=mark(draft.terms,library);
    for(const [index,term] of draft.terms.entries()) {
      const {status,match}=marked[index];
      const entry=el('div','','rv-term');
      const label=el('label','','row');
      const box=el('input');box.type='checkbox';box.disabled=status==='已有';
      if(box.disabled) term.selected=false;
      box.checked=term.selected;
      box.onchange=()=>{term.selected=box.checked;count();};
      const badge=el('small',status);badge.dataset.status=status;
      label.append(box,el('strong',term.title),badge);
      function editor(focus) {
        invalidate();
        const pending=draft.edits.get(term.key) ?? {title:term.title,text:term.text};
        draft.edits.set(term.key,pending);
        const name=field('名称',pending.title,value=>pending.title=value);
        const text=field('正文',pending.text,value=>pending.text=value,true);
        const problem=el('small');
        const done=button('应用修改',()=>{
          if(!name.value.trim()||!text.value.trim()||[...name.value.trim()].length>24){
            problem.textContent='名称和正文不能为空，名称最多 24 字。';return;
          }
          invalidate();
          draft.edits.delete(term.key);
          Object.assign(term,{title:name.value.trim(),text:text.value.trim(),edited:true});
          render();
        });
        entry.replaceChildren(name,text,problem,row(done,button('取消',()=>{draft.edits.delete(term.key);render();})));
        if(focus)name.focus();
      }
      const edit=button('编辑',()=>editor(true));
      entry.append(row(label,edit),el('p',term.text));
      if(match) {
        const place=origins[match.scope]||'可见词库';
        if(status==='相似') {
          const compare=el('details');compare.append(el('summary',`与${place}对照`),el('p',describe(match)));entry.append(compare);
        } else entry.append(el('small',`${place}已有，不重复收录。`));
        entry.append(button('复制复用',()=>copy(match.text)));
      }
      list.append(entry);
      if(draft.edits.has(term.key))editor(false);
    }
    count();
  }
  return {mount,unmount,clear};
}
