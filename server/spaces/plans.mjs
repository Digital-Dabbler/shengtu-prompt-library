// 演练旧数据在入口转换一次，实际固定正文不再随素材变化。
const axes=['d4','d1','d2','d3','d5'];
function required(text) {
  if(typeof text!=='string'||!text.trim()) throw Error('旧方案缺少内容或引用已失效，未导入');
  return text;
}

export function legacyPlan(old,terms=[]) {
  const recipe=Array.isArray(old.termIds)||Array.isArray(old.items);
  const values=recipe?old.styleSnapshot?.values:old;
  const styleText=values?axes.map(ax=>required(values[ax]??values[ax.toUpperCase()])).join(', '):'';
  const parts=styleText?[styleText]:[];
  if(recipe){
    const words=new Map(terms.map(t=>[t.id,t.prompt]));
    const items=old.items?.length?old.items:old.termIds.map(id=>({kind:'term',id}));
    for(const item of items){
      if(item.kind!=='free'&&item.kind!=='term') throw Error('旧配方包含未知类型，未导入');
      parts.push(required(item.kind==='free'?item.text:words.get(item.id)));
    }
  }
  return {kind:'plan',title:required(old.displayName),text:required(parts.join(', ')),
    avoid:old.avoid??'',usage:old.sceneRelation??'',styleText};
}

// 只允许显式的公开文字字段。封面、来源和引用快照不作为公共数据。
export function planFields(item,previous) {
  if(item.kind!=='plan') return {};
  const fields={};
  for(const key of ['avoid','usage','styleText']) {
    const value=item[key]===undefined?(previous?.[key]??''):item[key];
    if(typeof value!=='string'||value.length>20000) throw Error('方案说明、限制或风格内容无效');
    fields[key]=value;
  }
  return fields;
}

// 只用于个人方案。审核、投稿及公共副本仍只调用 planFields。
export function privatePlanFields(item,previous) {
  const fields=planFields(item,previous);
  if(item.kind!=='plan') return fields;
  for(const key of ['planSources','relatedTerms']) {
    const value=item[key]===undefined?previous?.[key]:item[key];
    if(value===undefined) continue;
    if(typeof value!=='string'||value.length>20000) throw Error('方案来源或关联小词无效');
    fields[key]=value;
  }
  return fields;
}
