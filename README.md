# Ollama-Chat-UI
本地ollama模型聊天UI

## 快速开始
需要:
+ Windows x86 PC
+ Ollama 中至少一个本地模型  

下载 Releases -> OllamaChat-Windows-x64.zip  
解压到任意文件夹后双击 start.cmd 以运行

## 说明事项
+ 在启用某些功能时，可能快速闪过多个命令行窗口，为正常现象
+ 没有系统提示词，不支持工具调用等Agent功能
+ 停止服务时将一并退出关联托盘进程，影响所有使用该本地 Ollama 的应用
+ 模型内部的模板由 Ollama 处理。历史聊天保存在当前浏览器的 IndexedDB 中，无法使用时退回 localStorage+  

## 问题排查
+ 启动时将自动唤起浏览器 http://127.0.0.1:3210/ 。若未自动打开可尝试访问该地址。推荐使用 Edge 或 Chrome
+ 若无法启动，请确认 Ollama 安装在默认位置或 ollama.exe 已加入 PATH，聊天端口 3210 未被其他程序占用
+ 默认对接 127.0.0.1 的 11434 端口，自动识别 OLLAMA_HOST 中 localhost、127.0.0.1 或 0.0.0.0 的自定义端口，3210 除外