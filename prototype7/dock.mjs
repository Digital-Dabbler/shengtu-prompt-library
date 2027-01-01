// 7A 的临时对话只存在当前页面，不读取或联系正式服务。
const fresh=()=>({draft:'',items:[],files:[],messages:[],pending:null,editing:null,unread:false,selected:null});
const isPicture=file=>/^image\/(png|jpeg|webp|gif)$/.test(file.type);
const joinItems=items=>items.map(x=>x.text+(x.avoid?'\n避免：'+x.avoid:'')).join('\n');

function simulate(brief,items,previous){
  const text=joinItems(items);
  if(previous){
    const replacement=brief.match(/^(?:把|将)(.+?)(?:换成|改为|改成)([^，。]+)/);
    if(replacement && previous.includes(replacement[1]))return [previous.replace(replacement[1],()=>replacement[2]),text].filter(Boolean).join('\n');
    return [previous,brief,text].filter(Boolean).join('\n');
  }
  const subject=brief||'以所选素材为主，主体居中，四周留白。';
  const note=/香水|珠宝|腕表/.test(brief)?'产品摄影，聚焦材质表面。边缘光描出轮廓，柔和的倒影在展台上逐渐淡出。':'建立前景与远景的层次，视线自然落在主体，保留细节与呼吸感。';
  return [subject,note,text].filter(Boolean).join('\n');
}

const demoLight=[['柔和侧逆光','柔和侧逆光从右后方照亮主体。'],['暖金色轮廓光','暖金色窄光勾勒主体边缘。'],['水面反射','水面映出微弱的碎金倒影。']];
const demoText='一只琥珀色香水瓶置于深色水面上。'+demoLight.map(x=>x[1]).join('')+'镜头平视，瓶盖上方留白。';
function reply(c,{draft,items,files},lookup,integrated){
  const q=draft.trim();
  const previous=integrated?c.messages[c.selected]?.text:c.messages.findLast(x=>x.kind==='prompt')?.text;
  const image=files.some(x=>x.url)||c.messages.some(m=>m.files?.some(x=>x.url));
  const collect=/收录|存入词库|保存到词库/.test(q)&&!/不要|暂不|不想|别|不用/.test(q);
  const hint=text=>({kind:'hint',text});
  if(collect && /小词|几个词|这些词|这组词/.test(q)){
    const terms=c.messages.at(-1)?.terms;
    return terms?{kind:'terms',terms,confirm:true,selected:terms.map(()=>true)}:hint('请先提取要收录的小词，再选择确认。');
  }
  if(/反推/.test(q)&&!/不要反推|不用反推/.test(q)){
    if(!image)return hint('请粘贴图片或点回形针选择图片，再告诉我需要反推。');
    return {kind:'prompt',note:'模拟反推：示例文案，未识别图片。',text:[demoText,joinItems(items)].filter(Boolean).join('\n')};
  }
  if(/提取|拆词|拆出/.test(q)&&!(integrated&&/方案/.test(q)&&previous)){
    if(!image&&!previous&&!items.length)return hint('请先添加图片、素材或生成一段提示词。');
    return {kind:'terms',terms:demoLight,selected:demoLight.map(()=>true),note:'模拟提取：下面是光影示例，不是真实分析。'};
  }
  if(collect){
    const literal=q.match(/(?:收录|存入词库|保存到词库)[^：:\n]*[：:\n]([\s\S]+)/)?.[1].trim();
    const prompt=literal||joinItems(items)||previous;
    return prompt?{kind:'confirm',prompt}:hint('请在“收录：”后粘贴提示词正文。');
  }
  const found=q?lookup?.(q,items):null;
  if(found!=null)return hint(found);
  if(files.length&&!q&&!items.length)return hint('已在本地暂存附件。可以告诉我“帮我反推这张图”或“参考这张图的光影”。');
  if(integrated)return null;
  const result={kind:'prompt',text:simulate(q,items,previous)};
  if(image&&(/参考|图/.test(q)||files.some(f=>f.url))){
    result.note='模拟参考：使用预设的光影示例，没有识别图片。';
    result.text+='\n'+demoLight[0][1];
  }
  return result;
}

