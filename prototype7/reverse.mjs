// 只有演练数据；用户图片只在本页缩放预览，不上传、不识图。
const examples = [
  ['黑金香水', '一只琥珀色玻璃香水瓶立在深黑镜面上。金色窄光从右后方掠过，沿瓶肩和瓶盖描出纤细的亮边。正面保留暗部层次，瓶底有一小片柔和倒影。竖幅商业静物摄影，背景纯净，画面上方留白。',
    [['金色轮廓光','金色窄光从右后方勾勒主体边缘'],['琥珀玻璃','通透的琥珀色玻璃，边缘折射出暖色高光'],['镜面倒影','深黑镜面映出柔和、微弱的倒影']]],
  ['雾山', '远山在晨雾里层层退远，近处山脊呈深青色，远处只见淡灰的峰顶。云海横穿山腰，天光从雾后透出。用长焦压缩山峰之间的距离，柔和低饱和色调，呈现水墨般的宁静。',
    [['空气透视','越远的山峰颜色越浅，轮廓越柔和'],['雾中漫射光','清晨的天光穿过薄雾，阴影柔和'],['长焦压缩','长焦视角压缩前后景的距离，保留层叠的轮廓']]],
  ['海边','俯瞰一片清透的海湾，弧形海岸线斜穿画面。浅绿色海水逐渐过渡到深蓝，细碎白浪在沙滩上留下一道道泡沫。午后阳光洒在水面，细小亮点随波纹闪动。清爽的旅行摄影，构图开阔。',
    [['弧线构图','自然的弧线斜穿画面，引导视线延伸'],['海水渐变','近岸浅绿逐步过渡至远处深蓝'],['水面碎光','细碎的阳光高光随水面波纹闪动']]],
].map(([title,text,terms],i)=>({title,text,terms,img:`./art/${i+1}.svg`}));

