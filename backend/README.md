# 后端文件

本目录提供 Linux x86_64 部署所用的 `lvguo-web` 3.0.5 和 `liblvguo_core.so` 1.0.1（ABI v1）。二者来自 [lvguo-core](https://github.com/Amor5207/lvguo-core)，核心基于提交 `0217e17` 构建，附加 `history-error.patch`：云端观看历史读取失败时向调用方返回错误，以便界面提示重试。

要重新构建该核心，在 lvguo-core 源码的相应版本上应用补丁，运行 `cargo build --release -p lvguo-core`，并将生成的 `target/release/liblvguo_core.so` 与匹配的 Web 宿主一起部署。核心及宿主遵循本目录的 `LICENSE-lvguo-core`；其他系统和架构请使用 lvguo-core 对应发行包。
