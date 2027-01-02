// 同一库大量结果在同一轮完成时，让出执行机会给网络和取消请求。
// 不持有数据快照、不重发模型调用；轮到后由各自的任务再次确认归属与取消状态。
import {setTimeout as delay} from 'node:timers/promises'
const turns=new WeakMap(),checks=new WeakMap()
export function watchVolume(store,check){checks.set(store,check)}
// 只在提交前等待原目录恢复，不重跑分析，也不重放结果不明的写入。
async function reconnect(check,signal){
 for(let i=0;i<120&&!signal.aborted;i++){
  await delay(i===0?250:1000,null,{signal}).catch(()=>{})
  if(signal.aborted)return
  try{check();return}catch{}
 }
 if(!signal.aborted)throw Error('原资源库仍离线，结果未保存')
}
export function finishTurn(store,signal){
 const check=checks.get(store)
 if(check){try{check()}catch{return reconnect(check,signal)}}
 let queue=turns.get(store)
 if(!queue){
  queue={free:10,waiting:[]};turns.set(store,queue)
  setImmediate(function advance(){
   if(!queue.waiting.length){turns.delete(store);return}
   const batch=queue.waiting.splice(0,4)
   for(const resume of batch)resume()
   setImmediate(advance)
  })
 }
 if(queue.free>0){queue.free--;return}
 return new Promise(resolve=>queue.waiting.push(resolve))
}
