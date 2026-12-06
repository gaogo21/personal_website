# IP 部署与一键更新

访问地址：<http://103.85.227.193:5186>，后台：<http://103.85.227.193:5186/admin/>。
使用首次迁移的本地管理员账号和密码登录。服务由 systemd 托管，以独立的 `personal-website` 用户运行，不需要 Nginx。

## 本地更新

在项目根目录执行：

```sh
./deploy
```

本机需要 Bash、Python 3、Git、Node.js/npm、OpenSSH、OpenSSL 和 shasum。脚本使用现有 SSH 配置和密钥登录 `103.85.227.193`，不保存 SSH 密码；可通过 `DEPLOY_HOST` 指定已按相同目录结构配置好的另一台服务器。

脚本先运行 `npm test`，再打包 Git 跟踪的现存文件及未被忽略的新文件，包含本地未提交的修改。部署的是当前工作区，不要求提前提交或推送 GitHub。服务器端先校验 SHA256、安装 Linux 生产依赖，并用一次性空数据库检查启动；准备失败时线上服务继续运行。

打包明确排除 `.git/`、`.fieldnotes/`、本地依赖、环境变量文件、密钥、数据库文件、缓存和测试输出。部署包不包含线上数据，旧版代码中的已删除文件也不会残留在新版中。

## 线上目录

| 路径 | 用途 |
| --- | --- |
| `/opt/personal-website/app/` | 当前代码和 Linux 生产依赖 |
| `/opt/personal-website/backups/` | 最多三个历史代码版本，含各版生产依赖 |
| `/opt/personal-website/staging/` | 安装和检查新版本的暂存区 |
| `/opt/personal-website/incoming/` | 临时上传文件，部署结束清除 |
| `/opt/personal-website/runtime/` | 本站独立 Node.js 运行时 |
| `/var/lib/personal-website/` | 唯一线上数据目录，含 SQLite 数据库、媒体和生图加密密钥 |
| `/etc/personal-website/environment` | 仅服务器保存的运行配置 |

部署获取互斥锁，避免并发替换。新版本验证通过后，如果已有三个代码备份，先删除最旧的一个；再停止服务，将当前代码整体移入带 UTC 时间戳的备份目录，切换新代码并启动。首次部署没有旧代码，因此不生成备份。普通更新会短暂中断访问。

线上健康检查失败时自动恢复上一版代码并重启。**代码备份不包含数据库；部署、备份轮换和回滚均不复制、清空或恢复线上数据库，也不再上传本地数据库。**运行配置、systemd 服务配置和 Node.js 运行时不随普通代码更新自动覆盖。

部署流程的隔离回归测试为 `python3 tests/deployment.test.py`（需要 Linux、Node.js 和 flock）；它在临时目录模拟服务管理，验证连续更新只保留三个备份、依赖安装失败不切换、健康检查失败恢复旧代码，以及数据和加密密钥始终不变，不操作真实线上服务。

首次迁移使用 SQLite backup API 生成包含 WAL 已提交内容的一致性快照，同时复制 `image-generation.key`。本机 Vision 可执行缓存和本地历史数据库备份无需迁移。以后应在网页后台维护线上内容；本地内容修改不会自动同步。

应用启动本身可能自动建表或迁移数据结构；后续涉及数据库结构变更时，需要保持旧版代码兼容。代码回滚不代表数据库结构回滚。数据目录需要独立备份，尤其必须保留 `image-generation.key` 才能解密已保存的生图凭据。

## 运维

```sh
ssh 103.85.227.193 'systemctl status personal-website --no-pager'
ssh 103.85.227.193 'journalctl -u personal-website -n 100 --no-pager'
ssh 103.85.227.193 'systemctl restart personal-website'
```

`scripts/personal-website.service` 和 `scripts/personal-website.env.example` 是首次配置模板。默认本地运行仍只监听 `127.0.0.1`；服务器通过 `FIELDNOTES_HOST` 开放监听，并通过 `FIELDNOTES_PUBLIC_ORIGIN` 明确允许公网地址，继续校验后台写入的同源请求。

IP HTTP 访问没有传输加密。需要保护管理流量时，可执行 `ssh -N -L 15186:127.0.0.1:5186 103.85.227.193`，通过 `http://127.0.0.1:15186/admin/` 管理。Linux 服务器不能使用 Apple Vision OCR，使用 OCR 需另外配置百度凭据；生图配置随首次数据库及加密密钥迁移。
