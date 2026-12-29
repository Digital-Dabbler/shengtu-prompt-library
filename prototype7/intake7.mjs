// 7B 演练：原稿、预设反推草稿与已保存的个人整理记录彼此独立。
import {samples} from '../extension/spaces/samples.mjs';
import {propose,applyDraft,rollback,mark} from '../extension/spaces/adjust.mjs';
import {payload,collectBatches} from '../extension/spaces/reverse.mjs';
import {compressImage} from '../extension/spaces/prompts.mjs';

const identity=({id,version})=>({id,version});
const available=t=>!['已有','新增'].includes(t.status);
const pending=t=>available(t)&&t.selected;
const samplePictures=samples.map(sample=>({sample,img:new URL(`../extension/spaces/${sample.id}.svg`,import.meta.url).href}));

export function reverseDraft(source,title,items){
  const {sample}=source;
  const terms=mark(sample.terms,items).map(t=>({...t,selected:t.status==='推荐'}));
  return {...source,title:title.trim()||sample.title,prompt:sample.prompt,terms,changes:[],guide:'',open:false,id:crypto.randomUUID()};
}

export function adjustDraft(draft,action){
  const changed=term=>{
    const now=draft.terms.find(x=>x.key===term.key);
    return !now || now.browseCategory!==term.browseCategory || now.visualRole!==term.visualRole;
  };
  if(action==='undo'){
    if(draft.undo.words.some(({after})=>after&&changed(after)))return {conflict:'小词后来有手动修改，继续会覆盖修改。'};
    return rollback(draft);
  }
  const all=action==='apply';
  if(!all && typeof action==='string')return {...draft,changes:propose(draft,action)};
  const {changes}=draft;
  const selected=all?changes:[changes[action]];
  if(selected.some(c=>c.type!=='提示词' && c.before.some(changed)))throw Error('分类或视觉职责已变化，请重新提出调整要求。');
  const next=applyDraft(draft,selected);
  return {...next,changes:all?[]:changes.filter((_,i)=>i!==action),id:crypto.randomUUID()};
}

export async function saveTerms(draft,{api,active,confirm}){
  const {items}=await api({op:'list',cover:false});
  if(!active())return {finished:false,added:0};
  const marked=mark(draft.terms,items);
  const chosen=marked.filter(pending).map(payload);
  const saved=items.find(x=>x.kind==='prompt' && x.scope==='mine' && x.reverseSample===draft.sample.id && x.text.trim()===draft.prompt.trim());
  const source=saved?{...identity(saved),terms:marked.filter(t=>!(t.status==='已有' && t.match?.scope==='draft')).map(t=>({...payload(t),recommended:!!t.recommended}))}:null;
  let added=0;
  const finished=await collectBatches({sample:draft.sample.id,items:chosen,source,api,confirm,active,done(result,batch){
    added+=result.items.length;
    const keys=new Set(batch.map(t=>t.key));
    for(const term of draft.terms)if(keys.has(term.key))term.selected=false;
  }});
  return {finished,added};
}

// 示例 SVG 也先在页面中转成与本地图片相同规格的预览，再随正文一次写入。
async function picture(source){
  if(!source || source.local)return source?.img;
  const image=new Image();image.src=source.img;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
  canvas.getContext('2d').drawImage(image,0,0);
  return compressImage(await new Promise(resolve=>canvas.toBlob(resolve,'image/png')));
}

