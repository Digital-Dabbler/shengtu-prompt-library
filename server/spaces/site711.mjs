// 7C.11 与旧版只共用文件格式；创建和打开分开，缺少标记绝不补建。
import {randomUUID} from 'node:crypto';
import {lstatSync, mkdirSync, readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, isAbsolute, join, resolve} from 'node:path';
import {check, put, readJson} from './site.mjs';
import {checkLocation} from './storage.mjs';
import {openDurable} from './durable.mjs';

const marker = '.swc-pi711.json';
const format = 'swc-pi711-1';
const names = ['测试库一','测试库二'];
const stat = path => lstatSync(path,{throwIfNoEntry:false});

export function config711({LOCALAPPDATA} = process.env) {
  check(LOCALAPPDATA && isAbsolute(LOCALAPPDATA),'缺少本机应用数据目录');
  return {base:join(LOCALAPPDATA,'swc-pi711'),port:57837};
}

function validate({base,port}) {
  const parent = dirname(base);
  const temporary = dirname(parent) === tmpdir() && /^swc-pi711-\w{6}$/.test(basename(parent));
  check(base === resolve(base) && basename(base) === 'swc-pi711' &&
    (temporary || parent === process.env.LOCALAPPDATA) && (port === 57837 || temporary && port === 0),
    '只能使用新版独立测试目录和端口');
  checkLocation(parent,{parent:true});
  for (let dir=parent; dirname(dir)!==dir; dir=dirname(dir)) {
    check(!['swc-c71','swc-pi711'].includes(basename(dir).toLowerCase()) &&
      !['.spaces.json','manifest.json',marker].some(file=>stat(join(dir,file))),
      '不能在已有库或备份内创建新版目录');
  }
}

export function init711(config = config711()) {
  validate(config);
  const {base} = config;
  check(!stat(base),'新版目录已存在，请勿重复初始化或覆盖已有目录');
  mkdirSync(base,{mode:0o700}); // 不递归：另一个进程同时初始化也只能有一个成功。
  mkdirSync(join(base,'runtime'));
  mkdirSync(join(base,'libraries'));
  const entries = names.map(name=>({name,id:randomUUID()}));
  for (const entry of entries) {
    const root = join(base,'libraries',entry.id);
    mkdirSync(root);
    put(join(root,'.c71-library.json'),entry);
    put(join(root,'.c71-owner.json'),{owner:null});
    openDurable(root);
  }
  put(join(base,'catalog.json'),{format,entries,current:entries[0].id});
  put(join(base,marker),{format,ids:entries.map(entry=>entry.id),defaultAdminOwner:true});
  return site711(config);
}

export function site711(config = config711()) {
  validate(config);
  const {base} = config, runtime = join(base,'runtime'), libs = join(base,'libraries');
  check(stat(base)?.isDirectory() && stat(join(base,marker))?.isFile(),
    '未找到新版标记。仅在目录不存在时可用 node scripts/c711.mjs init 初始化');
  const stamp = readJson(join(base,marker));
  check(stamp.format === format && stamp.ids?.length === names.length && new Set(stamp.ids).size === names.length);
  check(stat(runtime)?.isDirectory() && stat(libs)?.isDirectory() && readdirSync(libs).length === names.length);
  const catalog = join(base,'catalog.json'), data = readJson(catalog);
  check(data.format === format && Array.isArray(data.entries) && data.entries.length === names.length);
  const libraries = data.entries.map(({id,name},i)=>{
    check(typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) && id === stamp.ids[i] && name === names[i]);
    const root = join(libs,id);
    check(stat(root)?.isDirectory());
    const info = readJson(join(root,'.c71-library.json'));
    check(info.id === id && info.name === name && stat(join(root,'.spaces.json'))?.isFile());
    check(Object.hasOwn(readJson(join(root,'.c71-owner.json')),'owner'));
    return {root,id,name};
  });
  const find = id=>libraries.find(library=>library.id===id);
  check(find(data.current));
  return {base,runtime,libraries,defaultAdminOwner:stamp.defaultAdminOwner===true,get current(){return find(data.current);},select(id){
    check(find(id));
    put(catalog,{...data,current:id});
    data.current = id;
  }};
}
