// 分组是单次请求的预算，不是收录数量限制。图片预估使用文件大小，提交按编码后的实际长度复核。
export function partition75(rows,kind,joint=true){
 const image=kind==='image',limit=joint?(image?5:10):1,budget=image?18*1024*1024:24000
 const groups=[];let part=[],used=0
 for(const row of rows){
  const size=image?(row.image?.length??Math.min(5*1024*1024,(row.file?.size||0)*4/3)):row.text.length
  if(part.length&&(part.length>=limit||used+size>budget)){groups.push(part);part=[];used=0}
  part.push(row);used+=size
 }
 if(part.length)groups.push(part)
 return groups
}
