import {imageSize} from './prompts.mjs';

// 限制整个封面字符串的大小，而不仅仅是图片解码后的大小。
export async function planCover(file,decode=f=>createImageBitmap(f),makeCanvas=()=>document.createElement('canvas')) {
  if(!['image/jpeg','image/webp','image/png'].includes(file?.type) || !(file.size>0 && file.size<=24*1024*1024)) {
    throw Error('请选择不超过 24 MB 的 JPEG、PNG 或 WebP 图片。');
  }
  const bitmap=await decode(file).catch(()=>{throw Error('未能打开图片，请重新选择。');});
  try {
    const [w,h]=imageSize(bitmap.width,bitmap.height);
    const canvas=makeCanvas();
    for(const scale of [.75,.6,.45,.3]) {
      canvas.width=Math.max(1,Math.round(w*scale));
      canvas.height=Math.max(1,Math.round(h*scale));
      const ctx=canvas.getContext('2d');
      if(!ctx) throw Error('当前浏览器不能压缩图片，可先不添加封面。');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const result=canvas.toDataURL('image/jpeg',.8);
      if(result.startsWith('data:image/jpeg;base64,') && result.length<150000) return result;
    }
    throw Error('无法生成小于 150 KB 的封面，请换一张图片。');
  } finally {bitmap.close();}
}

let active;
export function closePlan(){
  const dialog=active;
  active=null;
  if(dialog?.open) dialog.close();
  dialog?.remove();
}

function el(tag,text='') {
  const node=document.createElement(tag);
  node.textContent=text;
  return node;
}

export function openPlan({api,initial={},onSaved}) {
  closePlan();
  const dialog=active=el('dialog');
  const editing=initial.scope==='mine';
  const heading=editing?'编辑我的方案':initial.scope==='public'?'另存为私人方案':initial.text?'保存为方案':'新建方案';
  dialog.setAttribute('aria-label',heading);
  const form=el('form'),fields=el('fieldset');
  form.autocomplete='off';
  form.append(el('h2',heading),el('small','固定内容将按原文和顺序保留。只保存到我的方案。'),fields);
  if(editing&&initial.refs?.length){
    fields.append(el('p','旧方案仍引用下列小词。请核对当前词文，把需要的内容放进固定正文，保存后解除编号依赖。'));
    for(const term of initial.legacyTerms??[])fields.append(el('p',`${term.title}：${term.text}`));
    const label=el('label'),box=el('input');box.type='checkbox';box.required=true;
    label.append(box,' 我会核对下方正文，保存后以它为准');fields.append(label);
  }
  const inputs={};
  for(const [key,label,maxLength] of [['title','方案名称',120],['text','固定内容',20000],['avoid','避免出现（选填）',2000],['usage','使用说明（选填）',2000]]) {
    const wrapper=el('label',label);
    const input=inputs[key]=el(key==='title'?'input':'textarea');
    input.name=key;input.maxLength=maxLength;input.value=initial[key]??'';
    input.required=key==='title'||key==='text';
    if(key==='text')input.rows=5;
    wrapper.append(input);fields.append(wrapper);
  }
  const file=el('input'),label=el('label','效果封面（选填）');
  file.type='file';file.accept='image/png,image/jpeg,image/webp';
  label.append(file);
  const preview=el('img'),remove=el('button','移除封面');
  preview.width=128;preview.alt='当前方案的效果封面';remove.type='button';
  fields.append(label,preview,remove);
  const error=el('p'),actions=el('div'),cancel=el('button','取消'),save=el('button',editing?'保存修改':'保存方案');
  error.setAttribute('role','status');actions.className='row';save.className='primary';
  cancel.type='button';save.type='submit';actions.append(save,cancel);form.append(error,actions);
  let cover='',saving=false,processing=false;
  function showCover(value){
    cover=value;
    remove.hidden=preview.hidden=!cover;
    if(cover)preview.src=cover;
    else preview.removeAttribute?.('src');
  }
  if(initial.cover && !initial.cover.startsWith('data:image/jpeg;base64,')) throw Error('封面格式无效。');
  showCover(initial.cover||'');
  remove.onclick=()=>{showCover('');file.value='';error.textContent='';};
  file.onchange=async()=>{
    if(!file.files[0] || saving || processing)return;
    processing=remove.disabled=file.disabled=save.disabled=true;
    error.textContent='正在本机压缩封面…';
    try {
      const next=await planCover(file.files[0]);
      if(active===dialog){showCover(next);error.textContent='';}
    }catch(e){error.textContent=e.message;}
    finally{file.value='';processing=remove.disabled=file.disabled=save.disabled=false;}
  };
  cancel.onclick=()=>{if(!saving && active===dialog)closePlan();};
  dialog.oncancel=e=>{e.preventDefault();cancel.onclick();};
  dialog.onclose=()=>{if(active===dialog)closePlan();};
  form.onsubmit=async event=>{
    event.preventDefault();
    if(processing||saving||active!==dialog)return;
    const item={kind:'plan',cover,styleText:initial.styleText??''};
    for(const [key,input] of Object.entries(inputs)) {
      // 文本框会把 CRLF 规范成 LF，未修改的字段须保留原有换行。
      const original=initial[key]??'';
      item[key]=original.replace(/\r\n?/g,'\n')===input.value?original:input.value;
    }
    item.title=item.title.trim();
    if(!item.title || !item.text.trim()) {error.textContent='请填写名称和固定内容。';return;}
    if(editing)Object.assign(item,{id:initial.id,version:initial.version});
    if(editing&&initial.refs?.length){
      item.frozen=true;item.refVersions=(initial.legacyTerms??[]).map(x=>x.version);
    }
    saving=fields.disabled=save.disabled=cancel.disabled=true;
    error.textContent='正在保存…';
    let result;
    try {result=await api({op:'save',items:[item]});}
    catch(e){
      error.textContent=e instanceof TypeError?'连接中断，请核对方案列表。':e.message;
      saving=fields.disabled=save.disabled=cancel.disabled=false;
      return;
    }
    if(active!==dialog)return;
    closePlan();onSaved?.(result);
  };
  dialog.append(form);document.body.append(dialog);dialog.showModal();inputs.title.focus();
  return dialog;
}
