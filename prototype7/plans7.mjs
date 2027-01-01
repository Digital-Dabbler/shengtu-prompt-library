import {openPlan,closePlan} from '../shared/plan-editor.mjs';

export function fromSelection(items){
  return {text:items.map(m=>m.text).join('\n'),
    avoid:items.map(m=>m.avoid).filter(Boolean).join('、'),usage:items.map(m=>m.usage).filter(Boolean).join('\n')};
}
export function styleOnly(row){
  return {kind:'plan',id:row.id+':style',title:row.title+'（仅风格）',text:row.raw.styleText};
}
export function excerpt(row,selected){
  return {text:selected?.trim()&&row.text.includes(selected)?selected:row.text};
}

export function planTools(ctx){
  let cancel;
  function close(){cancel?.();closePlan();}
  function ask(title,message,choices,value){
    close();
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');dialog.className='dk-dialog';
      dialog.setAttribute('aria-label',title);
      dialog.innerHTML=`<h2>${ctx.esc(title)}</h2><p>${ctx.esc(message)}</p>`;
      let field;
      if(value!==undefined){
        field=document.createElement('textarea');field.rows=5;field.maxLength=1000;
        field.value=value;field.setAttribute('aria-label',title);dialog.append(field);
      }
      const actions=document.createElement('div');actions.className='row';
      function finish(result){cancel=null;dialog.close();dialog.remove();resolve(result);}
      cancel=()=>finish(null);
      for(const [key,label] of [...choices,[null,'取消']]){
        const b=document.createElement('button');b.textContent=label;
        b.onclick=()=>finish(key&&field?field.value:key);actions.append(b);
      }
      dialog.oncancel=e=>{e.preventDefault();finish(null);};
      dialog.append(actions);document.body.append(dialog);dialog.showModal();
    });
  }
  function edit(initial={},done,onCreated){
    close();const epoch=ctx.epoch();
    const dialog=openPlan({initial,api:body=>{
      if(epoch!==ctx.epoch())throw Error('资源库已切换，请重新打开方案。');
      return ctx.api(body,{quiet:!!onCreated});
    },onSaved:async result=>{
      if(epoch!==ctx.epoch())return;
      done?.();
      try{await ctx.refresh();if(epoch===ctx.epoch())onCreated?.(result.items[0].id,result);}
      catch{if(epoch===ctx.epoch())ctx.toast('方案已保存，列表刷新失败，请刷新页面核对。');}
    }});
    if(initial.hasVersions&&ctx.versions){
      const button=document.createElement('button');button.type='button';button.textContent='历史版本';
      button.onclick=()=>ctx.versions(initial,close);
      dialog.querySelector('fieldset').prepend(button);
    }
  }
  async function preference(){
    const epoch=ctx.epoch(),result=await ctx.api({op:'readPreference'});
    if(epoch!==ctx.epoch())return;
    const text=await ask('我的创作偏好',ctx.live?'本库仅自己可见。保存偏好不会调用模型。':'本库仅自己可见。模拟演练只保存偏好，不调用模型。',[['save','保存偏好']],result.preference||'');
    if(epoch!==ctx.epoch()||text===null)return;
    await ctx.api({op:'preference',text});if(epoch===ctx.epoch())ctx.toast('创作偏好已保存');
  }
  return {close,edit,preference,fromSelection,
    decide:conflict=>ask('固定内容冲突',conflict.message+' 原件不变。',[
      ['keep','保持原方案'],['replace','仅本次替换'],['fork','替换并另存新方案']]),
    release:titles=>ask('本次解除固定保护？',titles.join('、')+' 已手动改动，其他完整方案仍受保护。',[['release','确认手改']])};
}
