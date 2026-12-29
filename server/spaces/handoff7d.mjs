// 只在本机原生服务实例内短暂保留原登录，不另发长期令牌。
import {randomBytes} from 'node:crypto'
import {check} from './site.mjs'

const lifetime=30000
export function createHandoff({native,lan,auth}){
 if(native!==true||lan!==false)return null
 const pending=new Map()
 function take(ticket){
  const entry=pending.get(ticket)
  if(entry){
   pending.delete(ticket)
   clearTimeout(entry.timer)
  }
  return entry
 }
 function issue(token,library){
  check(pending.size<128,'待打开的网页过多，请稍后重试')
  const ticket=randomBytes(32).toString('hex')
  const timer=setTimeout(()=>pending.delete(ticket),lifetime).unref()
  pending.set(ticket,{token,library,timer,expires:Date.now()+lifetime})
  return {ticket}
 }
 function redeem({ticket},library){
  // 先同步取走，再核对原登录；即使校验失败，也不允许重试同一张票。
  const entry=take(ticket)
  if(!entry||entry.expires<=Date.now()||entry.library!==library||!auth.verify(entry.token))return null
  return {token:entry.token}
 }
 function clear(){for(const ticket of pending.keys())take(ticket)}
 return {issue,redeem,clear}
}
