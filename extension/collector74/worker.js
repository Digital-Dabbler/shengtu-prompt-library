// 独立测试扩展。右键收集时不需要打开面板。
if (typeof importScripts === 'function') {
  importScripts('web7d.js');
  importScripts('image.js');
}
const site = 'http://127.0.0.1:57837/';
const {local, session} = chrome.storage;
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});
chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.removeAll(() => {
  chrome.contextMenus.create({id:'text', contexts:['selection'], title:'发送到词库'});
  chrome.contextMenus.create({id:'image', contexts:['image'], title:'发送到词库'});
}));

// 一次只处理一次读改写。切换目标与右键点击按到达顺序执行。
let pending = Promise.resolve();
function serial(job) {
  const result = pending.then(job);
  pending = result.catch(() => {});
  return result;
}

async function keyFor(scope) {
  if (typeof scope !== 'string' || scope.length > 256) throw Error();
  const pair = JSON.parse(scope);
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(x => typeof x === 'string' && x.trim())) throw Error();
  const bytes = new TextEncoder().encode(JSON.stringify(pair));
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
}

async function sync({scope, previous, claim, ack}) {
  const {active} = await session.get('active');
  const empty = {ok:true, items:[]};
  if (scope === null) {
    if (active === await keyFor(previous)) await session.remove('active');
    return empty;
  }
  const key = await keyFor(scope);
  if (key !== active) {
    if (claim !== true) return empty;
    await session.set({active:key});
  }
  const queue = (await local.get(key))[key] || [];
  if (queue.length && Array.isArray(ack) && ack.includes(queue[0].id)) {
    queue.shift();
    if (queue.length) await local.set({[key]:queue});
    else await local.remove(key);
  }
  return {ok:true, items:queue.slice(0,1)};
}

chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.url!==chrome.runtime.getURL('panel.html')||message?.type!=='c74:sync')return false;
  serial(()=>sync(message)).then(reply,()=>reply({ok:false,items:[]}));
  return true;
});
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  if (message?.type !== 'c74:sync' || sender.frameId !== 0 || sender.origin !== new URL(site).origin ||
      sender.url?.split(/[?#]/)[0] !== site) return false;
  serial(() => sync(message)).then(reply, () => reply({ok:false, items:[]}));
  return true;
});

function status(tab, info, ok, title) {
  chrome.action.setBadgeBackgroundColor({color:ok ? '#177955' : '#b82e21'});
  chrome.action.setBadgeText({text:ok ? '✓' : '!'});
  chrome.action.setTitle({title});
  if (tab?.id != null && chrome.scripting) {
    return chrome.scripting.executeScript({target:{tabId:tab.id}, args:[info.pageUrl,title], func:(page,message)=>{
      if (location.href !== page || document.visibilityState !== 'visible') return;
      const notice = document.createElement('div');
      notice.style.cssText = 'all:initial;position:fixed;top:16px;right:16px;z-index:2147483647;pointer-events:none;padding:10px 16px;background:#222;color:white;border-radius:8px;font:14px/1.5 sans-serif;max-width:300px';
      notice.textContent = message;
      document.documentElement.append(notice);
      setTimeout(()=>notice.remove(), 3500);
    }}).catch(()=>{}); // 浏览器内部页等不允许注入，仍保留图标提示。
  }
}

// 首选直接读取右键传来的原图，不带凭据、不跟随跳转。
const limit = 5 * 1024 * 1024;
async function picture(src) {
  if (!src || src.length > Math.ceil(limit / 3) * 4 + 64) throw Error();
  const url = new URL(src);
  if (url.username || url.password || (!['http:', 'https:'].includes(url.protocol) &&
      !/^data:image\/(png|jpeg|webp|gif|avif|bmp);base64,/i.test(src))) throw Error();
  const response = await fetch(url, {
    credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', cache:'no-store', signal:AbortSignal.timeout(8000)
  });
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !['image/png','image/jpeg','image/webp','image/gif','image/avif','image/bmp'].includes(type) ||
      Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw Error();
  }
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw Error();
    }
    chunks.push(value);
  }
  let blob = new Blob(chunks, {type});
  const bitmap = await createImageBitmap(blob);
  try {
    if (!['image/png','image/jpeg','image/webp'].includes(type)) blob = await renderBitmap(bitmap);
  } finally { bitmap.close(); }
  return imageData(blob);
}

async function imageData(blob) {
  if (!blob.size || blob.size > limit) throw Error();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i+16384));
  return `data:${blob.type};base64,${btoa(binary)}`;
}

async function collect(info, tab) {
  const report = (ok,title) => status(tab,info,ok,title);
  const {active} = await session.get('active');
  if (!active) return report(false, '尚未收集，请点击图标并登录词库侧栏');
  const item = {id:crypto.randomUUID(), createdAt:new Date().toISOString(), kind:info.menuItemId};
  try { item.sourceHost = new URL(info.pageUrl).hostname.slice(0,120); } catch { item.sourceHost = ''; }
  if (item.kind === 'text') {
    item.text = info.selectionText?.trim();
    if (!item.text || item.text.length > 12000) return report(false, '未收集，请选中 1 至 12000 字');
  } else if (item.kind === 'image') {
    try { item.dataUrl = await picture(info.srcUrl); }
    catch {
      try { item.dataUrl = await pagePicture(info,tab); }
      catch { return report(false, '图片未收集：请让单张图片完整显示、无遮挡后重试，或手动添加 5 MB 以内的 PNG、JPEG 或 WebP'); }
      if (!item.dataUrl) return report(false,'已取消，未收集图片');
    }
  } else return;
  const queue = (await local.get(active))[active] || [];
  queue.push(item);
  await local.set({[active]:queue});
  return report(true, '已暂存，点击打开侧栏，在收录中查看');
}

chrome.contextMenus.onClicked.addListener((info,tab) => serial(() => collect(info,tab))
  .catch(() => status(tab,info,false, '未能暂存，请检查扩展存储空间，先处理已有草稿')));
