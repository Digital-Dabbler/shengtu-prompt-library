// 7D.5 模拟站入口。父目录和端口校验独立于正式入口。
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {lstatSync,readFileSync} from 'node:fs'
import {check} from '../server/spaces/site.mjs'
import {site711} from '../server/spaces/site711.mjs'
import {checkLocation} from '../server/spaces/storage.mjs'
import {captureSite,verifySite,fingerprint75} from './site-d75.mjs'
import {backups} from './backup-core7.mjs'
export {retain75} from './backup-core7.mjs'

function parentOf(config,dir){
 const parent=dirname(config.base)
 check(config.port===0&&config.base===join(parent,'swc-pi711')&&dirname(parent)===tmpdir()&&/^swc-pi711-\w{6}$/.test(basename(parent))&&dir===join(parent,'backups'))
 checkLocation(parent,{parent:true})
 const marker=join(parent,'.d75'),s=lstatSync(marker)
 check(s.isFile()&&s.nlink===1&&readFileSync(marker,'utf8')==='offline-75'&&!lstatSync(join(parent,'.d74'),{throwIfNoEntry:false}),'仅允许独立演练站点')
 return parent
}
export const {backup:backup75,list:list75,unpack:unpack75,startBackups}=backups({
 format:'d75-1',parentOf,open:site711,captureSite,verifySite,fingerprint:fingerprint75
})
