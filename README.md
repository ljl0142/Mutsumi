# Mumi: 智能PDF阅读与批注软件
## 启动方式
拉取项目后在目录下使用命令
```
npm run electron:dev
```
启动程序，也可以下载安装包进行安装。
## 安装包
[v0.1.2](https://github.com/ljl0142/Mutsumi/releases/download/v0.1.2/Mumi.Setup.0.1.2.exe)

[v0.1.1](https://github.com/ljl0142/Mutsumi/releases/download/v0.1.1/Mumi.Setup.0.1.1.exe)

[v0.1.0](https://github.com/ljl0142/Mutsumi/releases/download/v0.1.0/Mumi.Setup.0.1.0.exe)

## 打包标准版

在 Windows x64 上使用 Node.js 和带 pip 的 Python。配置 `electron/service-config.json` 后运行 `npm run dist`。首次打包会下载 PDFium 和离线翻译共用的 Python 运行时，以及随安装包提供的中英模型。开发时可以用 `npm run runtime:prepare` 单独准备该运行时。

## 项目进展
已完成：
- 页面搭建
- 文档放缩
- 显示模式切换（单双页，翻页/滚动）
- 标注和注释
- 文字识别与选择
- 插入和管理笔记纸
- 本地翻译
- 自动保存
- 设置栏
- 迁移为桌面应用程序
- 云端翻译和提问统一使用中转服务提供的额度
- 完整程序打包测试
- 页面分析优化
