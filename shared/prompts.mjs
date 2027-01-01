// 仅在个人演练页读取主动选择、粘贴或拖入的本地文件。压缩后不保留原图和元数据。
// 共享页面和侧栏共用同一个气泡引号，引用只放入草稿，不立即发送。
export const quotePath='M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H10l-6 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M7 8h3v3H7V8m3 3-2 3 M14 8h3v3h-3V8m3 3-2 3';
export function quoteButton(run,label='引用到小库'){
  const el=button(label,run);
  el.title='引用到小库';
  el.insertAdjacentHTML('afterbegin',`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${quotePath}"/></svg>`);
  return el;
}
export function imageSize(width, height) {
  if (![width,height].every(n=>Number.isInteger(n) && n>0) || width*height>50000000) {
    throw Error('图片尺寸无效或超过 5000 万像素，请先缩小。');
  }
  const scale=Math.min(1,1280/Math.max(width,height));
  return [width,height].map(n=>Math.max(1,Math.round(n*scale)));
}

export async function compressImage(file, decode=f=>createImageBitmap(f), makeCanvas=()=>document.createElement('canvas'), allowedTypes=['image/png','image/jpeg','image/webp']) {
  if(!file || !allowedTypes.includes(file.type)) throw Error('请选择一张 PNG、JPEG 或 WebP 图片。');
  if(!file.size || file.size>24*1024*1024) throw Error('图片为空或超过 24 MB，请换一张。');
  const bitmap=await decode(file).catch(()=>{throw Error('图片无法解码，请重新选择。');});
  try {
    const canvas=makeCanvas();
    [canvas.width,canvas.height]=imageSize(bitmap.width,bitmap.height);
    const ctx=canvas.getContext('2d');
    if(!ctx) throw Error('浏览器无法压缩图片。可先收藏原文。');
    for(const quality of [.86,.76,.62,.50]) {
      ctx.fillStyle='#fff';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      if(!blob || blob.type!=='image/jpeg') throw Error('浏览器无法生成预览，请换一张图。');
      if(blob.size<=500*1024) {
        const bytes=new Uint8Array(await blob.arrayBuffer());
        let binary='';
        for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
        return 'data:image/jpeg;base64,'+btoa(binary);
      }
      if(quality<=.76) {
        canvas.width=Math.max(1,Math.round(canvas.width*.8));
        canvas.height=Math.max(1,Math.round(canvas.height*.8));
      }
    }
    throw Error('压缩后仍超过 500 KB，请换一张较小的图片。');
  } finally {bitmap.close();}
}

const signature=x=>JSON.stringify([x.title,x.text]);
export function findPrompts(items,scope,query) {
  const mine=new Set(),shared=new Set();
  items.forEach(x=>(x.scope==='mine'?mine:shared).add(signature(x)));
  const q=query.trim().toLowerCase();
  const rows=[];
  for(const item of items) {
    if(scope!=='all' && item.scope!==scope) continue;
    if(![item.title,item.text].some(x=>x.toLowerCase().includes(q))) continue;
    if(item.scope==='public' && scope==='all' && mine.has(signature(item))) continue;
    rows.push(item.scope==='mine' && shared.has(signature(item)) ? {...item,alsoPublic:true} : item);
  }
  return rows;
}

const selectable=t=>!['新增','已有'].includes(t.status);
const selected=r=>r.terms.filter(t=>selectable(t) && t.selected);
const identity=({id,version})=>({id,version});
export async function collectSelection({item,record,api,confirm,active,update}) {
  while(active() && !record.done) {
    const pending=selected(record);
    const batch=pending.slice(0,10);
    const lines=batch.length ? batch.map(x=>`${x.title}（${x.browseCategory}）\n${x.text}\n视觉职责：${x.visualRole}`)
      : ['不新增小词，保留本次分析结果并标记为已整理。'];
    const title=batch.length ? `确认收录 ${batch.length} 个小词？${pending.length>10?`共选 ${pending.length} 个，分批确认。`:''}` : '完成整理？';
    if(!await confirm(title,lines) || !active()) return false;
    const result=await api({op:batch.length?'batch':'finish',...identity(item),revision:record.revision,confirmed:true});
    if(!active()) return false;
    if(!result.record?.done && (!batch.length || selected(result.record).length>=pending.length)) throw Error('本批进度未更新，请重新打开查看。');
    record=result.record;
    update(record);
  }
  return true;
}

