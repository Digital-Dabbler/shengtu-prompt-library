import {studio,materialText} from './studio.mjs';
import {quoteButton} from './prompts.mjs';
import {protectedCompose,editedPlans} from './protect.mjs';
import {suggest} from './suggest.mjs';

export function workshop({api,el,button,badge,savePlan,confirm,dismissed}) {
  const s=studio(api,protectedCompose,dismissed);
  const row=(...children)=>{const r=el('div','','row');r.append(...children);return r;};
  const count=()=>{badge.textContent=s.current.materials.length?` (${s.current.materials.length})`:'';};
  let host,epoch=0,cancelConflict;
  function unmount(){cancelConflict?.();epoch++;s.invalidate();host=null;}
  function decide(conflict){
    return new Promise(resolve=>{
      const dialog=el('dialog');dialog.setAttribute('aria-label','方案冲突');
      function finish(value){cancelConflict=null;dialog.close();dialog.remove();resolve(value);}
      cancelConflict=()=>finish(null);
      dialog.oncancel=e=>{e.preventDefault();finish(null);};
      dialog.append(el('h2','方案冲突'),el('p',conflict.message),el('small','仅修改当前草稿，原方案不变。'),row(
        button('仅本次替换',()=>finish('replace')),button('保持原方案',()=>finish('keep')),
        button('替换并另存新方案',()=>finish('fork')),button('取消',cancelConflict)));
      document.body.append(dialog);dialog.showModal();
    });
  }
  function render(message='',latest=false){
    const turn=++epoch, c=s.current;
    const alive=()=>turn===epoch;
    count();
    const picker=el('select');picker.setAttribute('aria-label','创作会话');
    s.threads.forEach((t,i)=>picker.add(new Option(`对话 ${i+1}　${(t.cards[0]?.request||t.input||'').slice(0,12)}`,i,false,t===c)));
    picker.onchange=()=>{s.open(picker.selectedIndex);render('',true);};
    const area=el('section','','wk');
    host.replaceChildren(area);
    area.append(row(picker,button('新对话',()=>{s.open();render();})),el('small','仅模拟回复。退出或刷新会清空对话，满意后请收藏。'));
    const log=el('div','','wk-log');
    const box=el('div','','wk-box');
    const info=el('p',message);info.setAttribute('role','status');
    const input=el('textarea');input.rows=3;input.value=c.input;input.placeholder='描述画面，或从词库添加素材';input.setAttribute('aria-label','创作要求或手动拼词');
    const tell=text=>{if(alive())info.textContent=text;};
    async function copy(text){
      if(!text.trim())return tell('还没有可复制的文字。');
      try{await navigator.clipboard.writeText(text);tell('已复制。');}
      catch{tell('复制不可用，请选中文字手动复制。');}
    }
    const send=button('发送',async()=>{
      if(!alive()||c.busy)return;
      send.disabled=true;tell('正在查找素材…');
      try{
        const forks=new Set(),included=[],count=c.cards.length;
        const ok=await s.send(async conflict=>{
          const choice=await decide(conflict);
          if(choice==='fork'){
            conflict.related.forEach(index=>forks.add(index));
            if(conflict.leftAvoid&&conflict.related.length===1)included.push(conflict.after);
            return 'replace';
          }
          return choice;
        });
        if(!alive())return;
        if(!ok)return tell('未生成新版本，草稿已保留。');
        render(c.cards.length===count&&!c.tip?'未改动当前版本。':'',true);
        if(forks.size){
          const {plans,planIndices}=c.cards.at(-1);
          const group=plans.filter((p,i)=>forks.has(planIndices[i]));
          savePlan({title:'衍生方案',text:[...group.map(p=>p.text),...included].join('\n'),avoid:group.map(p=>p.avoid).filter(Boolean).join('、'),usage:group.map(p=>p.usage).filter(Boolean).join('\n')});
        }
      }
      catch(e){tell(e instanceof TypeError?'模拟服务未响应，草稿已保留。':e.message);}
      finally{send.disabled=false;}
    });
    send.className='primary';
    input.oninput=()=>{s.type(input.value);send.disabled=false;tell('');};
    const examples=c.cards.length?['背景换成海边，其他不变','调整光影','把产品换成护肤品','这个光影不错，以后都用这种光影']:['夏日香水广告','高端珠宝摄影','中秋创意海报，给三个方向'];
    if(!c.cards.length)log.append(el('h2','想画什么？'));
    const suggestions=row(...examples.map(text=>button(text,()=>{
      input.value=[input.value,text].filter(Boolean).join('\n');input.oninput();input.focus();
    })));
    suggestions.classList.add('wk-examples');
    function card(item,i){
      const {request,attachments=[],note,text,parent,sources}=item;
      if(request||attachments.length)log.append(el('p',[request,...attachments.map(x=>`「${x.title}」`)].filter(Boolean).join(' '),'wk-user'));
      const block=el('section','','wk-result');
      const title=el('strong',`第 ${i+1} 版`+(parent==null?'':` · 来自第 ${parent+1} 版`));
      const body=el('p',text);
      const save=button('收藏',async()=>{
        if(!alive()||save.disabled)return;
        save.disabled=true;
        try{const result=await api({op:'favorite',text});tell(result.reused?'已收藏过相同原文。':'已存入我的完整提示词。');}
        catch(e){tell(e instanceof TypeError?'请检查服务并核对收藏结果。':e.message);}
        finally{save.disabled=false;}
      });
      const actions=row(button('复制',()=>copy(text)),button('编辑',()=>{
        s.begin(i);render();
      }),save,button(c.selected===i?'当前版本':'从这版继续',()=>{s.select(i);render(`已选第 ${i+1} 版。`,true);}));
      actions.append(button('存为方案',()=>{
        const draft=suggest({cards:[item],manual:true});
        savePlan(draft||{text});
      }));
      if(c.editing)actions.inert=true;
      const detail=el('details');detail.append(el('summary','查看来源'),...sources.map(x=>el('p',x)));
      block.append(title,body,actions,detail);log.append(el('p',note,'wk-note'),block);
      if(c.editing?.index===i){
        const field=el('textarea');field.rows=6;field.value=c.editing.text;field.setAttribute('aria-label','修改提示词');
        field.oninput=()=>{c.editing.text=field.value;};
        const controls=row(button('完成编辑',async()=>{
          if(!field.value.trim()){field.setCustomValidity('请填写提示词。');field.reportValidity();return;}
          const plans=editedPlans(item,field.value);
          const affected=(item.plans||[]).filter(x=>!plans.includes(x));
          if(affected.length&&(!await confirm('本次解除以下方案的固定保护？',[...affected.map(x=>x.title),'仅修改草稿，原件不变。其他完整方案仍受保护。'])||!alive()))return;
          s.edit(i,field.value,plans);render('已保留旧版，接下来基于手改版。',true);
        }),button('取消',()=>{c.editing=null;render('',true);}));
        body.replaceWith(field);actions.replaceWith(controls);box.inert=true;
      }
    }
    c.cards.forEach(card);
    if(c.tip&&!c.editing){
      const tip=c.tip,notice=el('section','','proposal');
      const done=()=>{if(alive()){s.dismiss();render('已保存到我的方案。',true);}};
      const controls=row(button('预览并保存',()=>savePlan(tip,done)),button('暂不需要',()=>{s.dismiss();render('',true);}));
      if(tip.existing)controls.prepend(quoteButton(()=>{s.add(tip.existing);s.dismiss();render('已引用到小库。',true);},'引用已有方案到小库'));
      notice.append(el('strong',tip.reason),el('p',tip.existing?materialText(tip.existing):tip.title),controls);log.append(notice);
    }
    log.append(suggestions);
    if(c.selected!==null)box.append(row(el('small',`基于第 ${c.selected+1} 版`),button('取消引用',()=>{s.select(null);render();})));
    for(const [i,m] of c.materials.entries()){
      const detail=el('details');detail.append(el('summary',(m.kind==='plan'?'固定 · ':'')+m.title),el('p',materialText(m)));
      box.append(row(detail,button('移除',()=>{s.remove(i);render();})));
    }
    const actions=row(button('复制输入',()=>copy(input.value)),send);
    if(c.materials.length)actions.prepend(button('展开为文字',()=>{s.expand();render('已转为普通文字，不再锁定，可手动编辑复制。');}));
    box.append(input,actions,info);area.append(log,box);
    if(c.editing){suggestions.inert=true;log.querySelector('textarea').focus();}
    else if(latest)log.scrollTop=log.scrollHeight;
  }
  return {
    mount(node){host=node;render('',true);},unmount,
    clear(){unmount();s.clear();count();},
    add(item){const added=s.add(item);count();return added;},
  };
}