export function mountIntake(root,ctx){
  const {esc,icon}=ctx;
  const history=[];
  let draft,current,screen,generation=0;
  const button=(action,label,index=0,cls='',disabled=false)=>`<button type="button" data-action="${action}" data-index="${index}" class="${cls}"${disabled?' disabled':''}>${label}</button>`;
  const photo=x=>`<img src="${esc(x.img)}" alt="${esc(x.local?'本地图片':x.sample.title)}">`;
  const chooser='<input type="file" hidden accept="image/png,image/jpeg,image/webp">';
  const empty=()=>({title:'',text:'',source:null});
  function reset(){
    generation++;history.length=0;draft=empty();current=null;root.inert=false;
    root.classList.remove('rv-over');render('home');
  }
  async function run(host,fn){
    if(host.inert)return;
    const id=generation,epoch=ctx.epoch();
    const active=()=>id===generation && epoch===ctx.epoch() && (host===root || host.isConnected);
    host.inert=true;
    try{await fn(active);}
    catch(err){if(active())ctx.toast(err instanceof TypeError?'请求中断，请刷新核对。':err.message);}
    finally{if(active())host.inert=false;}
  }
  function home(){
    const source=draft.source;
    const fields=`<label class="rv-field">提示词<textarea name="text" rows="5" placeholder="${ctx.live?'粘贴提示词，可选配一张图片':'粘贴现成提示词，或只添加图片进行反推'}">\n${esc(draft.text)}</textarea></label>
      <input name="title" aria-label="名称（选填）" maxlength="120" placeholder="名称（选填，默认使用正文开头）" value="${esc(draft.title)}">
      ${chooser}${source?button('zoom',photo(source),0,'rv-photo')+`<div class="rv-bar"><small>${source.local?'本地图':'示例图'}</small>${button('file','换图')}${button('remove','移除图片')}</div>`:
        button('file',`${icon('image')}<strong>添加图片（可选）</strong><small>点击、拖入或粘贴图片</small>`,0,'rv-drop')}`
    if(ctx.live)return fields+`<p class="rv-note">图片只保存压缩预览。</p><div class="rv-actions">${button('collect',icon('inbox')+'收录',0,'rv-primary',!draft.text.trim())}</div>`
    return fields+`<p class="rv-note">模拟反推不识别本地图，收录只保存压缩预览。</p>
      <div class="rv-actions">${button('infer',icon('image')+'图片反推',0,'',!source)}${button('collect',icon('inbox')+'收录',0,'rv-primary',!draft.text.trim())}</div>
      <h3>示例图片</h3>
      <div class="rv-samples">${samplePictures.map((x,i)=>button('sample',photo(x)+esc(x.sample.title),i)).join('')}</div>`;
  }
  function render(next=screen){
    if(next!==screen)root.scrollTop=0;
    screen=next;
    const records=screen==='history';
    const title=records?'反推历史':current?'图片反推':'收录提示词';
    const nav=ctx.live?'':records?button('back','返回'):(current?button('home','返回收录'):'')+button('history',icon('history')+'历史');
    const content=records?`<p class="rv-note">最多显示本次 12 份草稿，刷新、切换账号或库会清空。</p>`+
      (history.map((x,i)=>button('resume',`${photo(x)}<span><strong>${esc(x.title)}</strong><small>${esc(x.prompt)}</small></span>查看`,i,'rv-record')).join('')||'<div class="rv-empty">还没有反推记录</div>'):
      current?result(current):home();
    root.innerHTML=`<div class="rv-wrap in7"><div class="rv-bar"><h2>${title}</h2>${nav}</div>${content}</div>`;
  }
  function start(){
    const {sample}=draft.source;
    current={...draft.source,title:draft.title.trim()||sample.title,prompt:sample.prompt,id:crypto.randomUUID()};
    history.unshift(current);history.splice(12);render('result');
  }
  function upload(files){
    if(screen!=='home'||!files?.length)return;
    return run(root,async active=>{
      if(files.length!==1)throw Error('一次只能添加一张图片。');
      const img=await compressImage(files[0]);
      if(active()){draft.source={img,local:true,sample:ctx.live?null:samples[0]};render();}
    });
  }
  root.onclick=e=>{
    const target=e.target.closest('[data-action]');if(!target||root.inert)return;
    const {action,index}=target.dataset;
    if(ctx.live&&!['file','remove','zoom','collect'].includes(action))return;
    switch(action){
      case 'history':return render('history');
      case 'home':current=null;return render('home');
      case 'resume':current=history[index];return render('result');
      case 'back':return render(current?'result':'home');
      case 'file':return root.querySelector('input[type=file]').click();
      case 'remove':draft.source=null;return render();
      case 'zoom':return ctx.zoom((current||draft.source).img);
      case 'sample':draft.source=samplePictures[index];return draft.text.trim()?render():start();
      case 'infer':return start();
      case 'collect':return run(root,async active=>{
        if(!draft.text.trim())throw Error('请先填写提示词。');
        const image=await picture(draft.source);if(!active())return;
        const {reused}=await ctx.api({op:'favorite',text:draft.text,title:draft.title,image});
        if(!active())return;
        await ctx.refresh();if(!active())return;
        if(!reused){draft=empty();render();}
        if(reused)ctx.toast('已收录过，原有标题、配图和收藏状态不变。');
      });
      default:return run(root,active=>perform(action,active));
    }
  };
  root.oninput=e=>{
    const {name,value}=e.target;
    if(screen==='home' && ['title','text'].includes(name)){
      draft[name]=value;
      const collect=root.querySelector('[data-action="collect"]');if(collect)collect.disabled=!draft.text.trim();
    }
  };
  root.onchange=e=>{if(e.target.type==='file')return upload(e.target.files);};
  root.ondragover=e=>{e.preventDefault();if(screen==='home')root.classList.add('rv-over');};
  root.ondragleave=e=>{if(!root.contains(e.relatedTarget))root.classList.remove('rv-over');};
  root.ondrop=e=>{e.preventDefault();root.classList.remove('rv-over');return upload(e.dataTransfer.files);};
  root.onpaste=e=>{
    if(screen!=='home'||!e.clipboardData.files.length)return;
    if(e.target.name==='text' && e.clipboardData.getData('text/plain'))return;
    e.preventDefault();return upload(e.clipboardData.files);
  };
  root.ownerDocument.addEventListener('paste',e=>{
    if(!root.hidden && root.getClientRects().length && !root.contains(e.target) && !e.target.closest('#dock,input,textarea,[contenteditable],dialog') && !root.ownerDocument.querySelector('dialog[open]'))root.onpaste(e);
  });
  function result(x){
    return `${button('zoom',photo(x),0,'rv-photo')}<p class="rv-note">${x.local?'本地图未识别，使用示例：':'模拟反推：'}${esc(x.sample.title)}</p>
      <p class="in7-prompt">${esc(x.prompt)}</p>
      <div class="rv-actions">${button('copy',icon('copy')+'复制')}${button('save',icon('inbox')+'收录',0,'rv-primary')}${button('add',icon('plus')+'添加到小库')}</div>`;
  }
  async function perform(action,active){
    const x=current;
    if(!x?.prompt.trim())throw Error('没有可用的提示词。');
    switch(action){
      case 'copy':return ctx.copy(x.prompt);
      case 'add':return ctx.add({id:x.id,title:x.title,text:x.prompt,kind:2});
      case 'save':{
        const image=await picture(x);if(!active())return;
        const res=await ctx.api({op:'collect',sample:x.sample.id,confirmed:true,image,items:[{kind:'prompt',key:'prompt',title:x.title,text:x.prompt}]});
        if(!active())return;
        if(!res.batch)ctx.toast('词库已有相同正文，未更改配图。');await ctx.refresh();break;
      }
    }
    if(active())render();
  }
  function detail(x,element){
    const item=x.raw;
    if(!item)return;
    if(item.kind!=='prompt'||item.scope!=='mine')return;
    const box=element.ownerDocument.createElement('section');
    box.className='in7';element.append(box);
    let attachment;
    const query=(op,extra={})=>ctx.api({op,...identity(item),...extra});
    function metadata(title=item.title){
      const img=attachment===undefined?x.img:attachment;
      box.innerHTML=`<label>名称<input name="name" maxlength="120" value="${esc(title)}"></label>${chooser}
        ${img?button('preview',`<img src="${esc(img)}" alt="待保存的配图">`,0,'in7-thumb'):''}
        <div class="pr-actions">${button('file',img?'换图':'添加图片')}${img?button('remove','移除图片'):''}</div>
        <small>可拖入或粘贴一张图片。保存不会修改正文。</small>
        <div class="pr-actions">${button('save','保存',0,'pr-main')}${button('cancel','取消')}</div>`;
    }
    const name=()=>box.querySelector('[name=name]')?.value;
    function attach(files){
      if(!files?.length || name()===undefined)return;
      return run(box,async active=>{
        if(files.length!==1)throw Error('一次只能添加一张图片。');
        const img=await compressImage(files[0]);
        if(active()){attachment=img;metadata(name());}
      });
    }
    box.ondragover=e=>e.preventDefault();
    box.ondrop=e=>{e.preventDefault();return attach(e.dataTransfer.files);};
    box.onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();return attach(e.clipboardData.files);}};
    box.onchange=e=>{
      if(e.target.type==='file')return attach(e.target.files);
    };
    box.onclick=e=>{
      const action=e.target.closest('[data-action]')?.dataset.action;
      if(!action)return;
      if(action==='file')return box.querySelector('[type=file]').click();
      if(action==='preview')return ctx.zoom(attachment||x.img);
      if(action==='remove'){attachment=null;return metadata(name());}
      if(action==='cancel')return ctx.inspectItem(x);
      if(action!=='save')return;
      return run(box,async active=>{
        await query('metadata',{title:name(),image:attachment});
        if(!active())return;
        await ctx.refresh();
      });
    };
    metadata();
  }
  reset();
  return {reset,detail};
}
