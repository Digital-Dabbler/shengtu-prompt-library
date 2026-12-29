import test from 'node:test'
import assert from 'node:assert/strict'
import {openingIdeas} from '../prototype7/model.mjs'

test('同一空会话稳定，不同会话换方向，重新挂载不继承建议进度',()=>{
 const ideas=openingIdeas(),first=ideas({sessionId:'a'})
 assert.equal(first.length,3)
 assert.deepEqual(ideas({sessionId:'a'}),first)
 assert.ok(ideas({sessionId:'b'}).some(x=>!first.some(y=>x.label===y.label)))
 assert.deepEqual(ideas({sessionId:'a'}),first)
 assert.deepEqual(openingIdeas()({sessionId:'b'}),first)
})

test('按素材、参考图、文档和混合输入提供对应建议，不读取素材和附件内容',()=>{
 const ideas=openingIdeas(),item={get title(){assert.fail()},get text(){assert.fail()},get data(){assert.fail()}}
 const inputs={items:[item],images:[item],files:[item]}
 for(const [key,pattern] of [['items',/素材/],['images',/图片|参考图/],['files',/文档/]]){
  const options=ideas({[key]:[item]})
  assert.equal(options.length,3);assert.ok(options.every(x=>pattern.test(x.prompt)))
 }
 const all=ideas(inputs)
 assert.equal(new Set(all.map(x=>x.label)).size,3)
 assert.ok(all.every(x=>x.prompt&&x.label&&x.icon))
 for(const type of ['素材','参考图','文档'])assert.ok(all.some(x=>x.prompt.includes(type)))
 assert.deepEqual(ideas(inputs),all)
})

test('只依据允许查看的收藏和最近个人记录调整建议，无标题、文件名或正文泄露',()=>{
 const ideas=openingIdeas(),row={star:true,source:'个人',added:Date.now(),get title(){assert.fail()},get text(){assert.fail()}}
 const overview=rows=>ideas({rows}).map(x=>x.label).join(' ')
 assert.match(overview([row]),/收藏/);assert.match(overview([row]),/最近/)
 assert.doesNotMatch(overview([{source:'公共',added:Date.now()},{source:'个人',added:1}]),/收藏|最近/)
 assert.doesNotMatch(overview([]),/收藏|最近/)
})
