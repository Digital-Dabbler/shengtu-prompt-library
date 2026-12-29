// 7D.5 只认本机带演练标记的临时目录，不接受候选站或正式目录。
import {lstatSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {check} from '../server/spaces/site.mjs';
import {site711} from '../server/spaces/site711.mjs';
import {checkLocation} from '../server/spaces/storage.mjs';
import {snapshots} from './snapshot-core7.mjs';

const stat=path=>lstatSync(path,{throwIfNoEntry:false});
const marker='.swc-pi711.json';
function marked(parent){
 check(dirname(parent)===tmpdir()&&/^swc-pi711-\w{6}$/.test(basename(parent)),'仅限独立临时演练目录');
 checkLocation(parent,{parent:true});
 const stamp=join(parent,'.d75'),s=stat(stamp);
 check(!stat(join(parent,'.d74'))&&s?.isFile()&&s.nlink===1&&readFileSync(stamp,'utf8')==='offline-75','不是 7D.5 演练目录');
}
function testSite({base,port}){
 check(port===0&&base===join(dirname(base),'swc-pi711'),'不允许使用已安装站点或固定端口');
 marked(dirname(base));
}
function point(dir,existing=false){
 check(dir===resolve(dir)&&/^[a-zA-Z0-9_.-]+$/.test(basename(dir))&&!basename(dir).endsWith('.'));
 let parent=dirname(dir);
 while(dirname(parent)!==tmpdir()){
  check(parent!==dirname(parent)&&/^[a-zA-Z0-9_.-]+$/.test(basename(parent))&&!basename(parent).endsWith('.'));
  parent=dirname(parent);
 }
 marked(parent);
 checkLocation(existing?dir:dirname(dir),{parent:true});
 for(let ancestor=dirname(dir);;ancestor=dirname(ancestor)){
  check(basename(ancestor).toLowerCase()!=='swc-pi711'&&![marker,'site.json','manifest.json','.spaces.json'].some(f=>stat(join(ancestor,f))),'不能在站点或恢复点内写入');
  if(ancestor===parent)break;
 }
 check(basename(dir).toLowerCase()!=='swc-pi711'&&(existing||!stat(dir)),'目标已存在或是保留目录');
}
export const {captureSite,verifySite,fingerprint:fingerprint75,restoreSite,restoreLibrary}=snapshots({
 marker,format:'swc-pi711-1',archive:'swc-d75-1',names:['测试库一','测试库二'],testSite,point,open:site711
});
