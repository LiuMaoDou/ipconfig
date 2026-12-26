# 拾声

在网页上朗读中文或英文，可调语速、暂停、继续和停止。浏览器语音可直接使用。配置 OpenAI 或 ElevenLabs 后，还可生成并下载 MP3。页面支持跟随系统、浅色和深色。

## 本地启动

使用 Node.js 22.13 或以上版本。

```sh
npm install
npm start
```

打开 [拾声](http://127.0.0.1:4173)。粘贴文字并点击「开始朗读」，也可使用 `⌘/Ctrl + Enter`。展开「引擎设置」即可切换引擎、声音和语速。浏览器语音的音色取决于设备。

## 本地重播

OpenAI 或 ElevenLabs 的音频完整生成后，拾声会把 MP3 保存在当前浏览器的 IndexedDB 中。点击「停止」后可从头播放。刷新当前标签页会恢复文字、引擎、音色和语速，点击朗读即可重播。打开新标签页时，重新输入相同内容并选择相同设置也能使用缓存。

- 显示「本地重播，不消耗额度」时，网页直接播放已有音频，不会请求 `/api/speech`。匹配时忽略文字首尾空白，并区分引擎、模型配置、音色和语速。变更后再换回原设置，仍可使用保留的录音。
- 每个站点在当前浏览器中最多保留最近生成的 50 条音频。可在「引擎设置」中点击「清除语音缓存」。主动退出登录时也会清除本机缓存。缓存未加密，共用设备上使用后请清除。
- 生成完成前中断、缓存被清理或淘汰、更换浏览器或设备时，可能需要重新生成。浏览器禁止存储或空间不足时，网页会提示下载 MP3，当前页面仍可停止后重播。直接调用语音 API 不使用网页缓存。

浏览器回归测试需要本机的 Chromium 和 FFmpeg。安装依赖后运行 `CHROMIUM_PATH=/path/to/chromium npm test`，测试会拦截语音请求并使用本地静音 MP3，不需要 API Key。

## 网站访问密码

在服务端 `.env` 设置 `VOICE_PASSWORD` 并重启服务。所有设备共用一个访问密码。公开站点必须同时配置 `VOICE_PUBLIC_ORIGIN` 和密码。未设置密码时可以在本机免登录使用。

默认使用浏览器会话 Cookie，服务端最长保留 12 小时。在个人设备上可勾选「在此设备上保持登录 90 天」。点击右上角「退出登录」会立即撤销本次会话，其他设备不受影响。修改密码并重启服务后，旧会话无法再使用。首次升级到此版本需要重新登录。

会话摘要和到期时间保存在工作目录的 `.voice-sessions.sqlite`，已加入 Git 忽略清单。运行用户需要对数据库所在目录有写权限。若应用目录只读，请将 `VOICE_SESSION_DB` 设置为可写持久目录下的数据库文件路径。运行 `npm test` 可检查登录、退出和 API 访问控制。

程序调用语音接口时，可以使用 HTTP Basic 验证，用户名为 `voice`，密码为 `VOICE_PASSWORD`。例如在终端为该变量赋值后，可以给下面的 `curl` 命令加上 `-u "voice:$VOICE_PASSWORD"`。

## 配置云端引擎

本机的 `.env` 文件只供服务端读取，已加入 Git 忽略清单。若文件不存在，复制 `.env.example` 为 `.env`。填入下方任意一项后重启服务，页面会启用对应引擎。

| 引擎 | 本机配置 | 默认模型 |
| --- | --- | --- |
| OpenAI | `OPENAI_API_KEY` | `gpt-4o-mini-tts` |
| ElevenLabs | `ELEVENLABS_API_KEY` | `eleven_v4` |

- OpenAI Key 在 [API 平台](https://platform.openai.com/api-keys) 创建。API 项目需要 [可用额度](https://platform.openai.com/settings/organization/billing/overview)。[语音合成文档](https://developers.openai.com/api/docs/guides/text-to-speech)
- ElevenLabs Key 在 [ElevenLabs 控制台](https://elevenlabs.io/app/developers/api-keys) 创建，需要 Text to Speech 权限。默认音色为 George。也可在 `.env` 中配置有权使用的 `ELEVENLABS_VOICE_ID`，随后在网页选择「项目默认音色」。[ElevenLabs 快速入门](https://elevenlabs.io/docs/eleven-api/quickstart)

OpenAI 直连超时时，可在 `.env` 设置 `OPENAI_PROXY_URL=http://127.0.0.1:7890`，将地址替换为本机已启用的 HTTP 或 HTTPS 代理，再重启服务。该配置只用于 OpenAI 请求。

### 通过 OpenAI 兼容网关生成语音

如果网关提供兼容 OpenAI Speech API 的语音接口，在服务器的 `.env` 配置下列变量并重启。

```dotenv
OPENAI_BASE_URL=https://api.example.com/v1
OPENAI_API_KEY=网关签发的Key
OPENAI_TTS_MODEL=gpt-4o-mini-tts
```

将地址和模型换成网关实际提供的值。Base URL 会补上 `/audio/speech`。如果网关提供了其他语音路径，填写完整的 `OPENAI_TTS_URL`。可通过 `OPENAI_TTS_VOICE` 指定默认音色。网关地址优先于 `OPENAI_TTS_TUNNEL_URL`。

拾声向语音接口发送 OpenAI Speech API 格式的 JSON，包括 `model`、`input`、`voice`、`speed` 和 `response_format: "mp3"`。网关需要支持该请求并返回音频。如果只能访问聊天或模型列表，需要在网关侧确认可用的语音路由。[OpenAI Speech API](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create)

使用云端引擎时，文本会发送给所选服务。页面标注生成的语音由 AI 合成。

使用 ElevenLabs 朗读含汉字的文本时，网页和接口会自动使用 `ELEVENLABS_MANDARIN_VOICE_ID`。请选择支持 Eleven v4、标注为标准普通话（Standard Mandarin）的音色。语言由 ElevenLabs 根据文本识别，适用于中英混排文本。[语言与口音](https://elevenlabs.io/docs/help-center/product/core-capabilities/text-to-speech/how-do-i-select-the-language-and-accent)

## 服务器通过 EasyTier 使用 Mac mini 的 OpenAI 语音

在 Mac mini 上保持拾声运行在 `127.0.0.1:4173`，由 Mac 上的 `.env` 提供 OpenAI 密钥。服务器加入同一个 EasyTier 网络后，先确认能登录 Mac，再在**服务器**上建立隧道。首次连接时请核对 Mac 的 SSH 主机指纹。

```sh
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -L 127.0.0.1:14173:127.0.0.1:4173 mac-user@mac-easytier.example.com
```

在**服务器**上的拾声 `.env` 设置：

```dotenv
OPENAI_TTS_TUNNEL_URL=http://127.0.0.1:14173/api/speech
VOICE_PUBLIC_ORIGIN=https://voice.example.com
```

将 `VOICE_PUBLIC_ORIGIN` 改成实际访问网站的 HTTPS 来源，并在服务器配置 `VOICE_PASSWORD`。反向代理应保留访问域名的 `Host`，并转发到服务器本机的拾声端口（默认 `127.0.0.1:4173`）。如果 Mac 上启用了访问密码且与服务器的密码不同，在服务器的 `.env` 额外设置 `OPENAI_TTS_TUNNEL_PASSWORD` 为 Mac 的访问密码。

设置隧道地址后，服务器版只把文字、音色和语速发送给 Mac 上的拾声，OpenAI 密钥留在 Mac。隧道断开时网页会报告连接失败。长期运行时，在服务器上把 SSH 命令交由进程管理器保持连接。

## 传入文字

打开 [带文字的示例链接](http://127.0.0.1:4173/?text=%E4%BD%A0%E5%A5%BD%EF%BC%8C%E6%AC%A2%E8%BF%8E%E4%BD%BF%E7%94%A8%E6%8B%BE%E5%A3%B0) 后点击播放。通过代码构造链接时，用 `encodeURIComponent(text)` 编码。可用 `engine=elevenlabs`、`engine=openai` 或 `engine=browser` 预选引擎。文本上限为 2,000 个 UTF-16 代码单元。

配置任意云端引擎后，程序也可直接获取 MP3。

```sh
curl --fail-with-body http://127.0.0.1:4173/api/speech \
  -H 'Content-Type: application/json' \
  -d '{"text":"你好，欢迎使用拾声。","engine":"elevenlabs","speed":1}' \
  --output speech.mp3
```

- `engine` 可选 `openai` 或 `elevenlabs`，省略时使用 `openai`。
- OpenAI 支持 `marin`、`cedar`、`coral`、`nova`，默认 `marin`。取值范围为 `0.5–1.5`。
- ElevenLabs 中，含汉字的文本使用配置的标准普通话音色。其他文本支持 `george` 和 `default`，其中 `default` 使用配置的项目音色，留空时使用 George。语速范围为 `0.7–1.2`。语速偏离 `1.0×` 时，服务用 FFmpeg 对生成的 MP3 做保音高变速。
- `speed` 默认 `1`。成功响应为 `audio/mpeg`，错误为带 `error` 字段的 JSON。调用方播放音频时应告知听众语音由 AI 生成。
