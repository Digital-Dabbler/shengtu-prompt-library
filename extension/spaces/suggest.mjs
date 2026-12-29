// 仅供隔离演练：依据本会话最新正文提取片段，不请求模型，不写库，不判断生图效果。
const topics=[
  ['光影',/光影|光线|布光|逆光|侧光|补光|柔光|轮廓光|高光|窗光|反光|阴影|暗部|光点|反射|光比|光圈|半影|亮度|lighting|rim light|soft light/i],
  ['材质',/材质|质感|玻璃|黄铜|铜绿|金属|丝绒|拉丝|磨砂|纹理|表面|磨损|氧化|划痕|metal|glass/i],
  ['色彩',/色彩|配色|色调|色温|色相|饱和|冷暖|调色|黑金|靛蓝|palette|tones/i],
  ['构图',/构图|留白|机位|镜头|景深|平视|俯拍|特写|广角|微距|透视|composition|depth of field/i],
  ['笔触',/笔触|水彩|版画|平涂|套印|颗粒|纸纹|插画|排线|剪纸|watercolor|film grain/i],
  ['背景',/背景|底色|backdrop/i],
];
const split=text=>text.split(/[，,。；;！!？?\n]+/).map(s=>s.trim()).filter(Boolean);
const matching=text=>topics.filter(([,pattern])=>pattern.test(text)).map(([name])=>name);
const negative=/不(?:太|够|是很|怎么)?(?:满意|喜欢|合适|好|理想|行|对)|糟糕|太差|有问题|不好看/;
const positive=/满意|喜欢|不错|很好|很棒|好看|对了|理想|正合适|完美|挺好/;
const reuse=/以后.*(?:用|留|保存)|下次.*(?:用|留)|可以保留|常用|复用|保存为方案|存成方案/;
const compact=text=>text.toLowerCase().replace(/[\s，,。；;、：:]+/gu,'');

function extract(text) {
  const parts=new Map();
  for(let phrase of split(text.replace(/(?:^|[。；\n])\s*避免(?:出现)?[：:][^。；\n]+/g,'。'))) {
    if(/^(?:避免|不要|排除|禁止|不含|去掉|负面)/.test(phrase))continue;
    // 只截取实际出现的材质，不把产品主体、画面位置一起塞进固定内容。
    const surface=phrase.match(/(?:透明|磨砂|通透|半透明|有色)?玻璃|(?:拉丝|抛光)?金属|深色丝绒|黄铜/);
    if(/香水|护肤|瓶身|酒瓶|戒指|项链|腕表|产品|广告|表圈|压力表|白鹤|列车|人物|伞面|瓶盖|主石|珠宝|表盘|刻度盘|站台/.test(phrase)) {
      if(!surface)continue;
      phrase=surface[0];
    }
    const labels=matching(phrase);
    if(labels.length)parts.set(phrase,labels);
  }
  return parts;
}

function findPlan(items,text) {
  const key=compact(text);
  const plans=items.filter(x=>x.kind==='plan' && x.text?.trim());
  return plans.find(x=>compact(x.text)===key) ?? plans.find(x=>{
    const other=compact(x.text);
    return Math.min(other.length,key.length)>=6 && (other.includes(key)||key.includes(other));
  }) ?? null;
}

export function suggest({input='',cards=[],items=[],dismissed=[],manual=false,reverse=false}={}) {
  const last=cards.at(-1);
  if(!last?.text?.trim())return null;
  if(!manual && /不要保存|不要再提|不用保存|不用推荐|不想|暂不|别提醒|别推荐|别保存|不保存|不再用/.test(input))return null;
  const clauses=split(input.replace(/但是|但|不过|可是/g,'，'));
  const rejected=clauses.filter(x=>negative.test(x));
  const liked=clauses.filter(x=>!negative.test(x)&&(positive.test(x)||reuse.test(x)));
  const focus=new Set((manual&&!liked.length?clauses:liked).flatMap(matching));
  const excluded=new Set(rejected.flatMap(matching));
  if(!manual && rejected.length && !focus.size)return null;
  const parts=extract(last.text);
  let chosen=[...parts.keys()].filter(x=>{
    const labels=parts.get(x);
    if(focus.size && !focus.has('背景') && labels.includes('背景'))return false;
    return !labels.some(t=>excluded.has(t)) && (!focus.size||labels.some(t=>focus.has(t)));
  });
  let reason='根据当前提示词提取的候选搭配，请核对固定内容。';
  if(!manual && !reverse) {
    if(reuse.test(input) && liked.length) reason='你提到想留用这套效果，可以保存为方案。';
    else if(liked.length && (focus.size || cards.length>1)) reason='你认可的效果可以单独保留，以后换主体时复用。';
    else {
      // 同一底稿的连续改写、一次生成的多个方向，不等于跨作品重复使用。
      if(last.parent!=null || last.request==='')return null;
      const prior=cards.slice(0,-1).filter(x=>x.parent==null && x.request!=='' && x.text!==last.text);
      chosen=prior.map(x=>{
        const previous=extract(x.text);
        return chosen.filter(p=>previous.has(p));
      }).find(common=>common.length>=2)??[];
      reason='不同作品使用了相同的搭配，下次可以直接复用。';
    }
  }
  if(!chosen.length || (!manual && !focus.size && chosen.length<2))return null;
  const text=chosen.join('，');
  const labels=[...new Set(chosen.flatMap(x=>parts.get(x)))].filter(x=>!focus.size||focus.has(x));
  const avoid=focus.size?'':last.text.match(/(?:^|[。；\n])\s*避免(?:出现)?[：:]([^。；\n]+)/)?.[1]?.trim()??'';
  const key=JSON.stringify([compact(text),compact(avoid)]);
  if(!manual && dismissed.includes(key))return null;
  const existing=findPlan(items,text);
  if(existing) reason=`已有相近方案「${existing.title}」，可以先查看是否适合复用。`;
  const title=`${chosen[0].slice(0,12)} · ${labels.slice(0,2).join('与')}`;
  return {key,title,text,avoid,usage:'',reason,existing};
}
