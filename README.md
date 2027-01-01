# 张老师物理教学工作台

[打开在线演示](https://michalflowers245-alt.github.io/workbench/?project=physics-teaching-workbench) · [全部工作台](https://michalflowers245-alt.github.io/workbench/) · [个人主页](https://michalflowers245-alt.github.io/)

**电路练习**　串联电路中，电流表从灯泡左侧移到右侧。电源、电阻和接线方式不变。 公开网页只演示这一环节，使用虚构材料。完整工作台的运行方法见下文。

[海贼漫画主题与 14 页导航演示](examples/fleet/README.md) · 独立组件示例，根目录主程序保留旧版界面。

面向教师的本机教学工作台源码，用于整理课堂材料、测评诊断、错题练习和课后反馈。它以本地运行与本地保存为主，不是面向学生公开注册的在线平台。

> **当前状态：持续开发的本机原型。** 本仓库公开的是经过筛选的源码与合成测试，不含真实学生档案、课堂录音、数据库、原卷、OCR 试卷索引或模型密钥。完整版仅在本机运行；运行成功也不代表已完成真实课堂验收。

## 能做什么

- 在本机查看课前测、试卷诊断、学生题单和复测相关工作流。
- 保存教师确认的成绩、错题与反馈草稿；实际发送家长消息仍由教师完成。
- 处理录音/录课素材，并生成课堂反馈或知识卡的本机工作流。
- 使用本机模型服务，或在教师主动配置后调用兼容 API / DeepSeek。
- 将数据库、原始资料和生成结果保存在本机目录。

源码中有些流程需要本机 Python、macOS OCR、ChatCut Desktop 或用户自备且有权使用的资料库。封面生成使用代码绘制的原创矢量物理示意图；未核实授权的角色图片不随源码发布。没有配置服务或资料时，对应模块可能不可用或没有内容；仓库不附带演示学生、试卷或课堂业务数据。

新版界面可单独试用[左侧导航演示](examples/workspace-sidebar/README.md)。演示仅展示页面切换，未接入下方的主程序。

## 快速开始

目标平台为 macOS。建议使用 Node.js 20 或更新版本、Python 3.10 或更新版本。

```bash
npm ci
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
npm run build
PANEL_DATA_DIR=/tmp/physics-workbench-demo PORT=4173 npm start
```

打开终端显示的本机地址，默认是 http://127.0.0.1:4173。上述命令把数据库放在临时目录，适合隔离试用；临时目录可能会被系统清理。实际长期使用时，去掉 PANEL_DATA_DIR 或指定一个你自己的、不会同步到公开仓库的本地目录。

停止服务按 Ctrl+C。更换端口可运行 PORT=4174 npm start。

## 配置

本机服务从进程环境变量和项目根目录的 .env.local 读取设置。复制 .env.example 为 .env.local 后按需修改。不要把密钥、令牌、登录状态或真实路径提交到 GitHub；.env.local 已被忽略。

常用设置：

| 变量 | 用途 |
| --- | --- |
| PORT | 本机服务端口，默认 4173。 |
| PANEL_DATA_DIR | 本机数据库及业务文件目录；默认位于项目的 data/。务必放在公开仓库之外，或确认它由 .gitignore 排除。 |
| EXAM_EXPORT_PYTHON | 导出 PDF/DOCX 时使用的 Python 解释器。可设为当前虚拟环境的 python。 |
| EXAM_IMPORT_PYTHON | 试卷导入处理使用的 Python 解释器。 |
| AI_PROVIDER、AI_BASE_URL、AI_MODEL | 可选文字/视觉模型服务配置。支持的提供方和模型以当前代码及本机设置页面为准。 |
| AI_API_KEY、DEEPSEEK_API_KEY | 可选服务凭据；只放本机环境或被忽略的 .env.local。 |
| PHYSICS_EXAM_LIBRARY_ROOT | 可选的本机授权试卷资料根目录，需填绝对路径。未配置时使用当前用户桌面下的“教培资料”目录。 |
| WECHAT_ARCHIVE_ROOT | 可选的本机微信文件归档根目录，需填绝对路径。 |

配置模型服务前请先检查数据流：启用云端模型后，相关请求会把当前工作流所需的转写、题目文字或图像发送给你配置的服务提供方。不要上传学生姓名、联系方式、未获授权的试卷或其他敏感内容。离线/本机模型也应核实本机网络与日志设置。

## 常用命令

```bash
npm test       # 运行自动化测试
npm run build  # 生成浏览器端组合模块
npm start      # 启动仅监听本机回环地址的服务
```

PDF 和图像识别依赖 Python 包，安装 requirements.txt。macOS 原生 OCR 和 ChatCut Desktop 流程需要对应的本机组件；没有安装 ChatCut 时，普通本机视频处理流程仍可能可用，具体取决于输入格式和工具配置。

## 数据、隐私与授权

- 默认数据库和上传文件位于 data/；可用 PANEL_DATA_DIR 指向独立的本地目录。
- 本机运行不等于所有 AI 都在本机运行。连接外部模型时，按上文所述检查发送内容、服务条款和授权。
- 数据库、课堂录音、学生资料、家长反馈、真实成绩、试卷 PDF、OCR 索引、缓存和生成媒体均不属于公开源码范围。
- 演示与单元测试使用虚构或合成样例，不代表真实学生、真实课堂或真实成绩。
- 试卷、品牌、字体、第三方库及其他素材各自遵循原权利人的许可；MIT 不覆盖未核实权利的材料。
- 项目只面向本机回环地址运行。不要把它部署到公网、开放路由器端口或分享本机凭据。

## 常见问题

**服务启动时报端口被占用**

换一个空闲端口，例如 `PORT=4174 npm start`。

**PDF 导出提示缺少 Python 运行环境**

激活已安装 `requirements.txt` 的虚拟环境，并将 `EXAM_EXPORT_PYTHON` 指向该环境的 Python。

**题库或资料搜索没有结果**

仓库不包含试卷语料和 OCR 索引。只导入你有权处理和保存的资料；导入本机材料前先备份数据库。

**模型调用失败**

确认本机设置页中的提供方、地址、模型和密钥；检查网络及服务端返回。提交问题前移除密钥、学生资料和原始试卷。

**ChatCut 相关功能不可用**

确认 macOS 上的 ChatCut Desktop 已安装并按需要打开。ChatCut 属于可选本机集成，不是运行基本网页工作台的必需项。

## 反馈与维护

- 功能建议和非敏感故障报告：[GitHub Issues](https://github.com/michalflowers245-alt/physics-teaching-workbench/issues)。
- 提交前运行 npm test、npm run build 和 git diff --check。
- 报告问题时说明 macOS/Node/Python 版本、执行命令和脱敏日志；不要附数据库、真实课堂文件、学生资料、密钥或未获授权的试卷。
- 维护记录见 CHANGELOG.md；贡献要求见 CONTRIBUTING.md；参考项目及设计取舍见 DESIGN_REFERENCES.md。

## 许可证

原创源码采用 MIT，详细范围见 LICENSE-SCOPE.md。随仓库提供的 PDF.js、pdf-lib、JSZip 等依赖保留各自许可证，见 vendor/THIRD-PARTY.md。

[章节树阅读器演示](examples/chapter-tree/README.md)支持按册与章节查找考点、三步解法和原创练习。
