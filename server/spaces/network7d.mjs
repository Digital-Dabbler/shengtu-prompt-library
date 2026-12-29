// 7D 只监听一个明确地址，不从请求头或环境变量推断局域网模式。
import {isIPv4} from 'node:net'

const loopback='127.0.0.1'
function privateIPv4(address){
 if(typeof address!=='string'||!isIPv4(address))return false
 const [a,b]=address.split('.').map(Number)
 return a===10||a===172&&b>=16&&b<=31||a===192&&b===168
}

export function network7d({lanAddress:bind=loopback}={}){
 if(bind!==loopback&&!privateIPv4(bind))throw Error('请指定单个局域网私有 IPv4 地址或本机 127.0.0.1')
 function accept(req,port){
  const peer=req.socket.remoteAddress
  if(bind===loopback?peer!==loopback:!privateIPv4(peer))return false
  // Node 可能在 headers 中丢弃重复的 Host；用原始分组额外检查唯一性。
  const distinct=req.headersDistinct
  if(distinct&&(distinct.host?.length!==1||distinct.origin?.length>1))return false
  const {host,origin,'sec-fetch-site':site}=req.headers
  const authority=port===80?bind:bind+':'+port
  return host===authority&&(origin===undefined||origin==='http://'+authority)&&
    (site===undefined||site==='same-origin'||site==='none'||
     req.method==='GET'&&req.url==='/'&&['iframe','document'].includes(req.headers['sec-fetch-dest']))
 }
 return {bind,accept}
}
