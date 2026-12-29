// 经典 service worker 脚本。只给已授权的这次右键操作使用。
async function renderBitmap(bitmap, x=0, y=0, width=bitmap.width, height=bitmap.height) {
  if (width * height > 24000000) throw Error();
  const canvas = new OffscreenCanvas(width,height);
  canvas.getContext('2d').drawImage(bitmap,x,y,width,height,0,0,width,height);
  const png = await canvas.convertToBlob({type:'image/png'});
  return png.size <= limit ? png : canvas.convertToBlob({type:'image/webp',quality:0.9});
}

// executeScript 序列化后独立运行。只比对实际显示的地址，不回传页面内容或其他图片地址。
async function selectedImage(page, src, maxBytes, key) {
  if (location.href !== page || document.visibilityState !== 'visible') return;
  let image;
  for (const candidate of document.images) {
    if (candidate.currentSrc !== src) continue;
    if (image) return;
    image = candidate;
  }
  if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return;

  function encode(source,width,height) {
    if (width * height > 24000000) throw Error();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(source,0,0,width,height);
    for (const type of ['image/png','image/webp']) {
      const data = canvas.toDataURL(type,0.9);
      if (data.startsWith(`data:${type};base64,`) && data.length <= Math.floor(maxBytes/3)*4) return data;
    }
    throw Error();
  }
  try { return {data:encode(image,image.naturalWidth,image.naturalHeight)}; }
  catch { /* 跨域图片可能只允许显示，不能导出像素。 */ }
  const url = new URL(src);
  if (url.origin === location.origin && /^https?:$/.test(url.protocol)) {
    try {
      const response = await fetch(src,{mode:'same-origin',credentials:'omit',redirect:'error',
        referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(5000)});
      if (!response.ok || !/^image\/(png|jpeg|webp|gif|avif|bmp)(;|$)/i.test(response.headers.get('content-type'))) {
        await response.body?.cancel();
        throw Error();
      }
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const {value,done} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) { await reader.cancel(); throw Error(); }
        chunks.push(value);
      }
      const bitmap = await createImageBitmap(new Blob(chunks));
      try { return {data:encode(bitmap,bitmap.width,bitmap.height)}; }
      finally { bitmap.close(); }
    } catch { /* 不使用网页的登录凭据重试。 */ }
  }
  // isVisible 检查遮挡；仅有几何相交、抽样命中或浏览器不支持时一律不截。
  function visible(element) {
    return new Promise(resolve=>{
      const observer = new IntersectionObserver(([entry])=>{
        clearTimeout(timer);
        observer.disconnect();
        resolve(entry.isVisible === true && entry.intersectionRatio === 1);
      }, {trackVisibility:true,delay:100,threshold:1});
      const timer = setTimeout(()=>{ observer.disconnect(); resolve(false); },1200);
      observer.observe(element);
    });
  }
  const {left,top,width,height,right,bottom} = image.getBoundingClientRect();
  const view = {left,top,width,height,dpr:devicePixelRatio,w:innerWidth,h:innerHeight};
  function stable(element) {
    const rect = element.getBoundingClientRect();
    return document.visibilityState === 'visible' && location.href === page && image.currentSrc === src &&
      view.w === innerWidth && view.h === innerHeight && view.dpr === devicePixelRatio &&
      (!window.visualViewport || window.visualViewport.scale === 1) &&
      rect.left === left && rect.top === top && rect.width === width && rect.height === height;
  }
  if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight || width < 2 || height < 2 ||
      !stable(image) || !(await visible(image))) return;
  if (!confirm('词库无法直接读取这张图片。是否临时截取当前标签页的可见区域，只裁出这张图片？\n只暂存白底裁剪图，不保存或发送整页截图。请不要切换页面。')) return {cancelled:true};
  if (!stable(image) || !(await visible(image))) return;

  // 透明图下方可能有页面文字。用白底隔离所选图，原位短暂显示；不改变网页原有元素。
  const host = document.createElement('div');
  host.style.cssText = `all:initial!important;position:fixed!important;left:${left}px!important;top:${top}px!important;width:${width}px!important;height:${height}px!important;z-index:2147483647!important;display:block!important;`;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * view.dpr);
  canvas.height = Math.ceil(height * view.dpr);
  if (canvas.width * canvas.height > 24000000) return;
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  const ctx = canvas.getContext('2d',{alpha:false});
  ctx.fillStyle = 'white';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  const scale = Math.min(canvas.width/image.naturalWidth,canvas.height/image.naturalHeight);
  const w = image.naturalWidth*scale, h = image.naturalHeight*scale;
  ctx.drawImage(image,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
  host.attachShadow({mode:'closed'}).append(canvas);
  function remove() { host.remove(); delete window[key]; }
  const timer = setTimeout(remove,5000);
  window[key] = async verify => {
    try {
      return verify && await visible(host) && stable(host) && stable(image) && window[key] != null;
    } finally { clearTimeout(timer); remove(); }
  };
  document.documentElement.append(host);
  // 等待浏览器报告新画布已可见；切到后台不渲染时也要能超时退出。
  if (!(await visible(host)) || !stable(host) || !stable(image)) { remove(); return; }
  return {view};
}

async function pagePicture({pageUrl,srcUrl,frameId=0},tab) {
  if (!tab?.active || frameId !== 0 || !/^https?:/.test(pageUrl) || !srcUrl || srcUrl.length > 7000000) throw Error();
  const url = new URL(srcUrl);
  if (!['https:','http:','blob:','data:'].includes(url.protocol) || url.username || url.password) throw Error();
  const key = crypto.randomUUID();
  const [response] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:selectedImage,args:[pageUrl,srcUrl,limit,key]});
  if (response?.frameId !== 0 || !response.result) throw Error();
  const {data,cancelled,view} = response.result;
  if (data) return data;
  if (cancelled) return null;
  if (!view || !response.documentId) throw Error();
  return cropSelected(tab,response.documentId,key,view);
}

async function cropSelected({id,windowId},documentId,key,{left,top,width,height,dpr,w,h}) {
  // captureVisibleTab 只接受窗口号。前后查活动标签，并拒绝中途切走又切回的结果。
  let changed = false;
  function activated(event) { if (event.windowId === windowId) changed = true; }
  async function checkTab() {
    const [active] = await chrome.tabs.query({active:true,windowId});
    if (changed || active?.id !== id) throw Error();
  }
  let screen, verified;
  chrome.tabs.onActivated.addListener(activated);
  try {
    await checkTab();
    screen = await chrome.tabs.captureVisibleTab(windowId,{format:'png'});
    await checkTab();
  } finally {
    chrome.tabs.onActivated.removeListener(activated);
    const [after] = await chrome.scripting.executeScript({target:{tabId:id,documentIds:[documentId]},
      func:(key,verify)=>window[key]?.(verify),args:[key,!!screen && !changed]});
    verified = after?.documentId === documentId && after.result === true;
  }
  if (!verified) throw Error();
  const bitmap = await createImageBitmap(await (await fetch(screen)).blob());
  try {
    if (Math.abs(bitmap.width-w*dpr)>1 || Math.abs(bitmap.height-h*dpr)>1) throw Error();
    const x = Math.ceil(left*dpr), y = Math.ceil(top*dpr);
    const right = Math.min(bitmap.width,Math.floor((left+width)*dpr));
    const bottom = Math.min(bitmap.height,Math.floor((top+height)*dpr));
    if (x < 0 || y < 0 || right <= x || bottom <= y) throw Error();
    return await imageData(await renderBitmap(bitmap,x,y,right-x,bottom-y));
  } finally { bitmap.close(); }
}
