# 物理工作台海贼漫画主题

在仓库根目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`，打开 [主题演示](http://127.0.0.1:8000/examples/fleet/)。演示复用相邻目录的左侧导航，支持 14 页切换。使用合成页面，不调用数据库、上传、分析或备份服务。

本目录提供新版工作台的屏幕样式与本地演示。仓库根目录的旧版主程序仍使用原界面。将主题接入使用新版左栏的工作台时，复制本目录的 CSS、SVG 和 JPG 至同一静态资源目录，将 manga.css 作为页面第一个样式表加载，设置 media="screen"。章节阅读器、独立老师页分别在各自 HTML 中加载。使用相对地址，无外部字体、脚本、图片请求。

标题由宿主提供，沿用 .editorial-hero、data-editorial-page、.editorial-hero-copy 和 data-editorial-title。页面编号与拟声字均为装饰。保留原导航 aria-current、表单、任务、打印与导出流程。删除主题引用即可回到原样式。