export function createDockState({urls=URL,lookup,integrated=false}={}){
  const threads=[fresh()];
  const previews=new Set();
  const state={
    threads,mode:'mini',chat:threads[0],
    open(index=threads.length){
      if(integrated)restore(state.chat);
      if(index===threads.length)threads.push(fresh());
      state.chat=threads[index];state.chat.unread=false;
    },
    reset(){
      for(const url of previews)urls.revokeObjectURL(url);
      previews.clear();for(const c of threads)c.pending=null;threads.length=0;state.mode='mini';state.open();
    },
    attach(files){
      const c=state.chat;
      if(c.editing||!files.length)return false;
      const documents=[...c.files,...(c.pending?.files||[]),...files].filter(file=>!isPicture(file));
      if(documents.length>8)throw Error('每次最多添加 8 个普通文件，图片不计入。');
      if(files.some(file=>file.size>20*1024**2))throw Error('单个附件请控制在 20 MB 内。');
      for(const file of files){
        const item={name:file.name,type:file.type||'未知类型',size:file.size};
        if(isPicture(file)){
          item.url=urls.createObjectURL(file);previews.add(item.url);
        }
        c.files.push(item);
      }
      if(state.mode==='mini')state.mode='quick';
      return true;
    },
    detach(i){
      const [item]=state.chat.files.splice(i,1);
      if(item?.url){urls.revokeObjectURL(item.url);previews.delete(item.url);}
    },
    has(id){return state.chat.items.some(x=>x.id===id);},
    add({id,title,text,avoid,raw,kind,usage}){
      if(state.has(id)||!text?.trim())return false;
      const c=state.chat;
      if(!c.items.length && state.mode==='mini')state.mode='quick';
      const type=raw?.kind??['term','plan','prompt'][kind]??kind;
      c.items.push({id,title,text,avoid:avoid??raw?.avoid,...integrated&&{kind:type,usage:usage??raw?.usage}});return true;
    },
    remove(id){state.chat.items=state.chat.items.filter(x=>x.id!==id);},
    expand(){
      const c=state.chat;c.draft=[c.draft,joinItems(c.items)].filter(Boolean).join('\n');c.items=[];
    },
    edit(i,text,plans=[]){
      const c=state.chat;
      if(c.pending||!text.trim())return false;
      c.selected=c.messages.push({kind:'prompt',brief:`手动编辑第 ${i+1} 版`,text,parent:i,plans,sources:['手动编辑，未重新核对来源。']})-1;c.editing=null;return true;
    },
    start(){
      const c=state.chat;
      if(c.pending||c.editing||(!c.draft.trim()&&!c.items.length&&!c.files.length))return null;
      const token={draft:c.draft,items:c.items,files:c.files};
      if(integrated)token.lookup=lookup?.(token.draft,token.items);
      c.pending=token;c.items=[];c.files=[];c.draft='';c.unread=false;
      function finish(results){
        if(c.pending!==token)return false;
        if(!results){restore(c);return false;}
        if(token.files.some(f=>!f.url))results[0].note=[results[0].note,'普通文件仅显示信息，未读取内容。'].filter(Boolean).join(' ');
        c.pending=null;
        const brief=[token.draft,...token.items.map(x=>`「${x.title}」`)].filter(Boolean).join(' ');
        for(const [i,result] of results.entries()){
          if(result.kind==='prompt')c.selected=c.messages.length;
          c.messages.push({...result,files:i?[]:token.files,brief:i?'':brief});
        }
        c.unread=state.chat!==c||state.mode==='mini';return true;
      }
      return respond=>{
        if(c.pending!==token)return false;
        try{
          const result=reply(c,token,integrated?()=>token.lookup:lookup,integrated);
          if(result)return finish([result]);
          return respond(c,token).then(finish,error=>{if(c.pending!==token)return false;restore(c);throw error;});
        }catch(error){restore(c);throw error;}
      };
    },
    stop(){restore(state.chat);},
  };
  function restore(c){
    const token=c.pending;if(!token)return;
    c.pending=null;c.draft=[token.draft,c.draft].filter(Boolean).join('\n');
    c.files=[...token.files,...c.files];
    c.items=[...token.items,...c.items.filter(x=>!token.items.some(y=>y.id===x.id))];
  }
  return state;
}

