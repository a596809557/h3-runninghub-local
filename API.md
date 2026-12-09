# API 调用 · MiniMax H3

本机视频服务：http://127.0.0.1:32292 。32291 是管理后台，不是 API。平台只调用本机服务，不需要 RunningHub Cookie，不启动 Edge。

## New API 渠道配置

使用带 Sora 异步视频适配器的版本，选择 Sora 或支持该适配器的 OpenAI 渠道。渠道 Base URL 填 http://127.0.0.1:32292（不加 /v1），模型列表填 sora-2。此处 sora-2 仅为路由别名，实际生成模型为 MiniMax H3，不是 OpenAI Sora。其他支持视频协议的平台可直接用 minimax-h3。聊天补全渠道或聊天测试按钮不能验证视频接口。

本服务仅监听回环地址，当前不验证 Bearer。若同机渠道必填密钥，可填 local-only 占位，不要填 Cookie。Docker 容器内的 127.0.0.1 指容器自身；异机或容器部署需要从网关可达的受控代理。代理只开放下表的 /v1 路由，并启用 Bearer 鉴权及访问控制；不要公开原生 /api/v1 或管理端口。调用 New API 对外地址时，使用 New API 签发的用户密钥。

## 接口

- GET /v1/models：模型列表。只读连通性检查，不消耗额度。
- POST /v1/videos：创建文生视频任务，支持 JSON 或 multipart 文本字段。成功返回 202 和 id。prompt 必填；model、seconds、size 可选。默认 10 秒、1080x1080。seconds 为 4–15 的整数。
- GET /v1/videos/{id}：轮询任务。queued 排队；in_progress 生成中；completed 可下载；failed 查看 error.message。progress 不是实时百分比。
- GET /v1/videos/{id}/content：完成后返回 MP4；未完成返回 409。

size 为规格映射而非精确像素保证：1080x1080 → 1:1 / 1080p；1920x1080 或 1080x1920 → 横屏或竖屏 / 1080p；1280x720 或 720x1280 → 横屏或竖屏 / 768p。兼容入口暂不接受参考文件或 remix；已有参考资源调用继续用原生 POST /api/v1/videos。

## PowerShell 示例（每行可单独复制）

只检查连通性：Invoke-RestMethod http://127.0.0.1:32292/v1/models

提交一次（可能消耗一次免费额度）：
$j = Invoke-RestMethod http://127.0.0.1:32292/v1/videos -Method Post -ContentType 'application/json; charset=utf-8' -Body (@{model='minimax-h3';prompt='小猫钓鱼';seconds='10';size='1080x1080'} | ConvertTo-Json)

查询（可重复）：
Invoke-RestMethod "http://127.0.0.1:32292/v1/videos/$($j.id)"

仅完成后下载：
Invoke-WebRequest "http://127.0.0.1:32292/v1/videos/$($j.id)/content" -OutFile video.mp4

400 检查模型、时长、尺寸和字段；429 暂无可调度账号。提交结果不明确时不要自动重发；review_required 表示需先核对原任务。请按视频异步协议测试，不要调用 /v1/chat/completions。

上游适配器参考：https://github.com/QuantumNous/new-api/blob/main/plugins/tasks/sora/plugin.js
