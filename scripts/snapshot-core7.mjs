// 内部复用快照算法。启动入口各自绑定路径、站点格式及写入策略，不从 HTTP 或参数文件选策略。
import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {acquire,check,readJson} from '../server/spaces/site.mjs';
import {identity} from '../server/spaces/identity.mjs';
import {verifyDurable} from '../server/spaces/durable.mjs';
import {captureSnapshot,restore,verifySnapshot} from './c71-backup.mjs';

const stat=path=>lstatSync(path,{throwIfNoEntry:false});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const accounts='spaces-identity.json';
function read(path){
 const s=stat(path);check(s?.isFile()&&s.nlink===1,'恢复点文件缺失或含链接');
 return readFileSync(path,'utf8');
}
function save(path,value){
 const bytes=JSON.stringify(value);
 writeFileSync(path,bytes,{flag:'wx',mode:0o600,flush:true});
 check(read(path)===bytes,'恢复点写入校验失败');
}
function exact(dir,names){
 check(stat(dir)?.isDirectory()&&JSON.stringify(readdirSync(dir).sort())===JSON.stringify([...names].sort()),'恢复点目录含未知或缺失文件');
}
function create(dir,work){
 mkdirSync(dir,{mode:0o700}); // 原子占用目标，失败不能清理别人的目录。
 try{return work()}catch(error){rmSync(dir,{recursive:true,force:true});throw error}
}
function accountData(runtime){
 const users=identity(runtime).users();
 check(users.length>0,'缺少账号，不能将已有站点当成新站');
 const db=readJson(join(runtime,accounts));
 // 只带账号和密码摘要，不带登录状态、临时锁和运行区其他配置。
 const data={format:db.format,users:db.users.map(({id,name,admin,salt,hash})=>({id,name,admin,salt,hash})),tokens:{}};
 return {users,data};
}
// 固定库始终在前，供旧站点身份、单库编号和隐藏后的独立恢复使用。
// 目录只记录显示名和顺序，绝不把外部原址作为恢复输入。
function inventory(env){
 const libraries=[...env.libraries];
 if(!env.catalog)return {libraries};
 const entries=env.catalog.rows().map(({id,name,builtin,offline})=>{
  check(!offline,'资源库离线，未创建完整备份');
  if(!builtin)libraries.push(env.catalog.check(id));
  return {id,name};
 });
 const removed=env.catalog.removed().map(({id,name})=>({id,name}));
 const unchanged=!removed.length&&!stat(join(env.runtime,'library-required.json'))&&entries.length===env.libraries.length&&
  entries.every(({id,name},i)=>id===libraries[i].id&&name===libraries[i].name);
 return {libraries,catalog:unchanged?undefined:{entries,removed}};
}
export function snapshots({marker,format,archive,names,anchorCount=names?.length,testSite,point,open,openCopy=open,checkIndex=()=>{},restoreCatalog}){
function summary(dir,ids,current,defaultAdminOwner,data,catalog,anchors){
 const manifests=ids.map(id=>hash(read(join(dir,'libraries',id,'manifest.json'))));
 // 备份里记下哪些是站点内置库；旧备份没有这项时回退到内置库名单长度。
 const index={format:archive,ids,anchors,current,defaultAdminOwner,catalog};
 return {...index,checksum:hash(JSON.stringify([index,manifests,data]))};
}
function inspect(dir){
 point(dir,true);
 exact(dir,['site.json','runtime','libraries']);
 const {ids,current,defaultAdminOwner,catalog,anchors:declared}=readJson(join(dir,'site.json'));
 check(Array.isArray(ids)&&ids.length>=anchorCount&&ids.every(id=>typeof id==='string'&&uuid.test(id))&&
  new Set(ids).size===ids.length&&typeof defaultAdminOwner==='boolean','站点索引异常');
 check(declared===undefined||Array.isArray(declared)&&declared.every(id=>ids.includes(id)),'站点索引异常');
 const anchorIds=declared??ids.slice(0,anchorCount),anchors=ids.filter(id=>anchorIds.includes(id)),external=ids.filter(id=>!anchorIds.includes(id));
  check(anchors.includes(current),'默认库必须是站点内置库');
 if(catalog===undefined)check(!external.length,'恢复点缺少登记目录');
 else{
  check(restoreCatalog&&catalog&&Object.keys(catalog).sort().join()==='entries,removed'&&
   Array.isArray(catalog.entries)&&Array.isArray(catalog.removed),'恢复点目录异常');
  const rows=[...catalog.entries,...catalog.removed];
  check(rows.every(row=>row&&Object.keys(row).sort().join()==='id,name'&&typeof row.id==='string'&&uuid.test(row.id)&&
   typeof row.name==='string'&&row.name.trim()),'恢复点目录记录异常');
  const known=new Set(rows.map(row=>row.id)),order=catalog.entries.map(row=>row.id);
  check(order.some(id=>anchors.includes(id)),'恢复点至少须登记一个内置库');
  check(known.size===rows.length&&anchors.every(id=>known.has(id))&&
   JSON.stringify(order.filter(id=>!anchors.includes(id)))===JSON.stringify(external),'恢复点登记库不完整');
 }
 const runtime=join(dir,'runtime'),libs=join(dir,'libraries');
 exact(runtime,[accounts]);exact(libs,ids);
 const {users,data}=accountData(runtime);
 checkIndex(anchors,users,defaultAdminOwner);
 check(read(join(runtime,accounts))===JSON.stringify(data),'恢复点账号异常');
  const entries=ids.map(id=>{
   const snapshot=join(libs,id);
   check(verifySnapshot(snapshot,users)===id,'恢复点库编号异常');
   const {name}=readJson(join(snapshot,'library','.c71-library.json'));
   if(anchors.includes(id))check(name.length>0,'恢复点库名异常');
   else check(readJson(join(snapshot,'library','.spaces.json')).siteId===anchors[0],'外部库不属于本站');
   return {name,id};
  });
 // 未声明 anchors 的旧快照仍按原始字段和顺序校验，不能补字段后再比较。
 check(read(join(dir,'site.json'))===JSON.stringify(summary(dir,ids,current,defaultAdminOwner,data,catalog,declared)),'站点清单或内容已损坏');
 return {ids,anchors,external,current,defaultAdminOwner,entries:entries.filter(({id})=>anchors.includes(id)),users,data,catalog};
}
function verifySite(dir){
 const {ids,current,users}=inspect(dir);
 return {ids,current,accounts:users.length};
}

// 只读比较已校验的库清单；登录续期和运行锁不属于备份数据。
function fingerprint(config){
 testSite(config);
 const env=open(config),{data}=accountData(env.runtime),{libraries,catalog}=inventory(env);
 const manifests=libraries.map(({root})=>{
  verifyDurable(root);
  return ['.c71-library.json','.c71-owner.json','.spaces.json'].map(name=>hash(read(join(root,name))));
 });
 const state=[env.current.id,env.defaultAdminOwner,data,manifests];
 if(catalog)state.push(catalog);
 return hash(JSON.stringify(state));
}

function captureSite(config,dir,{locked=false}={}){
 testSite(config);point(dir);
 const {runtime}=open(config);
 if(locked)check(locked===true&&readJson(join(runtime,'instance.json')).pid===process.pid,'只有本进程持锁时可执行在线演练');
 const release=locked?null:acquire({runtime});
 try{
  const env=open(config),{users,data}=accountData(runtime);
  return create(dir,()=>{
   mkdirSync(join(dir,'runtime'),{mode:0o700});mkdirSync(join(dir,'libraries'),{mode:0o700});
   save(join(dir,'runtime',accounts),data);
   const {libraries,catalog}=inventory(env);
   const ids=libraries.map(({root,id})=>{
    captureSnapshot(root,join(dir,'libraries',id),users);return id;
   });
   save(join(dir,'site.json'),summary(dir,ids,env.current.id,env.defaultAdminOwner,data,catalog,env.libraries.map(({id})=>id)));
   verifySite(dir);
   return dir;
  });
 }finally{release?.()}
}

function restoreSite(dir,config){
 testSite(config,true);
 const {base}=config;check(!stat(base),'恢复目标已存在，不能覆盖');
 const {anchors,external,current,defaultAdminOwner,entries,users,data,catalog}=inspect(dir);
 return create(base,()=>{
  mkdirSync(join(base,'runtime'),{mode:0o700});mkdirSync(join(base,'libraries'),{mode:0o700});
  save(join(base,'runtime',accounts),data);
  for(const id of anchors)restore(join(dir,'libraries',id),join(base,'libraries',id),users);
  if(external.length)mkdirSync(join(base,'external'),{mode:0o700});
  for(const id of external)restore(join(dir,'libraries',id),join(base,'external',id),users);
  if(catalog)restoreCatalog(base,anchors,catalog,save);
  save(join(base,'catalog.json'),{format,entries,current});
  save(join(base,marker),{format,ids:anchors,defaultAdminOwner}); // 标记最后发布，中断副本不能作为站点启动。
  const copy=openCopy(config);
  for(const id of external)check(copy.catalog.check(id).root===join(base,'external',id),'外部库副本校验失败');
  return copy;
 });
}

// 单库只恢复成独立副本，不替换目标站点的其他库、密码或权限。用户列表由目标站点提供。
function restoreLibrary(dir,id,destination,users){
 point(destination);
 check(inspect(dir).ids.includes(id),'此恢复点没有对应资源库');
 return restore(join(dir,'libraries',id),destination,users);
}
return {captureSite,verifySite,fingerprint,restoreSite,restoreLibrary};
}
