// 只给整合演练加载。沿用第五轮会话规则；卡片序号映射回含检索、收录等消息的聊天记录。
import {studio} from '../extension/spaces/studio.mjs';
import {protectedCompose,editedPlans} from '../extension/spaces/protect.mjs';
import {suggest} from '../extension/spaces/suggest.mjs';

async function keyOf(tip){
  const buffer=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(tip.key));
  return Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');
}

export function createCreative(ctx,decide){
  const ignored=new Set();
  async function saveTerms(rows){
    const epoch=ctx.epoch();
    const {items:all}=await ctx.api({op:'list',scope:'all',cover:false});
    if(epoch!==ctx.epoch())return false;
    const seen=new Set(all.filter(x=>x.kind==='term').map(x=>x.text.trim()));
    const items=[];
    for(const [title,value] of rows){
      const text=value.trim();if(seen.has(text))continue;
      seen.add(text);items.push({kind:'term',title,text});
    }
    if(items.length){
      await ctx.api({op:'save',items});
      if(epoch!==ctx.epoch())return false;
      await ctx.refresh();
    }
    return epoch===ctx.epoch();
  }
  async function dismiss(tip){
    const epoch=ctx.epoch();ignored.add(tip.key);
    const [key,saved]=await Promise.all([keyOf(tip),ctx.preference('plans')]);
    if(epoch===ctx.epoch())await ctx.preference('plans',[...new Set([key,...(saved||[])])].slice(0,20));
  }
  async function respond(chat,token){
    const epoch=ctx.epoch(),valid=()=>chat.pending===token&&ctx.epoch()===epoch;
    const s=studio(body=>ctx.api({...body,cover:false}),protectedCompose);
    const cards=chat.messages.filter(m=>m.kind==='prompt');
    const selected=cards.indexOf(chat.messages[chat.selected]);
    const materials=token.items.slice();
    const reference=token.files.some(f=>f.url);
    if(reference)materials.push({kind:'term',title:'参考图（演练示例，未识别图片）',text:'柔和侧逆光从右后方照亮主体。'});
    Object.assign(s.current,{input:token.draft,materials,cards:[...cards],selected:selected<0?null:selected});
    const forks=new Set(),included=[];
    const sent=await s.send(async conflict=>{
      if(!valid())return null;
      const choice=await decide(conflict);
      if(choice!=='fork')return choice;
      conflict.related.forEach(i=>forks.add(i));
      if(conflict.leftAvoid&&conflict.related.length===1)included.push(conflict.after);
      return 'replace';
    });
    if(!valid()||!sent)return null;
    const out=s.current.cards.slice(cards.length).map(m=>({...m,kind:'prompt',
      parent:m.parent==null?null:chat.selected,note:[m.note,reference?'参考图仅用预设光影，未识别图片。':''].filter(Boolean).join(' ')}));
    if(!out.length)out.push({kind:'hint',text:'已保留当前版本。'});
    const last=out.at(-1),tip=s.current.tip;
    if(forks.size){
      const group=last.plans.filter((_,i)=>forks.has(last.planIndices[i]));
      last.fork={title:'衍生方案',text:[...group.map(p=>p.text),...included].join('\n'),
        avoid:group.map(p=>p.avoid).filter(Boolean).join('、'),usage:group.map(p=>p.usage).filter(Boolean).join('\n')};
    }
    if(tip){
      const manual=/(?:保存|存为|存成|提取|整理).*方案|提取.*光影/.test(token.draft);
      const [key,saved]=await Promise.all([keyOf(tip),ctx.preference('plans')]);
      if(manual||(!ignored.has(tip.key)&&!saved?.includes(key)))last.tip=tip;
    }
    return valid()?out:null;
  }
  return {respond,dismiss,saveTerms,editedPlans,extract:m=>suggest({cards:[m],manual:true})||{text:m.text}};
}
