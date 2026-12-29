// 本地演练规则，不连接模型。items 必须由当前会话从授权列表取得。
const examples={
  perfume:'夏日香水广告，一只透明玻璃香水瓶立在浅水中的白色石台上。背景是被风吹动的白纱。光影以清晨逆光为主，水纹投映在瓶身下半部。低机位平视，瓶盖上方留白。',
  jewel:'高端珠宝摄影，铂金戒指侧立在深色丝绒上，焦点落在主石的切面。背景是墨蓝丝绒的起伏褶皱。光影以窄条反光勾勒戒圈，在宝石顶端留一个明亮光点。',
  moon:[
    '中秋海报，层层剪纸叠成山峦，中间的圆形镂空透出一轮明月。背景是夜蓝色宣纸。光影由纸层背后的暖光形成，右侧留题字区。',
    '中秋海报，从正上方俯拍团圆饭后的圆桌，茶盏围成月相，空出的座位前放一双筷子。背景是浅色木纹。光影来自一盏低垂的吊灯。',
    '中秋海报，一名宇航员坐在月饼形状的小行星上，手里的风筝牵着远方的地球。背景是深紫星空。光影采用冷色轮廓光和橙色舷窗光。',
  ],
};

function topic(input){
  if(/中秋|月饼/.test(input)) return 'moon';
  if(/珠宝|钻戒|宝石/.test(input)) return 'jewel';
  if(/香水/.test(input)) return 'perfume';
}

// 不将同名完整提示词或整段场景当成局部视觉描述，最多选两条。
function retrieve(items,theme,used){
  const patterns=theme==='jewel' ? [/珠宝|切面|钻石|宝石|微距|浅景深|macro/i,/柔光|高光|轮廓光|soft light/i]
    : theme==='perfume' ? [/瓶身|玻璃|水感|水波|浅景深/,/柔光|逆光|soft light/i]
    : theme==='moon' ? [/月光|月色|圆月|月饼/,/暖色调|金箔|剪纸/] : [];
  const terms=items.filter(x=>x.kind==='term' && x.text?.trim() && !/不推荐|待整理| · /.test(x.title));
  const found=[];
  for(const pattern of patterns){
    const hit=terms.find(x=>!used.has(x.text) && pattern.test(x.title+' '+x.text));
    if(hit){found.push(hit);used.add(hit.text);}
  }
  return found;
}

function append(text,materials){
  const additions=[];
  for(const m of materials) if(!text.includes(m.text) && !additions.includes(m.text)) additions.push(m.text);
  return [text,...additions].filter(Boolean).join('\n');
}

function revise(text,input){
  // 只替换可定位的一段；没有显式分句时追加限制，不猜测用户原文的句子边界。
  if(/不要|别改|禁止|不想|无需/.test(input)) return;
  const changes=[];
  if(/(?:换成|改成|换为|改为|背景是|背景为)(?:在)?(?:海边|海岸|沙滩)/.test(input)){
    const beach='背景是海边，远处有浅蓝海面和细白浪线';
    text=/背景(?:是|为|：)/.test(text) ? text.replace(/背景(?:是|为|：)[^，,。！？；\n]*/u,beach) : append(text,[{text:beach+'。'}]);
    changes.push('背景');
  }
  if(/调整光影|调整光线|修改光影|加强光影|换.*光影|优化光影|柔和.*光/.test(input)){
    const lighting='光影改用左后方的大面积柔光，右侧轻微补光，保留细腻的明暗过渡';
    text=/光影(?:以|改用|采用|来自)/.test(text) ? text.replace(/光影(?:以|改用|采用|来自)[^，,。！？；\n]*/u,lighting) : append(text,[{text:lighting+'。'}]);
    changes.push('光影');
  }
  const replacement=input.match(/(?:产品|主体|香水瓶?|护肤品|戒指)(?:替换|换|改)(?:成|为)([^，。！？、；\n]+)/)?.[1]?.trim();
  if(replacement){
    const target=/香水瓶|护肤品瓶|精华液瓶|戒指|项链/.test(text) ? /香水瓶|护肤品瓶|精华液瓶|戒指|项链/ : /产品|香水|护肤品/;
    if(!target.test(text)) return;
    const product=replacement==='护肤品' && text.includes('香水瓶') ? '护肤品瓶' : replacement;
    text=text.replace(target,()=>product).replace('香水广告','产品广告');
    changes.push('产品');
  }
  return changes.length ? {text,note:`按演练规则调整${changes.join('、')}。`} : null;
}

export function compose({input='',materials=[],base=null,items=[]}){
  const intent=input.trim();
  const selected=materials.filter(m=>m.text?.trim());
  if(!intent && !selected.length) throw Error('请先描述想法或添加素材。');
  const specified=selected.map(m=>`指定素材：${m.title || m.text.slice(0,24)}`);
  const original=selected.find(m=>m.kind==='prompt'||m.kind==='reverse');
  const source=original??base;
  const theme=topic(intent);
  if(source && /调整|换成|换为|替换|改成|改为|修改|优化|加强|背景.*海边/.test(intent)){
    const change=revise(source.text,intent);
    if(!change || change.text===source.text) throw Error('演练未找到能安全修改的内容，请试试“背景换成海边”或“调整光影”，也可直接编辑。');
    const inherited=original?[]:(base.sources??[]).map(s=>`原稿参考：${s.replace(/^原稿参考：/,'')}`);
    return [{...change,text:append(change.text,selected.filter(m=>m!==original)),sources:[...inherited,...specified,'小库补充：局部改稿（模拟）']}];
  }
  if(base && !selected.length && !theme && !/重新创作|新主题/.test(intent)){
    throw Error('演练暂不支持这种续改，请试试“调整光影”或直接编辑。');
  }
  const used=new Set(selected.map(m=>m.text));
  const found=retrieve(items,theme,used);
  const frosted=[intent,...selected.map(m=>m.text)].some(s=>/磨砂/.test(s));
  const example=theme==='perfume' && frosted?examples.perfume.replace('透明玻璃','磨砂玻璃'):examples[theme];
  const concepts=theme==='moon'?examples.moon:[example??'主体置于画面左侧三分之一处，前景轻微虚化，背景留白，保留材质细节。'];
  return concepts.map((concept,i)=>{
    const text=append(append(theme?'':intent,selected),[{text:concept},...found]);
    const references=found.filter(m=>!selected.some(s=>s.text.includes(m.text)));
    return {text,note:theme==='moon'?['方向一：剪纸月影','方向二：人间团圆','方向三：太空来信'][i]:'按演练模板搭配，未调用模型。',
      sources:[...specified,...references.map(m=>`${m.scope==='public'?'公共':'我的'}词库：${m.title}`),'小库补充：场景与构图（模拟）']};
  });
}
