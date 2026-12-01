# 更新日志

版本号与脚本内 `@version` 一一对应。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

**版本号规则**：功能变更 `+0.1`，修 bug `+0.0.1`。改完脚本必须递增 `@version`，否则 Tampermonkey 不会触发自动更新。

---

## bilibili-player-speed-buttons

> `bilibili/bilibili-player-speed-buttons.user.js`

### 1.3 — 2026-12-01

- 默认步长改为 **快退 3 秒 / 快进 4 秒**（原为 5 秒 / 10 秒）
- 进入拖动模式的长按时长由 `2000ms` 缩短至 **`500ms`**，拖动入口更顺手
- 同步更新 `@description` 与内部注释中的时长描述，避免与代码实际行为不一致

### 1.2 — 未记录日期

- 按钮尺寸、间距、图标粗细、透明度全部收进顶部 `UI_CONFIG`，改样式不用翻代码
- 长按按钮 2 秒可左右拖动位置，位置自动记忆
- 统一 `@author` 为 `shayne.X-ai`

### 1.1

- 初版：播放页控制栏正中间添加快退 / 快进按钮，方向键快捷键步长同步

### 仓库侧变更

- 2026-12-01：补充 `@updateURL` / `@downloadURL`，支持自动更新
- 2026-12-01：文件从中文长名改名，移入 `bilibili/` 目录

---

## web-page-volume-control

> `audio/web-page-volume-control.user.js`

### 4.4 — 未记录日期

- 过载定档改为看「本次过载事件里最高冲到多少 dB」，顶到 0 dB 就按 0 dB 那条规则处理，不再被 -5 dB 档抢先
- 统一 `@author` 为 `shayne.X-ai`

### 4.3

- 新增「按比例降」：降到当前音量的 75% / 50%

### 4.2

- 过载自动降音，支持多级规则
- 新增「检测到爆音」动画气泡提示
- 可选检测模式：「一直检测」或「播放开始后 N 秒内」

### 4.0

- 实时电平检测：RMS / 峰值 dBFS 读数、霓虹电平条、15 秒走势图
- 跨域资源与 DRM 内容自动跳过
- 接管失败时支持标签页捕获兜底

### 3.x 及更早

- 独立调节网页音频、支持超过 100% 放大
- 面板靠近边缘自动收纳约 80%，悬停滑出展开
- 位置与吸附方向全局持久化，音量每次打开恢复默认
- 按钮右上角缺角设计

### 仓库侧变更

- 2026-12-01：README 与 `docs/脚本清单.md` 补充效果图 `docs/images/web-page-volume-control.png`
- 2026-12-01：补充 `@updateURL` / `@downloadURL`，支持自动更新
- 2026-12-01：文件从中文长名改名，移入 `audio/` 目录
