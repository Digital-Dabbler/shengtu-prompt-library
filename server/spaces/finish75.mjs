// 同一库大量结果在同一轮完成时，让出执行机会给网络和取消请求。
// 不持有数据快照、不重发模型调用；轮到后由各自的任务再次确认归属与取消状态。
const turns=new WeakMap()
export function finishTurn(store){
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
