// 服务端只保存随机团队邀请码的摘要。普通备份只取账号信息，不复制运行目录。
import {randomBytes,randomUUID,createHash,timingSafeEqual} from 'node:crypto'
import {lstatSync} from 'node:fs'
import {join} from 'node:path'
import {check,put,readJson} from './site.mjs'

export function invitations({runtime,siteId}){
 const file=join(runtime,'invite-e7.json'),initial=randomUUID(),failures=new Map()
 const digest=code=>createHash('sha256').update(siteId+'\n'+code).digest()
 const error='邀请设置异常，请在服务器上核对本站记录'
 function read(){
  check(lstatSync(runtime).isDirectory(),error)
  if(!lstatSync(file,{throwIfNoEntry:false}))return {revision:initial,hash:null}
  const state=readJson(file)
  check(state?.format==='invite-e7-1'&&state.siteId===siteId&&typeof state.revision==='string'&&
   /^[a-f0-9-]{36}$/.test(state.revision)&&(state.hash===null||typeof state.hash==='string'&&/^[a-f0-9]{64}$/.test(state.hash)),error)
  return state
 }
 function manage({action,revision}){
  const state=read()
  if(action==='get')return {enabled:state.hash!==null,revision:state.revision}
  check(['rotate','close'].includes(action),'不支持此邀请操作')
  check(revision===state.revision,'邀请状态已变化，请重新打开后再试')
  const code=action==='rotate'?randomBytes(16).toString('base64url'):null
  const next={format:'invite-e7-1',siteId,revision:randomUUID(),hash:code?digest(code).toString('hex'):null}
  put(file,next);failures.clear()
  return {enabled:!!code,revision:next.revision,...code&&{code}}
 }
 function accept(value,peer){
  // 错码仅限制当前来源，固定窗口不因重复尝试延期；管理员换码后立即清零。
  const now=Date.now(),last=failures.get(peer)
  const window=last&&now<last.until?last:{until:now+60000,count:0}
  if(window.count>=10)return false
  const code=typeof value==='string'&&value.length<=64?value.trim():''
  try{
   const {hash}=read()
   if(hash&&/^[A-Za-z0-9_-]{22}$/.test(code)&&timingSafeEqual(digest(code),Buffer.from(hash,'hex'))){
    failures.delete(peer);return true
   }
  }catch{ /* 设置损坏时拒绝注册，不影响现有账号。 */ }
  window.count++;failures.set(peer,window)
  if(failures.size>1024)failures.delete(failures.keys().next().value)
  return false
 }
 return {manage,accept}
}
