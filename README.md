# 生图词库 · 统一开发和运行目录

日常使用无需打包。直接从根目录启动服务，浏览器加载 `extension` 文件夹；同事只需复制这个文件夹。修改后按需重启服务、刷新网页或重载插件。详见[维护说明](docs/维护说明.md)。已运行的站点不要重新初始化。

运行 `node --test` 执行隔离测试，`node scripts/guard-e7.mjs` 检查提交范围。以下为在其他电脑独立部署的说明。

每个部署地点独立建站。这里只保存运行代码、通用分类、通用示例和专业技能。严禁提交任何私人或团队资源库、运行区、聊天、账号、邀请码、模型授权、备份及部署地址。不要把旧仓作为远程或合并旧历史。

## 首次取得代码

1. 在根目录执行 `git config --local core.hooksPath .githooks`，启用本机提交检查。克隆不会自动启用。再执行 `node scripts/guard-e7.mjs` 核对暂存区。仅允许固定清单中的文件。不要绕过钩子；远端仍应限制访问并独立审核。自动检查不能识别所有混入源代码的私人文字。
2. 在 Windows、Node 24.20 环境，审核依赖后在 server/pi-sdk 下运行 `npm ci --ignore-scripts` 安装锁定依赖。文档组件需要 Python 和 lxml、openpyxl、Pillow、python-docx、python-pptx、pypdf，可以用 SWC_DOC_PYTHON 指定解释器。依赖目录不提交。
3. 回根目录执行 `node scripts/release-e7.mjs 新目录`，输出 server7e 与 collector7e。不要将生成目录提交。只将 collector7e 交给使用者加载，服务器程序不含真实账号和授权。
4. 在独立机器确认端口 47823 空闲后，进入生成的 server7e，首次运行 `node scripts/launch-e7.mjs init`。不要在同一个 Windows 用户下重复建站。双击启动后由本机创建管理员，独立配置模型。不得把其他部署点的密钥或数据库复制到本仓库。
5. 经许可后使用 `node scripts/launch-e7.mjs restart 服务器私网地址` 在可信内网提供服务。管理员开启邀请，成员自行注册，完成后关闭。HTTP 未加密；不要开放公网。备份在程序目录以外，同盘备份不能防整盘损坏。
