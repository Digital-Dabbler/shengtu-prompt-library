// 仅比较实际共享的内容；不改动正文内部空白，不以标题代替正文。
export function signature(x){
 const fields=x.kind==='plan'?['text','avoid','usage','styleText']:['text']
 return JSON.stringify([x.kind,...fields.map(k=>(x[k]??'').trim())])
}
