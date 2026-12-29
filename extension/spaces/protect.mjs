import {compose} from './compose.mjs';

// 只在模拟环境识别明确词面冲突。固定块从不交给生成器重写。
const axes=[
  [/(?:深邃的|纯)?黑(?:色)?背景|黑底/,/(?:明亮通透的|纯)?白(?:色)?背景|白底/],
  [/透明玻璃/,/磨砂玻璃/],
  [/暖色调/,/冷色调/],
  [/低调布光/,/高调布光/],
  [/(?:男士|女士)?腕表/,/(?:一瓶)?(?:威士忌|香水|护肤品)/],
];
const backdrop=/背景(?:是|为|：)?(?:换成|改成|改为|换为)?(纯?[黑白]色?|海边|海岸|沙滩)/g;
const normalize=s=>s.replace(backdrop,'$1背景');
const positive=s=>s.split(/[，。；,;\n]/).filter(x=>!/不要|避免|不加|保留原|不使用|排除|其他不变|其它不变/.test(x)).join('，');
const parts=s=>s.split(/[，；、,;。\n]/).map(x=>x.trim()).filter(Boolean);
const fixed=p=>p.text+(p.avoid?`\n避免：${p.avoid}`:'');
function without(s,token){
  const at=s.indexOf(token);
  if(at<0)return s;
  const head=s.slice(0,at), tail=s.slice(at+token.length);
  if(!tail)return head.replace(/[，；、,;\n ]+$/,'');
  return head+tail.replace(/^[，；、,;\n ]+/,'');
}

export function editedPlans(base,text){
  return (base?.plans??[]).filter(p=>text.includes(fixed(p)));
}

// 先剥离已保护的原文；仅灵活部分参与下一轮修改。
function freeText(base){
  let text=base?.text??'';
  for(const p of [...(base?.plans??[])].reverse()){
    const block=fixed(p),at=text.lastIndexOf(block);
    if(at<0) throw Error('方案内容已有手改，请先确认要继续保留的方案。');
    text=text.slice(0,at)+text.slice(at+block.length);
  }
  return text.replace(/\n{2,}/g,'\n').trim();
}

function findConflict(left,right){
  for(const [a,b] of axes){
    const old=left.text.match(a)?.[0] || left.text.match(b)?.[0];
    if(!old) continue;
    const incoming=right.text.match(a.test(old)?b:a)?.[0];
    if(incoming) return {before:old,after:incoming};
  }
  const old=left.text.match(/(?:深邃的|纯)?[黑白]色?背景|[黑白]底|(?:海边|海岸|沙滩)背景/)?.[0];
  const next=right.text.match(/(?:深邃的|纯)?[黑白]色?背景|[黑白]底|(?:海边|海岸|沙滩)背景/)?.[0];
  if(old&&next&&/[黑白]/.test(old)!==/[黑白]/.test(next)) return {before:old,after:next};
  for(const token of parts(left.avoid||'')) {
    const literal=token==='过曝' && right.text.includes('过度曝光')?'过度曝光':token;
    if(right.text.includes(literal))return {before:token,after:literal,leftAvoid:true};
  }
  for(const token of parts(right.avoid||'')) if(left.text.includes(token))return {before:token,after:token,rightAvoid:true};
}

function resolve(plans,extras,decisions){
  let step=0;
  const all=[...plans,...extras];
  for(let j=1;j<all.length;j++){
    const right=all[j];
    const adopted=new Set();
    for(let i=0;i<Math.min(j,plans.length);i++){
      const left=all[i];
      for(;;){
        const clash=findConflict(left,right);
        if(!clash)break;
        const {before,after,leftAvoid,rightAvoid}=clash;
        const decision=decisions[step++];
        if(!['keep','replace'].includes(decision)){
          const message=`「${left.title}」固定了「${leftAvoid?'避免：':''}${before}」，与${j<plans.length?'方案「'+right.title+'」':'本次要求或素材'}的「${rightAvoid?'避免：':''}${after}」冲突。保留前者，还是本次采用后者？`;
          return {message,index:i,related:j<plans.length?[i,j]:[i],before,after,leftAvoid};
        }
        if(decision==='keep'){
          if(adopted.has(after))throw Error('同一要求与多套方案冲突，不能同时采用两种相反效果。请统一选择或移除一套方案。');
          const field=rightAvoid?'avoid':'text';
          right[field]=without(right[field],after);
        }else if(j>=plans.length && !leftAvoid){
          left.text=left.text.replaceAll(before,after);
          adopted.add(after);
        }else{
          const field=leftAvoid?'avoid':'text';
          left[field]=without(left[field],before);
        }
      }
    }
    for(const token of adopted)right.text=without(right.text,token);
  }
}

function flexible(base,text){
  const product=text.match(/(?:产品|主体)?(?:替换|换|改)(?:成|为)(一瓶威士忌|威士忌|护肤品|香水|腕表)/)?.[1];
  if(product){
    const next=base.replace(/(?:香水广告|高端珠宝摄影)/,'产品广告').replace(/(?:一只|一瓶|一块)?(?:透明玻璃|磨砂玻璃)?(?:男士|女士)?(?:香水瓶?|威士忌|护肤品瓶?|腕表|戒指)/,()=>product);
    base=next===base && !base.includes(product)?[base,product].filter(Boolean).join('\n'):next;
  }
  if(/调整光影|调整光线|修改光影/.test(text)){
    const lighting='左后方柔光，右侧轻微补光';
    base=base.match(/光影以[^，。\n]+/)?base.replace(/光影以[^，。\n]+/,lighting):[base,lighting].join('\n');
  }
  return base;
}

export function protectedCompose(args,decisions=[]){
  const {input='',materials=[],base}=args;
  const plans=structuredClone([...(base?.plans??[]),...materials.filter(m=>m.kind==='plan')]);
  if(!plans.length)return {cards:compose(args)};
  const selected=materials.filter(m=>m.kind!=='plan').map(m=>({...m}));
  const prior={text:freeText(base)};
  const intent={text:normalize(positive(input))};
  const conflict=resolve(plans,[prior,...selected,intent],decisions);
  if(conflict)return {conflict};
  const effective=plans.filter(p=>p.text.trim()||p.avoid?.trim());
  const changed=flexible(prior.text,intent.text);
  const additions=selected.map(x=>x.text);
  if(changed===prior.text){
    const body=intent.text.split('，').map(x=>x.trim().replace(/^(?:把)?(?:背景)?(?:换成|改成|换为|改为|加入|增加)|^把$/,'')).filter(x=>x && !effective.some(p=>p.text.includes(x))).join('，')
      .replace(/^夏日香水广告$/,'夏日香水广告，一只香水瓶立在浅水中的石台上，细微水珠沿瓶身滑落，瓶盖上方留白。')
      .replace(/^高端珠宝摄影$/,'高端珠宝摄影，铂金戒指侧立，焦点落在主石切面，戒圈弧线延伸至画面右侧。');
    if(body) additions.push(body);
  }
  const text=[changed,...additions,...effective.map(fixed)].filter(Boolean).join('\n');
  if(!text.trim())throw Error('请补充主体或选择一套方案。');
  return {cards:[{text,plans:effective,planIndices:effective.map(p=>plans.indexOf(p)),note:'固定内容按方案顺序保留，仅调整本次草稿。',
    sources:[...effective.map(p=>'方案：'+p.title),...selected.filter(x=>x.text).map(x=>'指定素材：'+x.title),'小库补充：主体与局部调整（模拟）']}]};
}
