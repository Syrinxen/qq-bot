# QQ Bot Console

一个用于管理 QQ 机器人实例的 Windows 桌面控制台与消息处理后端。

项目包含两部分：

1. `Node.js + OneBot v11` 机器人后端  
2. `Electron` Windows 可视化控制台

当前默认围绕 QQ 账号 `3848862515` 进行配置校验，但控制台本身支持扩展为多机器人实例管理。

## 功能概览

### 机器人后端

- 支持私聊数字 ID 触发任务
- 支持群聊中 `@机器人 + 数字 ID` 触发任务
- 自动识别消息中的数字内容 ID
- 调用本地 Python 脚本生成 PDF
- 自动将 PDF 回传到触发会话
- 上传完成后自动删除临时 PDF 与工作目录
- 消息去重、防重入、单实例锁

### Windows 控制台

- 多机器人实例列表
- 单个 / 全部实例启动与停止
- QQ / NapCat / Bot 进程状态可视化
- PID、CPU、内存占用实时显示
- Bot / NapCat 日志查看
- 登录失效时自动弹出二维码恢复窗口
- 机器人实例配置新增、编辑、删除

## 技术栈

- Node.js
- Electron
- OneBot v11
- NapCat
- Python 3

## 目录结构

```text
.
├─ app/                         Electron 桌面控制台
│  ├─ core/
│  │  └─ bot-manager.js         多实例进程管理
│  ├─ ui/
│  │  ├─ index.html             控制台界面结构
│  │  ├─ styles.css             灰白构成主义视觉系统
│  │  └─ app.js                 控制台前端逻辑
│  ├─ main.js                   Electron 主进程
│  └─ preload.js                Electron 预加载桥接
├─ config/
│  └─ bots.json                 多机器人实例配置
├─ docs/
│  ├─ CONTROL_CENTER_DESIGN_SPEC.md
│  └─ CONTROL_CENTER_STATEBOARDS.md
├─ scripts/
│  ├─ start-all.ps1
│  ├─ start-bot.ps1
│  ├─ start-napcat.ps1
│  ├─ stop-bot.ps1
│  └─ pdf/
│     ├─ jmcomic_to_pdf.py      PDF 生成脚本
│     └─ jmcomic_option.yml     脚本配置
├─ src/
│  ├─ bot.js                    机器人主流程
│  ├─ config.js                 环境配置读取
│  ├─ content.js                内容与 PDF 生成流程
│  ├─ message.js                消息解析
│  ├─ onebot.js                 OneBot WebSocket 客户端
│  └─ pdf.js                    图片转 PDF 工具
├─ authorized-content/          可选的本地授权内容目录
├─ work/                        运行时工作目录
├─ .env.example                 环境变量示例
├─ package.json
└─ requirements-python.txt
```

## 运行要求

### 系统

- Windows 10 / 11

### 依赖

- Node.js 18+
- Python 3.10+
- 已安装并可运行的 QQ
- NapCat 或其他兼容 OneBot v11 的桥接层

## 安装

### 1. 安装 Node 依赖

```powershell
npm install
```

### 2. 安装 Python 依赖

```powershell
pip install -r requirements-python.txt
```

### 3. 配置环境变量

复制 `.env.example` 为 `.env`：

```powershell
Copy-Item .env.example .env
```

## 环境变量说明

### OneBot / QQ

```env
ONEBOT_WS_URL=ws://127.0.0.1:3001
ONEBOT_ACCESS_TOKEN=
EXPECTED_QQ=3848862515
REQUIRE_EXPECTED_QQ=true
REPLY_COOLDOWN_MS=3000
```

### 内容与脚本

```env
CONTENT_PROVIDER=script
CONTENT_ID_PATTERN=\d{3,}
PDF_SCRIPT_COMMAND=python
PDF_SCRIPT_PATH=scripts\pdf\jmcomic_to_pdf.py
PDF_SCRIPT_OPTION_PATH=scripts\pdf\jmcomic_option.yml
PDF_SCRIPT_CLEAN_IMAGES=true
PDF_SCRIPT_TIMEOUT_MS=900000
KEEP_WORK_FILES=false
```

## 启动方式

### 启动机器人后端

```powershell
npm start
```

或：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-bot.ps1
```

### 启动 NapCat + Bot

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-all.ps1
```

### 启动 Windows 控制台

```powershell
npm run desktop
```

## 消息触发规则

### 私聊

直接发送数字 ID：

```text
812720
```

### 群聊

`@机器人` 并附带数字 ID：

```text
@机器人 812720
```

## 机器人处理流程

```text
收到消息
  -> 提取数字 ID
  -> 校验实例与登录状态
  -> 调用本地 PDF 脚本
  -> 生成临时 PDF
  -> 上传 PDF 到 QQ
  -> 清理临时目录与文件
```

## 控制台设计说明

本项目控制台已重构为灰白极简构成主义风格：

- 灰白配色系统
- 几何块面与网格秩序
- 扁平化组件
- 响应式布局
- 高对比可访问性

相关文档：

- [设计规范](./docs/CONTROL_CENTER_DESIGN_SPEC.md)
- [关键页面与状态说明](./docs/CONTROL_CENTER_STATEBOARDS.md)

## 多机器人配置

控制台读取：

```text
config/bots.json
```

每个实例可独立配置：

- 名称
- 实例 ID
- QQ 账号
- OneBot 地址
- NapCat 路径
- QQ.exe 路径
- 二维码路径
- 环境变量覆盖项

## 日志与运行目录

### 根目录历史日志

- `bot.log`
- `bot.err.log`

### 控制台实例日志

位于：

```text
work/control-center/<bot-id>/
```

### 运行时目录

机器人生成的临时文件位于：

```text
work/<content-id>-<timestamp>/
```

上传成功后默认自动清理。

## 安全与发布建议

发布到 GitHub 前建议确认：

- 不要提交真实 `.env`
- 不要提交真实登录二维码
- 不要提交运行期日志
- 不要提交 `work/` 运行产物
- 不要提交本地 `node_modules/`

本仓库已通过 `.gitignore` 规避以上内容。

## 常用命令

### 检查语法

```powershell
npm run check
```

### 停止机器人

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\stop-bot.ps1
```

## 故障排查

### 1. 控制台显示 OneBot 未连接

检查：

- NapCat 是否已启动
- QQ 是否仍然登录
- `127.0.0.1:3001` 端口是否可用

### 2. 出现登录失效

控制台会自动弹出二维码窗口，使用手机 QQ 扫码即可恢复。

### 3. PDF 生成失败

检查：

- Python 是否安装
- `requirements-python.txt` 是否已安装
- `PDF_SCRIPT_PATH` 是否正确
- `scripts/pdf/` 脚本是否可单独执行

### 4. 同一消息重复处理

当前版本已加入：

- 进程单实例锁
- 控制台重复进程清理
- 消息去重
- 活跃任务防重入

## 发布说明

如果你准备将当前目录发布到 GitHub，推荐流程：

```powershell
git init
git add .
git commit -m "Initial release"
git branch -M main
git remote add origin https://github.com/Syrinxen/qq-bot.git
git push -u origin main
```

如果远程仓库已存在内容，请先拉取或改为在新分支上推送。
