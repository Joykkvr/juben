# Plume

公司内部的多人剧本应用，和 Atelier 一脉相承。Plume 是法语「羽毛笔」；代码里的包名还叫 `juben`。剧本和分镜表是同一份内容，几个人可以同时写。

- 设计：[docs/superpowers/specs](docs/superpowers/specs)
- 实施计划：[docs/superpowers/plans](docs/superpowers/plans)

## 准备

需要 Node 24 和 pnpm 11。

```bash
pnpm install
```

国内网络下载 Prisma 的程序时可能断线，重试即可，或者先设置镜像：

```bash
export PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
```

要运行或打包桌面应用，再下载一次 Electron：

```bash
pnpm --filter @juben/desktop exec install-electron
```

## 开发

```bash
pnpm dev
```

然后打开 <http://localhost:5193/owner#dev>。改页面立即生效，改主机代码会自动重启。数据放在 `.data`，删掉就从头开始。

`pnpm desktop` 用现在的代码打开桌面应用，它的设置和装好的 Plume 分开存。

## 安装和使用

安装包有两个：Mac（Apple 芯片）的 `.dmg`，Windows 64 位的 `.exe`。没有买签名证书，每台电脑第一次打开要手动放行：

- **Mac**：打开 `.dmg`，把 Plume 拖进「应用程序」，再从那里打开。系统拦下时，到「系统设置 → 隐私与安全性」点「仍要打开」。
- **Windows**：双击安装包，出现蓝色提示时点「更多信息 → 仍要运行」。开了「智能应用控制」的 Windows 11 装不了。

第一次打开时选用途：

- **当主机**：选一台常开的电脑，剧本存在它上面，默认在 `~/plume`。关掉窗口后还在后台运行，要停下来就从 P 图标退出。
- **加入已有的主机**：管理员在「成员」页生成邀请链接，整条粘贴进来。不想装应用的人，直接用浏览器打开邀请链接也行。
- **从备份恢复**：主机坏了，或者要换一台电脑时用，见「备份和恢复」。

**升级**：管理员在「升级」页放进 `Plume-<版本>.upgrade`，再点「升级」。主机存好、覆盖安装、重新打开，大家的窗口自动接上，剧本不受影响。只有外壳变了，用应用的同事才会看到「升级这台电脑」，点一下就行。

**看主机的情况**：管理员打开「主机」页，能看到同事连不上时该填的地址、谁在线、最近一次保存、最近一次备份和剩余空间。有剧本存不进硬盘、空间快满时，这里会写明。

## 备份和恢复

主机每天凌晨 3 点备份一次，那时没开着就在打开以后补做，留最近 30 天的。也可以在「主机」页点「立即备份」。没有做成时，管理员打开应用就能在顶上看到原因（写剧本的那一页不显示）。

**先把备份换到别的地方。** 默认和剧本在同一块硬盘上，硬盘坏了会一起丢。在主机那台电脑的 Plume 里打开「主机」页，点「换个位置」，选移动硬盘或 NAS 上的文件夹：

- 备份里是全部剧本，没有加密。放在 NAS 上时，要限制谁能看这个文件夹。
- NAS 要设成开机自动连上，没连上就备份不了。
- Windows 上的 C 盘、D 盘常常是同一块硬盘，换到 D 盘不算换了地方，应用看不出来。
- Mac 会问要不要允许 Plume 访问，点「允许」。升级以后可能会再问一次。

**恢复**：在新电脑上装好 Plume，第一次打开时选「从备份恢复」，再选备份所在的文件夹和哪一天的。主机的数据坏了、启动不了时，那一页上也能点。主机还能打开时，从右上角头像的菜单里选「重新选择这台电脑的用途」，也能走到这一步。恢复以后：

- 把「主机」页上的地址发给同事，在「连不上主机」那一页填进去，不用重新加入。用浏览器打开的人要重新发一次邀请。
- 原来的主机不要再打开，不然会有两份不一样的剧本。

**只有一份剧本坏了时**，不用整个恢复。管理员在顶上能看到是哪一份，以前的备份这时都先留着，不清理。在另一台电脑上从坏掉以前那一天的备份恢复，把这份剧本导出来，再导入到主机里。原来的主机照常开着，恢复完说的「原来的主机别再打开」这次不用管。用完马上在那台电脑上重新选用途，别让它一直当主机，不然它会往同一个地方接着备份，以后分不清哪份是真的。坏了的那份移到回收站，下次备份就不再提醒。

