// 只接受服务端选定的账号与资产。图片不可变，换图分配新编号；保留旧图支持撤销。
import {randomUUID} from 'node:crypto';

const prefix='data:image/jpeg;base64,';
const maxBytes=500*1024;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function requireId(id) {
  if(typeof id!=='string'||!uuid.test(id)) throw Error('图片编号或账号无效');
  return id;
}

// 浏览器已解码、缩放、重编码；此处检查封装、帧尺寸与扫描段，不执行像素解码。
export function planCover(image) {
  if(!image) return null;
  if(typeof image!=='string'||Buffer.byteLength(image.slice(prefix.length),'base64')>150*1024) {
    throw Error('请使用不超过150 KiB的 JPEG 方案封面');
  }
  return preview(image).image;
}

export function checkPhoto(image,original=false){return preview(image,original?5*1024*1024:maxBytes,original?8192:1280).image}
function preview(image,limit=maxBytes,edge=1280) {
  const invalid=()=>{ throw Error(`请使用长边不超过 ${edge} 像素、大小不超过 ${limit/1024} KiB 的 JPEG 图片`); };
  if(typeof image!=='string'||!image.startsWith(prefix)||image.length>prefix.length+4*Math.ceil(limit/3)) invalid();
  const encoded=image.slice(prefix.length);
  const data=Buffer.from(encoded,'base64');
  if(data.length<16 || data.length>limit || data.toString('base64')!==encoded || data.readUInt16BE(0)!==0xffd8) invalid();
  let frame=false,scan=false;
  for(let i=2;i<data.length;) {
    if(data[i++]!==255) invalid();
    while(data[i]===255) i++;
    const tag=data[i++];
    if(tag===0xd9 && scan && i===data.length) return {image};
    if(i+2>data.length) invalid();
    const length=data.readUInt16BE(i);
    if(length<2 || i+length>data.length) invalid();
    if(tag===0xc0||tag===0xc2) {
      if(frame || length<11 || data[i+2]!==8 || length!==8+3*data[i+7]) invalid();
      const height=data.readUInt16BE(i+3), width=data.readUInt16BE(i+5);
      if(!height||!width||Math.max(height,width)>edge) invalid();
      frame=true;
    } else if(tag===0xda) {
      if(!frame || length<8 || length!==6+2*data[i+2]) invalid();
      scan=true;
    } else if(tag===0xe0) {
      if(length!==16||data.toString('latin1',i+2,i+7)!=='JFIF\0') invalid();
    } else if(tag===0xe2) {
      if(length<16||data.toString('latin1',i+2,i+14)!=='ICC_PROFILE\0') invalid();
    } else if(![0xc4,0xdb,0xdd].includes(tag)) invalid(); // 不带入 EXIF、注释等附加段
    i+=length;
    if(tag===0xda) {
      const start=i;
      while(i<data.length) {
        if(data[i]!==255) i++;
        else if(data[i+1]===0 || (data[i+1]>=0xd0 && data[i+1]<=0xd7)) i+=2;
        else break;
      }
      if(i===start) invalid();
    }
  }
  invalid();
}

function read(store,asset,root) {
  if(!asset.imageId) return null;
  if(asset.kind!=='prompt') throw Error('只有完整提示词支持附图');
  const file=store.read(`${root}/media/${requireId(asset.imageId)}.json`);
  if(!file) throw Error('图片不存在或无权查看');
  return preview(file.image).image;
}
export function readImage(store,asset,account) {
  return read(store,asset,account===null?'data':`members/${requireId(account)}`);
}
export function readSubmissionImage(store,entry) {
  return read(store,entry,'submissions');
}
export function attach(asset,image,account,changes) {
  requireId(account);
  if(asset.kind!=='prompt') throw Error('只有完整提示词支持附图');
  if(image===null) {asset.imageId=null; return;}
  const id=randomUUID();
  changes[`members/${account}/media/${id}.json`]=preview(image);
  asset.imageId=id;
}

// 调用方仅在本人明确确认分享图片之后调用，投稿后修改私人原件不影响副本。
export function authorizeImage(store,source,account,entry,changes) {
  requireId(account);
  const image=readImage(store,source,account);
  if(!image || entry.kind!=='prompt') throw Error('没有可分享的图片');
  entry.imageId=randomUUID();
  changes[`submissions/media/${entry.imageId}.json`]={image};
}

export function publishImages(store,previousPublicAssets,nextPublicAssets,changes) {
  const old=new Set(previousPublicAssets.map(asset=>asset.id));
  const added=nextPublicAssets.filter(asset=>asset.imageId && !old.has(asset.id));
  if(!added.length) return;
  const queue=store.read('submissions/queue.json',[]);
  for(const asset of added) {
    const entry=queue.find(x=>x.id===asset.submission && !x.published && !x.rejected);
    if(!entry?.imageId || asset.kind!=='prompt') throw Error('缺少已授权的投稿图片');
    const image=readSubmissionImage(store,entry);
    changes[`data/media/${requireId(asset.imageId)}.json`]={image};
  }
}
