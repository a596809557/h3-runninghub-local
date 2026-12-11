# API 调用 · MiniMax H3

视频 API 的 Base URL 为 http://127.0.0.1:32292，仅供部署 H3 的服务器本机调用。公网管理后台为 https://wzbotai.cn:8443/admin，仅提供管理页面及其后台功能。

在管理后台的「API 调用文档」页创建密钥，创建后立即生效，完整密钥仅显示一次。支持多个密钥并行使用和单独撤销；原有密钥保留为「原有密钥」。撤销立即生效，重启后仍保持撤销。

## New API 渠道配置

使用带 Sora 异步视频适配器的版本，选择 Sora 或支持该适配器的 OpenAI 渠道。渠道 Base URL 填 http://127.0.0.1:32292（不加 /v1），模型列表填 sora-2。此处 sora-2 仅为路由别名，实际生成模型为 MiniMax H3，不是 OpenAI Sora。其他支持视频协议的平台可直接用 minimax-h3。聊天补全渠道或聊天测试按钮不能验证视频接口。

服务器视频 API 要求每次请求携带 Authorization: Bearer 密钥。New API 渠道的密钥栏填写实际密钥。将密钥放入调用端环境变量 H3_API_KEY 后，在服务器终端运行 curl -fsS -H "Authorization: Bearer $H3_API_KEY" http://127.0.0.1:32292/v1/models 可检查连通性。普通 Docker 桥接容器里的 127.0.0.1 指向容器自身。

## 接口

- GET /v1/models：模型列表。只读连通性检查，不消耗额度。
- POST /v1/videos：创建文生视频任务，支持 JSON 或 multipart 文本字段。成功返回 202 和 id。prompt 必填；model、seconds、size 可选。默认 10 秒、1080x1080。seconds 为 4–15 的整数。
- GET /v1/videos/{id}：轮询任务。queued 排队；in_progress 生成中；completed 可下载；failed 查看 error.message。progress 不是实时百分比。
- GET /v1/videos/{id}/content：完成后返回 MP4；未完成返回 409。

GET /v1/models 与 GET /api/v1/models 返回与 H3 后台同源的 ratios、qualities、durations、defaults；sizes 与 sizeOptions 提供全部24个兼容尺寸及其比例/质量映射。质量包含768p、480p、1080p，支持8种固定比例及 Auto；默认1:1、1080p、10秒。接入端应读取这些字段，不要写死尺寸或时长。POST /v1/videos 可直接传 ratio、quality 和 seconds，选项与管理页一致；也可继续传 size。size 与 ratio/quality 同时提供时必须一致。size 是规格映射而非精确输出像素保证，旧1280x720/720x1280仍对应768p；480p横屏/竖屏/方形为854x480、480x854、480x480，其他比例见sizeOptions。兼容入口暂不接受参考文件或 remix；已有参考资源调用继续用原生 POST /api/v1/videos。

## PowerShell 示例（每行可单独复制）

只检查连通性：Invoke-RestMethod -Headers @{Authorization="Bearer $env:H3_API_KEY"} http://127.0.0.1:32292/v1/models

提交一次（可能消耗一次免费额度）：
$j = Invoke-RestMethod -Headers @{Authorization="Bearer $env:H3_API_KEY"} http://127.0.0.1:32292/v1/videos -Method Post -ContentType 'application/json; charset=utf-8' -Body (@{model='minimax-h3';prompt='小猫钓鱼';seconds='10';size='1080x1080'} | ConvertTo-Json)

查询（可重复）：
Invoke-RestMethod -Headers @{Authorization="Bearer $env:H3_API_KEY"} "http://127.0.0.1:32292/v1/videos/$($j.id)"

仅完成后下载：
Invoke-WebRequest -Headers @{Authorization="Bearer $env:H3_API_KEY"} "http://127.0.0.1:32292/v1/videos/$($j.id)/content" -OutFile video.mp4

400 检查模型、时长、尺寸和字段；429 暂无可调度账号。提交结果不明确时不要自动重发；review_required 表示需先核对原任务。请按视频异步协议测试，不要调用 /v1/chat/completions。

上游适配器参考：https://github.com/QuantumNous/new-api/blob/main/plugins/tasks/sora/plugin.js
