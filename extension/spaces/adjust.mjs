// 演练只用可解释的预设；相同正文的判断与服务端共用，保留大小写和内部空格。
export function fingerprint({kind='term',text}) { return JSON.stringify([kind,text.trim()]); }

export function mark(terms,items) {
  const seen=new Map(), names=new Map();
  const remember=({title,text,scope})=>{
    const match={title,text,scope};
    const key=fingerprint(match);
    if(!seen.has(key)) seen.set(key,match);
    if(!names.has(title.trim())) names.set(title.trim(),match);
  };
  for(const item of items) if(item.kind==='term') remember(item);
  return terms.map(term=>{
    const same=seen.get(fingerprint(term));
    const match=same??names.get(term.title.trim());
    const status=same?'已有':match?'相似':term.recommended?'推荐':'可选';
    if(term.text.trim() && term.title.trim()) remember({...term,scope:'draft'});
    return {...term,status,match};
  });
}

const presets=[
  ['材质',/材质|金属|磨损|纹理|质感|纸纹|铜绿/,'表面纹理变化','表面细纹在凸起处逐渐变浅，凹陷处更密更深','材质','限定表面纹理的深浅分布'],
  ['镜头',/镜头|景深|机位|摄影/,'浅景深落焦','焦点落在主体边缘，远处轮廓逐层虚化','镜头','控制焦外模糊随距离的变化'],
  ['空间',/空间|层次|纵深/,'分层遮挡','前景局部遮挡中景，远处轮廓在间隙中露出','构图','利用遮挡分隔远近层次'],
  ['光影',/光线|光影|灯光|高光/,'明暗交界','受光面向背光面过渡时形成狭窄的半影','光线','控制明暗过渡宽度'],
  ['色彩',/色彩|颜色|色调/,'冷暖分离','高明度区域偏暖，阴影区域偏冷','色彩','控制亮暗区域的色温差'],
];

export function suggest(terms,instruction) {
  const changes=[];
  const named=terms.filter(x=>x.title.trim() && instruction.includes(x.title.trim()));
  for(const [topic,pattern,title,text,browseCategory,visualRole] of presets){
    const rows=(named.length?named:terms).filter(x=>x.topic===topic);
    if(named.length?!rows.length:!pattern.test(instruction)) continue;
    const first=rows[0];
    if(/移除|去掉|删除|不要/.test(instruction)) {
      for(const row of rows) changes.push({type:'移除',before:[row],after:null});
    } else if(/合并|太碎|整合/.test(instruction)) {
      const before=rows.slice(0,2);
      if(before.length===2) changes.push({type:'合并',before,after:{...first,title:`${topic}衔接`,
        text:before.map(x=>x.text).join('，'),visualRole:`协调${topic}细节之间的衔接`,selected:before.some(x=>x.selected)}});
    } else {
      const add=!first || /补充|新增|添加/.test(instruction);
      const next={topic,title,text,browseCategory,visualRole,recommended:true};
      if(topic==='材质' && (first?.key.startsWith('industrial-') || /金属|铜绿/.test(instruction))) {
        Object.assign(next,{title:'接缝氧化痕迹',text:'金属接缝处的铜绿从缝隙向外逐渐稀疏，边缘露出细碎的黄铜底色',visualRole:'限定氧化层沿接缝的分布梯度'});
      }
      if(terms.some(x=>x.text===next.text)) continue;
      changes.push({type:add?'新增':'修改',before:add?[]:[first],after:{...next,
        key:add?`new-${crypto.randomUUID()}`:first.key,selected:add?true:first.selected}});
    }
  }
  return structuredClone(changes);
}

export function accept(terms,changes) {
  const replacements=new Map(), extra=[];
  for(const {before,after} of changes){
    if(!before.length) extra.push(after);
    before.forEach((old,i)=>{
      const row=terms.find(x=>x.key===old.key);
      if(!row || replacements.has(old.key) || row.text!==old.text || row.title!==old.title)
        throw Error('原稿已变化，请重新提出调整要求。');
      replacements.set(old.key,i || !after ? null : {...after,selected:terms.some(x=>x.selected && before.some(y=>y.key===x.key))});
    });
  }
  return terms.map(x=>replacements.has(x.key)?replacements.get(x.key):x).filter(Boolean).concat(extra);
}

