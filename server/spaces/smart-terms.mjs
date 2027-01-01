import catalog from '../../data/categories.json' with {type:'json'};

const categories = new Set(catalog.categories.map(x=>x.name));
const clean = value=>typeof value==='string' ? value.trim() : '';
const hasContent = value=>/[\p{L}\p{N}]/u.test(value);

function roleIssue(role){
  return !hasContent(role)||role.length>500||categories.has(role)
    ? '请填写不超过500字的具体画面作用，不能照抄分类' : '';
}

// 未提交的旧字段按原值保留，不为缺项猜分类或补职责。
export function termEditFields(item,previous){
  const changeCategory=item.browseCategory!==undefined&&item.browseCategory!==previous?.browseCategory;
  const changeRole=item.visualRole!==undefined&&item.visualRole!==previous?.visualRole;
  const browseCategory=changeCategory?clean(item.browseCategory):previous?.browseCategory;
  const visualRole=changeRole?clean(item.visualRole):previous?.visualRole;
  if(changeCategory&&!categories.has(browseCategory))throw Error('小词分类无效');
  const issue=changeRole&&roleIssue(visualRole);
  if(issue)throw Error(issue);
  const title=clean(item.title??previous?.title);
  if(visualRole&&visualRole===title&&(changeRole||title!==previous?.title))throw Error('画面作用不能照抄小词名称');
  return {...browseCategory&&{browseCategory},...visualRole&&{visualRole}};
}

export function promptTitle(value){
  const title=clean(value);
  return [...title].length<=24 && /\p{Script=Han}/u.test(title) && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(title) ? title : '';
}

// 只核对字段约束；是否值得提炼、如何归类和近义词取舍由提交者判断。
export function termIssue(term,{manual=false}={}){
  const title=clean(term?.title), text=clean(term?.text), visualRole=clean(term?.visualRole);
  if(!hasContent(title)||[...title].length>24)return '请填写不超过24字的小词名称';
  if(!hasContent(text)||text.length>20000)return '请填写不超过20000字的小词正文';
  if(!categories.has(clean(term?.browseCategory)))return '小词分类无效';
  if(visualRole===title)return '画面作用不能照抄小词名称';
  if(!manual&&!hasContent(clean(term?.quote)))return '请提供小词的来源依据';
  return roleIssue(visualRole);
}

// 只折叠普通短语的大小写与空白；字面文字、带引号的内容保留原样。
export function termKeys({text,browseCategory}){
  const phrase=text.trim();
  const keys=[`exact:${phrase}`];
  if(browseCategory!=='字体与文字' && !/["'“”‘’「」]/.test(phrase)) keys.push(`plain:${phrase.replace(/\s+/g,' ').toLowerCase()}`);
  return keys;
}

// 只接收调用者可见的资产。复用必须返回原对象，不能拿候选的正文保护旧引用。
export function prepareTerms(terms, existing, {manual=false}={}){
  const prior = new Set(existing.filter(x=>x?.kind==='term' && clean(x.text)));
  const seen = new Map(), matched = new Set(), items = [];
  function index(item){
    for(const key of termKeys(item)) if(!seen.has(key)) seen.set(key,item);
  }
  for(const item of prior) index(item);
  let duplicates = 0, rejected = 0;
  for(const term of terms){
    if(termIssue(term,{manual})){ rejected++; continue; }
    const item={kind:'term',title:clean(term.title),text:clean(term.text),browseCategory:clean(term.browseCategory),
      visualRole:clean(term.visualRole),quote:clean(term.quote),status:'machine-only'};
    const key=termKeys(item).find(k=>seen.has(k));
    if(key){
      const hit=seen.get(key);
      if(prior.has(hit)) matched.add(hit);
      duplicates++; continue;
    }
    index(item);
    items.push(item);
  }
  return {items,duplicates,rejected,matched:[...matched]};
}