不用 Plume 也能恢复：把那一天的 `.db.gz` 解压、改名成 `plume.db`，和 `images` 一起放进一个空文件夹，当主机时选它。

## 不装应用，直接运行主机

```bash
pnpm build
pnpm start
```

按提示打开链接，第一次要填团队名和名字，然后在「成员」页生成邀请链接发给同事。

要停下来，按 `Ctrl + C` 或者直接关掉终端窗口，主机会先保存再退出。

| 参数          | 默认                     | 说明                                             |
| ------------- | ------------------------ | ------------------------------------------------ |
| `--data`      | `~/plume`                | 数据放在哪。不要放在 iCloud、OneDrive 或网络盘里 |
| `--backup`    | 数据文件夹里的 `backups` | 备份到哪里，文件夹要先建好                       |
| `--port`      | `5190`                   | 端口                                             |
| `--owner-key` | 每次启动都换新           | 本机进入链接里的钥匙                             |

主机走内网 HTTP，只适合可信的公司内网，不要把端口映射到外网。

## 审稿

- **评论**：选中一段文字，或者点镜和格右边的评论按钮。只读的人也能写。写了没发的字存在这台电脑上，下次接着写。
- **版本**：主机会自动存，也可以在「版本」里自己存一个并起名。能对比两个版本，能恢复到旧版本。版本和剧本存在同一个地方，不能代替备份。
- **批准**：编辑点「提交批准」，管理员点「批准」。批准以后所有人只能看和评论，要改就由管理员退回草稿。

## 检查

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm e2e
pnpm e2e:desktop
```

`pnpm e2e` 用本机的 Chrome 打开真实页面，两个窗口同时操作。`pnpm e2e:desktop` 打开真的桌面应用，窗口是透明的，也不碰装好的 Plume。

推到 GitHub 以后，会在 Linux 和 Windows 上自动再跑一遍。

测试用的剧本只有格式是真的，文字是打乱的。用真实剧本核对识别结果：

```bash
JUBEN_SCRIPTS=<放着「…-纯剧本.md」的文件夹> pnpm vitest run packages/script/test/import.test.ts packages/script/test/export.test.ts
```

## 代码在哪

| 目录                | 内容                                             |
| ------------------- | ------------------------------------------------ |
| `packages/script`   | 剧本的结构、镜号和合计、导入导出、协作数据的操作 |
| `packages/contract` | 接口和协作通知的格式，页面和主机共用             |
| `packages/shell`    | 外壳、主机、页面三方的约定，升级包和备份的格式   |
| `apps/server`       | 主机：登录、权限、接口、协作、数据库、图片、备份 |
| `apps/web`          | 页面；`e2e` 是两个窗口的验收测试                 |
| `apps/desktop`      | 桌面外壳；`scripts` 里是打包和试装               |
| `patches`           | 对第三方库的修改，原因写在里面的 README          |

## 发新版

1. 改根目录 `package.json` 里的 `version`，要比上一版大。
2. 在 Mac 上打 Mac 的安装包：`pnpm package`。
3. 推到 `package/` 开头的分支，比如 `git push origin HEAD:package/0.3.2`。GitHub 会打出 Windows 安装包，再真的装一遍、升级一遍、卸载一遍。
4. 把 GitHub 上打好的 `.exe` 和旁边的 `.exe.json` 下载到 `apps/desktop/dist/installers`，合成升级包：`pnpm package:upgrade 0.3.2`。

安装包和升级包都在 `apps/desktop/dist/installers`。

签升级包的私钥在打包那台电脑的 `~/.config/plume/upgrade-key.pem`，不进仓库，也不传到 GitHub。**要另外备份一份**：丢了只能换一把，每台电脑都要手动装一次新版。

## 改数据库结构

用户电脑上没有 Prisma 命令行，数据库由主机启动时按顺序执行 `apps/server/prisma/migrations` 里的文件来升级。已经发出去的迁移文件不能再改，只能加新的。

先改 `apps/server/prisma/schema.prisma`，再生成迁移文件，看一遍内容，和代码一起提交。文件夹由 Prisma 自己建，先建好反而会报错：

```bash
pnpm --filter @juben/server exec prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script -o prisma/migrations/0005_例子/migration.sql
pnpm db:generate
```
