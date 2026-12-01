# 捡来的插件

> 平时收集、拆解、改写的一些 JS 脚本与油猴插件。捡来的、拼出来的、跑得通的，都先扔这儿。

## 脚本一览

| 脚本 | 分类 | 版本 | 适用站点 | 源码 |
| --- | --- | --- | --- | --- |
| B站播放器 快进快退按钮 + 自定义快捷键步长 | B 站 | 1.3 | `bilibili.com` 播放页 | [bilibili/bilibili-player-speed-buttons.user.js](./bilibili/bilibili-player-speed-buttons.user.js) |
| 网页音量独立控制与放大（边缘自动收纳 · 带电平检测） | 音频 | 4.4 | 全站 | [audio/web-page-volume-control.user.js](./audio/web-page-volume-control.user.js) |

每个脚本的功能细节、可调参数、更新记录，见 **[docs/脚本清单.md](./docs/脚本清单.md)**。

## 效果预览

**网页音量独立控制与放大** —— `[VOL_BOOST]` 面板：滑杆实时显示百分比，`50%`–`300%` 预设档一键切换；下方 LEVEL 电平表可切 RMS / 峰值读数，右下角 `ALL` / `TAB` 切换监听范围，底部为 15 秒走势图。

![网页音量控制面板](./docs/images/web-page-volume-control.png)

## 目录结构

```
.
├── README.md                       # 本文件：总览、安装、自动更新
├── CHANGELOG.md                    # 版本变更记录
├── docs/
│   ├── 脚本清单.md                  # 每个脚本的详细说明（含源码链接）
│   └── images/                     # 文档配图
│       └── web-page-volume-control.png
├── bilibili/                       # B 站相关
│   └── bilibili-player-speed-buttons.user.js
└── audio/                          # 音频 / 音量相关
    └── web-page-volume-control.user.js
```

新脚本按站点或功能归到对应文件夹；不够分类就先建一个新的，别堆在根目录。

## 安装

1. 浏览器装 **Tampermonkey**（或 Violentmonkey）
2. 点下表「安装」链接 → 页面右上角点 **Raw** → Tampermonkey 自动弹出安装页 → 确认
3. 刷新目标页面生效

| 脚本 | 安装（Raw） |
| --- | --- |
| B站播放器 快进快退按钮 + 自定义快捷键步长 | [安装](https://raw.githubusercontent.com/yuanbin3136/picked-up-plugins/main/bilibili/bilibili-player-speed-buttons.user.js) |
| 网页音量独立控制与放大（边缘自动收纳 · 带电平检测） | [安装](https://raw.githubusercontent.com/yuanbin3136/picked-up-plugins/main/audio/web-page-volume-control.user.js) |

## 自动更新

两个脚本头部都已声明 `@updateURL` / `@downloadURL`，Tampermonkey 会定时拉取并比对版本号，有新版本时弹窗提示安装。

- **检查频率**：默认 24 小时。Tampermonkey 设置 → 通用 → 「检查更新」可改为每小时
- **手动检查**：Tampermonkey 面板 → 已安装脚本 → 右上角「检查更新」
- **版本号规则**：功能变更 `+0.1`，修 bug `+0.0.1`，见 [CHANGELOG.md](./CHANGELOG.md)

> ⚠️ **改脚本必须递增 `@version`**，否则 Tampermonkey 认为没有新版本，推了也不会更新。
>
> ⚠️ 若你装过加入 `@updateURL` **之前**的旧副本，需要手动重装一次——更新地址写在已安装脚本的元数据里，旧副本里没有这个字段。

## 说明

- 每个脚本尽量自包含，能直接跑，不依赖私有环境。
- 部分代码来自公开仓库或他人分享，仅作学习与参考用途；如涉及版权，请联系删除。
- 不保证每个都能用，测试环境各异，能跑就是缘分。
- 脚本内不含任何账号、密钥等敏感信息，提交前会做一次扫描。
- 脚本会操作页面 DOM，请先在测试环境验证，再用于生产页面。

## 使用

按需取用，自行审阅。涉及 DOM 注入的脚本请先在测试环境验证。

## License

仅供学习交流，请勿用于商业用途。
