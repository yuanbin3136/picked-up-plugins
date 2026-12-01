// ==UserScript==
// @name         网页音量独立控制与放大（边缘自动收纳版-带电平检测）
// @namespace    http://tampermonkey.net/
// @version      4.4
// @description  独立调节网页音频；靠近边缘自动收纳约80%，鼠标悬停滑出展开。位置/吸附方向全局持久化，音量每次打开恢复默认值。按钮右上角缺角设计。【4.0】实时电平检测：RMS/峰值 dBFS 读数、霓虹电平条、15 秒走势图；跨域资源与 DRM 自动跳过，接管失败支持标签页捕获兜底。【4.2】过载自动降音（多级规则）+「检测到爆音」动画气泡；可选「一直检测」或「播放开始后 N 秒内」。【4.3】按比例降：降到当前音量的 75% / 50%。【4.4】定档改为看「这次过载事件里最高冲到多少」，顶到 0dB 就按 0dB 那条处理，不再被 -5dB 档抢先。
// @author       shayne.X-ai
// @updateURL    https://raw.githubusercontent.com/yuanbin3136/picked-up-plugins/main/audio/web-page-volume-control.user.js
// @downloadURL  https://raw.githubusercontent.com/yuanbin3136/picked-up-plugins/main/audio/web-page-volume-control.user.js
// @match        *://*/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

    if (window.top !== window.self) return;

    /* ================================================================
     *  ⚙  常用参数速查（改这里就够了，全部集中在下面的 CFG 对象里）
     *  ----------------------------------------------------------------
     *  想改「降音档位 / 降多少」  → CFG.AUTO.RULES           （默认 0dB→当前×0.5、-5dB→当前×0.75）
     *                               档位由「这段过载里最高冲到多少 dB」决定，与数组顺序无关
     *  想改「降音的最低绝对值」  → CFG.AUTO.MIN_VALUE       （默认 15 %，防止压到听不见）
     *  想改「连续多久才降」      → CFG.AUTO.HOLD_MS         （默认 500 ms，按最宽松的档位算）
     *  想改「播放后多久内检测」  → CFG.AUTO.START_MS        （默认 5000 ms）
     *  想彻底关掉自动降音        → CFG.AUTO.ENABLED = false
     *  想改默认模式              → CFG.AUTO.DEFAULT_MODE    （'always' / 'start' / 'off'）
     *  想改提示气泡停留时长      → CFG.AUTO.TOAST_MS        （默认 2600 ms）
     *
     *  想改面板大小              → CFG.EXPANDED_W / EXPANDED_H / CONTENT_W
     *  想改默认音量              → CFG.SLIDER_DEFAULT
     *  想改放大上限              → CFG.SLIDER_MAX
     *  想改走势图时间窗          → CFG.MTR_HIST_SEC
     *  想改峰值保持时长          → CFG.MTR_PEAK_HOLD_MS
     *
     *  所有带 px / ms / dB / % 的数值都标了单位，改完刷新页面生效。
     * ================================================================ */

    // ============================================================
    //  配置常量（唯一的数据来源，不要在别处写魔法数字）
    // ============================================================
    const CFG = {
        // --- 尺寸 ---
        COLLAPSED_W:  74,
        COLLAPSED_H:  38,
        EXPANDED_W:   255,
        EXPANDED_H:   178,
        CONTENT_W:    222,
        CONTENT_H:    152,
        PAD_X:        14,
        PAD_Y:        12,

        // --- 位置 ---
        DEFAULT_OFFSET:   25,
        SNAP_THRESHOLD:   50,
        TUCK_RATIO:       80,

        // --- 透明度 ---
        OP_TUCKED:    0.20,
        OP_DEFAULT:   0.45,
        OP_ACTIVE:    0.80,

        // --- 视觉 ---
        Z_INDEX:          2147483647,
        BLUR_COLLAPSED:   8,
        BLUR_EXPANDED:    12,
        CORNER_COLLAPSED: 8,
        CORNER_EXPANDED:  12,
        SHADOW_SPREAD_C:  12,
        SHADOW_SPREAD_E:  20,
        BORDER_PAD:       2,
        GRADIENT_ANIM:    4,
        BTN_SCALE:        0.92,
        DOT_GAP:          5,
        BTN_CUT_SIZE:     6,  // 按钮右上角切角大小(px)

        // --- 过渡时长 (s) ---
        TR_BOX:     0.3,
        TR_OPACITY: 0.2,
        TR_DOT:     0.15,

        // --- 时序 ---
        HIDE_DELAY:     1000,
        COLLAPSE_WAIT:  310,
        SOUND_THROTTLE: 70,

        // --- 提示音 ---
        BEEP_DURATION:  0.04,
        BEEP_VOLUME:    0.25,
        BEEP_FREQ_MIN:  400,
        BEEP_FREQ_MAX:  700,

        // --- 音量滑块 ---
        SLIDER_MIN:     0,
        SLIDER_MAX:     300,
        SLIDER_DEFAULT: 100,
        PRESETS:        [50, 100, 150, 200, 300],

        // --- 存储 key ---
        KEY_LEFT:  'gm_vol_left',
        KEY_TOP:   'gm_vol_top',
        KEY_EDGE:  'gm_vol_edge',
        KEY_AUTO:  'gm_vol_auto_mode',   // 自动降音模式记忆

        // --- 默认吸附方向 ---
        DEFAULT_EDGE: 'left',

        // --- 电平检测 ---
        MTR_MIN_DB:      -60,      // 电平条下限
        MTR_SILENT_DB:   -50,      // 低于此值视为静音
        MTR_FFT:         2048,     // 分析窗口（≈46ms @44.1kHz）
        MTR_UI_THROTTLE: 90,       // 数字刷新间隔 ms
        MTR_HIST_SEC:    15,       // 走势图时间窗（秒）
        MTR_HIST_STEP:   33,       // 走势图采样间隔 ms
        MTR_IDLE_STEP:   60,       // 面板收纳时的采样间隔 ms
                                   //   每次采样只覆盖 MTR_FFT/采样率 ≈ 46ms 的音频，
                                   //   间隔必须小于它才不会在两次采样之间漏掉爆音
                                   //   调大省 CPU，但会开始漏采
        MTR_CHART_H:     32,       // 走势图高度 px
        MTR_PEAK_HOLD_MS: 1200,    // 峰值保持时长
        MTR_PEAK_FALL:   20,       // 峰值回落速度 dB/s
        COLOR_CYAN:      '#00f0ff',
        COLOR_MAGENTA:   '#ff0055',
        COLOR_YELLOW:    '#fcee0a',

        // ============================================================
        //  ★ 过载自动降音（4.1 新增，4.2 多级规则，4.3 按比例，4.4 按事件最高电平定档）
        //  ------------------------------------------------------------
        //  判定逻辑：电平「连续」超过最宽松那条阈值达到 HOLD_MS 毫秒，
        //  就算「一次过载事件」成立；然后用这次事件里冲到过的「最高电平」
        //  来选档位，把音量降到「当前音量的 SCALE 倍」。
        //
        //  举例（当前 160%，RULES 是 0dB→×0.5、-5dB→×0.75）：
        //    事件里最高 -3dB  → 走 -5 档 → 160 × 0.75 = 120%
        //    事件里最高顶到 0dB → 走  0 档 → 160 × 0.5  = 80%
        //
        //  为什么按「最高电平」而不是「哪条阈值连续成立」：
        //    削波往往是尖的，0dB 可能只闪 200ms，而 -5dB 连续了 800ms。
        //    按"哪条阈值连续成立"去挑会判给较轻的 -5 档，但用户看到的是爆音，
        //    期望的显然是 0 档那条。
        //
        //  降音是「在当前值上按比例打折」，每次相对最近的音量往下走，
        //  不会出现"拉到 200% 结果被压到 50%"这种过狠的情况。
        // ============================================================
        AUTO: {
            ENABLED:       true,       // 总开关。false = 面板上的 OFF/ALL/5S 按钮不生效
            DEFAULT_MODE:  'always',   // 首次安装时的默认模式：
                                       //   'always' 一直检测
                                       //   'start'  只在每次播放开始后的 START_MS 内检测
                                       //   'off'    默认关闭
            HOLD_MS:       500,        // 「连续」多久才算一次过载事件。调小更容易触发，调大更能容忍鼓点
                                       //   注意两点：
                                       //   ① 它按「最宽松的那条规则」判定（-5dB），不是按每条分别算
                                       //   ② 只有几十 ms 的采样精度（MTR_HIST_STEP）

            // 降音规则表。档位由「这次过载事件里电平最高冲到多少」决定：
            // 取所有「DB ≤ 最高电平」的规则里最严重的那条，所以数组顺序不影响结果。
            //   DB    : 触发阈值 dBFS。0 = 满刻度（已削波），负数离满刻度越远越安全
            //   SCALE : 触发后把音量变成「当前音量的多少倍」
            //           0.75 = 降到现在的 75%；0.5 = 直接砍一半
            // 想加更多档位，往数组里塞一条就行，例如 { DB: -12, SCALE: 0.9 }
            RULES: [
                { DB:  0, SCALE: 0.5  },   // 顶到满刻度：已经削波失真 → 直接砍一半
                { DB: -6, SCALE: 0.75 },   // 逼近满刻度：先收 25%，留出余量
            ],

            MIN_VALUE:     15,         // 降音后的绝对下限 %。防止反复触发把音量压到听不见
                                       //   算出来的目标值低于这个数时，按这个数降；已经低于它就不降了

            HIT_EPS_DB:    0.1,        // 「够到阈值」的容差 dB。有些音频解码后峰值只到 0.9999
                                       //   （-0.0009 dBFS），严格比较永远够不到 0dB 那条，
                                       //   加个 0.1dB 的容差才判得中。填 0 = 严格比较

            START_MS:      5000,       // 'start' 模式：播放开始后多少 ms 内有效
            COOLDOWN_MS:   3000,       // 两次触发之间的最小间隔 ms，防抖
            ONCE_PER_PLAY: true,       // true = 每次播放最多降一次，且只允许「越降越严」
                                       //   （已按 0dB 档砍半后，不会再被 -5dB 档回头再砍一刀）
            USE_PEAK:      true,       // true = 用峰值判定（抓爆音）
                                       // false = 用 RMS 判定（抓持续的响，不理会单帧尖峰）
            CHECK_STEP:    150,        // 判定间隔 ms。调大省 CPU，调小更灵敏
            FLASH_MS:      900,        // 触发后面板 AUTO 按钮闪烁时长 ms
            TOAST_MS:      2600,       // 浮窗右侧提示气泡的停留时长 ms
        },
    };

    // ---------- 全局持久化存储 ----------
    function save(key, value) {
        try { GM_setValue(key, value); } catch (e) { /* ignore */ }
    }
    function load(key, fallback) {
        try {
            var v = GM_getValue(key);
            return (v === undefined || v === null) ? fallback : v;
        } catch (e) { return fallback; }
    }
    function remove(key) {
        try { if (typeof GM_deleteValue === 'function') GM_deleteValue(key); } catch (e) { /* ignore */ }
    }

    // ---------- 运行时状态 ----------
    let mediaAudioCtx = null;
    let sfxAudioCtx = null;
    const mediaMap = new Map();         // 已被 Web Audio 接管的媒体元素 -> GainNode
    const blockedMedia = new WeakSet(); // 无法/不应接管的媒体元素（跨域、已被占用等），永不重试
    let currentGain = 1.0;
    let currentValue = CFG.SLIDER_DEFAULT; // 当前百分比值
    let hideTimer = null;
    let isExpanded = false;
    let isTucked = false;
    let isDragging = false;
    let startX, startY, initialLeft, initialTop;

    // ---------- 电平检测状态 ----------
    let analyser = null;          // 分析节点
    let measBus = null;           // 测量支路总音量（0 = 暂停计入）
    let sampleBuf = null;
    let meterOn = true;           // 电平检测开关（点 LEVEL 标签切换）
    let tabCapture = null;        // { stream, video, source }
    let rafId = 0;
    let meterKicked = false;      // 是否已在手势内启动过 AudioContext
    let peakHoldDb = -100, peakHoldAt = 0;
    let lastFrameT = 0, lastUiPaint = 0, lastRecord = 0;
    const hist = [];              // 走势图采样点 { t, r, p }，同时供自动降音判定使用

    // ---------- 自动降音状态 ----------
    let autoMode = CFG.AUTO.ENABLED
        ? (function () {
            const m = load(CFG.KEY_AUTO, CFG.AUTO.DEFAULT_MODE);
            return (m === 'always' || m === 'start' || m === 'off') ? m : CFG.AUTO.DEFAULT_MODE;
        })()
        : 'off';
    let lastDuckDb   = -Infinity; // 本次播放「已经处理到哪一档」的阈值。
                                  //   只有比它更严重的档位（DB 更大）才能再降一次；
                                  //   初值 -Infinity = 任何档位都可以，暂停重播时重置。
    let lastDuckAt   = -Infinity; // 上次触发时间戳。-Infinity = 从未触发，
                                // 不能用 0，否则页面刚加载的前 COOLDOWN_MS 内会被误判成"冷却中"
    let lastDuckCheck = 0;      // 判定节流
    let duckFlashUntil = 0;     // 按钮红色闪烁截止时间
    let toastTimer = 0;         // 提示气泡的隐藏计时器
    let autoLabelCache = '';    // 避免每帧重复写 textContent
    const playStartAt = new WeakMap();   // <video>/<audio> -> 本次播放开始的时间戳

    const savedLeft = load(CFG.KEY_LEFT, null);
    const savedTop  = load(CFG.KEY_TOP, null);
    let edgeSide = load(CFG.KEY_EDGE, null) ||
        (savedLeft !== null && savedTop !== null ? null : CFG.DEFAULT_EDGE);

    // ---------- 提示音 ----------
    function playCyberBeep(freq) {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            if (!sfxAudioCtx) sfxAudioCtx = new AudioContext();
            if (sfxAudioCtx.state === 'suspended') sfxAudioCtx.resume();

            const osc = sfxAudioCtx.createOscillator();
            const gainNode = sfxAudioCtx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, sfxAudioCtx.currentTime);
            gainNode.gain.setValueAtTime(CFG.BEEP_VOLUME, sfxAudioCtx.currentTime);
            gainNode.gain.exponentialRampToValueAtTime(0.0001, sfxAudioCtx.currentTime + CFG.BEEP_DURATION);
            osc.connect(gainNode);
            gainNode.connect(sfxAudioCtx.destination);
            osc.start();
            osc.stop(sfxAudioCtx.currentTime + CFG.BEEP_DURATION);
        } catch (e) { console.error(e); }
    }

    // ---------- 构建 DOM ----------
    const container = document.createElement('div');
    container.id = 'gm-volume-container';

    const C = CFG;
    const clipC = `polygon(${C.CORNER_COLLAPSED}px 0, 100% 0, 100% calc(100% - ${C.CORNER_COLLAPSED}px), calc(100% - ${C.CORNER_COLLAPSED}px) 100%, 0 100%, 0 ${C.CORNER_COLLAPSED}px)`;
    const clipE = `polygon(${C.CORNER_EXPANDED}px 0, 100% 0, 100% calc(100% - ${C.CORNER_EXPANDED}px), calc(100% - ${C.CORNER_EXPANDED}px) 100%, 0 100%, 0 ${C.CORNER_EXPANDED}px)`;

    // 按钮使用 clip-path 实现右上角缺角，替代 border-radius
    const btnClip = `polygon(0 0, calc(100% - ${C.BTN_CUT_SIZE}px) 0, 100% ${C.BTN_CUT_SIZE}px, 100% 100%, 0 100%)`;

    const presetsHtml = C.PRESETS.map(v =>
        `<button class="gm-vol-btn${v === C.SLIDER_DEFAULT ? ' active' : ''}" data-val="${v}">${v}%</button>`
    ).join('');

    container.innerHTML = `
        <style>
            @keyframes waterFlow {
                0% { background-position: 0% 50%; }
                50% { background-position: 100% 50%; }
                100% { background-position: 0% 50%; }
            }

            #gm-volume-box {
                position: fixed;
                ${savedLeft !== null && savedTop !== null
                    ? `left:${savedLeft}px;top:${savedTop}px;bottom:auto;right:auto;`
                    : `top:${C.DEFAULT_OFFSET}px;left:${C.DEFAULT_OFFSET}px;`
                }
                z-index: ${C.Z_INDEX};
                width: ${C.COLLAPSED_W}px;
                height: ${C.COLLAPSED_H}px;
                background: rgba(13, 14, 21, 0.35);
                backdrop-filter: blur(${C.BLUR_COLLAPSED}px);
                -webkit-backdrop-filter: blur(${C.BLUR_COLLAPSED}px);
                clip-path: ${clipC};
                box-shadow: 0 0 ${C.SHADOW_SPREAD_C}px rgba(0, 240, 255, 0.3);
                cursor: move;
                user-select: none;
                opacity: ${C.OP_DEFAULT};
                transition:
                    width ${C.TR_BOX}s cubic-bezier(0.25, 1, 0.5, 1),
                    height ${C.TR_BOX}s cubic-bezier(0.25, 1, 0.5, 1),
                    background 0.3s ease,
                    opacity ${C.TR_OPACITY}s ease,
                    box-shadow 0.3s ease,
                    transform ${C.TR_BOX}s cubic-bezier(0.25, 1, 0.5, 1);
                box-sizing: border-box;
                overflow: hidden;
            }

            #gm-volume-box::before {
                content: '';
                position: absolute;
                inset: 0;
                padding: ${C.BORDER_PAD}px;
                background: linear-gradient(120deg, #00f0ff, #ff0055, #fcee0a, #00f0ff);
                background-size: 300% 300%;
                animation: waterFlow ${C.GRADIENT_ANIM}s ease infinite;
                clip-path: ${clipC};
                -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
                -webkit-mask-composite: xor;
                mask-composite: exclude;
                pointer-events: none;
                z-index: 2;
            }

            #gm-volume-box.expanded {
                width: ${C.EXPANDED_W}px;
                height: ${C.EXPANDED_H}px;
                background: rgba(13, 14, 21, 0.6);
                backdrop-filter: blur(${C.BLUR_EXPANDED}px);
                -webkit-backdrop-filter: blur(${C.BLUR_EXPANDED}px);
                opacity: ${C.OP_ACTIVE};
                box-shadow: 0 0 ${C.SHADOW_SPREAD_E}px rgba(0, 240, 255, 0.4);
                clip-path: ${clipE};
                cursor: default;
            }

            #gm-volume-box.expanded::before { clip-path: ${clipE}; }
            #gm-volume-box.tucked { opacity: ${C.OP_TUCKED}; }
            #gm-volume-box:hover { opacity: ${C.OP_ACTIVE}; }

            #gm-volume-inner {
                width: 100%;
                height: 100%;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                box-sizing: border-box;
                position: relative;
                overflow: hidden;
                padding: 0;
            }

            #gm-volume-box.expanded #gm-volume-inner {
                padding: ${C.PAD_Y}px ${C.PAD_X}px;
            }

            .gm-vol-content {
                width: ${C.CONTENT_W}px;
                height: ${C.CONTENT_H}px;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                opacity: 0;
                transition: opacity ${C.TR_OPACITY}s ease;
                pointer-events: none;
            }

            #gm-volume-box.expanded .gm-vol-content {
                opacity: 1;
                pointer-events: auto;
            }

            #gm-dot-text {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                gap: ${C.DOT_GAP}px;
                font-family: 'Rajdhani', sans-serif, monospace;
                font-size: 12px;
                font-weight: 900;
                color: #00f0ff;
                text-shadow: 0 0 4px rgba(0, 240, 255, 0.6);
                letter-spacing: 0.5px;
                opacity: 1;
                transition: opacity ${C.TR_DOT}s ease;
                pointer-events: none;
            }

            #gm-volume-box.expanded #gm-dot-text { opacity: 0; }

            .gm-vol-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                font-weight: bold;
                cursor: move;
                color: #00f0ff;
                font-size: 12px;
                font-family: monospace;
                letter-spacing: 0.5px;
                border-bottom: 1px dashed rgba(0, 240, 255, 0.3);
                padding-bottom: 4px;
            }

            .gm-vol-btn-group {
                display: flex;
                gap: 4px;
                justify-content: space-between;
            }

            .gm-vol-btn {
                flex: 1;
                background: rgba(26, 28, 41, 0.5);
                border: 1px solid rgba(255, 255, 255, 0.2);
                color: #fff;
                padding: 4px 6px;
                border-radius: 0;
                clip-path: ${btnClip};
                cursor: pointer;
                font-size: 12px;
                font-family: monospace;
                transition: background 0.2s, border-color 0.2s, transform 0.1s;
            }

            .gm-vol-btn:hover {
                background: #fcee0a;
                color: #000;
                border-color: #fcee0a;
            }

            .gm-vol-btn:active {
                transform: scale(${C.BTN_SCALE});
            }

            .gm-vol-btn.active {
                background: #00f0ff;
                color: #000;
                border-color: #00f0ff;
                font-weight: bold;
            }

            .gm-vol-slider-row {
                display: flex;
                align-items: center;
            }

            .gm-vol-slider {
                width: 100%;
                cursor: pointer;
                accent-color: #00f0ff;
            }

            /* ============ 电平检测 ============ */
            .gm-divider {
                height: 1px;
                background: repeating-linear-gradient(90deg,
                    rgba(0, 240, 255, 0.35) 0 6px, transparent 6px 12px);
                opacity: 0.7;
            }

            .gm-level-head {
                display: flex;
                align-items: center;
                gap: 6px;
                font-family: monospace;
                font-size: 10px;
                line-height: 1;
                letter-spacing: 0.5px;
                color: #00f0ff;
                white-space: nowrap;
            }

            #gm-level-label {
                cursor: pointer;
                opacity: 0.85;
                text-shadow: 0 0 4px rgba(0, 240, 255, 0.5);
            }

            #gm-level-label.off {
                opacity: 0.35;
                text-decoration: line-through;
            }

            #gm-db {
                margin-left: auto;
                color: #fcee0a;
                font-weight: bold;
                font-variant-numeric: tabular-nums;
                text-shadow: 0 0 4px rgba(252, 238, 10, 0.5);
            }

            #gm-pk {
                color: rgba(255, 0, 85, 0.85);
                font-variant-numeric: tabular-nums;
            }

            /* 电平条右侧的小按钮：AUTO / TAB 共用 */
            .gm-mini {
                font-family: monospace;
                font-size: 9px;
                line-height: 1;
                padding: 3px 5px;
                background: rgba(26, 28, 41, 0.6);
                border: 1px solid rgba(0, 240, 255, 0.35);
                color: #00f0ff;
                clip-path: polygon(0 0, calc(100% - 4px) 0, 100% 4px, 100% 100%, 0 100%);
                cursor: pointer;
                white-space: nowrap;
            }

            .gm-mini:hover { background: #00f0ff; color: #000; }

            /* 标签页捕获中 */
            #gm-cap.on {
                background: rgba(255, 0, 85, 0.9);
                border-color: #ff0055;
                color: #fff;
            }

            /* 自动降音：ALL=一直检测（青） / 5S=播放后N秒（黄） / OFF=关闭（暗） */
            #gm-auto {
                min-width: 30px;
                text-align: center;
            }

            #gm-auto.all {
                background: rgba(0, 240, 255, 0.85);
                border-color: #00f0ff;
                color: #000;
                font-weight: bold;
            }

            #gm-auto.five {
                background: rgba(252, 238, 10, 0.85);
                border-color: #fcee0a;
                color: #000;
                font-weight: bold;
            }

            /* 刚刚触发过降音 */
            #gm-auto.hit {
                background: #ff0055;
                border-color: #ff0055;
                color: #fff;
                font-weight: bold;
                box-shadow: 0 0 8px rgba(255, 0, 85, 0.8);
            }

            .gm-level-track {
                position: relative;
                height: 9px;
                background: rgba(255, 255, 255, 0.07);
                overflow: hidden;
                clip-path: polygon(0 0, 100% 0, 100% calc(100% - 3px), calc(100% - 3px) 100%, 0 100%);
            }

            .gm-level-fill {
                position: absolute;
                left: 0;
                top: 0;
                bottom: 0;
                width: 0%;
                overflow: hidden;
            }

            .gm-level-grad {
                position: absolute;
                left: 0;
                top: 0;
                height: 100%;
                width: ${C.CONTENT_W}px;
                background: linear-gradient(90deg,
                    #00f0ff 0%, #00f0ff 58%, #fcee0a 80%, #ff0055 100%);
                opacity: 0.92;
            }

            .gm-level-peak {
                position: absolute;
                top: 0;
                bottom: 0;
                left: 0;
                width: 2px;
                background: #fcee0a;
                box-shadow: 0 0 5px #fcee0a;
                opacity: 0;
                pointer-events: none;
            }

            #gm-hist {
                display: block;
                width: ${C.CONTENT_W}px;
                height: ${C.MTR_CHART_H}px;
                background: rgba(0, 0, 0, 0.28);
                clip-path: polygon(0 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%);
            }

            /* ============================================================
             *  爆音提示气泡 —— 浮在面板右侧
             *  注意：它必须挂在 #gm-volume-box 之外的容器层，
             *  因为面板本身有 clip-path + overflow:hidden，会把溢出的气泡裁掉。
             * ============================================================ */
            @keyframes gmToastSweep {
                from { background-position: 130% 0; }
                to   { background-position: -70% 0; }
            }
            @keyframes gmToastEq {
                0%, 100% { transform: scaleY(0.3); }
                50%      { transform: scaleY(1); }
            }

            #gm-toast {
                position: fixed;
                left: -9999px;
                top: 0;
                z-index: ${C.Z_INDEX};
                opacity: 0;
                pointer-events: none;
                box-sizing: border-box;
                filter: drop-shadow(0 0 9px rgba(252, 238, 10, 0.38));
                transform: translateX(14px);
                transition: opacity 0.24s ease,
                            transform 0.32s cubic-bezier(0.2, 0.9, 0.3, 1),
                            filter 0.24s ease;
            }

            #gm-toast.show {
                opacity: 1;
                transform: translateX(0);
            }

            /* 面板贴在屏幕右边缘时，气泡改到左边，滑入方向也要反过来 */
            #gm-toast.flip { transform: translateX(-14px); }
            #gm-toast.flip.show { transform: translateX(0); }

            /* 触发的是最高一档（顶满刻度）时换成红色主题 */
            #gm-toast.lv-hi { filter: drop-shadow(0 0 11px rgba(255, 0, 85, 0.55)); }

            .gm-toast-inner {
                position: relative;
                display: flex;
                align-items: center;
                gap: 9px;
                padding: 9px 14px 9px 12px;
                background: rgba(11, 13, 19, 0.94);
                border-left: 3px solid #fcee0a;
                clip-path: polygon(0 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%);
                white-space: nowrap;
                overflow: hidden;
            }

            #gm-toast.lv-hi .gm-toast-inner { border-left-color: #ff0055; }

            /* 一次性横扫光，靠 .show 类切换来重播动画 */
            #gm-toast.show .gm-toast-inner::after {
                content: '';
                position: absolute;
                inset: 0;
                background: linear-gradient(100deg,
                    transparent 32%, rgba(255, 255, 255, 0.18) 50%, transparent 68%);
                background-size: 220% 100%;
                animation: gmToastSweep 1.05s ease-out 1;
                pointer-events: none;
            }

            .gm-toast-ico {
                display: flex;
                align-items: center;
                gap: 2px;
                height: 15px;
                flex: 0 0 auto;
                color: #fcee0a;
            }

            #gm-toast.lv-hi .gm-toast-ico { color: #ff0055; }

            .gm-toast-ico i {
                display: block;
                width: 2px;
                height: 100%;
                background: currentColor;
                transform: scaleY(0.3);
                transform-origin: center;
                animation: gmToastEq 0.86s ease-in-out infinite;
            }

            .gm-toast-ico i:nth-child(2) { animation-delay: 0.14s; }
            .gm-toast-ico i:nth-child(3) { animation-delay: 0.28s; }

            .gm-toast-title {
                font-size: 12px;
                line-height: 1.25;
                font-weight: 600;
                letter-spacing: 0.2px;
                color: #fcee0a;
            }

            #gm-toast.lv-hi .gm-toast-title { color: #ff4d7d; }

            .gm-toast-sub {
                margin-top: 3px;
                font-family: monospace;
                font-size: 9px;
                line-height: 1.2;
                letter-spacing: 0.4px;
                color: rgba(0, 240, 255, 0.78);
            }
        </style>

        <div id="gm-volume-box">
            <div id="gm-volume-inner">
                <div id="gm-dot-text">
                    <span>VOL</span>
                    <span id="gm-dot-val">${C.SLIDER_DEFAULT}%</span>
                </div>

                <div class="gm-vol-content">
                    <div class="gm-vol-header" id="gm-vol-header">
                        <span>[VOL_BOOST]</span>
                        <span id="gm-vol-text" style="color:#fcee0a;font-weight:bold">${C.SLIDER_DEFAULT}%</span>
                    </div>

                    <div class="gm-vol-slider-row">
                        <input type="range" id="gm-vol-slider" class="gm-vol-slider"
                            min="${C.SLIDER_MIN}" max="${C.SLIDER_MAX}" value="${C.SLIDER_DEFAULT}">
                    </div>

                    <div class="gm-vol-btn-group">
                        ${presetsHtml}
                    </div>

                    <div class="gm-divider"></div>

                    <div class="gm-level-head">
                        <span id="gm-level-label" title="点击隐藏 / 显示读数（不影响自动降音）">LEVEL</span>
                        <span id="gm-db">--</span>
                        <span id="gm-pk">PK --</span>
                        <button id="gm-auto" class="gm-mini"
                            title="过载自动降音：点击切换 OFF / ALL（一直检测）/ 5S（播放后5秒内）">OFF</button>
                        <button id="gm-cap" class="gm-mini"
                            title="捕获标签页音频（跨域 / 纯 Web Audio 站点兜底）">TAB</button>
                    </div>

                    <div class="gm-level-track">
                        <div class="gm-level-fill" id="gm-fill"><div class="gm-level-grad"></div></div>
                        <div class="gm-level-peak" id="gm-peak"></div>
                    </div>

                    <canvas id="gm-hist"></canvas>
                </div>
            </div>
        </div>

        <!-- 爆音提示气泡：必须放在 #gm-volume-box 外面，否则会被面板的 clip-path 裁掉 -->
        <div id="gm-toast">
            <div class="gm-toast-inner">
                <span class="gm-toast-ico"><i></i><i></i><i></i></span>
                <div>
                    <div class="gm-toast-title" id="gm-toast-title">检测到爆音，自动降低音量</div>
                    <div class="gm-toast-sub" id="gm-toast-sub">--</div>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(container);

    const box     = document.getElementById('gm-volume-box');
    const dotVal  = document.getElementById('gm-dot-val');
    const slider  = document.getElementById('gm-vol-slider');
    const text    = document.getElementById('gm-vol-text');
    const buttons = container.querySelectorAll('.gm-vol-btn');

    const elDb    = document.getElementById('gm-db');
    const elPk    = document.getElementById('gm-pk');
    const elFill  = document.getElementById('gm-fill');
    const elPeak  = document.getElementById('gm-peak');
    const elCap   = document.getElementById('gm-cap');
    const elAuto  = document.getElementById('gm-auto');
    const elLevel = document.getElementById('gm-level-label');
    const cvHist  = document.getElementById('gm-hist');

    // 爆音提示气泡
    const elToast      = document.getElementById('gm-toast');
    const elToastTitle = document.getElementById('gm-toast-title');
    const elToastSub   = document.getElementById('gm-toast-sub');

    // ============================================================
    //  位置与收纳逻辑
    // ============================================================
    function clampPosition(x, y, width, height) {
        const maxX = Math.max(0, window.innerWidth - width);
        const maxY = Math.max(0, window.innerHeight - height);
        return { x: Math.max(0, Math.min(x, maxX)), y: Math.max(0, Math.min(y, maxY)) };
    }

    function adjustPositionForExpand() {
        const rect = box.getBoundingClientRect();
        const pos = clampPosition(rect.left, rect.top, CFG.EXPANDED_W, CFG.EXPANDED_H);
        box.style.left = pos.x + 'px';
        box.style.top = pos.y + 'px';
        box.style.bottom = 'auto';
        box.style.right = 'auto';
    }

    function applyTuck() {
        if (!edgeSide || isExpanded || isDragging) return;
        const width = box.offsetWidth;
        const height = box.offsetHeight;
        box.style.right = 'auto';
        box.style.bottom = 'auto';

        if (edgeSide === 'left') {
            box.style.left = '0px';
            box.style.top = Math.max(0, Math.min(parseFloat(box.style.top) || 0, window.innerHeight - height)) + 'px';
            box.style.transform = `translateX(-${CFG.TUCK_RATIO}%)`;
        } else if (edgeSide === 'right') {
            box.style.left = Math.max(0, window.innerWidth - width) + 'px';
            box.style.top = Math.max(0, Math.min(parseFloat(box.style.top) || CFG.DEFAULT_OFFSET, window.innerHeight - height)) + 'px';
            box.style.transform = `translateX(${CFG.TUCK_RATIO}%)`;
        } else if (edgeSide === 'top') {
            box.style.left = Math.max(0, Math.min(parseFloat(box.style.left) || 0, window.innerWidth - width)) + 'px';
            box.style.top = '0px';
            box.style.transform = `translateY(-${CFG.TUCK_RATIO}%)`;
        } else if (edgeSide === 'bottom') {
            box.style.left = Math.max(0, Math.min(parseFloat(box.style.left) || 0, window.innerWidth - width)) + 'px';
            box.style.top = Math.max(0, window.innerHeight - height) + 'px';
            box.style.transform = `translateY(${CFG.TUCK_RATIO}%)`;
        }
        isTucked = true;
        box.classList.add('tucked');
    }

    function expand() {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        box.style.transform = 'none';
        isTucked = false;
        box.classList.remove('tucked');
        box.classList.add('expanded');
        isExpanded = true;
        adjustPositionForExpand();
        startMeter();
    }

    function collapse() {
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        box.classList.remove('expanded');
        isExpanded = false;
        stopMeter();
        setTimeout(() => {
            if (!isExpanded && !isDragging) {
                if (edgeSide) {
                    applyTuck();
                } else {
                    const rect = box.getBoundingClientRect();
                    const pos = clampPosition(rect.left, rect.top, CFG.COLLAPSED_W, CFG.COLLAPSED_H);
                    box.style.transform = 'none';
                    box.style.left = pos.x + 'px';
                    box.style.top = pos.y + 'px';
                }
            }
        }, CFG.COLLAPSE_WAIT);
    }

    box.addEventListener('mouseenter', expand);
    box.addEventListener('mouseleave', () => {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(collapse, CFG.HIDE_DELAY);
    });

    // ============================================================
    //  拖动逻辑
    // ============================================================
    box.addEventListener('mousedown', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON' ||
            e.target.closest('.gm-vol-btn-group') || e.target.closest('.gm-vol-slider-row') ||
            e.target.closest('.gm-level-head')) return;

        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        const rect = box.getBoundingClientRect();
        box.style.transform = 'none';
        isTucked = false;
        box.classList.remove('tucked');
        box.style.position = 'fixed';
        box.style.left = rect.left + 'px';
        box.style.top = rect.top + 'px';
        box.style.bottom = 'auto';
        box.style.right = 'auto';
        initialLeft = rect.left;
        initialTop = rect.top;
        edgeSide = null;
        remove(CFG.KEY_EDGE);
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    });

    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const currentWidth  = isExpanded ? CFG.EXPANDED_W  : CFG.COLLAPSED_W;
        const currentHeight = isExpanded ? CFG.EXPANDED_H : CFG.COLLAPSED_H;
        const pos = clampPosition(initialLeft + dx, initialTop + dy, currentWidth, currentHeight);
        box.style.left = pos.x + 'px';
        box.style.top = pos.y + 'px';
    });

    document.addEventListener('mouseup', () => {
        if (!isDragging) return;
        isDragging = false;
        const rect = box.getBoundingClientRect();
        const distances = [
            ['left', rect.left], ['right', window.innerWidth - rect.right],
            ['top', rect.top], ['bottom', window.innerHeight - rect.bottom]
        ].sort((a, b) => a[1] - b[1]);

        if (distances[0][1] <= CFG.SNAP_THRESHOLD) {
            edgeSide = distances[0][0];
            save(CFG.KEY_EDGE, edgeSide);
            box.style.transform = 'none';
            applyTuck();
        } else {
            edgeSide = null;
            isTucked = false;
            box.classList.remove('tucked');
            box.style.transform = 'none';
            remove(CFG.KEY_EDGE);
        }

        const savedRect = box.getBoundingClientRect();
        save(CFG.KEY_LEFT, Math.max(0, Math.min(savedRect.left, window.innerWidth - box.offsetWidth)));
        save(CFG.KEY_TOP, Math.max(0, Math.min(savedRect.top, window.innerHeight - box.offsetHeight)));
    });

    // ============================================================
    //  页面加载后恢复位置
    // ============================================================
    requestAnimationFrame(() => {
        if (edgeSide) {
            const width = box.offsetWidth;
            const height = box.offsetHeight;
            if (edgeSide === 'left') {
                box.style.left = '0px';
                box.style.top = Math.max(0, Math.min(parseFloat(savedTop) || CFG.DEFAULT_OFFSET, window.innerHeight - height)) + 'px';
            } else if (edgeSide === 'right') {
                box.style.left = Math.max(0, window.innerWidth - width) + 'px';
                box.style.top = Math.max(0, Math.min(parseFloat(savedTop) || CFG.DEFAULT_OFFSET, window.innerHeight - height)) + 'px';
            } else if (edgeSide === 'top') {
                box.style.left = Math.max(0, Math.min(parseFloat(savedLeft) || CFG.DEFAULT_OFFSET, window.innerWidth - width)) + 'px';
                box.style.top = '0px';
            } else if (edgeSide === 'bottom') {
                box.style.left = Math.max(0, Math.min(parseFloat(savedLeft) || CFG.DEFAULT_OFFSET, window.innerWidth - width)) + 'px';
                box.style.top = Math.max(0, window.innerHeight - height) + 'px';
            }
            applyTuck();
        }
    });

    window.addEventListener('resize', () => {
        if (isExpanded) adjustPositionForExpand();
        else if (edgeSide) applyTuck();
        else {
            const rect = box.getBoundingClientRect();
            const pos = clampPosition(rect.left, rect.top, box.offsetWidth, box.offsetHeight);
            box.style.left = pos.x + 'px';
            box.style.top = pos.y + 'px';
        }
    });

    // ============================================================
    //  音量控制核心（静音修复版）
    //  ------------------------------------------------------------
    //  修复思路：
    //   1) 默认（≤100%）不再接管任何媒体，直接用元素原生 volume，绝不静音；
    //   2) 只有在用户主动把音量调到 100% 以上（此时一定是用户手势）才创建/恢复
    //      AudioContext 并接管媒体，且必须在 ctx 处于 running 后才接管；
    //   3) 跨域、无 CORS 的媒体一律跳过（这类资源接入 AudioContext 会按规范静音）；
    //   4) 接管失败/已被占用的元素加入黑名单，永不反复重试。
    // ============================================================

    // 该媒体是否为跨域资源（跨域且未声明 CORS 时，接入后会被强制静音）
    function isCrossOriginMedia(el) {
        const src = el.currentSrc || el.src || '';
        if (!src || src.startsWith('blob:') || src.startsWith('data:')) return false;
        try {
            return new URL(src, location.href).origin !== location.origin;
        } catch (e) {
            return false;
        }
    }

    // 确保 AudioContext 存在且已 running；返回是否可用（创建/恢复只能在用户手势内成功）
    function ensureMediaCtx() {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return Promise.resolve(false);
        if (!mediaAudioCtx) {
            try { mediaAudioCtx = new AC(); } catch (e) { return Promise.resolve(false); }
        }
        if (mediaAudioCtx.state === 'running') return Promise.resolve(true);
        return mediaAudioCtx.resume().then(
            () => mediaAudioCtx.state === 'running',
            () => false
        );
    }

    // 建立测量支路：gainNode ─► measBus ─► analyser ─► mute(0) ─► destination
    // analyser 只有被 destination 拉取时才会持续渲染，所以后面挂一个零增益节点：
    // 能被拉取、但完全不出声，不影响正常播放。
    function ensureGraph() {
        if (analyser || !mediaAudioCtx) return;
        try {
            analyser = mediaAudioCtx.createAnalyser();
            analyser.fftSize = CFG.MTR_FFT;
            analyser.smoothingTimeConstant = 0.55;
            sampleBuf = new Float32Array(analyser.fftSize);

            measBus = mediaAudioCtx.createGain();
            measBus.gain.value = 1;   // 只在标签页捕获时临时置 0，避免同一路声音被算两次

            const mute = mediaAudioCtx.createGain();
            mute.gain.value = 0;

            measBus.connect(analyser);
            analyser.connect(mute);
            mute.connect(mediaAudioCtx.destination);
        } catch (e) {
            analyser = null;
            measBus = null;
        }
    }

    // 把一个媒体元素接入 Web Audio 并返回它的 GainNode
    // 返回 null 表示"不要接管"（跨域 / 上下文未就绪 / 已被占用），此时保持原生输出
    function attachMedia(el) {
        if (blockedMedia.has(el)) return null;
        if (isCrossOriginMedia(el)) { blockedMedia.add(el); return null; }
        if (mediaMap.has(el)) return mediaMap.get(el);
        // 关键：AudioContext 未 running 时绝不接管，否则元素音频会被挂起而彻底无声
        if (!mediaAudioCtx || mediaAudioCtx.state !== 'running') return null;
        // DRM 内容接进来会黑屏/断流，直接跳过
        if (el.mediaKeys) { blockedMedia.add(el); return null; }

        try {
            const source = mediaAudioCtx.createMediaElementSource(el);
            const gainNode = mediaAudioCtx.createGain();
            gainNode.gain.value = currentGain;
            source.connect(gainNode);
            gainNode.connect(mediaAudioCtx.destination);   // 出声，这行不能少
            ensureGraph();
            if (measBus) gainNode.connect(measBus);        // 测量支路，只读不出声
            mediaMap.set(el, gainNode);
            return gainNode;
        } catch (e) {
            // 常见于该元素已被其它脚本/扩展接管（InvalidStateError）：拉黑，保留原生声音
            blockedMedia.add(el);
            return null;
        }
    }

    // 对单个媒体应用当前音量
    function applyVolumeToEl(el) {
        const value = currentValue;

        // ---- 放大（>100%）：只能走 Web Audio ----
        if (value > 100) {
            const gainNode = attachMedia(el);
            if (gainNode) {
                // 元素原生音量归 1，音量全部交给 gain，避免两者相乘导致实际值偏小
                el.volume = 1;
                gainNode.gain.value = currentGain;
            } else if (!blockedMedia.has(el)) {
                el.volume = 1;   // 接不了就保持原始音量，不做假放大
            }
            return;
        }

        // ---- ≤100%：音量始终走元素原生值，最安全 ----
        el.volume = value / 100;
        const existing = mediaMap.get(el);
        if (existing) existing.gain.value = 1;   // 之前放大过，把增益还原

        // 顺手接管只为测量。只在真正播放时接：
        // 未播放的元素先接进来，等它之后换成跨域源会被浏览器静音。
        // 这里不看 meterOn —— 那是显示开关，不该影响测量能力。
        if (!el.paused) {
            const gm = attachMedia(el);
            if (gm) gm.gain.value = 1;
        }
    }

    function applyVolumeToAll() {
        document.querySelectorAll('video, audio').forEach(applyVolumeToEl);
    }

    function updateUI(value) {
        text.innerText = `${value}%`;
        dotVal.innerText = `${value}%`;
        slider.value = value;
        buttons.forEach(btn => {
            btn.classList.toggle('active', parseInt(btn.dataset.val) === parseInt(value));
        });
    }

    // 统一的音量设置入口
    function setGain(value, playSound = false) {
        currentValue = value;
        currentGain = value / 100;
        updateUI(value);

        if (playSound) {
            const freq = CFG.BEEP_FREQ_MIN + (value / CFG.SLIDER_MAX) * (CFG.BEEP_FREQ_MAX - CFG.BEEP_FREQ_MIN);
            playCyberBeep(freq);
        }

        if (value > 100) {
            // 放大才需要 Web Audio；此刻处于用户手势中，创建/恢复一定有效
            ensureMediaCtx().then(applyVolumeToAll);
        } else {
            applyVolumeToAll();
        }
    }

    // 每次打开页面恢复默认值（此时不接管任何媒体）
    currentValue = CFG.SLIDER_DEFAULT;
    currentGain = 1;
    updateUI(CFG.SLIDER_DEFAULT);
    applyVolumeToAll();

    let lastSoundTime = 0;
    slider.addEventListener('input', (e) => {
        const now = Date.now();
        const shouldPlay = (now - lastSoundTime) > CFG.SOUND_THROTTLE;
        if (shouldPlay) lastSoundTime = now;
        setGain(parseInt(e.target.value, 10), shouldPlay);
    });

    buttons.forEach(btn => {
        btn.addEventListener('click', () => setGain(parseInt(btn.dataset.val, 10), true));
    });

    // 新出现的媒体：按当前音量应用（≤100% 时只设原生 volume，不接管）
    const observer = new MutationObserver(() => {
        applyVolumeToAll();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // 媒体开始播放时再兜底一次（应对懒加载 / 换源 / 动态插入的播放器）
    // 顺便记录「本次播放从什么时候开始」，供自动降音的「播放后 N 秒」模式使用
    document.addEventListener('play', (e) => {
        const el = e.target;
        if (!el || (el.tagName !== 'VIDEO' && el.tagName !== 'AUDIO')) return;
        playStartAt.set(el, performance.now());   // 暂停后重新播放也会刷新，算新的一轮
        lastDuckDb = -Infinity;                   // 新一轮播放，所有档位重新可用
        applyVolumeToEl(el);
    }, true);

    // ============================================================
    //  电平检测
    //  ------------------------------------------------------------
    //  从 gainNode 的旁路取样，只读不出声：
    //      source ─► gainNode ─┬─► destination      （正常播放，可调音量）
    //                          └─► measBus ─► analyser ─► mute(0) ─► destination
    //
    //  只有「同一路声音进入 analyser 两次」才是问题（会虚高 6dB），
    //  所以标签页捕获时把 measBus 关到 0。
    // ============================================================

    const MIN_DB = CFG.MTR_MIN_DB;
    const HIST_SEC = CFG.MTR_HIST_SEC;

    function dbOf(v) { return v > 0 ? 20 * Math.log10(v) : -Infinity; }
    function ratioOf(d) { return Math.max(0, Math.min(1, (d - MIN_DB) / -MIN_DB)); }
    function fmtDb(d) { return (!isFinite(d) || d <= -99) ? '--' : d.toFixed(1); }

    function isLive() {
        if (tabCapture) return true;
        let live = false;
        mediaMap.forEach(function (g, el) { if (!live && !el.paused) live = true; });
        return live;
    }

    // 读一次当前电平。
    // 注意：这里不看 meterOn —— 那个开关只控制「面板上要不要显示」，
    // 检测本身必须一直跑，否则用户关掉读数就等于顺手关掉了自动降音。
    function readLevel() {
        if (!analyser || !sampleBuf || !isLive()) {
            return { rms: -Infinity, peak: -Infinity };
        }
        analyser.getFloatTimeDomainData(sampleBuf);
        let sum = 0, peak = 0;
        for (let i = 0; i < sampleBuf.length; i++) {
            const v = sampleBuf[i];
            sum += v * v;
            const a = v < 0 ? -v : v;
            if (a > peak) peak = a;
        }
        return { rms: dbOf(Math.sqrt(sum / sampleBuf.length)), peak: dbOf(peak) };
    }

    function recordSample(now, rmsDb, peakDb) {
        if (now - lastRecord < CFG.MTR_HIST_STEP) return;
        lastRecord = now;
        const t = now / 1000;
        // 没有信号时记到表头下沿之外，曲线贴底而不是断线（-Infinity 会算出 NaN）
        hist.push({
            t: t,
            r: Math.max(MIN_DB - 6, rmsDb),
            p: Math.max(MIN_DB - 6, peakDb)
        });
        const cut = t - HIST_SEC - 0.5;
        while (hist.length && hist[0].t < cut) hist.shift();
    }

    function updatePeakHold(now, peakDb, dt) {
        if (peakDb > peakHoldDb) {
            peakHoldDb = peakDb;
            peakHoldAt = now;
        } else if (now - peakHoldAt > CFG.MTR_PEAK_HOLD_MS) {
            peakHoldDb = Math.max(peakDb, peakHoldDb - CFG.MTR_PEAK_FALL * dt);
        }
    }

    function paintReadout(rmsDb, peakDb) {
        // meterOn = false 只是「不显示」，检测和自动降音照常工作
        if (!meterOn) {
            elDb.textContent = '--';
            elPk.textContent = 'PK --';
            elFill.style.width = '0%';
            elPeak.style.opacity = '0';
            return;
        }
        elDb.textContent = fmtDb(rmsDb);
        elPk.textContent = 'PK ' + fmtDb(peakDb);
        elFill.style.width = (ratioOf(rmsDb) * 100).toFixed(1) + '%';
        if (peakHoldDb > -99) {
            elPeak.style.left = (ratioOf(peakHoldDb) * 100).toFixed(2) + '%';
            elPeak.style.opacity = '1';
        } else {
            elPeak.style.opacity = '0';
        }
    }

    function drawChart(now) {
        if (!cvHist) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = CFG.CONTENT_W;
        const h = CFG.MTR_CHART_H;
        if (cvHist.width !== Math.round(w * dpr) || cvHist.height !== Math.round(h * dpr)) {
            cvHist.width = Math.round(w * dpr);
            cvHist.height = Math.round(h * dpr);
        }
        const g = cvHist.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);

        const top = 2, bot = h - 2;
        const yOf = function (d) { return bot - ratioOf(d) * (bot - top); };

        g.strokeStyle = 'rgba(0, 240, 255, 0.10)';
        g.lineWidth = 1;
        g.beginPath();
        [-12, -24, -36, -48].forEach(function (d) {
            const y = Math.round(yOf(d)) + 0.5;
            g.moveTo(0, y);
            g.lineTo(w, y);
        });
        g.stroke();

        const t0 = now / 1000 - HIST_SEC;
        const xOf = function (t) { return ((t - t0) / HIST_SEC) * w; };

        if (hist.length > 1) {
            // RMS 面积
            g.beginPath();
            g.moveTo(xOf(hist[0].t), bot);
            for (let i = 0; i < hist.length; i++) g.lineTo(xOf(hist[i].t), yOf(hist[i].r));
            g.lineTo(xOf(hist[hist.length - 1].t), bot);
            g.closePath();
            const grd = g.createLinearGradient(0, top, 0, bot);
            grd.addColorStop(0, 'rgba(0, 240, 255, 0.35)');
            grd.addColorStop(1, 'rgba(0, 240, 255, 0.02)');
            g.fillStyle = grd;
            g.fill();

            // RMS 线
            g.beginPath();
            for (let i = 0; i < hist.length; i++) {
                const x = xOf(hist[i].t), y = yOf(hist[i].r);
                i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
            }
            g.strokeStyle = CFG.COLOR_CYAN;
            g.lineWidth = 1.3;
            g.stroke();

            // 峰值线
            g.beginPath();
            for (let i = 0; i < hist.length; i++) {
                const x = xOf(hist[i].t), y = yOf(hist[i].p);
                i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
            }
            g.strokeStyle = 'rgba(252, 238, 10, 0.55)';
            g.lineWidth = 1;
            g.stroke();
        }

        g.fillStyle = 'rgba(0, 240, 255, 0.30)';
        g.font = '9px monospace';
        g.textAlign = 'right';
        g.textBaseline = 'bottom';
        g.fillText(HIST_SEC + 's', w - 2, h - 1);
    }

    /**
     * 采样一帧：读数 → 峰值保持 → 存入走势图 → 过载判定。
     * 展开（逐帧）和收纳（4Hz）两条路径都走这里，保证判定逻辑一致。
     */
    function sampleOnce(now, dt) {
        const lv = readLevel();
        updatePeakHold(now, lv.peak, dt);
        recordSample(now, lv.rms, lv.peak);
        checkAutoDuck(now);              // ← 自动降音就挂在这一行
        return lv;
    }

    // 展开时逐帧刷新
    function meterFrame() {
        rafId = requestAnimationFrame(meterFrame);
        const now = performance.now();
        const dt = Math.min(0.1, (now - lastFrameT) / 1000 || 0.016);
        lastFrameT = now;

        const lv = sampleOnce(now, dt);

        if (now - lastUiPaint > CFG.MTR_UI_THROTTLE) {
            lastUiPaint = now;
            paintReadout(lv.rms, lv.peak);
            paintAuto(now);
        }
        drawChart(now);
    }

    // 收纳时降到 4Hz 采样：开销可忽略，但展开后曲线是连续的
    function meterIdle() {
        sampleOnce(performance.now(), CFG.MTR_IDLE_STEP / 1000);
    }

    function startMeter() {
        if (rafId) return;
        lastFrameT = performance.now();
        rafId = requestAnimationFrame(meterFrame);
    }

    function stopMeter() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    }

    // ============================================================
    //  过载自动降音（4.1 新增，4.2 多级规则，4.3 按比例降，4.4 按事件最高电平定档）
    //  ------------------------------------------------------------
    //  判定流程（每 CHECK_STEP 毫秒跑一次，开销可忽略）：
    //    ① 模式开着吗？此刻在「武装期」内吗？—— 不满足直接走人
    //    ② 正在冷却吗？—— 走人
    //    ③ 用最宽松的阈值判断「是否处于一次连续过载事件」
    //       —— 事件成立后，取这次事件里冲到过的最高电平来定档
    //       （不是看哪条阈值刚好连续成立：尖爆音常常只闪 200ms，
    //         按阈值连续成立去挑会误判成较轻的那一档）
    //    ④ 这一档比上次处理的更严重吗？不比就跳过（防止回头用轻档再砍）
    //    ⑤ 目标值 = 当前音量 × SCALE（不低于 MIN_VALUE），且要明显低于当前值
    //    ⑥ 执行降音 + 弹气泡
    //
    //  采样数据直接复用走势图那份 hist，不额外取样、不多接一路 analyser。
    //  这个判定跟面板显示无关：点 LEVEL 藏起读数，自动降音照样工作。
    // ============================================================
    const A = CFG.AUTO;

    /**
     * 此刻是否处于「武装期」——即允许触发降音的时间范围。
     * always：开着一律允许
     * start ：只允许每次播放开始后的 START_MS 毫秒内
     */
    function isArmed(now) {
        if (autoMode === 'off') return false;
        if (autoMode === 'always') return true;

        let at = -Infinity;
        if (tabCapture && tabCapture.startedAt) at = tabCapture.startedAt;

        // 取「最近开始播放的那个媒体」算起，页面切集/切歌也会重新计时。
        // 兜底：脚本注入前就在自动播放的元素不会有 play 事件记录，
        // 这时用 currentTime 反推它的起始时刻（now - 已播放时长）。
        const els = document.querySelectorAll('video, audio');
        for (let i = 0; i < els.length; i++) {
            const el = els[i];
            if (el.paused) continue;
            const rec = playStartAt.get(el);
            const t = (rec !== undefined) ? rec : (now - el.currentTime * 1000);
            if (t > at) at = t;
        }
        return at > -Infinity && (now - at) <= A.START_MS;
    }

    /**
     * 从最新采样往回数：当前电平「连续」超过 db 已经持续了多少毫秒。
     * 碰到第一个不达标的采样点就断，返回 0。
     * 判定带 HIT_EPS_DB 容差，避免 -0.0009 dBFS 这种"差一丢丢"够不到阈值。
     */
    function continuousOverMs(now, db) {
        if (!hist.length) return 0;
        // 采样是持续更新的，最新点都很旧说明数据已过期（页面被挂起等），不能信
        if (now / 1000 - hist[hist.length - 1].t > 1) return 0;

        const limit = db - A.HIT_EPS_DB;
        let startT = null;
        for (let i = hist.length - 1; i >= 0; i--) {
            const s = hist[i];
            const v = A.USE_PEAK ? s.p : s.r;
            if (v < limit) break;             // 断了
            startT = s.t;
        }
        if (startT === null) return 0;
        return now - startT * 1000;
    }

    /** 规则表里最宽松的那条阈值（DB 最小的），用来界定「一次连续过载事件」 */
    function looseDb() {
        let m = Infinity;
        for (let i = 0; i < A.RULES.length; i++) {
            if (A.RULES[i].DB < m) m = A.RULES[i].DB;
        }
        return m;
    }

    /**
     * 判定「当前是否处于一次成立的过载事件中」，成立则返回该用哪一档。
     * ------------------------------------------------------------
     * 关键：档位不按「哪条阈值刚好连续成立」来选，而是按
     * 「这次事件里电平最高冲到多少」来选。
     *
     * 原因：爆音往往是尖的。一次事件里 0dB 可能只闪了 200ms，而 -5dB 是
     * 连续 800ms —— 按「阈值连续成立」去挑，会判给 -5 档（只降 25%），
     * 但用户明明看到它顶到 0dB 削波了，期望的是 0 档（砍一半）。
     * 所以这里先确认事件成立，再取事件窗口内的最高电平定档。
     *
     * @returns {{rule, maxDb}|null}
     */
    function pickRule(now) {
        const floorDb = looseDb();
        if (!isFinite(floorDb)) return null;

        // ① 事件成立：电平「连续」超过最宽松的阈值够久
        if (continuousOverMs(now, floorDb) < A.HOLD_MS) return null;

        // ② 取这次事件里冲到的最高电平（往回扫到跌破最宽松阈值为止）
        const limit = floorDb - A.HIT_EPS_DB;
        let maxDb = -Infinity;
        for (let i = hist.length - 1; i >= 0; i--) {
            const s = hist[i];
            const v = A.USE_PEAK ? s.p : s.r;
            if (v < limit) break;
            if (v > maxDb) maxDb = v;
        }
        if (!isFinite(maxDb)) return null;

        // ③ 在所有「阈值 ≤ 最高电平」的规则里，挑最严重的一条（DB 最大的）
        let best = null;
        for (let i = 0; i < A.RULES.length; i++) {
            const r = A.RULES[i];
            if (r.DB > maxDb + A.HIT_EPS_DB) continue;   // 这一档都没达到
            if (!best || r.DB > best.DB) best = r;
        }
        if (!best) return null;

        return { rule: best, maxDb: maxDb };
    }

    // ============================================================
    //  提示气泡（浮窗右侧）
    //  面板有 clip-path + overflow:hidden，气泡挂在容器层用 fixed 定位，
    //  所以位置要按面板的实际矩形手动算，不能靠 CSS 相对定位。
    // ============================================================
    function positionToast() {
        const r = box.getBoundingClientRect();
        const tw = elToast.offsetWidth || 200;
        const th = elToast.offsetHeight || 48;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const GAP = 12, EDGE = 8;

        let x = r.right + GAP;            // 优先贴右边
        let flip = false;

        if (x + tw > vw - EDGE) {         // 右边放不下 → 翻到左边
            x = r.left - tw - GAP;
            flip = true;
            if (x < EDGE) {               // 两边都放不下 → 压在面板上，右对齐
                x = Math.max(EDGE, Math.min(vw - tw - EDGE, r.right - tw));
                flip = false;
            }
        }

        let y = r.top + r.height / 2 - th / 2;
        y = Math.max(EDGE, Math.min(y, vh - th - EDGE));

        elToast.style.left = Math.round(x) + 'px';
        elToast.style.top = Math.round(y) + 'px';
        elToast.classList.toggle('flip', flip);
    }

    /** 弹出「检测到爆音」提示 */
    function showDuckToast(rule, levelDb, targetValue) {
        if (!elToast) return;

        elToastTitle.textContent = '检测到爆音，自动降低音量';
        elToastSub.textContent = fmtDb(levelDb) + ' dBFS  →  ' + targetValue + '%';
        elToast.classList.toggle('lv-hi', rule.DB >= 0);   // 顶满刻度用红色主题

        positionToast();
        void elToast.offsetWidth;         // 先把新内容排好版，再触发显示过渡
        elToast.classList.add('show');

        // 面板可能正在展开/折叠动画中，位置会变，稍后再校正一次
        setTimeout(positionToast, 340);

        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            elToast.classList.remove('show');
            toastTimer = 0;
        }, A.TOAST_MS);
    }

    /**
     * 算出某条规则命中后要把音量降到多少（%）。
     * 按「当前音量的 SCALE 倍」算，再套上绝对下限 MIN_VALUE，最后取整。
     *   例：当前 160%，规则 SCALE=0.75 → 120%
     *       当前  18%，规则 SCALE=0.5  → 低于下限 15，按 15% 处理
     */
    function duckTargetOf(rule) {
        const raw = currentValue * rule.SCALE;
        return Math.round(Math.max(A.MIN_VALUE, raw));
    }

    /** 真正执行一次降音 */
    function applyAutoDuck(now, rule, levelDb, targetValue) {
        lastDuckAt = now;
        duckFlashUntil = now + A.FLASH_MS;
        // 记下「已经处理到哪一档」。之后只有更严重的档位（DB 更大）才能再降一次，
        // 所以不会出现"先按 0dB 砍半，回头又被 -5dB 档再砍一刀"的倒挂。
        if (A.ONCE_PER_PLAY) lastDuckDb = rule.DB;

        setGain(targetValue, false);      // 走统一入口，面板数字和滑块一起更新
        paintAuto(now, true);
        showDuckToast(rule, levelDb, targetValue);
    }

    /**
     * 每个采样周期调用一次。
     * 判定顺序：模式/武装期 → 冷却 → 这次事件该用哪一档 → 是否比上次更严重 → 算目标值 → 降。
     */
    function checkAutoDuck(now) {
        if (!A.ENABLED || autoMode === 'off') return;
        if (now - lastDuckCheck < A.CHECK_STEP) return;
        lastDuckCheck = now;

        if (now - lastDuckAt < A.COOLDOWN_MS) return;    // 冷却中
        if (!isArmed(now)) return;                       // 不在检测期

        // 这次连续过载事件该按哪一档处理（已按事件内的最高电平定档）
        const hit = pickRule(now);
        if (!hit) return;
        const rule = hit.rule;

        // 同一档位每次播放只降一次；而且只允许"向上加严"，不允许回头用宽松档再砍一刀
        if (A.ONCE_PER_PLAY && rule.DB <= lastDuckDb) return;

        // 按比例算完的目标值跟当前值几乎没差（已经接近下限了），降了也听不出来，
        // 跳过——否则会每隔 COOLDOWN_MS 空转触发一次气泡
        const target = duckTargetOf(rule);
        if (target >= currentValue - 1) return;

        // 气泡上显示这次事件冲到的最高电平，跟实际选的档位对得上
        applyAutoDuck(now, rule, hit.maxDb, target);
    }

    /** 刷新 AUTO 按钮的文字与配色（节流调用，不每帧写 DOM） */
    function paintAuto(now, force) {
        const hit = now < duckFlashUntil;
        elAuto.classList.toggle('hit', hit);
        if (hit) return;                                 // 闪烁期间不改文字

        const label = autoMode === 'always' ? 'ALL' : autoMode === 'start' ? '5S' : 'OFF';
        if (!force && label === autoLabelCache) return;
        autoLabelCache = label;

        const ruleTxt = A.RULES.map(function (r) {
            return r.DB + 'dB→×' + r.SCALE;
        }).join(' / ');

        elAuto.textContent = label;
        elAuto.classList.toggle('all', autoMode === 'always');
        elAuto.classList.toggle('five', autoMode === 'start');
        elAuto.title = autoMode === 'always'
            ? '过载自动降音 · 一直检测（连续 ' + (A.HOLD_MS / 1000) + 's 超标即降到当前音量）：' + ruleTxt
            : autoMode === 'start'
                ? '过载自动降音 · 仅播放开始后 ' + (A.START_MS / 1000) + 's 内检测：' + ruleTxt
                : '过载自动降音：已关闭 —— 点击切换 ALL / 5S';
    }

    // 点击循环：OFF → ALL（一直检测）→ 5S（播放后 N 秒）→ OFF
    elAuto.addEventListener('click', function (e) {
        e.stopPropagation();
        if (!A.ENABLED) return;
        autoMode = autoMode === 'off' ? 'always'
                 : autoMode === 'always' ? 'start'
                 : 'off';
        lastDuckDb = -Infinity;
        lastDuckAt = -Infinity;
        duckFlashUntil = 0;             // 手动切换时立刻结束闪烁，样式即时生效
        save(CFG.KEY_AUTO, autoMode);   // 记住选择，下次打开还是这个模式
        paintAuto(performance.now(), true);
    });

    // 初始化按钮外观
    if (!A.ENABLED) {
        elAuto.textContent = 'OFF';
        elAuto.disabled = true;
        elAuto.title = '自动降音已关闭（脚本内 CFG.AUTO.ENABLED = false）';
    } else {
        paintAuto(performance.now(), true);
    }

    setInterval(function () { if (!rafId) meterIdle(); }, CFG.MTR_IDLE_STEP);

    // ---------- 标签页捕获（跨域 / 纯 Web Audio 站点兜底） ----------
    async function toggleCapture() {
        if (tabCapture) { stopCapture(); return; }
        let stream;
        try {
            stream = await navigator.mediaDevices.getDisplayMedia({
                video: true, audio: true, preferCurrentTab: true
            });
        } catch (e) { return; }   // 用户取消

        const tracks = stream.getAudioTracks();
        if (!tracks.length) {
            stream.getTracks().forEach(function (t) { t.stop(); });
            elCap.title = '没有勾选「同时分享标签页音频」';
            return;
        }

        const ok = await ensureMediaCtx();
        if (!ok) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
        ensureGraph();
        if (!analyser) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }

        const src = mediaAudioCtx.createMediaStreamSource(new MediaStream(tracks));
        src.connect(analyser);
        if (measBus) measBus.gain.value = 0;   // 元素支路静音，避免重复计

        // video 轨必须被消费，否则 Chromium 会节流整条流导致音频卡顿
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.srcObject = stream;
        v.setAttribute('style',
            'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none');
        document.body.appendChild(v);
        v.play().catch(function () {});

        tracks[0].addEventListener('ended', stopCapture);
        // startedAt：没有 <video>/<audio> 的站点（纯 Web Audio）也能用「播放后 N 秒」模式
        tabCapture = { stream: stream, video: v, source: src, startedAt: performance.now() };
        elCap.classList.add('on');
        elCap.title = '正在捕获标签页音频，点击停止';
    }

    function stopCapture() {
        if (!tabCapture) return;
        try { tabCapture.source.disconnect(); } catch (e) { /* ignore */ }
        tabCapture.stream.getTracks().forEach(function (t) { t.stop(); });
        tabCapture.video.srcObject = null;
        tabCapture.video.remove();
        tabCapture = null;
        if (measBus) measBus.gain.value = 1;
        elCap.classList.remove('on');
        elCap.title = '捕获标签页音频（跨域 / 纯 Web Audio 站点兜底）';
    }

    elCap.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleCapture();
    });

    // 点 LEVEL 只隐藏读数，检测与自动降音照常运行
    elLevel.addEventListener('click', function () {
        meterOn = !meterOn;
        elLevel.classList.toggle('off', !meterOn);
        if (!meterOn) {
            elDb.textContent = '--';
            elPk.textContent = 'PK --';
            elFill.style.width = '0%';
            elPeak.style.opacity = '0';
        }
    });

    // 首次交互时启动 AudioContext 并接管正在播放的媒体 —— 浏览器要求手势内才能 resume
    document.addEventListener('pointerdown', function () {
        if (meterKicked) return;
        // 页面上压根没有媒体就先不建上下文，等下次点击
        if (!document.querySelector('video, audio')) return;
        meterKicked = true;
        ensureMediaCtx().then(function (ok) { if (ok) applyVolumeToAll(); });
    }, true);

    drawChart(performance.now());
})();
