import catalog from '../../data/categories.json' with {type:'json'};

const categories = new Set(catalog.categories.map(x=>x.name));
const clean = value=>typeof value==='string' ? value.trim() : '';
const vague = /^(?:待补|待定|未知|其他|无|暂无|不确定|好看|漂亮|美丽|精美|高级感?|高质量|高品质|超?高清|最佳质量|杰作|画质|细节丰富|提升画面质量|masterpiece|(?:best|high) quality|beautiful|stunning|amazing|highly detailed|[48]k|hd|n\/a|unknown|null|undefined)$/i;

// 只过滤整段都是套话的内容，不按逗号或字数拆分画面描述。
function meaningful(value){
  return value.split(/[,，、;；。.!！]+/u).some(part=>{
    const word = part.trim();
    return /[\p{L}\p{N}]/u.test(word) && !vague.test(word);
  });
}

export function promptTitle(value){
  const title=clean(value);
  return [...title].length<=24 && /\p{Script=Han}/u.test(title) && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(title) && meaningful(title) ? title : '';
}

// 只为手填的明确短语兜底。职责来自具体机制，不能按分类统一填一个默认值。
const hints = [
  [/柔光|柔和光线|\bsoft light(?:ing)?\b/i,'光线','让照明的明暗过渡变柔和'],
  [/轮廓光|\brim light(?:ing)?\b/i,'光线','用亮边勾勒主体轮廓'],
  [/逆光|\bbacklight(?:ing)?\b/i,'光线','指定光源位于主体后方'],
  [/侧光|\bside light(?:ing)?\b/i,'光线','指定光源位于主体侧方'],
  [/浅景深|\bshallow depth of field\b/i,'镜头','缩小清晰成像的纵深范围'],
  [/广角镜头|\bwide[- ]angle\b/i,'镜头','扩大镜头视角'],
  [/对称构图|\bsymmetrical composition\b/i,'构图','使画面元素围绕中轴对称排列'],
  [/居中构图|\bcentered composition\b/i,'构图','将主体放在画面中心'],
  [/对角线?构图|\bdiagonal composition\b/i,'构图','沿画面对角线排列主要元素'],
  [/拉丝金属|\bbrushed metal\b/i,'材质','表现金属表面有方向的磨纹'],
  [/暖色调|\bwarm tones?\b/i,'色彩','让画面整体偏暖'],
  [/冷色调|\bcool tones?\b/i,'色彩','让画面整体偏冷'],
  [/胶片颗粒|\bfilm grain\b/i,'成像','强调胶片感光颗粒的纹理'],
];

// 每一项是可单独替换的控制维度。标题和正文合看，引文只作证据，不参与筛选。
const controls = [
  /眼影|\beye[ -]?shadow\b/i, /眼线|\beye[ -]?liner\b/i,
  /睫毛|浓睫|长睫|翘睫|\b(?:eye)?lashes\b|\bmascara\b/i, /眉|\b(?:eye)?brows?\b/i,
  /唇|口红|\blip(?:s|stick)?\b/i, /腮红|\bblush\b/i,
  /淡妆|浓妆|裸妆|\b(?:light|natural|heavy) make[ -]?up\b/i,
  /眼型|眼形|狐狸眼|狐眼|桃花眼|凤眼|杏眼|\b(?:fox|almond|narrow|elongated)[ -]eyes?\b/i,
  /微醺|醉意|妩媚|慵懒眼神|迷离|笑意|浅笑|微笑|\b(?:tipsy|drunk|seductive|sultry|sleepy|smiling|smile)\b/i,
  /肤色|白皮|\b(?:pale|fair|toned|dark) skin\b|\bskin tone\b/i,
  /毛孔|\bpores?\b/i, /小痣|泪痣|\b(?:moles?|beauty marks?)\b/i,
  /哑光|\bmatte\b/i, /油光|高光|\bhighlights?\b/i,
  /韩系|日系|欧美风|\b(?:korean|japanese)[ -]style\b/i,
  /阴影|暗部偏|\bshadows?\b/i,
  /竖幅|竖版|横幅|横版|\b(?:vertical|horizontal|portrait orientation)\b/i,
  /居中|\bcent(?:er|re)(?:ed|d)?\b/i,
  /全身|半身|特写|\b(?:full[ -]body|half[ -]body|close[ -]up)\b/i,
  /俯拍|仰拍|平视机位|平拍|\b(?:high[ -]angle|low[ -]angle|eye[ -]level|level height)\b/i,
  /近距离|远距离|\b(?:(?:close|long)[ -](?:range|distance)|(?:one|two|three|\d+) met(?:er|re)s?)\b/i,
  /侧头|歪头|头倾|\bhead (?:slightly )?tilt/i, /抬下巴|\bchin (?:raised|lifted|up)\b/i,
  /看镜头|视线|\blooking (?:at|toward|away)\b/i,
  /后仰|前倾|\bleaning\b/i, /坐姿|坐在|\bsitting\b/i, /站姿|站立|\bstanding\b/i,
  /回头|\bturned[ -]back\b/i, /虚化|对焦清晰|\bin focus\b/i,
  /九头身|\bnine[ -]head/i, /长腿|\blong legs\b/i,
  /别耳后|\btucked behind/i, /露全脸|\b(?:face (?:fully )?exposed|full face visible)\b/i,
  /张嘴|露齿|\b(?:mouth open|showing teeth)\b/i, /挑衅|玩闹|\b(?:playful|teasing)\b/i,
  /褶皱|\b(?:creases|wrinkles)\b/i, /起球|\bpilling\b/i,
  /抓拍|\bsnapshot\b/i, /身体重心|\b(?:body weight|hand placement)\b/i,
  /柔光|\bsoft (?:daylight|light|daytime)\b/i, /阴天|\b(?:overcast|clouds)\b/i,
  /低像素|\blow[ -]resolution\b/i, /偏软|柔软画质|\bsoft image\b/i,
  /CCD|胶片相机|\bfilm camera\b/i, /自动对焦|\bauto[ -]?focus\b/i,
  /闪光灯|直闪|\bflash\b/i, /压缩痕迹|压缩感|压缩伪影|\bcompression\b/i,
  /浅景深|\bshallow depth of field\b/i, /胶片颗粒|\bfilm grain\b/i,
];

