import test from 'node:test'
import assert from 'node:assert/strict'
import {renderMarkdown} from '../prototype7/markdown713.mjs'

test('长提示词与纯文本使用可折行样式，独立复制保留原始空格和换行',()=>{
 const text='  Moonlit coast, '+ 'mist '.repeat(80)+'\r\n\r\n星光与浪花。  '
 for(const label of ['','text','plaintext','txt','Prompt','negative prompt','正向提示词','中文提示词','提示词','markdown']){
  const codes=['前一段'],html=renderMarkdown('```'+label+'\r\n'+text+'\r\n```',codes)
  assert.match(html,/class="ch-code ch-prompt"/)
  assert.match(html,/data-chat="copyCode" data-i="1"/)
  assert.doesNotMatch(html,/复制代码/)
  assert.deepEqual(codes,['前一段',text])
 }
})

test('混排时程序代码仍保留代码样式和分段索引；无标记的自然语言不误判为代码',()=>{
 const codes=[]
 const html=renderMarkdown(['~~~js','const a = 1;','~~~','```','function draw() {','  return true','}','```','```','A portrait in soft light, shot on 85mm.','```'].join('\n'),codes)
 assert.equal(html.match(/class="ch-code"/g)?.length,2)
 assert.equal(html.match(/class="ch-code ch-prompt"/g)?.length,1)
 assert.deepEqual(codes,['const a = 1;','function draw() {\n  return true\n}','A portrait in soft light, shot on 85mm.'])
 assert.match(html,/data-i="2"/)
})

test('文本块里的标签和语言名只作为文字；未闭合内容仍能复制',()=>{
 const codes=[],html=renderMarkdown('```<img src=x>\n</code><script>bad()</script>\n```\n```text\n<a>\n  末行',codes)
 assert.doesNotMatch(html,/<img|<script|<a>/)
 assert.match(html,/&lt;img src=x&gt;/)
 assert.match(html,/class="ch-code ch-prompt"/)
 assert.deepEqual(codes,['</code><script>bad()</script>','<a>\n  末行'])
})
