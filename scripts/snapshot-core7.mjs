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
export function snapshots({marker,format,archive,names,testSite,point,open,openCopy=open,checkIndex=()=>{}}){
function summary(dir,ids,current,defaultAdminOwner,data){
 const manifests=ids.map(id=>hash(read(join(dir,'libraries',id,'manifest.json'))));
 const index={format:archive,ids,current,defaultAdminOwner};
 return {...index,checksum:hash(JSON.stringify([index,manifests,data]))};
}
function inspect(dir){
 point(dir,true);
 exact(dir,['site.json','runtime','libraries']);
 const {ids,current,defaultAdminOwner}=readJson(join(dir,'site.json'));
 check(Array.isArray(ids)&&ids.length===2&&ids.every(id=>typeof id==='string'&&uuid.test(id))&&
  new Set(ids).size===ids.length&&ids.includes(current)&&typeof defaultAdminOwner==='boolean','站点索引异常');
 const runtime=join(dir,'runtime'),libs=join(dir,'libraries');
 exact(runtime,[accounts]);exact(libs,ids);
 const {users,data}=accountData(runtime);
 checkIndex(ids,users,defaultAdminOwner);
 check(read(join(runtime,accounts))===JSON.stringify(data),'恢复点账号异常');
 const entries=ids.map((id,i)=>{
  const snapshot=join(libs,id);
  check(verifySnapshot(snapshot,users)===id,'恢复点库编号异常');
  const {name}=readJson(join(snapshot,'library','.c71-library.json'));
  check(name===names[i],'恢复点库名异常');
  return {name,id};
 });
 check(read(join(dir,'site.json'))===JSON.stringify(summary(dir,ids,current,defaultAdminOwner,data)),'站点清单或内容已损坏');
 return {ids,current,defaultAdminOwner,entries,users,data};
}
function verifySite(dir){
 const {ids,current,users}=inspect(dir);
 return {ids,current,accounts:users.length};
}

// 只读比较已校验的库清单；登录续期和运行锁不属于备份数据。
function fingerprint(config){
 testSite(config);
 const env=open(config),{data}=accountData(env.runtime);
 const libraries=env.libraries.map(({root})=>{
  verifyDurable(root);
  return ['.c71-library.json','.c71-owner.json','.spaces.json'].map(name=>hash(read(join(root,name))));
 });
 return hash(JSON.stringify([env.current.id,env.defaultAdminOwner,data,libraries]));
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
   const ids=env.libraries.map(({root,id})=>{
    captureSnapshot(root,join(dir,'libraries',id),users);return id;
   });
   save(join(dir,'site.json'),summary(dir,ids,env.current.id,env.defaultAdminOwner,data));
   verifySite(dir);
   return dir;
  });
 }finally{release?.()}
}

function restoreSite(dir,config){
 testSite(config,true);
 const {base}=config;check(!stat(base),'恢复目标已存在，不能覆盖');
 const {ids,current,defaultAdminOwner,entries,users,data}=inspect(dir);
 return create(base,()=>{
  mkdirSync(join(base,'runtime'),{mode:0o700});mkdirSync(join(base,'libraries'),{mode:0o700});
  save(join(base,'runtime',accounts),data);
  for(const id of ids)restore(join(dir,'libraries',id),join(base,'libraries',id),users);
  save(join(base,'catalog.json'),{format,entries,current});
  save(join(base,marker),{format,ids,defaultAdminOwner}); // 标记最后发布，中断副本不能作为站点启动。
  return openCopy(config);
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
