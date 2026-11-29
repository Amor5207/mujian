# 后端文件

本目录提供 Linux x86_64 部署所用的 `lvguo-web` 3.1.3 和 `liblvguo_core.so` 1.1.2（ABI v1）。二者来自 [lvguo-core](https://github.com/Amor5207/lvguo-core) 的 Web 服务端发行包，核心基于 `core-v1.1.2` 构建，包含 HEVC 等级校正修复。

如需升级，直接下载 lvguo-core Releases 中对应平台与架构的 Web 服务端包，替换本目录的 `lvguo-web` 与核心动态库后重启服务即可。核心及宿主遵循本目录的 `LICENSE-lvguo-core`。