async function preview(file,doc) {
  const bmp=await createImageBitmap(file);
  try {
    const canvas=doc.createElement('canvas');
    const scale=Math.min(1,1280/Math.max(bmp.width,bmp.height));
    canvas.width=Math.max(1,Math.round(bmp.width*scale));
    canvas.height=Math.max(1,Math.round(bmp.height*scale));
    const g=canvas.getContext('2d');
    g.fillStyle='#fff'; g.fillRect(0,0,canvas.width,canvas.height);
    g.drawImage(bmp,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/jpeg',.84);
  } finally { bmp.close(); }
}

export function mountReverse(el,ctx) {
  const {icon,esc}=ctx;
  const history=[];
  const empty=()=>({title:'',text:'',source:null});
  let current, timer, generation=0, screen, error, draft, reading=false;
  function button(action,label,glyph='',index=0,cls='',disabled=false) {
    return `<button type="button" data-action="${action}" data-index="${index}" class="${cls}"${disabled?' disabled':''}>${glyph?icon(glyph):''}${label}</button>`;
  }
  const photo=x=>`<img src="${esc(x.img)}" alt="${esc(x.title)}">`;
  function home(){
    const image=draft.source;
    const area=image?`${button('zoom',photo(image),'',0,'rv-photo')}
      <div class="rv-bar"><small>${image.local?'本地图，仅本页预览':'示例图 · '+image.title}</small>${button('file','换图')}${button('remove','移除','close')}</div>`:
      button('file','<strong>添加图片（可选）</strong><small>点击、拖入或按 Ctrl + V 粘贴图片</small>','image',0,'rv-drop');
    return `<label class="rv-field">提示词<textarea name="text" rows="5" placeholder="粘贴或输入现成提示词，也可只添加图片进行反推">\n${esc(draft.text)}</textarea></label>
      <input name="title" type="text" aria-label="名称（选填）" maxlength="120" placeholder="名称（选填，默认使用正文开头）" value="${esc(draft.title)}">
      ${reading?'<p role="status">正在本机准备预览…</p>':area}
      <input type="file" hidden accept="image/png,image/jpeg,image/webp">
      <p class="rv-note">${image?.local?'本地图不上传、不识别。反推仅展示黑金香水预设。':'仅本页模拟。可直接收录图文，反推不覆盖原稿。'}</p>
      <div class="rv-actions">${button('infer','图片反推','image',0,'',!image||reading)}${button('collect','收录','inbox',0,'rv-primary',!draft.text.trim()||reading)}</div>
      <h3>示例图片</h3><small>无正文时点击体验模拟反推；有正文时只配图。</small><div class="rv-samples">${examples.map((x,i)=>button('sample',photo(x)+x.title,'',i)).join('')}</div>`;
  }
  function records(){
    return `<p class="rv-note">仅保留本次体验最近 12 条，切换账号或资源库后清空。</p>${history.map((x,i)=>
      button('resume',`${photo(x)}<span><strong>${esc(x.title)}</strong><small>${esc(x.text)}</small></span>继续`,'',i,'rv-record')).join('')||
      `<div class="rv-empty">还没有反推记录${button('new','去选择图片','image')}</div>`}`;
  }
  function result(x){
    return `<div class="rv-bar"><h3>完整提示词</h3>${button('edit',x.editing?'完成':'编辑',x.editing?'check':'edit')}</div>
      ${x.editing?`<textarea aria-label="编辑提示词" maxlength="3000" rows="7">${esc(x.text)}</textarea>`:`<p class="rv-text">${esc(x.text)}</p>`}
      <div class="rv-actions">${button('copy','复制','copy')}${button('save','收录','inbox',0,'rv-primary')}${ctx.referenceButton(x,true,'data-action')}</div>
      ${button('terms',`提取小词（${x.terms.length}）`,x.open?'up':'down',0,'rv-toggle')}
      ${x.open?`<small>来自原始示例，按需收录</small>${x.terms.map(([title,text],i)=>`<div class="rv-term"><span><strong>${title}</strong><small>${text}</small></span>${button('term','收录','inbox',i)}</div>`).join('')}`:''}`;
  }
  function content(){
    if(screen==='home') return home();
    if(screen==='history') return records();
    const loading=screen==='pending';
    return `${button('zoom',photo(current),'',0,'rv-photo')}
      <p class="rv-note">${current.local?'本地图仅作预览，文案采用黑金香水示例。':'模拟反推 · '+esc(current.title)}</p>
      ${loading?`<div class="rv-bar" role="status"><strong>正在模拟反推…</strong>${button('cancel','取消','stop')}</div><div class="rv-lines"><i></i><i></i><i></i></div>`:result(current)}`;
  }
  function render(next=screen){
    if(next!==screen) el.scrollTop=0;
    screen=next;
    const back=screen==='history';
    el.innerHTML=`<div class="rv-wrap"><div class="rv-bar"><h2>${back?'反推历史':screen==='home'?'收录提示词':'图片反推'}</h2>
      ${back?button('back','返回','back'):screen==='pending'?'':`${current?button('draft','返回收录','back'):''}${button('history','历史','history',0,'',reading)}`}</div>
      ${error?`<p role="alert">${error}</p>`:''}${content()}</div>`;
  }
  function reset(){
    clearTimeout(timer); generation++; current=null; error=''; history.length=0;draft=empty();reading=false;
    el.classList.remove('rv-over'); render('home');
  }
  function start(source){
    current={...source,title:draft.title.trim()||source.title,id:`reverse-${++generation}`}; error=''; render('pending');
    timer=setTimeout(()=>{
      history.unshift(current); history.splice(12); render('result');
    },1100);
  }
  async function upload(file){
    if(!file || screen!=='home') return;
    const key=++generation;reading=false;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)) error='请选择 JPG、PNG 或 WebP 图片。';
    else if(file.size>10*1024**2) error='图片过大，请选择 10 MB 以内的图片。';
    else {
      try {
        reading=true;error='';render();
        const img=await preview(file,el.ownerDocument);
        if(key===generation){
          reading=false;draft.source={...examples[0],img,title:'本地图',local:true};render();
        }
        return;
      } catch { if(key!==generation) return; reading=false; error='图片无法打开，请换一张图片重试。'; }
    }
    render();
  }
  function collect(write,...args){
    try { if(write(...args))return true; } catch(e) {
      if(e.message?.startsWith('正文已存在')){ctx.toast(e.message);return false;}
    }
    ctx.toast('未能收录，原稿已保留。');return false;
  }
  function saveDraft(){
    if(reading||!draft.text.trim())return;
    const name=draft.title.trim()||Array.from(draft.text.trim().replace(/\s+/gu,' ')).slice(0,28).join('');
    if(collect(ctx.save,name,draft.text,draft.source?.img)){
      draft=empty();error='';render();el.querySelector('textarea')?.focus();
    }
  }
  el.addEventListener('click',e=>{
    const target=e.target.closest('[data-action]'); if(!target) return;
    const {action,index}=target.dataset;
    const x=current;
    switch(action){
      case 'file': el.querySelector('input[type=file]').click(); return;
      case 'sample':
        generation++;reading=false;error='';draft.source=examples[index];
        if(draft.text.trim())render();else start(draft.source);
        return;
      case 'collect': saveDraft();return;
      case 'remove': draft.source=null;error='';render();return;
      case 'infer': if(!reading && draft.source)start(draft.source);return;
      case 'draft':case 'cancel': case 'new': clearTimeout(timer); current=null; error=''; render('home'); return;
      case 'history': generation++; error=''; render('history'); return;
      case 'back': render(x?'result':'home'); return;
      case 'resume': current=history[index]; render('result'); return;
      case 'zoom': ctx.zoom((x||draft.source).img); return;
      case 'terms': x.open=!x.open; render(); return;
      case 'term': collect(ctx.term,...x.terms[index]); return;
    }
    if(!x.text.trim()){ ctx.toast('请先填写提示词'); return; }
    if(action==='edit'){ x.editing=!x.editing; render(); el.querySelector('textarea')?.focus(); }
    if(action==='copy') ctx.copy(x.text);
    if(action==='save') collect(ctx.save,x.title,x.text,x.img);
    if(action==='add') ctx.add({id:x.id,title:x.title,text:x.text});
  });
  el.addEventListener('input',e=>{
    if(screen==='home') {
      if(e.target.name==='title')draft.title=e.target.value;
      if(e.target.name==='text'){
        draft.text=e.target.value;
        const collect=el.querySelector('[data-action="collect"]');
        if(collect)collect.disabled=reading||!draft.text.trim();
      }
    }else if(e.target.tagName==='TEXTAREA') {
      current.text=e.target.value;
      current.id=`reverse-${++generation}`;
    }
  });
  el.addEventListener('change',e=>{if(e.target.type==='file') upload(e.target.files[0]);});
  el.addEventListener('dragover',e=>{e.preventDefault(); if(screen==='home') el.classList.add('rv-over');});
  el.addEventListener('dragleave',e=>{if(!el.contains(e.relatedTarget)) el.classList.remove('rv-over');});
  el.addEventListener('drop',e=>{
    e.preventDefault(); el.classList.remove('rv-over'); upload(e.dataTransfer.files[0]);
  });
  function paste(e){
    if(screen!=='home'||!e.clipboardData.files.length) return;
    e.preventDefault(); return upload(e.clipboardData.files[0]);
  }
  el.addEventListener('paste',paste);
  el.ownerDocument.addEventListener('paste',e=>{
    if(!el.hidden && el.getClientRects().length && !el.contains(e.target) &&
      !e.target.closest('#dock,input,textarea,[contenteditable],dialog') && !el.ownerDocument.querySelector('dialog[open]')) paste(e);
  });
  reset();
  return {reset};
}