// 只记各空间的建议种类与冷却轮次，不保存素材、附件和对话正文。
function openingIdeas(ctx){
  const spaces=new Map();
  return c=>{
    if(c.started||c.draft||c.pending||c.messages.length)return [];
    const {lib,user}=ctx.context?.()||{},key=JSON.stringify([lib,user]);
    if(!spaces.has(key))spaces.set(key,{turn:0,history:new Map()});
    const stats=spaces.get(key);
    if(!c.opening)c.opening={turn:++stats.turn,shown:new Set()};
    const session=c.opening;
    const image=c.files.some(x=>x.url),context=JSON.stringify([image,c.items.map(x=>x.id)]);
    if(context===session.context)return session.options;
    const options=[];
    function offer(type,label,prompt=label,material){
      const previous=stats.history.get(type)||{skips:0,next:0};
      if(options.length===3)return;
      if(!session.shown.has(type)){
        if(previous.next>session.turn)return;
        session.shown.add(type);
        const skips=Math.min(previous.skips+1,4);
        stats.history.set(type,{skips,next:session.turn+(skips<2?1:skips)});
      }
      options.push({type,label,prompt,material,choose:()=>stats.history.delete(type)});
    }
    if(c.items.length)offer('compose','用这些素材写一段提示词');
    if(image)offer('reverse','反推这张图的提示词（模拟）');
    if(c.items.length||image){
      offer('light','提取光影小词（模拟）');
      if(c.items.length)offer('selected','查看所选素材的正文','找所选素材');
    }else{
      const rows=ctx.rows?.()||[];
      if(rows.some(x=>x.star))offer('stars','找找我收藏的素材');
      const latest=rows.find(x=>x.source==='个人'&&x.added>Date.now()-7*86400000);
      if(latest)offer('recent',`用最近的「${[...latest.title].slice(0,12).join('')}」创作`,'用所选素材写一段提示词',latest.id);
      if(ctx.shareIdeas?.available())offer('share','挑几条值得分享给团队的素材');
      offer('poster','试试三个中秋海报方向','中秋创意海报');
      offer('product','写一段香水产品摄影提示词','琥珀色香水瓶，夏日水面，清透明亮。');
    }
    Object.assign(session,{context,options});
    return options;
  };
}

