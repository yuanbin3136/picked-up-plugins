// ==UserScript==
// @name         B站播放器 快进快退按钮+自定义快捷键步长
// @namespace    http://tampermonkey.net/
// @version      1.3
// @description  在B站播放页底部控制栏正中间添加快进/快退按钮，支持自定义前进/后退秒数，同步方向键快捷键，尺寸可一键调节；长按按钮 0.5 秒可左右拖动位置并自动记忆
// @author       shayne.X-ai
// @updateURL    https://raw.githubusercontent.com/yuanbin3136/picked-up-plugins/main/bilibili/bilibili-player-speed-buttons.user.js
// @downloadURL  https://raw.githubusercontent.com/yuanbin3136/picked-up-plugins/main/bilibili/bilibili-player-speed-buttons.user.js
// @match        *://*.bilibili.com/video/*
// @match        *://*.bilibili.com/bangumi/play/*
// @match        *://*.bilibili.com/list/*
// @match        *://*.bilibili.com/festival/*
// @grant        GM_registerMenuCommand
// @grant        GM_setValue
// @grant        GM_getValue
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

    /* ================================================
       🎨 【在这里改所有样式/大小，不用动后面代码】
    ================================================ */
    const UI_CONFIG = {
        // 按钮整体大小
        btnWidth: 76,          // 按钮宽度（像素）
        btnHeight: 36,         // 按钮高度（像素）
        btnPadding: 6,         // 按钮内边距
        btnRadius: 6,          // 按钮圆角大小
        btnGap: 12,            // 两个按钮之间的间距

        // 箭头图标大小
        iconSize: 22,          // 箭头图标大小（像素）
        iconWeight: 1.8,       // 箭头线条粗细

        // 视觉效果
        defaultOpacity: 0.85,  // 默认透明度
        hoverOpacity: 1,       // 鼠标悬停透明度
        hoverBg: 'rgba(255,255,255,0.15)', // 悬停背景色
        clickScale: 0.88,      // 点击时缩放比例（越小按下去越明显）
    };

    /* ================================================
       ⚙️ 步长配置（可通过油猴菜单随时修改，自动保存）
    ================================================ */
    let backSeconds = GM_getValue('backSeconds', 3);
    let forwSeconds = GM_getValue('forwSeconds', 4);

    /* ================================================
       🖱️ 长按拖动配置（长按 0.5 秒后可左右拖动，位置自动保存）
    ================================================ */
    const DRAG_CONFIG = {
        longPressMs: 500,          // 长按多久进入拖动模式
        saveKey: 'seekBtnOffsetX',  // 位置存储键
        minGap: 8,                  // 按钮与边界的最小留白
    };

    // 按钮相对“正中间”的水平偏移，0 = 居中；可正可负
    let offsetX = (() => {
        const v = parseFloat(GM_getValue(DRAG_CONFIG.saveKey, 0));
        return isNaN(v) ? 0 : v;
    })();

    // 长按 / 拖动运行时状态
    const dragState = {
        pressing: false,     // 手指/鼠标是否处于按下状态
        activated: false,    // 是否已进入拖动模式（长按满 2s）
        suppressClick: false,// 拖动结束后吞掉这次 click，避免误跳转
        lastX: 0,
        anchorX: 0,          // 进入拖动模式瞬间的指针 X
        startOffset: 0,      // 进入拖动模式瞬间的 offsetX
        timer: null,
    };

    // 注册油猴菜单：设置步长
    function updateMenuCommands() {
        GM_registerMenuCommand(`◀ 设置后退秒数（当前：${backSeconds}s）`, function() {
            const input = prompt('请输入后退秒数（支持小数，如3.5）：', backSeconds);
            if (input === null) return;
            const num = parseFloat(input);
            if (!isNaN(num) && num > 0) {
                backSeconds = num;
                GM_setValue('backSeconds', num);
                updateButtonsTip();
                alert(`后退秒数已设置为 ${num} 秒，立即生效`);
            } else {
                alert('请输入有效的正数');
            }
        });
        GM_registerMenuCommand(`▶ 设置前进秒数（当前：${forwSeconds}s）`, function() {
            const input = prompt('请输入前进秒数（支持小数，如3.5）：', forwSeconds);
            if (input === null) return;
            const num = parseFloat(input);
            if (!isNaN(num) && num > 0) {
                forwSeconds = num;
                GM_setValue('forwSeconds', num);
                updateButtonsTip();
                alert(`前进秒数已设置为 ${num} 秒，立即生效`);
            } else {
                alert('请输入有效的正数');
            }
        });
    }
    // 注册油猴菜单：重置按钮位置
    GM_registerMenuCommand('↺ 重置按钮位置（回到居中）', function() {
        offsetX = 0;
        GM_setValue(DRAG_CONFIG.saveKey, 0);
        const container = document.getElementById('custom-seek-center-container');
        if (container) applyOffset(container, 0);
        alert('按钮位置已重置为居中');
    });
    updateMenuCommands();

    // 视频跳转核心函数
    function seekVideo(delta) {
        const video = document.querySelector('.bpx-player-video-wrap video');
        if (!video || isNaN(video.duration)) return;
        let target = video.currentTime + delta;
        target = Math.max(0, Math.min(target, video.duration));
        video.currentTime = target;
    }

    // 更新按钮提示文字
    function updateButtonsTip() {
        const backBtn = document.getElementById('custom-seek-back-btn');
        const forwBtn = document.getElementById('custom-seek-forw-btn');
        if (backBtn) backBtn.title = `后退 ${backSeconds} 秒 (←)｜长按 2 秒可拖动`;
        if (forwBtn) forwBtn.title = `快进 ${forwSeconds} 秒 (→)｜长按 2 秒可拖动`;
    }

    // 通用按钮创建工厂（减少重复代码）
    function createSeekButton(id, direction, delta, iconPath) {
        const btn = document.createElement('button');
        btn.id = id;
        btn.style.cssText = `
            background: transparent;
            border: none;
            color: #fff;
            opacity: ${UI_CONFIG.defaultOpacity};
            cursor: pointer;
            padding: 0 ${UI_CONFIG.btnPadding}px;
            border-radius: ${UI_CONFIG.btnRadius}px;
            transition: all 0.15s ease;
            display: flex;
            align-items: center;
            justify-content: center;
            width: ${UI_CONFIG.btnWidth}px;
            height: ${UI_CONFIG.btnHeight}px;
            flex-shrink: 0;
            touch-action: none;
        `;

        btn.innerHTML = `
            <svg viewBox="0 0 24 24" width="${UI_CONFIG.iconSize}" height="${UI_CONFIG.iconSize}" fill="none" stroke="currentColor" stroke-width="${UI_CONFIG.iconWeight}" stroke-linecap="round" stroke-linejoin="round">
                <path d="${iconPath}"/>
            </svg>
        `;

        // 交互效果
        btn.addEventListener('mouseenter', () => {
            btn.style.opacity = UI_CONFIG.hoverOpacity;
            btn.style.background = UI_CONFIG.hoverBg;
        });
        btn.addEventListener('mouseleave', () => {
            btn.style.opacity = UI_CONFIG.defaultOpacity;
            btn.style.background = 'transparent';
            btn.style.transform = 'scale(1)';
        });
        btn.addEventListener('mousedown', () => btn.style.transform = `scale(${UI_CONFIG.clickScale})`);
        btn.addEventListener('mouseup', () => btn.style.transform = 'scale(1)');
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            // 长按拖动后吞掉这次 click，避免误触发快进/快退
            if (dragState.suppressClick) return;
            seekVideo(delta);
        });

        // 适配浅色主题
        const observer = new MutationObserver(() => {
            const isLight = document.querySelector('.bpx-player-container')?.classList.contains('bpx-player-theme-light');
            btn.style.color = isLight ? '#333' : '#fff';
        });
        observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class'] });

        return btn;
    }

    /* ================================================
       🖱️ 长按 2 秒 → 左右拖动 → 松手保存位置
    ================================================ */

    // 把“居中”与“用户偏移”合并成一个 transform
    function applyOffset(container, dx) {
        container.style.transform = `translate(calc(-50% + ${dx}px), -50%)`;
    }

    // 计算单侧最大可拖动距离（限制在控制栏内，避免拖出播放器）
    function getDragLimit(container) {
        const ownW = container.offsetWidth || 0;
        const bar = container.closest('.bpx-player-control-bottom');
        const cb = container.offsetParent || container.parentElement;
        const barW = bar ? (bar.clientWidth || 0) : 0;
        const cbW = cb ? (cb.clientWidth || 0) : 0;

        // 优先以实际占据的布局容器为准，但不超出整条控制栏
        let refW = cbW || barW;
        if (barW && refW > barW) refW = barW;
        // 容器过窄时退回较宽的一侧，保证仍有可拖动范围
        if (refW < ownW + 40) refW = Math.max(cbW, barW);

        return Math.max(0, Math.floor((refW - ownW) / 2) - DRAG_CONFIG.minGap);
    }

    function clampOffset(container, dx) {
        const limit = getDragLimit(container);
        return Math.max(-limit, Math.min(limit, dx));
    }

    // 拖动中/保存后的迷你提示气泡
    let tipTimer = null;
    function flashTip(container, text) {
        const tip = container.querySelector('.cs-drag-tip');
        if (!tip) return;
        tip.textContent = text;
        container.classList.add('cs-tip-show');
        clearTimeout(tipTimer);
        tipTimer = setTimeout(() => container.classList.remove('cs-tip-show'), 1200);
    }

    function ensureDragStyles() {
        if (document.getElementById('custom-seek-drag-style')) return;
        const style = document.createElement('style');
        style.id = 'custom-seek-drag-style';
        style.textContent = `
            #custom-seek-center-container.cs-dragging {
                cursor: grabbing;
                outline: 1px dashed rgba(0,174,236,0.85);
                outline-offset: 4px;
                border-radius: 8px;
            }
            #custom-seek-center-container .cs-hold-bar {
                position: absolute;
                left: 8%;
                right: 8%;
                bottom: -1px;
                height: 2px;
                border-radius: 2px;
                background: #00aeec;
                opacity: 0;
                transform: scaleX(0);
                transform-origin: left center;
                pointer-events: none;
            }
            #custom-seek-center-container.cs-holding .cs-hold-bar {
                opacity: 1;
                transform: scaleX(1);
                transition: transform ${DRAG_CONFIG.longPressMs}ms linear, opacity 0.1s ease;
            }
            #custom-seek-center-container .cs-drag-tip {
                position: absolute;
                left: 50%;
                bottom: calc(100% + 12px);
                transform: translateX(-50%);
                padding: 2px 8px;
                border-radius: 4px;
                background: rgba(0,0,0,0.72);
                color: #fff;
                font-size: 12px;
                line-height: 18px;
                white-space: nowrap;
                opacity: 0;
                pointer-events: none;
                transition: opacity 0.15s ease;
            }
            #custom-seek-center-container.cs-dragging .cs-drag-tip,
            #custom-seek-center-container.cs-tip-show .cs-drag-tip {
                opacity: 1;
            }
        `;
        document.head.appendChild(style);
    }

    function setupDrag(container) {
        ensureDragStyles();

        const holdBar = document.createElement('div');
        holdBar.className = 'cs-hold-bar';
        const tip = document.createElement('div');
        tip.className = 'cs-drag-tip';
        tip.textContent = '左右拖动调整位置';
        container.appendChild(holdBar);
        container.appendChild(tip);

        const EVT_OPT = { capture: true, passive: false };

        function removeListeners() {
            document.removeEventListener('pointermove', onPointerMove, EVT_OPT);
            document.removeEventListener('pointerup', onPointerUp, EVT_OPT);
            document.removeEventListener('pointercancel', onPointerUp, EVT_OPT);
        }

        function enterDragMode(pointerId) {
            dragState.activated = true;
            dragState.suppressClick = true;      // 长按后不再触发跳转
            dragState.anchorX = dragState.lastX; // 以当前指针位置为拖动起点，避免跳变
            dragState.startOffset = offsetX;
            const tipEl = container.querySelector('.cs-drag-tip');
            if (tipEl) tipEl.textContent = '左右拖动调整位置';
            container.classList.remove('cs-holding', 'cs-tip-show');
            container.classList.add('cs-dragging');
            try { container.setPointerCapture(pointerId); } catch (_) {}
        }

        function onPointerDown(e) {
            if (e.button !== 0) return;           // 只响应左键/单指
            if (dragState.pressing) return;
            dragState.pressing = true;
            dragState.activated = false;
            dragState.lastX = e.clientX;

            // 重启长按进度条动画
            container.classList.remove('cs-holding');
            void container.offsetWidth;
            container.classList.add('cs-holding');

            document.addEventListener('pointermove', onPointerMove, EVT_OPT);
            document.addEventListener('pointerup', onPointerUp, EVT_OPT);
            document.addEventListener('pointercancel', onPointerUp, EVT_OPT);

            dragState.timer = setTimeout(() => {
                dragState.timer = null;
                if (!dragState.pressing) return;
                enterDragMode(e.pointerId);
            }, DRAG_CONFIG.longPressMs);
        }

        function onPointerMove(e) {
            if (!dragState.pressing) return;
            dragState.lastX = e.clientX;
            if (!dragState.activated) return;     // 未满 2 秒：忽略移动，保持原有点击行为
            e.preventDefault();
            const next = clampOffset(container, dragState.startOffset + (e.clientX - dragState.anchorX));
            if (next === offsetX) return;
            offsetX = Math.round(next);
            applyOffset(container, offsetX);
        }

        function onPointerUp(e) {
            if (!dragState.pressing) return;
            const wasDragging = dragState.activated;
            dragState.pressing = false;
            dragState.activated = false;
            if (dragState.timer) {
                clearTimeout(dragState.timer);
                dragState.timer = null;
            }
            removeListeners();
            container.classList.remove('cs-holding');

            if (wasDragging) {
                container.classList.remove('cs-dragging');
                try { container.releasePointerCapture(e.pointerId); } catch (_) {}
                GM_setValue(DRAG_CONFIG.saveKey, offsetX);
                flashTip(container, '位置已保存');
            }
            // 兜底：即使 click 未触发，也不会残留拦截下一次点击
            setTimeout(() => { dragState.suppressClick = false; }, 350);
        }

        container.addEventListener('pointerdown', onPointerDown, true);
    }

    // 注入按钮到控制栏（真正居中）
    function injectButtons() {
        const controlBottom = document.querySelector('.bpx-player-control-bottom');
        const controlBottomCenter = document.querySelector('.bpx-player-control-bottom-center');
        if (!controlBottom) return false;

        // 已注入则跳过
        if (document.getElementById('custom-seek-center-container')) return true;

        // 创建居中容器：绝对定位，不占用左右布局空间，真正水平垂直居中
        const centerContainer = document.createElement('div');
        centerContainer.id = 'custom-seek-center-container';
        centerContainer.style.cssText = `
            position: absolute;
            left: 50%;
            top: 50%;
            transform: translate(-50%, -50%);
            display: flex;
            align-items: center;
            gap: ${UI_CONFIG.btnGap}px;
            user-select: none;
            z-index: 10;
            pointer-events: none;
        `;

        // 创建后退按钮（双箭头更符合快退语义）
        const backBtn = createSeekButton(
            'custom-seek-back-btn',
            'back',
            -backSeconds,
            'M19 12H5M12 19l-7-7 7-7'
        );
        backBtn.style.pointerEvents = 'auto';

        // 创建前进按钮
        const forwBtn = createSeekButton(
            'custom-seek-forw-btn',
            'forward',
            forwSeconds,
            'M5 12h14M12 5l7 7-7 7'
        );
        forwBtn.style.pointerEvents = 'auto';

        centerContainer.appendChild(backBtn);
        centerContainer.appendChild(forwBtn);

        // 插入到控制栏中间区域（优先B站原生中间容器，没有则插到底部控制栏）
        if (controlBottomCenter) {
            controlBottomCenter.appendChild(centerContainer);
        } else {
            controlBottom.style.position = 'relative';
            controlBottom.appendChild(centerContainer);
        }

        setupDrag(centerContainer);
        applyOffset(centerContainer, offsetX);
        updateButtonsTip();
        return true;
    }

    // 方向键快捷键处理（捕获阶段拦截B站默认行为）
    document.addEventListener('keydown', function(e) {
        // 输入框、弹幕框、可编辑区域不拦截
        const activeEl = document.activeElement;
        if (activeEl && (
            activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            activeEl.isContentEditable ||
            activeEl.closest('.bpx-player-comment-input') ||
            activeEl.closest('.chat-input')
        )) return;

        // 修饰键按下时不拦截，保留浏览器默认行为
        if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;

        if (e.key === 'ArrowLeft') {
            e.stopPropagation();
            e.preventDefault();
            seekVideo(-backSeconds);
        } else if (e.key === 'ArrowRight') {
            e.stopPropagation();
            e.preventDefault();
            seekVideo(forwSeconds);
        }
    }, true);

    // 首次加载注入
    injectButtons();

    // 监听DOM变化，自动适配换P/切视频/播放器重载
    const observer = new MutationObserver(() => injectButtons());
    observer.observe(document.body, { childList: true, subtree: true });

    // 适配SPA路由切换
    const originalPush = history.pushState;
    const originalReplace = history.replaceState;
    history.pushState = function() {
        originalPush.apply(this, arguments);
        setTimeout(injectButtons, 800);
    };
    history.replaceState = function() {
        originalReplace.apply(this, arguments);
        setTimeout(injectButtons, 800);
    };
    window.addEventListener('popstate', () => setTimeout(injectButtons, 800));
    window.addEventListener('load', injectButtons);

    // 窗口尺寸/全屏切换后，把偏移夹回可视范围（不改动已保存的值）
    let resizeTimer = null;
    function reclampOffset() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            const container = document.getElementById('custom-seek-center-container');
            if (!container) return;
            const clamped = Math.round(clampOffset(container, offsetX));
            if (clamped !== offsetX) {
                offsetX = clamped;
                applyOffset(container, offsetX);
            }
        }, 200);
    }
    window.addEventListener('resize', reclampOffset);
    document.addEventListener('fullscreenchange', reclampOffset);

})();