// 每个预设独立描述画面关系，不从勾选的小词拼接全文。
const scenes={
  industrial:{
    material:['铜绿沿着接缝蔓延，表圈被磨得发亮','接缝深处堆积着斑驳铜绿，常被摩擦的表圈边缘露出黄铜本色，细密划痕沿圆弧交错'],
    space:'前景表盘遮住部分弯管，远处管线在薄雾里逐层淡去。',
    short:[['老厂房的管道间','老厂管道间'],['一枚黄铜压力表占据画面右侧','黄铜压力表居右'],['红色指针指向右上方','红针斜指右上'],['左上方透进琥珀色窗光','左上洒入琥珀窗光']],
    english:'Close-up of a brass gauge on the right in an old factory pipe room. A red needle points up and right. Verdigris traces the seams; the worn rim gleams around an ivory dial behind aged glass. Amber window light from the upper left, bent pipes fading into deep teal shadows, wide frame.',
  },
  cinema:{
    material:['湿地上拉出破碎的长反光','石砖表面覆着薄薄的雨水，砖缝切断了沿站台延伸的细长倒影'],
    space:'近处伞沿遮住部分棚灯，远处的轨道与楼群逐层没入雨雾。',
    short:[['空旷的铁路站台','空旷站台'],['一位穿长外套的人撑着暗红色伞，背对镜头等车','长衣人背身撑暗红伞候车'],['远方列车亮起一对暖灯','远处列车双灯暖亮']],
    english:'A quiet, wide low-angle view of an empty railway platform on a rainy night. A lone figure in a long coat faces away under a dark red umbrella. Canopy lights recede to the right, broken reflections stretch across wet paving, and two warm train lights glow against buildings fading into blue mist.',
  },
  illustration:{
    material:['细碎颗粒','疏密不匀的纸纤维，墨色在纤维凸起处留下细碎露白'],
    space:'松枝与鹤翼一前一后，湖面隔开近岸与雾中渐淡的山脊。',
    short:[['一只白鹤展开双翼','白鹤展翼'],['松枝从左上方伸入','左上松枝探入'],['远山层层叠成蓝绿色剪影','远山叠成青绿剪影'],['浅色雾带横在山腰','淡雾缠山腰']],
    english:'A white crane glides past a vermilion sun toward the far shore. Pine branches enter from the upper left. Layers of blue-green mountains are crossed by pale mist. Crescent waves cradle broken golden reflections. Wide woodblock print, flat color, fine feather lines, slight misregistration and grain on warm white paper.',
  },
};

function materialTerms(draft) {
  const rows={
    industrial:[[1,'接缝聚集式氧化铜绿','不规则的青绿氧化层聚集在黄铜接缝深处'],[2,'金属边缘摩擦露底','凸起的金属棱边因长期摩擦露出黄铜本色'],[null,'细密使用划痕','细密浅划痕沿金属表圈弧线交错','限定使用划痕的走向']],
    cinema:[[9,'雨后石砖水膜','薄薄的雨水贴在石砖粗糙的表面，砖缝处略有积水']],
    illustration:[[3,'纸纤维露白','油墨在凸起的纸纤维处断开，露出细碎的纸底']],
  };
  return rows[draft.sample.id].flatMap(([index,title,text,role])=>{
    const key=`${draft.sample.id}-${index??'scratch'}`;
    const row=draft.terms.find(x=>x.key===key);
    if(draft.terms.some(x=>x.text===text)) return [];
    const base=row??draft.sample.terms[index]??{topic:'材质',browseCategory:'材质',visualRole:role,recommended:true,selected:true};
    return [{type:row?'修改':'新增',before:row?[row]:[],after:{...base,key,title,text,selected:row?.selected??true}}];
  });
}

