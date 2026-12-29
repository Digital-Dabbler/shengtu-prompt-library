import {serveLibrary} from './live.mjs'
import {site711,config711} from './site711.mjs'
import {site7e} from './site7e.mjs'
import {createPiChat} from './chat711.mjs'
import {vault712} from './vault712.mjs'
import {modelAdmin} from './admin712.mjs'
import {runNative} from '../pi-sdk/native.mjs'
import {buildTools,skillsDir} from '../pi-sdk/tools.mjs'

export function startLive711(config=config711(),settings,inject={}){
 const env=config.release===true?site7e(config):site711(config)
 if(config.release&&config.port===0&&!settings&&!inject.vault)throw Error('隔离演练需显式提供本地模型替身')
 const admin=settings?null:modelAdmin(inject.vault??vault712(env.runtime),inject.test)
 settings??=admin.settings
 if(typeof settings.analyze!=='function')throw Error('新版不能回退到旧版模型')
 const makeChat=s=>createPiChat({...s,run:runNative,buildTools,skillsDir})
 return serveLibrary({...config,analyze:settings.models.length||settings.imageModel||settings.textModel?settings.analyze:null},env,makeChat(settings),true,admin&&{dispatch:admin.dispatch,makeChat})
}