// 同一作用内不计次数，例如“酒杯腿”两端的粗细对比是一个比例。
function multiple(text,patterns){
  let found=false;
  for(const pattern of patterns){
    if(!pattern.test(text)) continue;
    if(found) return true;
    found=true;
  }
  return false;
}

const colors=/[黑白红黄蓝绿灰棕银金粉紫橙]色|深棕|灰棕|黑长直|\b(?:blue|red|green|white|black|pink|orange|yellow|purple|brown|gr[ae]y|silver|gold|beige|navy)\b/i;
const materials=/丝绒|毛绒|皮革|翻毛皮|牛仔|缎面|针织|蕾丝|金属|罗纹|\b(?:lace|silk|velvet|knit|knitted|satin|leather|suede|metal|ribbed|denim)\b/i;
const bodyParts=[
  /鼻翼|鼻梁|\bnose\b/i, /下巴|\bchin\b/i, /额头|\bforehead\b/i, /锁骨|\bcollarbones?\b/i,
  /肩膀|窄肩|\bshoulders?\b/i, /手臂|\barms?\b/i, /腰线|蜂腰|\bwaist(?:line)?\b/i,
  /宽胯|\bwide hips\b/i, /圆臀|\bbuttocks\b/i, /小膝|膝盖|\bknees?\b/i, /脚踝|\bankles?\b/i,
  /骨架|\b(?:small|medium|large) frame\b/i, /沙漏型|\bhourglass\b/i,
  /长腿|大腿|小腿|\b(?:long legs|thighs?|calves|lower legs)\b/i,
];
const environment=[
  /窗台|窗边|靠窗|\bwindow(?:sill)?s?\b/i, /石阶|台阶|石台|\b(?:steps?|stairs?)\b/i,
  /墙壁|石墙|\bwalls?\b/i, /地板|\bfloors?\b/i, /走廊|\bhallway\b/i,
  /门框|木门|\bdoors?\b/i, /门钉|\bstuds?\b/i, /门环|\bknockers?\b/i,
  /沙发|\bsofas?\b/i, /桌子|\btables?\b/i, /书架|\bbookshelf\b/i,
  /泳池|\bpool\b/i, /高楼|\bbuildings?\b/i, /青山|\bmountains?\b/i,
  /躺床|\bbeds?\b/i, /毛巾|\btowels?\b/i, /天空|\bsky\b/i,
  /青苔|\bmoss\b/i, /楼顶|\brooftop\b/i, /教堂|\bchurch\b/i,
];

