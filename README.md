# xuan0809999.github.io

暗夜湖畔风格的个人作品集，使用原生 HTML、CSS、JavaScript，无需构建。

在线地址：https://xuan0809999.github.io/

## 作品入口

- [GeneExpression Studio](https://xuan0809999.github.io/labs/gene-studio.html)
- [琥珀湖自驾](https://xuan0809999.github.io/drive/)
- [航班延误调查局](https://xuan0809999.github.io/labs/flight-atlas.html)
- [网络包显微镜](https://xuan0809999.github.io/labs/packet-lab.html)
- [更多实验](https://xuan0809999.github.io/#experiments)

## 目录结构

```text
index.html / style.css   首页与共享样式
drive/                  三维驾驶、渲染器与 HUD
labs/                   交互实验、项目详情与示例数据
games/                  游戏作品
media/nightfall/        图片、字体及字体许可证
scripts/                本地静态验收
style-preview/          风格预览
```

## 本地预览与校验

在仓库根目录执行（Python 3、Node.js）：

若本机提示找不到 `node`，当前已验证的运行时目录可临时加入当前 PowerShell 会话：

```powershell
$env:PATH = 'C:\Users\sc\AppData\Local\Programs\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\node\bin;' + $env:PATH
```

```powershell
D:\Anaconda\python.exe -m http.server 8000 --bind 127.0.0.1
# 浏览器打开 http://127.0.0.1:8000/；Ctrl+C 停止服务。
D:\Anaconda\python.exe scripts/validate-static.py
node scripts/check-drive-lifecycle.cjs
git diff --check
git status -s
```

校验脚本检查全站 HTML 的本地 src/href/srcset 文件引用、外部与内联 JavaScript 的 `node --check` 语法，以及 Gene Studio JSON。外部网站可用性、动态链接、锚点与真实 GPU 恢复仍需浏览器验证。

## 资源与许可

字体遵循 `media/nightfall/NotoSans-LICENSE.txt`、`NotoSerif-LICENSE.txt` 中的许可。图片与其他素材按各自原始授权使用；本仓库没有统一开源许可证，不应推定所有素材均可自由转载。GeneExpression Studio 项目采用 MIT License，这不等于整个网站及素材均采用 MIT。WebP 由 Pillow 从保留的 JPG 生成（quality=90、method=6，保持尺寸，属于有损压缩），页面提供原 JPG 回退。
