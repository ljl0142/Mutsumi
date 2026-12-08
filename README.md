# Mutsumi: 智能PDF阅读与批注软件
## 启动方式
拉取项目后在目录下使用命令
```
npm run electron:dev
```
启动程序，也可以下载安装包进行安装。
## 测试与打包前检查

运行 `npm test` 检查文档保存、本地翻译队列和发布配置。运行 `npm run test:desktop` 在临时数据目录中测试 PDF 选择、标注、重开恢复和 AI 请求隔离。桌面测试使用内置测试 PDF 和模拟的云端响应。

发布前将中转服务的HTTPS地址填入 `electron/service-config.json`，格式见同目录的 `service-config.example.json`。运行 `npm run package:check` 可单独检查这份配置。`npm run pack` 和 `npm run dist` 都会在构建前先执行该检查。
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
