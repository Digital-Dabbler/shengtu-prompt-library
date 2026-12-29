import {suggest} from './suggest.mjs';
// 仅当前登录页持有草稿。任何内容变化都会使在途结果失效，包括切走再切回。
export function materialText(m){return m.avoid?`${m.text}\n避免：${m.avoid}`:m.text;}
export function studio(api,compose,dismissed=[]) {
  const threads=[];
  let current, revision=0;
  function invalidate(){revision++;if(current) current.busy=false;}
  function open(index=threads.length){
    invalidate();
    if(index===threads.length) threads.push({input:'',materials:[],cards:[],selected:null,busy:false});
    current=threads[index];
  }
  open();
  function append(card){
    current.selected=current.cards.push(card)-1;
  }
  return {
    threads,open,invalidate,get current(){return current;},
    clear(){threads.length=0;dismissed.length=0;open();},
    dismiss(){if(current.tip)dismissed.push(current.tip.key);current.tip=null;},
    type(text){invalidate();current.input=text;},
    add({title,text,kind,avoid='',usage=''}){
      if(!text.trim()||current.materials.some(m=>m.text===text&&m.kind===kind&&(m.avoid||'')===avoid))return false;
      invalidate();current.materials.push(kind==='plan'?{title,text,kind,avoid,usage}:{title,text,kind});return true;
    },
    remove(index){invalidate();current.materials.splice(index,1);},
    expand(){
      invalidate();
      const words=current.materials.map(materialText).join(current.materials.some(m=>m.kind==='plan')?'\n':'，');
      current.input=[current.input,words].filter(Boolean).join('\n');current.materials=[];
    },
    select(index){invalidate();current.selected=index;current.tip=null;},
    begin(index){invalidate();current.editing={index,text:current.cards[index].text};},
    edit(index,text,plans=[]){
      if(!text.trim())throw Error('请填写提示词。');
      current.editing=null;current.tip=null;
      invalidate();append({text,plans,note:'手动编辑',parent:index,sources:['手动修改，未重新核对来源。']});
    },
    async send(decide){
      const {input,materials,selected,cards,busy}=current;
      if(busy)return false;
      if(current.editing)throw Error('请先完成编辑。');
      if(!input.trim()&&!materials.length)throw Error('请描述想法或添加素材。');
      const ticket=++revision;
      current.busy=true;
      try{
        const {items}=await api({op:'list',scope:'all'});
        if(ticket!==revision)return false;
        const args={input,materials,base:cards[selected]??null,items};
        const manual=/(?:保存|存为|存成|提取|整理).*方案|提取.*光影/.test(input);
        if(args.base&&!materials.length&&(manual||/满意|不错|喜欢|很好|不行|以后|好看|对了/.test(input))&&!/换成|换为|调整|改成|修改|增加|加强|改为/.test(input)){
          const tip=suggest({input,items,cards:[...cards.slice(0,selected),args.base],dismissed,manual});
          if(!tip&&manual)throw Error('没有匹配的片段，请点「存为方案」手动选取。');
          current.tip=tip;current.input='';return true;
        }
        const decisions=[];
        let result=compose(args,decisions);
        while(result.conflict){
          if(!decide||decisions.length>=64)throw Error('请先核对冲突，或减少叠加的方案。');
          const action=await decide(result.conflict);
          if(ticket!==revision||!['replace','keep'].includes(action))return false;
          decisions.push(action);result=compose(args,decisions);
        }
        const results=Array.isArray(result)?result:result.cards;
        for(const [i,card] of results.entries())append({...card,parent:selected,request:i?'':input,attachments:i?[]:materials});
        current.tip=suggest({input,items,cards,dismissed,manual});
        current.input='';current.materials=[];
        return true;
      }catch(error){if(ticket!==revision)return false;throw error;}
      finally{if(ticket===revision)current.busy=false;}
    },
  };
}