export function mountDock(el,ctx){
  const s=createDockState(ctx),work=el.ownerDocument.getElementById('work');
  const {icon,esc}=ctx;
  let history=false,showAll=false,epoch=0;
  const integrated=ctx.integrated===true;
  const ideas=openingIdeas(ctx);
  let tools,loading;
  async function load(){
    if(!integrated)return;
    const time=epoch;
    loading??=Promise.all([import('./creative7.mjs'),import('./plans7.mjs')]);
    const [{createCreative},{planTools}]=await loading;
    if(epoch!==time)return;
    if(!tools){
      const plans=planTools(ctx);tools={plans,creative:createCreative(ctx,plans.decide)};
    }
    return tools;
  }
  async function withPlans(fn){
    const time=epoch;
    try{const ready=await load();if(ready&&epoch===time)await fn(ready.plans);}
    catch(e){if(epoch===time)ctx.toast(e instanceof TypeError?'方案功能未加载，请刷新重试。':e.message);}
  }
  const timers=new Set();
  const clip='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20 11 11 20a6 6 0 0 1-8-8l10-10a4 4 0 0 1 6 6L9 18a2 2 0 0 1-3-3l9-9"/></svg>';
  const btn=(action,label,symbol='',body='',index='')=>`<button type="button" data-action="${action}" data-index="${index}" aria-label="${esc(label)}">${symbol==='clip'?clip:symbol?icon(symbol):''}${body}</button>`;
  const list=()=>el.querySelector('.dk-log');
  const field=()=>el.querySelector('textarea');
  function grow(node){
    if(!node?.style||!node.hasAttribute('data-draft'))return;
    node.style.height='auto';node.style.height=`${node.scrollHeight}px`;
  }
  function files(rows=[],draft=false){
    if(!rows.length)return '';
    return `<div class="dk-files">${rows.map((f,i)=>{
      const meta=`${esc(f.type)} · ${Math.ceil(f.size/1024)} KB`;
      const photo=f.url?`<button type="button" data-photo="${esc(f.url)}" aria-label="预览${esc(f.name)}"><img src="${esc(f.url)}" alt="预览失败"></button>`:'';
      return `<div class="dk-file">${photo}<span>${esc(f.name)}<small>${meta}</small></span>${draft?btn('detach','移除附件'+f.name,'close','',i):''}</div>`;
    }).join('')}</div>`;
  }
  function answer(m,i){
    if(m.kind==='hint')return `<p>${esc(m.text)}</p>`;
    if(m.kind==='share'){
      if(m.sent)return `<p>${esc(m.sent)}。</p>`;
      if(!m.rows.length)return '<p>暂时没有可申请共享的素材。</p>';
      if(m.reviewing){
        const fields={title:'标题',text:'正文',avoid:'避免',usage:'用法',styleText:'风格',browseCategory:'分类'};
        const preview=m.chosen.map(x=>`<p>【${esc(({term:'小词',plan:'方案',prompt:'提示词'})[x.kind])}】\n${Object.entries(fields).filter(([k])=>x[k]).map(([k,label])=>`${label}：${esc(x[k])}`).join('\n')}</p>`).join('');
        return `<p>以下 ${m.chosen.length} 项只共享文字副本，不含图片、附件或私人记录。请核对：</p>${preview}`+
          (m.sending?'<p role="status">正在提交…</p>':btn('backShare','返回选择','','返回选择',i)+btn('submitShare','确认提交','','确认提交',i));
      }
      return '<p>这些个人素材可申请共享。勾选后还能核对文字，不会自动提交。</p>'+
        m.rows.map((x,k)=>`<label class="dk-term"><input type="checkbox" data-choice="${k}" data-index="${i}" ${m.selected[k]?'checked':''}><span>${esc(x.title)}<small>${esc(x.text)}</small></span></label>`).join('')+
        btn('checkShare','申请共享','','申请共享',i);
    }
    if(m.saved&&m.kind!=='prompt')return '<p>已收录到个人词库。</p>';
    if(m.kind==='confirm')return `<p>确认收录以下提示词？不包含附件。</p><p>${esc(m.prompt)}</p>${btn('save','确认收录','inbox','确认收录',i)}`;
    if(m.kind==='terms')return `<p>${m.confirm?'请确认要收录的小词':'选择要收录的小词'}</p>${m.terms.map(([title,text],k)=>`<label class="dk-term"><input type="checkbox" data-choice="${k}" data-index="${i}" ${m.selected[k]?'checked':''}><span>${esc(title)}<small>${esc(text)}</small></span></label>`).join('')}${btn('terms','确认收录所选小词','inbox','确认收录所选小词',i)}`;
    const branch=integrated&&i<s.chat.messages.length-1?btn('branch','从这版继续','',s.chat.selected===i?'当前版本':'从这版继续',i):'';
    const sources=m.sources?.length&&integrated?`<details><summary>查看来源</summary><p>${esc(m.sources.join('\n'))}</p></details>`:'';
    return `<p class="dk-response">${esc(m.text)}</p><div class="dk-line">${btn('copy','复制提示词','copy','复制',i)}${btn('edit','编辑提示词','edit','编辑',i)}${btn('save','收录提示词','inbox',m.saved?'已收录':'收录',i)}${branch}</div>${sources}`;
  }
  function suggestion(m,i){
    const tip=m.tip;if(!tip||s.chat.messages.at(-1)!==m||s.chat.editing)return '';
    return `<aside class="dk-tip"><small>${esc(tip.reason)}</small><p>${esc(tip.existing?.text||tip.text)}</p><div class="dk-line">${tip.existing?btn('reuse','引用已有方案到小库','quote','引用到小库',i):''}${btn('preview','预览并保存','','预览并保存',i)}${btn('dismiss','暂不需要','','暂不需要',i)}</div></aside>`;
  }
  function message(m,i){
    const editing=s.chat.editing?.index===i;
    return `<section class="dk-turn"><p class="dk-brief">${esc(m.brief)}</p>
      ${files(m.files)}<div class="dk-version">${icon('spark')} ${m.kind==='prompt'?`第 ${i+1} 版 · `:''}${integrated&&m.parent!=null?`来自第 ${m.parent+1} 版 · `:''}模拟回复</div>
      ${m.note?`<small>${esc(m.note)}</small>`:''}
      ${editing?`<textarea aria-label="手动编辑提示词" rows="6" data-edit>${esc(s.chat.editing.text)}</textarea>
        <div class="dk-line">${btn('apply','保存新版本','check','保存新版本')}${btn('cancel','取消','','取消')}</div>`:
         answer(m,i)}${suggestion(m,i)}
      </section>`;
  }
  function chips(items){
    const visible=showAll?items:items.slice(0,2);
    return `<div class="dk-items${showAll?' dk-all':''}">${visible.map((x,i)=>`<span class="dk-chip"><span>${esc(x.title)}</span>${btn('remove','移除'+x.title,'close','',i)}</span>`).join('')}${items.length>2?btn('more',showAll?'收起素材':'展开全部素材','',showAll?'收起':'+'+(items.length-2)):''}</div>`;
  }
  function render(focus=false){
    const c=s.chat, mini=s.mode==='mini', full=s.mode==='focus';
    work.inert=full;el.dataset.mode=s.mode;
    el.setAttribute('aria-label','小库创作助手');
    if(full){el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');}
    else{el.removeAttribute('role');el.removeAttribute('aria-modal');}
    if(mini){
      const label=c.pending?'正在创作…':c.unread?'小库已回复，点击查看':c.editing?'继续编辑提示词':c.draft||(c.files.length?`已添加 ${c.files.length} 个附件`:'问问小库…');
      el.innerHTML=`<div class="dk-mini">${btn('quick','问问小库','spark',`<span>${esc(label)}</span>${c.items.length?`<b>${c.items.length} 项</b>`:''}`)}${c.pending?btn('stop','停止生成','stop'):''}${btn('focus','展开小库','expand')}</div>`;
      if(focus)el.querySelector('[data-action=quick]')?.focus({preventScroll:true});
      return;
    }
    const head=`<div class="dk-line dk-head">${icon('spark')}<strong>小库</strong><small>${history?'历史对话':`对话 ${s.threads.indexOf(c)+1}`}</small>
      ${integrated&&full?btn('pref','我的创作偏好','','偏好'):''}${btn('history',history?'返回对话':'查看历史对话','history')}${btn('new','新对话','plus')}${full?'':btn('focus','完整展开','expand')}${btn('mini','收起小库','down')}</div>`;
    if(history){
      el.innerHTML=head+`<div class="dk-log">${s.threads.map((t,i)=>btn('open',`对话 ${i+1}`,'',`<strong>对话 ${i+1}${t.unread?' · 有新回复':''}</strong><span>${esc(t.messages[0]?.brief||t.draft||'空白对话')}</span>`,i)).join('')}</div>`;
      el.querySelector('[data-action=open]')?.focus();return;
    }
    c.unread=false;
    const options=integrated&&!c.messages.length?ideas(c):[];
    const suggestions=options.length?`<div class="dk-ideas">${options.map(({label},i)=>btn('idea',label,'',esc(label),i)).join('')}</div>`:'';
    const log=full ? c.messages.map(message).join('')||`<div class="dk-welcome">${icon('spark')}<strong>想创作什么？</strong>${integrated?suggestions:btn('example','试试夏日产品摄影','','试试夏日产品摄影')}</div>`:
      c.messages.length?message(c.messages.at(-1),c.messages.length-1):suggestions;
    const base=integrated&&c.selected!=null?`<div class="dk-line"><small>基于第 ${c.selected+1} 版</small>${btn('clearBase','取消引用','close')}</div>`:'';
    const input=`<div class="dk-composer">${base}${c.items.length||c.files.length?`<div class="dk-tray">${c.items.length?chips(c.items):''}${files(c.files,true)}</div>`:''}
      <textarea data-draft aria-label="小库输入" rows="1" placeholder="${c.files.length?'告诉小库如何使用附件…':c.messages.length?'继续调整…':'输入想法或粘贴图片…'}">${esc(c.draft)}</textarea>
      <input hidden multiple type="file" data-files>
      <div class="dk-line">${btn('attach','添加附件','clip','附件')}${!integrated&&c.items.length?btn('expand','展开素材为文字','','手动展开'):''}${integrated?'':btn('copyDraft','复制输入内容','copy','复制')}
      <small role="status">${c.pending?'正在创作…':'模拟'}</small>${c.pending?btn('stop','停止生成','stop'):btn('send','发送','up')}</div></div>`;
    el.innerHTML=head+`<div class="dk-log" ${!full&&!log?'hidden':''}>${log}</div>`+(c.editing?'':input);
    const editorNode=field();
    if(editorNode)editorNode.value=c.editing?.text??c.draft;
    grow(editorNode);
    const output=list();
    if(output)output.scrollTop=full?output.scrollHeight:0;
    if(focus){
      const editor=field();editor?.focus({preventScroll:true});
      if(editor){editor.setSelectionRange(editor.value.length,editor.value.length);if(c.editing)editor.scrollIntoView({block:'nearest'});}
    }
  }
  function mode(next){
    history=false;showAll=false;
    s.mode=next==='quick'&&s.chat.editing?'focus':next;
    render(true);
  }
  function send(){
    const chat=s.chat;
    let done;
    try{done=s.start();}catch{ctx.toast('查询未完成，请刷新后重试。');return;}
    if(!done)return ctx.toast('请先输入想法或添加素材');
    showAll=false;render(true);ctx.changed();
    const pending=chat.pending;
    const timer=setTimeout(async()=>{
      timers.delete(timer);
      if(chat.pending!==pending)return;
      try{
        const ok=await done(async(c,t)=>{
          const ready=await load();return ready&&c.pending===t?ready.creative.respond(c,t):null;
        });
        if(s.chat!==chat||chat.pending)return;
        if(!ok){render();ctx.changed();return;}
        const last=chat.messages.at(-1);
        if(last?.fork)tools.plans.edit(last.fork);
        if(history)return;
      }catch(error){
        if(s.chat===chat){render();ctx.changed();ctx.toast(error instanceof TypeError?'模拟回复失败，已保留输入。':error.message);}
        return;
      }
      const active=field()===el.ownerDocument.activeElement;
      const from=field()?.selectionStart,to=field()?.selectionEnd;
      render(active);
      if(active)field()?.setSelectionRange(from,to);
    },1150);
    timers.add(timer);
  }
  function attach(files){
    try{
      if(!s.attach(Array.from(files)))return ctx.toast('请先完成编辑，再添加附件。');
      history=false;render(true);
    }catch(e){ctx.toast(e.message);}
  }
  el.addEventListener('change',({target})=>{
    if(target.hasAttribute('data-files')&&target.files.length){attach(target.files);target.value='';}
    if(target.hasAttribute('data-choice'))s.chat.messages[target.dataset.index].selected[target.dataset.choice]=target.checked;
  });
  el.addEventListener('paste',e=>{
    const files=e.clipboardData?.files;
    if(!files?.length)return;
    e.preventDefault();e.stopPropagation?.();attach(files);
  });
  el.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();el.classList.add('dk-drag');}});
  el.addEventListener('dragleave',e=>{if(!el.contains(e.relatedTarget))el.classList.remove('dk-drag');});
  el.addEventListener('drop',e=>{
    el.classList?.remove('dk-drag');
    if(!e.dataTransfer.files.length)return;
    e.preventDefault();e.stopPropagation?.();attach(e.dataTransfer.files);
  });
  el.addEventListener('input',({target})=>{
    if(target.hasAttribute('data-edit'))s.chat.editing.text=target.value;
    if(target.hasAttribute('data-draft')){
      const c=s.chat;c.draft=target.value;grow(target);
      if(integrated&&c.draft&&!c.started){
        c.started=true;
        if(!c.messages.length&&!history){const log=list();if(log)log.hidden=true;}
      }
    }
  });
  el.addEventListener('keydown',e=>{
    if(e.isComposing || e.keyCode===229 || e.defaultPrevented)return;
    if(e.key==='Escape' && s.mode!=='mini'){
      e.preventDefault();e.stopPropagation();mode(history?'focus':'mini');
    }else if(e.key==='Enter' && !e.shiftKey && e.target.hasAttribute('data-draft')){
      e.preventDefault();if(!s.chat.pending)send();
    }
  });
  el.addEventListener('click',async e=>{
    const photo=e.target.closest('button[data-photo]')?.dataset.photo;
    if(photo)return ctx.zoom(photo);
    const target=e.target.closest('button[data-action]');if(!target)return;
    const {action,index}=target.dataset, i=Number(index), c=s.chat;
    if(['quick','mini','focus'].includes(action))return mode(action);
    if(action==='history'){s.mode='focus';history=!history;render(!history);return;}
    if(action==='open'||action==='new'){s.open(action==='new'?undefined:i);mode('focus');ctx.changed();return;}
    if(action==='more'){showAll=!showAll;render();return;}
    if(action==='idea'&&integrated){
      const idea=ideas(c)[i];if(!idea)return;
      if(idea.type==='share'){
        const rows=ctx.shareIdeas.pick().slice(0,5);
        idea.choose();c.started=true;
        c.messages.push({kind:'share',brief:idea.label,rows,selected:rows.map(()=>true)});
        mode('focus');return;
      }
      if(idea.material){
        const row=ctx.rows().find(x=>x.id===idea.material);
        if(!row)return ctx.toast('这份素材已不在当前词库，请重新选择。');
        s.add(row);
      }
      idea.choose();c.started=true;c.draft=idea.prompt;return send();
    }
    if(action==='attach'){el.querySelector('[data-files]').click();return;}
    if(action==='detach'){s.detach(i);render(true);return;}
    if(action==='remove'){s.remove(c.items[i].id);render();ctx.changed();return;}
    if(action==='expand'){s.expand();showAll=false;render(true);ctx.changed();return;}
    if(action==='example'){c.draft=[c.draft,'夏日产品摄影，蓝色水面上的香水瓶，清透自然。'].filter(Boolean).join('\n');render(true);return;}
    if(action==='send')return send();
    if(integrated&&['checkShare','backShare','submitShare'].includes(action)){
      const m=c.messages[i];
      if(m?.kind!=='share'||m.sent||m.sending||history)return;
      if(action==='checkShare'){
        m.chosen=m.rows.filter((x,k)=>m.selected[k]);
        if(!m.chosen.length)return ctx.toast('请先选择要共享的素材。');
        m.reviewing=true;mode('focus');return;
      }
      if(!m.reviewing)return;
      if(action==='backShare'){m.reviewing=false;render();return;}
      const time=epoch;
      m.sending=true;render();
      try{m.sent=await ctx.shareIdeas.send(m.chosen)||'已提交，等待审核';}
      catch(error){if(time===epoch&&c===s.chat)ctx.toast(error.message||'申请未提交，请重试。');}
      finally{m.sending=false;if(time===epoch&&c===s.chat&&!history)render();}
      return;
    }
    if(action==='stop'){s.stop();render();ctx.changed();return;}
    if(integrated&&['pref','branch','clearBase','preview','dismiss','reuse'].includes(action)){
      if(c.pending||c.editing)return ctx.toast('请先完成当前操作');
      if(action==='branch'||action==='clearBase'){
        c.selected=action==='branch'?i:null;render(true);return;
      }
      return withPlans(async plans=>{
        if(s.chat!==c||c.pending||c.editing)return;
        const m=c.messages[i];
        if(action==='pref')return plans.preference();
        const tip=m?.tip;if(!tip)return;
        const time=epoch;
        const dismiss=()=>{
          m.tip=null;render();tools.creative.dismiss(tip).catch(()=>{
            if(time===epoch)ctx.toast('已在本次对话隐藏，未能保存忽略记录。');
          });
        };
        if(action==='preview')return plans.edit(tip,dismiss);
        if(action==='reuse')add(tip.existing);
        dismiss();
      });
    }
    if(action==='edit'){
      if(c.pending||c.editing)return ctx.toast('请先完成当前操作');
      c.editing={index:i,text:c.messages[i].text};mode('focus');return;
    }
    if(action==='cancel'){c.editing=null;render(true);return;}
    if(action==='apply'){
      const {index,text}=c.editing;
      if(integrated&&c.messages[index].plans?.length)return withPlans(async plans=>{
        const base=c.messages[index],kept=tools.creative.editedPlans(base,text);
        const changed=base.plans.filter(p=>!kept.includes(p));
        if(changed.length&&!(await plans.release(changed.map(p=>p.title))))return;
        if(c!==s.chat||c.editing?.text!==text)return;
        if(!s.edit(index,text,kept))return ctx.toast('正文不能为空');
        render(true);
      });
      if(!s.edit(index,text))return ctx.toast('正文不能为空');
      render(true);return;
    }
    const time=epoch;
    try{
      if(action==='copyDraft'||action==='copy'){
        const text=action==='copyDraft'?c.draft:c.messages[i].text;
        if(!text.trim())return ctx.toast('请先输入文字或展开素材');
        await ctx.copy(text);
      }else if(action==='terms'){
        const m=c.messages[i],rows=m.terms.filter((_,k)=>m.selected[k]);
        if(!rows.length)return ctx.toast('请先选择要收录的小词。');
        if(m.saving||m.saved)return;
        m.saving=true;
        try{
          if(integrated){
            const ready=await load();
            if(!ready||time!==epoch||!await ready.creative.saveTerms(rows))return;
          }else for(const row of rows){
            if(epoch!==time||!await ctx.term(...row))return;
          }
          if(epoch!==time)return;
          m.saved=true;
        }finally{m.saving=false;}
        if(m.saved){render();ctx.toast(`已处理 ${rows.length} 个小词，重复项保留原样。`);}
      }else if(action==='save'){
        const m=c.messages[i];
        if(m.saving||m.saved)return;
        const text=m.prompt||m.text;
        m.saving=true;
        try{if(await ctx.save(text.slice(0,24),text)&&time===epoch){m.saved=true;render();}}
        finally{m.saving=false;}
      }
    }catch(error){if(epoch===time)ctx.toast(error instanceof TypeError?'操作未完成，请重试':error.message);}
  });
  function add(item){if(!s.add(item))return false;render();ctx.changed();return true;}
  render();
  return {
    add,
    newPlan:initial=>withPlans(plans=>plans.edit(initial)),
    has:s.has,
    reset(){epoch++;tools?.plans.close();tools=null;timers.forEach(clearTimeout);timers.clear();s.reset();history=showAll=false;render();},
  };
}
