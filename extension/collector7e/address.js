// 两端共用；先核对原文，不接受 URL 自动折叠的缩写、前导零和地址尾缀。
function serverSite(value){
  if(typeof value!=='string'||value.length>64)return null
  const host=/^(?:http:\/\/)?((?:[0-9]{1,3}\.){3}[0-9]{1,3})(?::47823)?\/?$/i.exec(value.trim())?.[1]
  if(!host||!host.split('.').every(x=>String(Number(x))===x&&Number(x)<256))return null
  const [a,b]=host.split('.').map(Number)
  if(host!=='127.0.0.1'&&a!==10&&!(a===172&&b>=16&&b<=31)&&!(a===192&&b===168))return null
  return `http://${host}:47823/`
}
