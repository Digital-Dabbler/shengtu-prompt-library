// 7D 只监听明确指定的地址，不从请求头或环境变量推断局域网模式。
// 局域网模式下同时让本机回环可用：绑定所有接口，但请求只放行「本机」和「指定的那个地址」。
import {isIPv4} from 'node:net'

const loopback='127.0.0.1'
// 坐在服务器本机的人：回环来源，或直接连本机正在监听的那个地址。
// 局域网成员无法伪造 TCP 源地址，所以把服务器自身地址也算本机不会放宽权限。
export const isLocalRequest=(req,bind)=>{
 const address=req?.socket?.remoteAddress
 return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)||(!!bind&&address===bind)
}
function privateIPv4(address){
 if(typeof address!=='string'||!isIPv4(address))return false
 const [a,b]=address.split('.').map(Number)
 return a===10||a===172&&b>=16&&b<=31||a===192&&b===168
}

export function network7d({lanAddress:bind=loopback}={}){
 if(bind!==loopback&&!privateIPv4(bind))throw Error('请指定单个局域网私有 IPv4 地址或本机 127.0.0.1')
 const listen=bind===loopback?loopback:'0.0.0.0',allowed=bind===loopback?[loopback]:[bind,loopback]
 function accept(req,port){
  const peer=req.socket.remoteAddress
  // 本机回环始终可用；其他来源必须是私网地址，公网一律拒绝。
  if(!isLocalRequest(req)&&(bind===loopback||!privateIPv4(peer)))return false
  // Node 可能在 headers 中丢弃重复的 Host；用原始分组额外检查唯一性。
  const distinct=req.headersDistinct
  if(distinct&&(distinct.host?.length!==1||distinct.origin?.length>1))return false
  const {host,origin,'sec-fetch-site':site}=req.headers
  const allowedHost=allowed.some(authority=>{
   const value=port===80?authority:authority+':'+port
   return host===value&&(origin===undefined||origin==='http://'+value)
  })
  return allowedHost&&(site===undefined||site==='same-origin'||site==='none'||
   req.method==='GET'&&req.url==='/'&&['iframe','document'].includes(req.headers['sec-fetch-dest']))
 }
 return {bind,listen,accept}
}
