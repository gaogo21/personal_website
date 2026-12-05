# Fieldnotes 个人志

使用 Node.js 22.13 或更高版本。在项目目录运行 `npm ci` 和 `npm run dev`，然后打开[个人主页](http://127.0.0.1:5186/)或[内容工作室](http://127.0.0.1:5186/admin/)。默认仅监听本机。服务器将内容保存在 `.fieldnotes/`，可用 `FIELDNOTES_DATA` 指定其他目录。

首次打开内容工作室时，自行设置管理员用户名和密码。用户名支持 1～64 个字符，密码需 10～256 个字符，并需再次确认；创建后使用该用户名登录。已有数据库中的管理员账号继续有效。

独立[阅读界面](http://127.0.0.1:5186/read/)按「大主题 → 分主题 → 文章」导航，支持黑白两种外观。文章可通过 `/read/?article=文章ID` 直接访问，原有 `/?article=文章ID` 链接会自动跳转。

## 写作和识别

在文章正文粘贴截图，点击图片即可选择「提取文字」「编辑说明」或「删除图片」。也可以从工具栏的「插入媒体 → 拍照转文字」选择原图。勾选「保留图片和识别文字」会将两者放进正文。刷新后，本机暂存会在同一浏览器、同一站点地址的文章编辑页恢复。

在 macOS 上默认使用 Apple Vision，首次识别需要已安装 Xcode 命令行工具。识别在运行网站的 Mac 上完成，无需 API 密钥。粘贴或选择文件后，可用原始图片识别；已正式保存并重新打开的文章使用服务器保存的展示图片。

要在服务器上使用百度手写文字识别，请配置以下环境变量并重新启动服务。

| 环境变量 | 值 |
| --- | --- |
| `FIELDNOTES_OCR_PROVIDER` | `baidu` |
| `BAIDU_OCR_API_KEY` | 已开通手写文字识别的百度应用 API Key |
| `BAIDU_OCR_SECRET_KEY` | 该应用的 Secret Key |
| `FIELDNOTES_OCR_MONTHLY_LIMIT` | 本站每个 UTC 自然月最多向识别接口发出的请求数，默认 400 |

云端模式会在点击「开始识别」前提示照片的接收方。本站的请求上限独立于云账号实际获赠或购买的额度。调整上限时请参考账号的可用余额。

## 测试

- `npm test` 运行数据、接口及前台布局的回归测试。
- `npm run test:browser` 使用本机安装的 Chrome 和临时数据库测试写作、恢复、发布、查书与工坊导入。默认使用可重复的外部服务测试数据。
- 在装有命令行工具的 Mac 上，`FIELDNOTES_BROWSER_LIVE=1 npm run test:browser` 使用真实的 Apple Vision、GitHub 和 Open Library 验证相同流程。

## 版本管理

仓库地址：<https://github.com/gaogo21/personal_website>，主分支为 `main`。

- 提交 `server/`、`dist/`、`scripts/`、`tests/`、README、Git 规则以及 `package.json` 和 `package-lock.json`。`dist/` 是当前直接维护和运行的前端，包含页面、样式、脚本、图片、字体、第三方包及其许可文件；项目目前没有重新生成它的构建步骤，不要忽略或删除它。
- 不提交 `node_modules/`、`.fieldnotes/`、SQLite 数据库及其 WAL/SHM 文件、`.env` 等本机配置和密钥、日志、缓存、浏览器自动化记录、`output/` 和测试报告；具体规则见 `.gitignore`。如需共享环境变量示例，只提交不含真实凭据的 `.env.example`。
- `.fieldnotes/` 中保存文章、上传媒体、管理员凭据及会话等本地状态。Git 不备份这些内容；备份或迁移时先停止服务，再单独备份整个数据目录。使用 `FIELDNOTES_DATA` 自定义路径时，也应将其放在仓库外或为该目录添加忽略规则。
- 密钥通过进程环境变量提供，应用不会自动加载 `.env` 文件。第三方文件的许可声明应随对应资源一起保留。

日常修改后先运行 `npm test`，用 `git status` 和 `git diff` 检查提交内容，再提交并推送到 `origin/main`。`.gitattributes` 统一文本文件使用 LF 换行。