export function propose(draft,q) {
  const {prompt,sample,terms}=draft,scene=scenes[sample.id];
  const wordsOnly=/只.{0,4}小词|合并|小词名|移除空间描述/.test(q) || (/小词/.test(q)&&!/提示词/.test(q));
  const promptOnly=/只.{0,6}提示词|精简|精炼|翻译|英文/.test(q) || (/提示词/.test(q)&&!/小词/.test(q));
  const remove=/移除|删掉|删除|去掉|不要/.test(q);
  if(/拆分|不要改|不要删|别改|不改|别动|保持不变/.test(q) || (wordsOnly && promptOnly)) return [];
  let before='',after='',words=[];
  if(wordsOnly) {
    if(/改名|名字|名称|小词名/.test(q)){
      const matches=terms.filter(x=>q.includes(x.title));
      const name=q.match(/改(?:名)?(?:为|成|叫)[「“]?([^」”。！？]+)[」”]?[。！？]?$/)?.[1]?.trim();
      if(matches.length!==1 || !name || [...name].length>24) return [];
      words=[{type:'修改',before:matches,after:{...matches[0],title:name}}];
    } else words=suggest(terms,q);
  } else if(/英文|翻译/.test(q)) {
    if(prompt!==sample.prompt || !/英/.test(q)) return [];
    before=prompt; after=scene.english;
  } else if(/精简|精炼|简短|缩短/.test(q)) {
    before=prompt; after=scene.short.reduce((s,[a,b])=>s.replace(a,b),prompt);
  } else if(/材质|金属|氧化|磨损|纹理|纸纹|质感/.test(q)) {
    [before,after]=scene.material;
    words=materialTerms(draft);
    if(remove) words=terms.filter(x=>x.topic==='材质' && (sample.id!=='industrial' || ['industrial-1','industrial-2','industrial-scratch'].includes(x.key)))
      .map(x=>({type:'移除',before:[x],after:null}));
    const revised=prompt.includes(after);
    if(revised) before=after;
  } else if(/空间|层次|远雾|雾气|纵深/.test(q)) {
    after=scene.space; words=suggest(terms,'补充空间层次');
  } else if(/冷色|偏冷|冷调/.test(q)) {
    after='整体向冷蓝色偏移，暖色仅作局部点缀。';
    const old=terms.find(x=>x.topic==='色彩');
    if(old) words=[{type:'修改',before:[old],after:{...old,title:'冷蓝主调',text:'全画面以低饱和冷蓝色为主',browseCategory:'色彩',visualRole:'限定主导色相'}}];
  } else if(/镜头|光影|光线/.test(q)) {
    after=/镜头/.test(q)?'焦点贴近主体边缘，远处轮廓逐层虚化。':'明暗交界处有一圈柔和的窄半影。';
    words=suggest(terms,/镜头/.test(q)?'补充镜头':'补充光影');
  } else return [];
  if(promptOnly) words=[];
  if(!wordsOnly && remove){
    if(!before){before=after;words=suggest(terms,q);}
    if(!before || !prompt.includes(before)) return [];
    const pos=prompt.indexOf(before);
    if(/[，、]/.test(prompt[pos-1])) before=prompt[pos-1]+before;
    else if(prompt[pos+before.length]==='，') before+='，';
    after='';
  }
  if(!wordsOnly && before!==after && !(after && prompt.includes(after))){
    if(before && !prompt.includes(before)) return []; // 手改过目标片段，不能用旧稿覆盖
    if(before && prompt.indexOf(before)!==prompt.lastIndexOf(before)) return [];
    if(!before && prompt && !/[。！？\n]$/.test(prompt)) after='。'+after;
    words.unshift({type:'提示词',base:prompt,before,after,at:before?prompt.indexOf(before):prompt.length});
  }
  const group=crypto.randomUUID();
  return structuredClone(words.map(x=>({...x,group})));
}

const spliceText=(s,i,from,to)=>s.slice(0,i)+to+s.slice(i+from.length);
export function applyDraft(draft,changes){
  const patch=changes.find(x=>x.type==='提示词');
  if(patch && patch.base!==draft.prompt) throw Error('提示词已变化，请重新提出要求。');
  const words=changes.filter(x=>x!==patch);
  const terms=accept(draft.terms,words);
  const prompt=patch?spliceText(draft.prompt,patch.at,patch.before,patch.after):draft.prompt;
  const group=changes[0].group;
  const undo=draft.undo?.group===group?draft.undo:{group,terms:structuredClone(draft.terms),words:[]};
  return {...draft,terms,prompt,undo:{...undo,patch:patch??undo.patch,words:undo.words.concat(structuredClone(words))}};
}

export function rollback(draft,force=false){
  const {patch,terms:original,words}=draft.undo;
  let prompt=draft.prompt;
  if(patch){
    const expected=spliceText(patch.base,patch.at,patch.before,patch.after);
    const i=prompt.indexOf(patch.after);
    if(prompt===expected) prompt=patch.base;
    else if(patch.after && i>=0 && i===prompt.lastIndexOf(patch.after)) prompt=spliceText(prompt,i,patch.after,patch.before);
    else if(!force) return {conflict:'提示词后来有改动，无法定位原段。继续会将完整提示词恢复到调整前。'};
    else prompt=patch.base;
  }
  const current=new Map(draft.terms.map(x=>[x.key,x]));
  for(const {before,after} of words){
    const now=after && current.get(after.key);
    if(after && !force && (now?.text!==after.text || now?.title!==after.title)) return {conflict:`「${after.title}」后来有手动修改，继续将覆盖该修改。`};
    if(after) current.delete(after.key);
    for(const old of before) current.set(old.key,{...old,selected:before.length===1 && now?now.selected:old.selected});
  }
  return {...draft,prompt,terms:original.map(x=>current.get(x.key)),undo:null,changes:[]};
}
