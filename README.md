<div align="center">

# 幕间 MUJIAN

**基于 lvguo-core 的桌面短剧影院**

[在线体验](https://mj.pengfei.ink/) · [界面预览](#界面预览) · [功能特性](#功能特性) · [AI 设计提示词](#ai-设计提示词) · [架构](#架构) · [运行环境](#运行环境) · [部署](#本地运行linux-x86_64) · [lvguo-core](https://github.com/Amor5207/lvguo-core)

</div>

幕间是基于 [lvguo-core](https://github.com/Amor5207/lvguo-core) 的短剧 Web 界面，以影院为主题组织首页推荐、分类、榜单、剧集详情和播放体验。

- 在线体验：[mj.pengfei.ink](https://mj.pengfei.ink/)
- 核心项目：[Amor5207/lvguo-core](https://github.com/Amor5207/lvguo-core)
- 开发工具与模型：WorkBuddy、GLM-5.4
- 接入版本：lvguo-core 1.1.1（ABI v1），Web 宿主 3.1.1

项目展示了基于共享核心和稳定 HTTP 接口，借助 AI 快速设计和实现独立 Web UI 的一种方式。前端使用原生 JavaScript、CSS 和 Three.js，调用 lvguo-core Web 宿主提供的接口和媒体流。

## 界面预览

![幕间首页：影院舞台、推荐内容与节目单](docs/screenshots/home.png)

![幕间榜单：榜单分类与剧集浏览](docs/screenshots/rank.png)

## 功能特性

- **舞台式首页**：以剧集封面构建影院舞台、节目单和推荐内容，支持榜单与分类浏览。
- **内容发现**：按关键词、分类和榜单查找剧集，列表随滚动加载；加载期间展示骨架屏。
- **剧集播放**：支持选集、清晰度与倍速切换、观看进度、下一集预加载和连续播放。
- **原生弹幕**：按播放时间轴展示弹幕，支持悬停暂停、点赞/取消点赞与发送，发送后即时显示。
- **账号与记录**：通过 Web 宿主提供的登录方式接入账号，查看观看历史、追剧和预约。
- **浏览器交互**：Three.js 驱动舞台与转场，支持浏览器本地手势识别和键盘快捷操作。

## AI 设计提示词

项目通过 WorkBuddy 与 GLM-5.4 协同开发。以下设计简报根据开发对话归纳，可作为基于 lvguo-core 创建新界面的参考：

> 以 lvguo-core 为内容与播放核心，打造一个面向桌面浏览器的短剧影院。围绕观影场景建立统一的视觉语言，让首页、榜单、分类、搜索、剧集详情与播放器形成连贯的使用体验。
>
> 借助 Three.js 和动画技术丰富封面、空间层次与页面转场，让动效服务于内容呈现和操作反馈。探索浏览器本地手势识别，提供自然、直观的播放交互。加载过程使用细腻的骨架屏和幕布过渡，内容随浏览自动加载；播放时预取下一集，手动选集呈现完整转场。
>
> 兼顾内容密度、可读性和操作效率，完善账号登录、播放控制及浏览器返回行为。先设计整体方向，再结合真实浏览器测试持续打磨视觉、性能和交互细节；移动设备展示清晰的电脑访问指引。

## 架构

```text
浏览器 → 静态前端（本仓库）
       → /api/*、/media/* → lvguo-web → lvguo-core 动态库
```

前端通过同源路径调用 `/api/` 和 `/media/`。Web 宿主负责加载核心及提供 HTTP 接口，核心负责数据访问、账号、进度和媒体处理。功能与接口说明见 [lvguo-core 文档](https://github.com/Amor5207/lvguo-core#sdk-接入与-ai-协同开发)。

## 运行环境

当前部署运行于 Linux x86_64，使用 Nginx 提供静态文件、转发接口和 History 模式路由，腾讯云 EdgeOne 提供 HTTPS 与缓存。项目面向桌面浏览器，移动设备访问时会提示使用电脑打开。浏览器需支持 ES Modules；WebGL 用于舞台视觉效果，手势功能需要浏览器摄像头权限及安全上下文（HTTPS 或 localhost）。

本仓库的 `backend/` 提供当前部署使用的 Linux x86_64 后端：`lvguo-web` 3.1.1 与 `liblvguo_core.so` 1.1.1（ABI v1）。核心基于 lvguo-core 源码构建。其他平台可从 [lvguo-core Releases](https://github.com/Amor5207/lvguo-core/releases) 获取匹配的 **Web 服务端包**：

| 平台 | 宿主 | 核心动态库 |
| --- | --- | --- |
| Linux | `lvguo-web` | `liblvguo_core.so` |
| Windows | `lvguo-web.exe` | `lvguo_core.dll` |
| macOS | `lvguo-web` | `liblvguo_core.dylib` |

请使用同一发行包中的宿主和核心，并参考该包的使用说明。服务端运行账号需要可写的数据目录，用于设备、会话和进度数据。

## 本地运行（Linux x86_64）

1. 克隆本仓库，进入项目目录。本仓库的 `backend/` 已包含 Linux x86_64 所需的宿主和核心。
2. 启动后端，将动态库路径和数据目录替换为实际位置：

   ```bash
   chmod +x backend/lvguo-web
   LVGUO_CORE_PATH="$PWD/backend/liblvguo_core.so" ./backend/lvguo-web \
     --listen 127.0.0.1:8790 --data-dir "$PWD/backend-data"
   ```

3. 将本仓库作为静态站点发布，并通过反向代理把 `/api/` 和 `/media/` 转发到 `127.0.0.1:8790`。以 Nginx 为例：

   ```nginx
   server {
       listen 8080;
       server_name localhost;
       root /path/to/mujian;
       index index.html;

       location ^~ /api/ {
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-Proto $scheme;
           proxy_pass http://127.0.0.1:8790;
       }
       location ^~ /media/ {
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_buffering off;
           proxy_read_timeout 24h;
           proxy_pass http://127.0.0.1:8790;
       }
       location ^~ /vendor/ {
           add_header Cache-Control "public, max-age=31536000" always;
           try_files $uri =404;
       }
       location / { try_files $uri $uri/ /index.html; }
   }
   ```

4. 检查配置并重载 Nginx，然后访问 `http://localhost:8080/`。生产环境建议配置 HTTPS，并按域名部署反向代理。

## 迁移到其他环境

选择目标操作系统和 CPU 架构对应的 lvguo-core Web 服务端发行包，配置该平台的宿主、动态库和持久化数据目录。前端静态文件可由 Nginx、Caddy、IIS 或其他静态服务托管；保持 `/api/`、`/media/` 的同源反向代理，并将前端路由回退到 `index.html`。Windows 和 macOS 的启动方式及具体包名以 [lvguo-core 发布页](https://github.com/Amor5207/lvguo-core/releases)和对应包内说明为准。

`vendor/` 包含浏览器侧依赖及字体。更新这些文件时，应同步更新资源 URL 或清理相关浏览器及 CDN 缓存。访问外部内容、账号同步和媒体播放还需要后端具备相应网络连接。

## 项目结构

```text
index.html  页面入口
app/        界面、播放器与业务逻辑
vendor/     浏览器依赖、字体及手势模型
backend/    Linux x86_64 Web 宿主、核心动态库与源码补丁
docs/       页面截图
```

核心能力、版本及许可信息以 [lvguo-core](https://github.com/Amor5207/lvguo-core) 为准；第三方资源遵循各自许可。
