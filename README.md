# QQ Bot Console

一个用于管理多 QQ 机器人实例的 Windows 桌面控制台。

## 这是什么

项目包含：

- `Electron` 可视化控制台
- `OneBot v11 / NapCat` 机器人运行框架
- 按实例拆分能力的机器人环境

也就是说，不同 QQ bot 实例可以跑完全不同的功能。

## 现在支持的实例能力

通过每个实例自己的 `env.BOT_FEATURES` 配置能力：

- `pdf`：调用本地脚本生成并回传 PDF
- `music`：从本地音乐库发送音乐文件
- `chat`：接入 OpenAI 兼容大模型接口进行聊天

示例：

```json
[
  {
    "id": "bot-pdf",
    "name": "Bot PDF",
    "qq": "10001",
    "onebotWsUrl": "ws://127.0.0.1:3001",
    "projectPath": "D:\\Codex\\qq-maid-bot",
    "napcatShell": "D:\\Codex\\napcat\\shell",
    "qqExe": "D:\\qq\\QQ.exe",
    "qrCodePath": "D:\\Codex\\napcat\\shell\\cache\\qrcode.png",
    "env": {
      "BOT_FEATURES": "pdf",
      "CONTENT_PROVIDER": "script",
      "PDF_SCRIPT_PATH": "scripts\\pdf\\jmcomic_to_pdf.py",
      "PDF_SCRIPT_OPTION_PATH": "scripts\\pdf\\jmcomic_option.yml"
    }
  },
  {
    "id": "bot-music",
    "name": "Bot Music",
    "qq": "10002",
    "onebotWsUrl": "ws://127.0.0.1:3002",
    "projectPath": "D:\\Codex\\qq-maid-bot",
    "napcatShell": "D:\\Codex\\napcat\\shell-2",
    "qqExe": "D:\\qq\\QQ.exe",
    "qrCodePath": "D:\\Codex\\napcat\\shell-2\\cache\\qrcode.png",
    "env": {
      "BOT_FEATURES": "music",
      "MUSIC_LIBRARY_DIR": "D:\\Music"
    }
  },
  {
    "id": "bot-chat",
    "name": "Bot Chat",
    "qq": "10003",
    "onebotWsUrl": "ws://127.0.0.1:3003",
    "projectPath": "D:\\Codex\\qq-maid-bot",
    "napcatShell": "D:\\Codex\\napcat\\shell-3",
    "qqExe": "D:\\qq\\QQ.exe",
    "qrCodePath": "D:\\Codex\\napcat\\shell-3\\cache\\qrcode.png",
    "env": {
      "BOT_FEATURES": "chat",
      "LLM_API_BASE_URL": "https://api.openai.com/v1",
      "LLM_API_KEY": "sk-***",
      "LLM_MODEL": "gpt-4o-mini"
    }
  }
]
```

## 控制台功能

- 多实例列表
- 单个 / 全部实例启动与停止
- QQ / NapCat / Bot 进程监控
- PID / CPU / 内存可视化
- Bot / NapCat 日志查看
- 登录失效二维码弹窗
- 实例配置新增、编辑、删除

## 项目结构

```text
app/         Electron 控制台
config/      多实例配置
docs/        设计与状态说明
scripts/     启停脚本与 PDF 脚本
src/         机器人运行逻辑
```

## 安装

```powershell
npm install
pip install -r requirements-python.txt
Copy-Item .env.example .env
```

## 启动

启动控制台：

```powershell
npm run desktop
```

仅启动机器人：

```powershell
npm start
```

启动 NapCat + Bot：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-all.ps1
```

## 关键环境变量

```env
BOT_FEATURES=pdf
ONEBOT_WS_URL=ws://127.0.0.1:3001
EXPECTED_QQ=3848862515
```

### PDF 实例

```env
BOT_FEATURES=pdf
CONTENT_PROVIDER=script
PDF_SCRIPT_COMMAND=python
PDF_SCRIPT_PATH=scripts\pdf\jmcomic_to_pdf.py
PDF_SCRIPT_OPTION_PATH=scripts\pdf\jmcomic_option.yml
```

### 音乐实例

```env
BOT_FEATURES=music
MUSIC_LIBRARY_DIR=D:\Music
MUSIC_COMMAND_PATTERN=^(?:音乐|music)\s+(.+)$
```

触发示例：

```text
音乐 夜曲
```

### 聊天实例

```env
BOT_FEATURES=chat
LLM_API_BASE_URL=https://api.openai.com/v1
LLM_API_KEY=sk-***
LLM_MODEL=gpt-4o-mini
```

## 多能力实例

一个实例也可以同时启用多种能力：

```env
BOT_FEATURES=pdf,chat
```

能力处理顺序：

1. `pdf`
2. `music`
3. `chat`

因此如果实例同时开启 `chat` 和 `pdf`，包含数字 ID 的消息会优先进入 PDF 处理。

## 配置文件

多实例配置文件：

```text
config/bots.json
```

每个实例都可以单独配置：

- QQ 号
- OneBot 地址
- NapCat 路径
- 二维码路径
- 专属环境变量
- 专属能力组合

## 设计文档

- [控制台设计规范](./docs/CONTROL_CENTER_DESIGN_SPEC.md)
- [关键页面与状态说明](./docs/CONTROL_CENTER_STATEBOARDS.md)

## 检查

```powershell
npm run check
```

## 发布注意事项

不要提交：

- `.env`
- `work/`
- 日志
- `node_modules/`
- 登录二维码

这些内容已经在 `.gitignore` 中排除。