function bundled(text,category){
  if(/解剖正确|肢体完整|完整四肢|\b(?:anatomically correct|no (?:extra|deformed) (?:limbs|fingers|hands|legs)|no limbs blending|exactly two arms|gorgeous|breathtaking)\b/i.test(text)) return true;
  if(/纹身|刺青|\btattoo\b/i.test(text) && /["'“”‘’「」]/.test(text)) return true;
  if(/(?:编号|序列号|车牌号|serial number|license plate)\s*[:：#]?\s*[a-z\d]*\d/i.test(text)) return true;
  if(/一手.*一手|一腿.*一腿|\b(?:one (?:woman|man|leg|hand|arm).+the other|each person)\b/i.test(text)) return true;
  if(multiple(text,controls) || multiple(text,environment) || multiple(text,bodyParts)) return true;
  if(['动作','光线','镜头','构图','成像'].includes(category) && environment.some(p=>p.test(text))) return true;
  if(category==='光线' && /车身|流苏|衣裙|泳衣|\b(?:on|off) (?:a|an|the) (?:car|cup|bottle|sword|dress)\b/i.test(text)) return true;
  if(category==='人物外观'){
    if(/头发|长发|短发|发型|刘海|波波头|\bhair\b/i.test(text) && multiple(text,[colors,/长发|短发|齐眉|\b(?:long|short|chin-length)\b/i,/蓬松|\bvoluminous\b/i,/波浪|直发|波波头|微乱|\b(?:straight|curly|wavy|bob|messy)\b/i])) return true;
    if(/眼线|眼影|唇色/.test(text) && multiple(text,[colors,/上挑|烟熏|饱满|\b(?:winged|smoky|plump)\b/i,/\bthin\b/i])) return true;
  }
  if(['服装','装饰纹样','场景','道具'].includes(category) && multiple(text,[colors,materials,
    /长裙|短裤|宽|细带|细金|透明|\b(?:long|short|wide|narrow|thin|thick|sheer)\b/i,
    /高腰|挂脖|抹胸|尖头|圆锥|星形|拱形|铆钉|波点|刺绣|流苏|\b(?:high-waisted|halter|pointed|polka|studded|tassels?)\b/i,
  ])) return true;
  if(category==='构图' && /\bcomposition (?:with|featuring|of) (?:a|an|the)\b|灯塔|瓷杯|模特|少女|女孩|街道|建筑物/i.test(text)) return true;
  if(category==='光线' && /\b(?:highlights?|lighting|light) on (?:the )?(?:rim|edge|surface) of (?:a|an|the)\b|杯口|杯沿|瓶口|刀刃|剑刃|车窗/i.test(text)) return true;
  if(category==='道具' && /火花|火星拖尾|拖尾粒子|\b(?:trailing sparks|particle trail)\b/i.test(text)) return true;
  return new Set(hints.filter(([pattern])=>pattern.test(text)).map(([,name])=>name)).size>1;
}

function prepare(term, manual){
  const title = clean(term?.title), text = clean(term?.text);
  const quote = clean(term?.quote);
  if([...title].length>24 || text.length>20000 || !meaningful(title) || !meaningful(text)) return null;
  if(!manual && (!meaningful(quote) || categories.has(title))) return null;
  let browseCategory = clean(term.browseCategory), visualRole = clean(term.visualRole);
  if(manual && (!browseCategory || !visualRole)){
    if(/非对称|不|无|去掉|避免|禁止|\b(?:no|not|without|avoid|remove)\b/i.test(`${title} ${text}`)) return null;
    const matches = hints.filter(([pattern])=>pattern.test(title) || pattern.test(text));
    if(matches.length!==1) return null;
    const [,category,role] = matches[0];
    if(browseCategory && browseCategory!==category) return null;
    browseCategory = category;
    visualRole ||= role;
  }
  if(!categories.has(browseCategory) || categories.has(visualRole) || visualRole.length>500 || !meaningful(visualRole)) return null;
  if(!manual){
    if(bundled(`${title}\n${text}`,browseCategory) || visualRole===title) return null;
    // 只纠正明确的成像机制，不从分类反推或覆盖视觉职责。
    if(/^(?:(?:fine|subtle|coarse|delicate)\s+)*film grain$|^(?:细腻|轻微|细小|粗糙)?胶片颗粒感?$/i.test(text) && categories.has('成像')) browseCategory='成像';
  }
  return {kind:'term',title,text,browseCategory,visualRole,quote,status:'machine-only'};
}

// 只折叠普通短语的大小写与空白；字面文字、带引号的内容保留原样。
export function termKeys({text,browseCategory}){
  const phrase=text.trim();
  const keys=[`exact:${phrase}`];
  if(browseCategory!=='字体与文字' && !/["'“”‘’「」]/.test(phrase)) keys.push(`plain:${phrase.replace(/\s+/g,' ').toLowerCase()}`);
  return keys;
}

// 隐藏历史不等于撤销收录。保留仍有正文的复用关系，供单词和整组撤销共用。
export function usedTerms(data,current,excluded){
  return new Set([...data.jobs,...data.links??[]].filter(j=>current.has(j.savedId)&&!excluded(j)).flatMap(j=>j.used||[]));
}

// 只归一可以确认等价的完整表达；不做子串匹配，不删除颜色、强度、否定等限定。
function equivalent(value){
  return clean(value).toLowerCase().replace(/\s+/g,' ')
    .replace(/([冷暖]调超白)皮肤$/,'$1肤色')
    .replace(/^(?:(cool|warm)[ -]toned ultra[ -]pale|ultra[ -]pale (cool|warm)[ -]toned) skin$/,(_,a,b)=>(a||b)==='cool'?'冷调超白肤色':'暖调超白肤色')
    .replace(/^真实感(?=自然不对称五官$)/,'')
    .replace(/^酒杯腿(?:比例|粗细对比)$/,'酒杯腿')
    .replace(/^wine[- ]glass legs?(?: shape)?(?:, | with )thick thighs (?:and|tapering to) (?:slim|slender) calves$/,'酒杯腿')
    .replace(/^subtl(?:e natural facial asymmetry|y asymmetric natural facial features)$/,'轻微自然不对称五官')
    .replace(/^narrow (?:elongated )?fox eyes$/,'狭长狐狸眼');
}

// 同名不等于同义。可辨别的不同颜色、强度仍可单独保存，其余存疑的不入库。
function variation(value){
  return value.match(/\b(?:blue|red|green|white|black|pink|orange|yellow|purple|warm|cool|fine|coarse|subtle|strong|intense|faint|soft|hard|dark)\b|[红黄蓝绿黑白紫橙粉冷暖]色|细腻|粗糙|轻微|强烈/gi)?.join(' ').toLowerCase()||'';
}

// 仅供存疑判断，绝不能靠省去修饰语的名称认定等价或建立引用。
function nameKey(name){
  const normalized=equivalent(name);
  return normalized.match(/酒杯腿|小痣|细腰|狭长狐狸眼|抓拍感/)?.[0] || normalized
    .replace(/自然|真实|性感|柔软|点缀|随手/g,'') || normalized;
}

// 只接收调用者可见的资产。复用必须返回原对象，不能拿候选的正文保护旧引用。
export function prepareTerms(terms, existing, {manual=false}={}){
  const prior = new Set(existing.filter(x=>x?.kind==='term' && clean(x.text)));
  const seen = new Map(), names = new Map(), matched = new Set(), items = [];
  function index(item){
    const keys=termKeys(item);
    for(const key of keys) if(!seen.has(key)) seen.set(key,item);
    if(manual || keys.length===1) return;
    const aliases=Array.isArray(item.aliases)?item.aliases:[];
    for(const phrase of [item.text,...aliases]){
      if(!clean(phrase)) continue;
      const key=`meaning:${equivalent(phrase)}`;
      if(!seen.has(key)) seen.set(key,item);
      else if(seen.get(key)!==item) seen.set(key,null); // 多个词共用别名，不猜
    }
    for(const name of [item.title,...aliases]){
      if(!clean(name)) continue;
      const key=nameKey(name);
      if(!names.has(key)) names.set(key,[]);
      names.get(key).push(item);
    }
  }
  for(const item of prior) index(item);
  let duplicates = 0, rejected = 0;
  for(const term of terms){
    const item = prepare(term,manual);
    if(!item){ rejected++; continue; }
    const keys = termKeys(item);
    const ordinary=!manual && keys.length>1;
    if(ordinary) keys.push(`meaning:${equivalent(item.text)}`);
    const key=keys.find(k=>seen.has(k));
    if(key){
      const hit=seen.get(key);
      if(!hit){ rejected++; continue; }
      if(prior.has(hit)) matched.add(hit);
      duplicates++; continue;
    }
    if(ordinary && names.get(nameKey(item.title))?.some(old=>variation(old.text)===variation(item.text))){
      rejected++; continue;
    }
    index(item);
    items.push(item);
  }
  return {items,duplicates,rejected,matched:[...matched]};
}