function node(tag,text='',cls='') {
  const el=document.createElement(tag);
  el.textContent=text;el.className=cls;
  return el;
}
function row(...children) {
  const el=node('div','','row');el.append(...children);return el;
}
function button(text,run,cls='') {
  const el=node('button',text,cls);el.type='button';el.onclick=run;return el;
}
function field(label,control) {
  const el=node('label',label);el.append(control);return el;
}
const imageKind=item=>item.origin==='图片反推'?'参考图':'效果图';
const stamp=at=>new Date(at).toLocaleString('zh-CN');
const scopeName=item=>item.scope==='public'?'公共':item.alsoPublic?'我的 · 公共':'我的';
const errorText=e=>e instanceof TypeError?'无法完成请求，请重新打开核对结果。':e.message;

export function createPrompts({api,confirm,addMaterial,savePlan}) {
  let host,epoch=0,viewer,observer,busy=false,query='',scope='all';
  const alive=id=>id===epoch && !!host;
  function unmount() {
    epoch++;busy=false;
    observer?.disconnect();observer=null;
    viewer?.close();viewer?.remove();viewer=null;
    host?.remove();host=null;
  }
  function clear(){unmount();query='';scope='all';}
  function notify(text){host.querySelector('.pc-notice').textContent=text;}
  function page(...children) {
    observer?.disconnect(); observer=null;
    const message=node('p','','pc-notice');message.setAttribute('role','status');
    host.replaceChildren(message,...children);
  }
  async function run(fn) {
    if(!host || busy) return;
    const id=epoch;
    busy=true;host.inert=true;host.setAttribute('aria-busy','true');
    try {await fn(()=>alive(id));}
    catch(e){
      if(alive(id)) {
        if(host.querySelector('.loading'))page(button('重新读取',()=>home()));
        notify(errorText(e));
      }
    }
    finally{if(alive(id)){busy=false;host.inert=false;host.setAttribute('aria-busy','false');}}
  }
  async function mount(container,id) {
    unmount();host=node('section','','pc');container.replaceChildren(host);
    page(node('div','','loading'));
    return run(async active=>{
      const {items}=await api({op:'prompts'});
      if(!active())return;
      const item=id && items.find(x=>x.id===id);
      if(item) await detail(item,active);
      else {list(items);if(id)notify('原提示词已移除或无权查看。');}
    });
  }
  function home(text='') {
    return run(async active=>{
      const {items}=await api({op:'prompts'});
      if(active()){list(items);notify(text);}
    });
  }
  function enlarge(url,alt) {
    const dialog=node('dialog','','pc-viewer');viewer=dialog;
    const photo=node('img');photo.alt=alt;photo.src=url;
    dialog.append(row(node('strong',alt),button('关闭',()=>dialog.close())),photo);
    dialog.onclose=()=>{dialog.remove();if(viewer===dialog)viewer=null;};
    host.append(dialog);dialog.showModal();
  }
  function thumbnail(item) {
    const alt=`${item.title}的${imageKind(item)}`;
    const thumb=button(imageKind(item),null,'pc-thumb');
    const id=epoch;
    thumb.setAttribute('aria-label','查看'+alt);
    let pending;
    async function fetchImage(open) {
      try {
        pending??=api({op:'image',...identity(item)});
        const {image}=await pending;
        if(!alive(id) || !thumb.isConnected)return;
        if(!image)throw Error('图片已变动，请重新打开。');
        const img=node('img');img.alt=alt;img.src=image;
        thumb.replaceChildren(img);
        if(open)enlarge(image,alt);
      }catch(e){
        pending=null;
        if(alive(id) && thumb.isConnected){thumb.textContent='重试';if(open)notify(errorText(e));}
      }
    }
    thumb.onclick=()=>fetchImage(true);
    if(typeof IntersectionObserver==='function') {
      observer??=new IntersectionObserver((entries,self)=>{
        for(const entry of entries) if(entry.isIntersecting){self.unobserve(entry.target);entry.target.loadPreview();}
      });
      thumb.loadPreview=()=>{if(alive(id) && thumb.isConnected)fetchImage(false);};
      observer.observe(thumb);
    }
    return thumb;
  }
  function list(items) {
    const input=node('input');input.type='search';input.value=query;input.placeholder='搜索标题或原文';
    input.setAttribute('aria-label',input.placeholder);
    const filter=node('select');filter.setAttribute('aria-label','提示词范围');
    for(const [value,name] of [['all','全部'],['mine','我的'],['public','公共']]) {
      const opt=node('option',name);opt.value=value;filter.append(opt);
    }
    filter.value=scope;
    const counter=node('small'),results=node('div');
    page(row(node('h2','完整提示词'),counter,button('收藏提示词',()=>editor(),'primary')),
      row(filter,input,button('模拟右键收录',()=>editor(null,true))),results);
    function search(){
      observer?.disconnect();
      query=input.value;scope=filter.value;
      const rows=findPrompts(items,scope,query);
      counter.textContent=`${rows.length} 条`;
      results.replaceChildren();
      if(!rows.length)results.append(node('p',items.length?'没有匹配的提示词，请更换搜索内容或范围。':'粘贴一段提示词就可以收藏，不需要先拆词。'));
      for(const item of rows) {
        const entry=node('div','','pc-entry');
        const open=button('',()=>run(active=>detail(item,active)),'pc-open');
        const heading=node('span','','row');heading.append(node('strong',item.title));
        if(item.done) heading.append(node('span','✓ 已整理','pc-done'));
        open.append(heading,node('span',item.text.slice(0,240),'pc-snippet'),node('small',`${scopeName(item)} · ${item.origin}${item.hasImage?' · '+imageKind(item):''}`));
        entry.append(open);if(item.hasImage)entry.append(thumbnail(item));
        results.append(entry);
      }
    }
    filter.onchange=input.oninput=search;search();
  }
  function editor(item=null,quick=false) {
    const title=node('input'),text=node('textarea');
    title.value=item?.title??''; title.placeholder=item?'请填写标题':'留空时用正文开头';title.maxLength=120;
    text.value=item?.text??'';text.placeholder='在这里粘贴原文';text.rows=6;text.readOnly=!!item;
    const form=node('form');form.autocomplete='off';
    form.append(node('h2',item?'编辑收藏信息':quick?'模拟网页右键收录':'收藏完整提示词'));
    if(!quick)form.append(field(item?'标题':'标题（选填）',title));
    else form.append(node('p','粘贴模拟选区，点击收录即完成。不会读取网页，也不会自动分析。'));
    form.append(field(item?'原始提示词（只读）':quick?'模拟选区':'提示词正文',text));
    let image,processing=false;
    const save=node('button',item?'保存信息':quick?'收录到词库':'收藏','primary');save.type='submit';
    const cancel=button('取消',()=>item?run(active=>detail(item,active)):home());
    if(!quick) {
      const area=node('div','','pc-upload'),preview=node('div','','row');
      const chooser=node('input');chooser.type='file';chooser.accept='image/jpeg,image/png,image/webp';chooser.hidden=true;
      const choose=button('',()=>chooser.click());
      const render=()=>{
        const attached=image || (image===undefined && item?.hasImage);
        choose.textContent=(attached?'更换':'添加')+imageKind(item??{});
        preview.replaceChildren();
        if(!attached)return;
        if(image){
          const thumb=button('',()=>enlarge(image,'待保存的预览图'),'pc-thumb');
          const img=node('img');img.src=image;img.alt='待保存的预览图';thumb.append(img);
          preview.append(thumb,node('small',`压缩后约 ${Math.ceil(image.length*.75/1024)} KB`));
        }else preview.append(thumbnail(item));
        preview.append(button('移除图片',()=>{image=null;render();}));
      };
      async function input(files) {
        if(processing || busy || !form.isConnected)return;
        if(files.length!==1)return notify('一次只能选择一张图。');
        processing=save.disabled=area.inert=true;
        notify('正在本机压缩预览图…');
        const id=epoch;
        try {
          const url=await compressImage(files[0]);
          if(!alive(id)||!form.isConnected)return;
          image=url;notify('');render();
        } catch(e){if(alive(id)&&form.isConnected)notify(errorText(e));}
        finally {processing=save.disabled=area.inert=false;chooser.value='';}
      }
      chooser.onchange=()=>{if(chooser.files.length)input(chooser.files);};
      form.ondragover=e=>e.preventDefault();
      form.ondrop=e=>{e.preventDefault();input(e.dataTransfer.files);};
      form.onpaste=e=>{
        const files=e.clipboardData?.files;
        if(!files?.length || (e.target===text && e.clipboardData.getData('text/plain')))return;
        e.preventDefault();input(files);
      };
      area.tabIndex=0;
      area.append(chooser,preview,row(choose,node('small','可选，支持粘贴、拖入或选择一张图')));
      render();form.append(area);
    }
    form.append(row(save,cancel));
    form.onsubmit=e=>{
      e.preventDefault();
      if(processing)return;
      if(!text.value.trim())return notify('请填写提示词正文。');
      if(item && !title.value.trim())return notify('请填写标题。');
      return run(async active=>{
        const attachment=image===undefined || (!item && !image)?{}:{image};
        const result=await api(item?{op:'metadata',...identity(item),title:title.value,...attachment}
          :{op:'favorite',title:title.value,text:text.value,quick,...attachment});
        if(!active())return;
        if(item) return detail(result.item,active,'已更新收藏信息，原文不变。');
        query='';scope='all';
        const {items}=await api({op:'prompts'});
        if(!active())return;
        list(items);
        notify(result.reused?'已收藏过相同原文，未重复新增。请在详情核对图片。':'已收藏到我的词库。');
      });
    };
    page(form);(item?title:text).focus();
  }

  async function detail(item,active,notice='') {
    const {record}=await api({op:'analysis',...identity(item)});
    if(!active())return;
    const heading=row(button('返回列表',()=>home()),node('small',`${scopeName(item)} · ${item.origin}`));
    if(record?.done)heading.append(node('strong','✓ 已整理','pc-done'));
    const original=node('p',item.text,'pc-original');
    const copy=button('复制全文',()=>run(async valid=>{
      try{await navigator.clipboard.writeText(item.text);if(valid())notify('已复制原文。');}
      catch{if(valid())notify('请选中原文手动复制。');}
    }));
    const actions=row(copy);
    if(savePlan){
      const pick=button('选段存为方案',()=>{
        if(!active()||busy)return;
        const range=document.getSelection();
        const selected=range&&original.contains(range.anchorNode)&&original.contains(range.focusNode)?range.toString():'';
        if(!selected.trim())return notify('先在上方原文中选中想保留的文字。');
        savePlan({title:item.title,text:selected});
      });
      pick.onmousedown=e=>e.preventDefault();actions.append(pick);
    }
    if(addMaterial) actions.append(quoteButton(()=>{
      if(active() && !busy) addMaterial({kind:'prompt',title:item.title,text:item.text});
    }));
    if(item.scope==='mine') {
      actions.append(button('编辑信息',()=>editor(item)));
      if(!item.alsoPublic)actions.append(button('投稿',()=>submission(item)));
      actions.append(button('删除',()=>run(async valid=>{
        if(!await confirm('只删除这份私人收藏？',[item.title,'不会删除公共版本。'])||!valid())return;
        await api({op:'delete',...identity(item)});
        if(!valid())return;
        const {items}=await api({op:'prompts'});
        if(valid()){list(items);notify('已删除，可在我的记录中撤销。');}
      })));
    }else actions.append(button('另存原文到我的',()=>run(async valid=>{
      const result=await api({op:'favorite',text:item.text,title:item.title});
      if(valid())await detail(result.item,valid,result.reused?'已找到相同的私人收藏。':'已另存原文，不复制图片。');
    })));
    const top=row(node('h2',item.title));
    if(item.hasImage)top.append(thumbnail(item),node('small',imageKind(item)));
    page(heading,top,original,actions);notify(notice);
    const open=()=>analysis(item,record);
    const analyze=()=>run(async valid=>{
      if(record && (!await confirm('重新分析这段原文？',['将替换上次的分析结果与选择，已收藏的小词不变。本次为模拟，不调用模型。'])||!valid()))return;
      const next=await api({op:'analyze',...identity(item),...(record?{revision:record.revision,confirmed:true}:{})});
      if(valid())analysis(item,next.record);
    });
    if(record) host.append(node('p',summary(record),'pc-summary'),row(button(record.done?'查看整理结果':'继续整理',open,'primary'),button('重新分析',analyze)));
    else host.append(button('分析拆词',analyze,'primary'));
    host.append(node('p','拆词仅模拟流程，不会改动原文或调用模型。','pc-tip'));
  }

  function submission(item) {
    const share=node('input');share.type='checkbox';
    const cancel=()=>run(valid=>detail(item,valid));
    page(node('h2','向公共词库投稿'),node('p',item.title),node('p',item.text,'pc-original'));
    if(item.hasImage){
      const label=node('label','','row');label.append(share,'同时提交这张图片，授权审核和公开展示',thumbnail(item));
      host.append(label);
    }
    host.append(row(button('提交副本',()=>run(async valid=>{
      const shareImage=item.hasImage && share.checked;
      if(!await confirm('确认投稿？',[item.title,shareImage?'包含原文及图片。':'仅提交原文，不含图片或整理记录。'])||!valid())return;
      await api({op:'submit',...identity(item),shareImage:!!shareImage});
      if(valid())await detail(item,valid,'已提交副本。');
    }),'primary'),button('取消',cancel)));
  }

  function summary(r) {
    const omitted=r.terms.length-r.added-r.reused;
    return `${stamp(r.at)} · 提取 ${r.terms.length} 个\n新增 ${r.added} · 复用 ${r.reused} · 未收录 ${omitted}`;
  }

  function analysis(item,record) {
    const update=next=>analysis(item,next);
    const back=()=>run(active=>detail(item,active));
    const source=node('details');source.append(node('summary','查看原文'),node('p',item.text));
    const title=row(button('返回详情',back),node('h2',item.title));
    if(record.done)title.append(node('strong','✓ 已整理','pc-done'));
    page(title,source,node('p',summary(record),'pc-summary'),node('small','演练中的提取与推荐为模拟结果；收录前请核对原句。'));
    if(!record.terms.length) host.append(node('p','没有匹配到演练词。可以直接完成整理，原文仍可使用。'));
    const pending=selected(record).map(t=>t.key);
    function choose(keys) {
      return run(async active=>{
        try {
          const next=await api({op:'selection',...identity(item),revision:record.revision,selected:keys});
          if(active())update(next.record);
        }catch(e){if(active())update(record);throw e;}
      });
    }
    const available=record.terms.filter(selectable);
    if(!record.done && available.length)host.append(row(button('全选',()=>choose(available.map(t=>t.key))),button('取消全选',()=>choose([])),
      button('恢复推荐',()=>choose(available.filter(t=>t.status==='推荐').map(t=>t.key)))));
    for(const term of record.terms){
      const section=node('article');
      const label=node('label','','row');
      if(!record.done && selectable(term)) {
        const box=node('input');box.type='checkbox';box.checked=!!term.selected;
        box.onchange=()=>choose(box.checked?[...pending,term.key]:pending.filter(k=>k!==term.key));
        label.append(box);
      }
      label.append(node('strong',term.title),node('small',`${term.browseCategory} · ${term.status}`));
      section.append(label,node('p',term.text));
      const info=node('details');info.append(node('summary',term.match?'查看来源与词库内容':'查看来源与视觉职责'),node('p',`来源：${term.excerpt||term.text}\n视觉职责：${term.visualRole}`));
      if(term.match)info.append(node('p',`${term.match.scope==='mine'?'我的':'公共'}：${term.match.title}\n${term.match.text}`));
      section.append(info);host.append(section);
    }
    if(!record.done){
      const save=()=>run(async active=>{
        const finished=await collectSelection({item,record,api,confirm,active,update});
        if(active()) notify(finished?'已整理。小词只保存在私人词库。':'已保留当前进度，可稍后继续。');
      });
      host.append(button(pending.length?`收录选中的 ${pending.length} 个小词`:'不新增，完成整理',save,'primary pc-collect'));
    }else host.append(button('返回详情',back));
  }
  return {mount,unmount,clear};
}
