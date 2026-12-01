# 捡来的插件

> 平时收集、拆解、改写的一些 JS 脚本与油猴插件。捡来的、拼出来的、跑得通的，都先扔这儿。

## 脚本一览

| 脚本 | 分类 | 版本 | 适用站点 | 源码 |
| --- | --- | --- | --- | --- |
| B站播放器 快进快退按钮 + 自定义快捷键步长 | B 站 | 1.2 | `bilibili.com` 播放页 | [bilibili/bilibili-player-speed-buttons.user.js](./bilibili/bilibili-player-speed-buttons.user.js) |
| 网页音量独立控制与放大（边缘自动收纳 · 带电平检测） | 音频 | 4.4 | 全站 | [audio/web-page-volume-control.user.js](./audio/web-page-volume-control.user.js) |

每个脚本的功能细节、可调参数、更新记录，见 **[docs/脚本清单.md](./docs/脚本清单.md)**。

## 目录结构

```
.
├── README.md                       # 本文件：总览与索引
├── docs/
│   └── 脚本清单.md                  # 详细说明文档（含源码链接）
├── bilibili/                       # B 站相关
│   └── bilibili-player-speed-buttons.user.js
└── audio/                          # 音频 / 音量相关
    └── web-page-volume-control.user.js
```

新脚本按站点或功能归到对应文件夹；不够分类就先建一个新的，别堆在根目录。

## 安装

1. 浏览器装 **Tampermonkey**（或 Violentmonkey）
2. 点开上表的源码链接 → 点右上角 **Raw** → Tampermonkey 会自动弹出安装页
3. 确认安装，刷新目标页面生效

> 本仓库是**私有**仓库，Raw 链接需要登录 GitHub 才能访问；分享给别人时请单独发包或改公开。

## 说明

- 每个脚本尽量自包含，能直接跑，不依赖私有环境。
- 部分代码来自公开仓库或他人分享，仅作学习与参考用途；如涉及版权，请联系删除。
- 不保证每个都能用，测试环境各异，能跑就是缘分。
- 脚本内不含任何账号、密钥等敏感信息，提交前会做一次扫描。

## 使用

按需取用，自行审阅。涉及 DOM 注入的脚本请先在测试环境验证。

## License

仅供学习交流，请勿用于商业用途。
