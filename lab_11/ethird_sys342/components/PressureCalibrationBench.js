import { BaseComponent } from './BaseComponent.js';

/**
 * 压力校验台（PressureCalibrationBench）—— 手压式压力校验台（典型 ALKT 型台面）
 *
 * 台面组成（按参考图 + 最新布局）：
 *   · 被检表接口①（左上） / 被检表接口②（右上）—— 两个气路出口端口（o1 / o2）
 *   · 标准压力表        —— 位于两个被检表接口正中，通过立柱伸出台面；表盘指针 + 数显
 *   · 泄压阀            —— 台面左侧；点击开/关，打开时压力泄放到 0
 *   · 微调旋转手柄      —— 中下方（手柄长度已减半）：左半区旋转减压 / 右半区旋转加压
 *                          （±0.5 % 量程/次），柄上滚轮亦可连续微调；手柄随压力转动
 *   · 手压杆（手摇泵）  —— 右下角：默认手压粗调，每压一次 +5 % 量程
 *   · 过滤器 / 截止阀 / 切换阀 / 铭牌 —— 台面附属件（静态示意）
 *
 * 气路求解器（PneumaticSolver）把本组件视作压力源：
 *   `_collectSources()` 中把 `this.pressure` 播种到 `o1`、`o2` 两个端口。
 *
 * 遵循新组件模板：`_initGroups → _recalcGeometry → _initParameters → _init`，
 * `_init` 内 `_drawStaticParts` + `_createDynamicNodes` + `_bindInteraction`，最后 `addPort`。
 * 动态节点（指针/数显/手柄/旋钮）放 `_dynamicGroup`，in-place 更新。
 */
export class PressureCalibrationBench extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = 620;
        this.height = 320;

        this.type  = 'pressureBench';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = { id: this.id, max: this.max, pressure: this.pressure };

        // 两个被检表接口（左右对称，位于台面上方两侧；均为压力源输出口）
        // 端口在旋钮上方短接管顶端（y=41），旋钮下方不再有管道
        this.addPort(160, 41, 'o1', 'pipe');
        this.addPort(460, 41, 'o2', 'pipe');
    }

    // ═══════════════════════════════════════════════════════
    // 几何 / 参数
    // ═══════════════════════════════════════════════════════

    _recalcGeometry() {
        this._CX = 310;                                   // 台面中轴（= 620/2）
        this._gauge = { cx: 310, cy: 47, r: 67 };         // 标准压力表（立柱伸出台面，半径再 +15）
        this._lcd = { x: 283, y: 83, w: 54, h: 18 };
        this._fine = { px: 310, py: 258 };                // 微调旋转手柄（长度减半）
        this._relief = { cx: 100, cy: 205, r: 18 };       // 泄压阀（台面左侧）
        this._pumpPivot = { x: 548, y: 270 };             // 手压杆（右下角，右移加大加粗）
    }

    _initParameters(config) {
        this.max = Math.max(0.01, (config && config.max !== undefined) ? parseFloat(config.max) : 1.0);
        let p0 = (config && config.pressure !== undefined) ? parseFloat(config.pressure) : 0;
        this.pressure = Math.max(0, Math.min(this.max, isFinite(p0) ? p0 : 0));
        this.reliefOpen = !!(config && config.reliefOpen);
        this._pumpAnimT = 0;
        // 微调手柄角度：与压力解耦，仅由微调操作本身驱动（手压杆动作不会带动它）
        this._fineRot = 0;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
        this._syncVisuals();
    }

    // ═══════════════════════════════════════════════════════
    // 静态部件
    // ═══════════════════════════════════════════════════════

    _drawStaticParts() {
        const s = this._staticGroup;

        // ── 标题（字体放大 4px；外部标注放在台面右上角，下移 50px）──
        s.add(new Konva.Text({
            x: 400, y: 54, width: 200, height: 32, align: 'right',
            text: '压力校验台', fontSize: 22, fontStyle: 'bold', fill: '#0b4f8a',
        }));

        // ── 台面（浅灰金属色，不用黑色）──
        s.add(new Konva.Rect({
            x: 20, y: 130, width: 580, height: 185, cornerRadius: 10,
            fill: '#b0bcc1', stroke: '#5f6d74', strokeWidth: 2.5,
        }));
        s.add(new Konva.Rect({
            x: 32, y: 142, width: 556, height: 161, cornerRadius: 6,
            fill: '#d3dadd', stroke: '#8d9aa0', strokeWidth: 1.5,
        }));
        // 四角固定螺钉
        [[40, 150], [580, 150], [40, 293], [580, 293]].forEach(([x, y]) => {
            s.add(new Konva.Circle({ x, y, radius: 3.2, fill: '#8d9aa0', stroke: '#5f6d74', strokeWidth: 1 }));
        });

        // ── 被检表接口①（左上，与端口 o1 对齐） / ②（右上，与端口 o2 对齐）──
        this._drawTestPort(s, 160, '被检表接口①', 80);
        this._drawTestPort(s, 460, '被检表接口②', 380);

        this._drawGaugeStatic(s);

        // ── 泄压阀底座（台面左侧）──
        s.add(new Konva.Rect({
            x: this._relief.cx - 5, y: this._relief.cy + 14, width: 10, height: 20,
            fill: '#95a5a6', stroke: '#5d6d7e', strokeWidth: 1,
        }));
        s.add(new Konva.Rect({
            x: this._relief.cx - 18, y: this._relief.cy + 34, width: 36, height: 12, cornerRadius: 2,
            fill: '#e2e7e9', stroke: '#5d6d7e', strokeWidth: 1.2,
        }));
        s.add(new Konva.Text({
            x: 124, y: 186, width: 76, height: 18, align: 'left',
            text: '泄压阀', fontSize: 14, fontStyle: 'bold', fill: '#0b6fb8',
        }));

        // ── 微调旋转手柄标注 ──
        s.add(new Konva.Text({
            x: 236, y: 284, width: 148, height: 18, align: 'center',
            text: '微调（旋转手柄）', fontSize: 12.5, fontStyle: 'bold', fill: '#0b6fb8',
        }));

        this._drawPumpModule(s);

        // ── 铭牌 ──
        s.add(new Konva.Rect({
            x: 40, y: 270, width: 146, height: 30, cornerRadius: 2,
            fill: '#eef1f2', stroke: '#8d9aa0', strokeWidth: 1,
        }));
        s.add(new Konva.Text({
            x: 40, y: 272, width: 146, height: 15, align: 'center',
            text: '压力校验台', fontSize: 11.5, fontStyle: 'bold', fill: '#1c2833',
        }));
        s.add(new Konva.Text({
            x: 40, y: 287, width: 146, height: 12, align: 'center',
            text: `0~${this.max.toFixed(1)} MPa · 手压 + 微调`, fontSize: 10.5, fill: '#34495e',
        }));
    }

    /** 滚花被检表接口（旋钮上方短接管接端口 o；旋钮下方不再有任何管道） */
    _drawTestPort(s, cx, label, lx) {
        const cy = 92;                 // 旋钮中心（直接坐在台面底座块上）
        const portY = 41;              // 端口中心（与 addPort 一致）
        const tubeTop = 51;            // 静态短接管起点（端口组件下沿）
        // 旋钮上方短接管：长度 21px（原 62px 约 1/3）
        s.add(new Konva.Rect({
            x: cx - 7, y: tubeTop, width: 14, height: (cy - 20) - tubeTop,
            fill: '#9aa1a5', stroke: '#4d565b', strokeWidth: 1.2,
        }));
        // 滚花旋钮
        s.add(new Konva.Circle({
            x: cx, y: cy, radius: 20,
            fillRadialGradientStartPoint: { x: -6, y: -6 },
            fillRadialGradientEndPoint: { x: 0, y: 0 },
            fillRadialGradientStartRadius: 0,
            fillRadialGradientEndRadius: 22,
            fillRadialGradientColorStops: [0, '#f7f9fa', 0.6, '#cdd4d8', 1, '#98a4aa'],
            stroke: '#5d6d7e', strokeWidth: 2,
        }));
        s.add(new Konva.Circle({
            x: cx, y: cy, radius: 13,
            stroke: '#7f8c8d', strokeWidth: 1.2, dash: [3, 3],
        }));
        // 底座块（压在台面上沿，旋钮正下方）
        s.add(new Konva.Rect({
            x: cx - 20, y: 112, width: 40, height: 18, cornerRadius: 3,
            fill: '#c3ccd0', stroke: '#4d565b', strokeWidth: 1.2,
        }));
        // 名称标注（台面上、接口正下方）
        s.add(new Konva.Text({
            x: lx, y: 142, width: 160, height: 18, align: 'center',
            text: label, fontSize: 14, fontStyle: 'bold', fill: '#0b6fb8',
        }));
    }

    _drawGaugeStatic(s) {
        const G = this._gauge;

        // ── 立柱（自台面伸出，托起标准压力表）──
        s.add(new Konva.Rect({
            x: G.cx - 6, y: G.cy + G.r - 1, width: 12, height: 26,
            fillLinearGradientStartPoint: { x: G.cx - 6, y: 0 },
            fillLinearGradientEndPoint: { x: G.cx + 6, y: 0 },
            fillLinearGradientColorStops: [0, '#8e9aa0', 0.5, '#eef2f3', 1, '#8e9aa0'],
            stroke: '#5d6d7e', strokeWidth: 1.2,
        }));
        s.add(new Konva.Rect({
            x: G.cx - 16, y: 127, width: 32, height: 9, cornerRadius: 2,
            fill: '#c3ccd0', stroke: '#5d6d7e', strokeWidth: 1.2,
        }));

        // ── 表壳与表面 ──
        s.add(new Konva.Circle({
            x: G.cx, y: G.cy, radius: G.r + 7,
            fill: '#c9d0d4', stroke: '#4d565b', strokeWidth: 2.5,
        }));
        s.add(new Konva.Circle({
            x: G.cx, y: G.cy, radius: G.r,
            fill: '#ffffff', stroke: '#34495e', strokeWidth: 1.8,
        }));

        // ── 刻度与数字（-120° ~ +120°）──
        const N = 20;
        for (let i = 0; i <= N; i++) {
            const ang = -120 + (240 * i / N);
            const rad = (ang - 90) * Math.PI / 180;
            const major = (i % 5 === 0);
            const r1 = major ? G.r - 14 : G.r - 8;
            const r2 = G.r - 3;
            s.add(new Konva.Line({
                points: [G.cx + Math.cos(rad) * r1, G.cy + Math.sin(rad) * r1,
                         G.cx + Math.cos(rad) * r2, G.cy + Math.sin(rad) * r2],
                stroke: '#222222', strokeWidth: major ? 2 : 1,
            }));
            if (major) {
                const lr = G.r - 23;
                const val = (this.max * i / N).toFixed(this.max >= 10 ? 0 : (this.max >= 1 ? 2 : 3));
                s.add(new Konva.Text({
                    x: G.cx + Math.cos(rad) * lr - 20, y: G.cy + Math.sin(rad) * lr - 6,
                    width: 40, height: 14, align: 'center',
                    text: val, fontSize: 10.5, fill: '#222222',
                }));
            }
        }
        s.add(new Konva.Circle({ x: G.cx, y: G.cy, radius: 3.4, fill: '#2c3e50' }));

        // 数显底板（表盘下半部）
        s.add(new Konva.Rect({
            x: this._lcd.x, y: this._lcd.y, width: this._lcd.w, height: this._lcd.h,
            cornerRadius: 3, fill: '#08210a', stroke: '#33513a', strokeWidth: 1,
        }));

        // 表名（立柱下方、台面上）
        s.add(new Konva.Text({
            x: 240, y: 142, width: 140, height: 18, align: 'center',
            text: '标准压力表', fontSize: 14, fontStyle: 'bold', fill: '#0b6fb8',
        }));
    }

    _drawPumpModule(s) {
        const P = this._pumpPivot;

        // 泵头金属块（位于台面右下角，整体右移、加大）
        s.add(new Konva.Rect({
            x: 468, y: 234, width: 112, height: 64, cornerRadius: 4,
            fillLinearGradientStartPoint: { x: 0, y: 234 },
            fillLinearGradientEndPoint: { x: 0, y: 298 },
            fillLinearGradientColorStops: [0, '#eef2f3', 0.5, '#b6c0c5', 1, '#828f95'],
            stroke: '#34495e', strokeWidth: 2,
        }));

        // 过滤器（竖置银色筒，立在泵头上）
        s.add(new Konva.Rect({
            x: 480, y: 194, width: 22, height: 38, cornerRadius: 3,
            fillLinearGradientStartPoint: { x: 480, y: 0 },
            fillLinearGradientEndPoint: { x: 502, y: 0 },
            fillLinearGradientColorStops: [0, '#9aa5aa', 0.5, '#eef2f3', 1, '#8e9aa0'],
            stroke: '#4d565b', strokeWidth: 1.4,
        }));
        s.add(new Konva.Rect({
            x: 474, y: 186, width: 34, height: 11, cornerRadius: 2,
            fill: '#cfd6d9', stroke: '#4d565b', strokeWidth: 1.2,
        }));
        s.add(new Konva.Text({
            x: 508, y: 188, width: 54, height: 18,
            text: '过滤器', fontSize: 12, fontStyle: 'bold', fill: '#0b6fb8',
        }));

        // 截止阀（黑色旋钮；左移 5px、下移 8px）
        s.add(new Konva.Circle({
            x: 491, y: 252, radius: 10, fill: '#212a2e', stroke: '#0b0f12', strokeWidth: 1.5,
        }));
        s.add(new Konva.Line({
            points: [484, 252, 498, 252], stroke: '#7f8c8d', strokeWidth: 2, lineCap: 'round',
        }));
        s.add(new Konva.Line({
            points: [491, 245, 491, 259], stroke: '#7f8c8d', strokeWidth: 2, lineCap: 'round',
        }));
        s.add(new Konva.Text({
            x: 401, y: 242, width: 62, height: 18, align: 'right',
            text: '截止阀', fontSize: 12, fontStyle: 'bold', fill: '#0b6fb8',
        }));

        // 切换阀（黑色小旋钮，拉出真空 / 推进压力；左移 25px、下移 5px）
        s.add(new Konva.Circle({
            x: 495, y: 279, radius: 9, fill: '#212a2e', stroke: '#0b0f12', strokeWidth: 1.4,
        }));
        s.add(new Konva.Circle({ x: 495, y: 279, radius: 3, fill: '#95a5a6' }));
        s.add(new Konva.Text({
            x: 507, y: 277, width: 46, height: 16, align: 'left',
            text: '切换阀', fontSize: 11.5, fontStyle: 'bold', fill: '#0b3f6e',
        }));

        // 手压杆支点与标注（右移、加大、加粗）
        s.add(new Konva.Circle({
            x: P.x, y: P.y, radius: 6, fill: '#2c3e50', stroke: '#111111', strokeWidth: 1,
        }));
        s.add(new Konva.Text({
            x: 564, y: 198, width: 50, height: 18,
            text: '手压杆', fontSize: 12, fontStyle: 'bold', fill: '#0b6fb8',
        }));
    }

    // ═══════════════════════════════════════════════════════
    // 动态节点
    // ═══════════════════════════════════════════════════════

    _createDynamicNodes() {
        const d = this._dynamicGroup;

        // ── 标准压力表指针 ──
        const needleG = new Konva.Group({ x: this._gauge.cx, y: this._gauge.cy });
        needleG.add(new Konva.Line({
            points: [0, 6, 0, -(this._gauge.r - 8)],
            stroke: '#c0392b', strokeWidth: 3.2, lineCap: 'round',
        }));
        needleG.add(new Konva.Circle({ x: 0, y: 0, radius: 3.6, fill: '#2c3e50' }));
        d.add(needleG);
        this._needle = needleG;

        // ── 标准压力表数显 ──
        this._gaugeReadout = new Konva.Text({
            x: this._lcd.x, y: this._lcd.y + 1, width: this._lcd.w, height: 16,
            align: 'center', text: '0.000', fontSize: 13.5,
            fontFamily: 'Consolas, monospace', fontStyle: 'bold', fill: '#7cff7c',
        });
        d.add(this._gaugeReadout);

        // ── 微调旋转手柄（长度减半）──
        const F = this._fine;
        const fineG = new Konva.Group({ x: F.px, y: F.py });
        fineG.add(new Konva.Line({
            points: [-22, 4, 35, -6], stroke: '#8e9aa0', strokeWidth: 8, lineCap: 'round',
        }));
        fineG.add(new Konva.Circle({
            x: -22, y: 4, radius: 8, fill: '#f5f7f8', stroke: '#5f6d74', strokeWidth: 2,
        }));
        fineG.add(new Konva.Line({
            points: [22, -4, 37, -6.5], stroke: '#1c2833', strokeWidth: 12, lineCap: 'round',
        }));
        fineG.add(new Konva.Circle({ x: 0, y: 0, radius: 4.5, fill: '#34495e' }));
        d.add(fineG);
        this._fineKnob = fineG;

        // ── 泄压阀旋钮（左位，可旋转 + 变色）──
        const R = this._relief;
        const reliefG = new Konva.Group({ x: R.cx, y: R.cy });
        this._reliefCap = new Konva.Circle({
            radius: R.r, fill: '#2c3e50', stroke: '#0b0f12', strokeWidth: 2,
        });
        reliefG.add(this._reliefCap);
        for (let i = 0; i < 3; i++) {
            const a = i * 60 * Math.PI / 180;
            reliefG.add(new Konva.Line({
                points: [-Math.cos(a) * (R.r - 3), -Math.sin(a) * (R.r - 3),
                          Math.cos(a) * (R.r - 3), Math.sin(a) * (R.r - 3)],
                stroke: '#7f8c8d', strokeWidth: 2.0, lineCap: 'round',
            }));
        }
        reliefG.add(new Konva.Circle({ radius: 4, fill: '#aab3b8', stroke: '#111', strokeWidth: 1 }));
        d.add(reliefG);
        this._reliefKnob = reliefG;

        this._reliefState = new Konva.Text({
            x: 124, y: 207, width: 76, height: 16, align: 'left',
            text: '关闭', fontSize: 11.5, fill: '#33495a',
        });
        d.add(this._reliefState);

        // ── 手压杆（右下角，右移、加大、加粗）──
        const P = this._pumpPivot;
        const leverG = new Konva.Group({ x: P.x, y: P.y });
        leverG.add(new Konva.Line({
            points: [0, 0, 56, -38], stroke: '#7f8c8d', strokeWidth: 8, lineCap: 'round',
        }));
        leverG.add(new Konva.Line({
            points: [36, -25, 60, -41], stroke: '#1c2833', strokeWidth: 16, lineCap: 'round',
        }));
        leverG.add(new Konva.Circle({ x: 42, y: -28, radius: 4.5, fill: '#56606a' }));
        d.add(leverG);
        this._pumpLever = leverG;
    }

    // ═══════════════════════════════════════════════════════
    // 交互
    // ═══════════════════════════════════════════════════════

    _bindInteraction() {
        // 手压杆（右下角，粗调，默认手压）：点击加压
        const pumpHit = this.addClickablePart('pump', 536, 206, 80, 80);
        this._killPartBg(pumpHit);
        pumpHit.on('click tap', (e) => {
            e.cancelBubble = true;
            this.pump();
        });

        // 泄压阀（台面左侧）
        const reliefHit = this.addClickablePart('relief', 76, 181, 56, 80);
        this._killPartBg(reliefHit);
        reliefHit.on('click tap', (e) => {
            e.cancelBubble = true;
            this.toggleRelief();
        });

        // 微调旋转手柄（长度减半）：左半区旋转减压 / 右半区旋转加压
        const decHit = this.addClickablePart('fine-dec', 276, 228, 34, 66);
        this._killPartBg(decHit);
        decHit.on('click tap', (e) => { e.cancelBubble = true; this.fineAdjust(-1); });
        const incHit = this.addClickablePart('fine-inc', 310, 226, 56, 68);
        this._killPartBg(incHit);
        incHit.on('click tap', (e) => { e.cancelBubble = true; this.fineAdjust(1); });
        // 滚轮微调（在手柄上滚动）
        [decHit, incHit].forEach(h => h.on('wheel', (e) => {
            e.evt.preventDefault();
            e.cancelBubble = true;
            this.fineAdjust(e.evt.deltaY < 0 ? 1 : -1);
        }));

        // 标准压力表（仅识别/提示，不作操作）
        this._killPartBg(this.addClickablePart('std-gauge', 236, -27, 148, 148));
    }

    /** 取消 addClickablePart 自带的 3% 绿底（大热区会显得整块发绿） */
    _killPartBg(hit) {
        try {
            const g = hit && hit.getParent && hit.getParent();
            const bg = g && g.getChildren && g.getChildren()[0];
            if (bg) { if (bg.fill) bg.fill('rgba(0,0,0,0)'); bg.visible(false); }
        } catch (e) { /* ignore */ }
    }

    // ═══════════════════════════════════════════════════════
    // 操作与物理
    // ═══════════════════════════════════════════════════════

    /** 手压杆粗调：每压一次压力升高 5 % 量程（默认手压产生压力；不弹文字提示） */
    pump() {
        this._pumpAnimT = 0.28;
        if (this.reliefOpen) {
            this._syncVisuals();
            return this.pressure;
        }
        const step = this.max * 0.05;
        this.pressure = Math.min(this.max, this.pressure + step);
        this._syncVisuals();
        return this.pressure;
    }

    /** 微调旋转手柄：dir = -1 旋转减压 / +1 旋转加压，每次 0.5 % 量程（不弹文字提示） */
    fineAdjust(dir) {
        if (this.reliefOpen) {
            return this.pressure;
        }
        const step = this.max * 0.005;
        const before = this.pressure;
        this.pressure = Math.max(0, Math.min(this.max, this.pressure + (dir >= 0 ? step : -step)));
        // 微调手柄只随自身的调节动作转动（与手压杆、泄压阀完全独立）
        if (this.pressure !== before) this._fineRot += (dir >= 0 ? 10 : -10);
        this._syncVisuals();
        return this.pressure;
    }

    /** 泄压阀开/关切换（不弹文字提示） */
    toggleRelief() {
        this.reliefOpen = !this.reliefOpen;
        this._syncVisuals();
        return this.reliefOpen;
    }

    /** 程序化设定校验台压力（MPa） */
    setPressure(p) {
        const v = parseFloat(p);
        this.pressure = Math.max(0, Math.min(this.max, isFinite(v) ? v : 0));
        this._syncVisuals();
        return this.pressure;
    }

    /** 程序化设定泄压阀状态 */
    setRelief(open) {
        this.reliefOpen = !!open;
        this._syncVisuals();
        return this.reliefOpen;
    }

    /** 复位校验台（压力回零、关闭泄压阀） */
    resetBench() {
        this.pressure = 0;
        this.reliefOpen = false;
        this._pumpAnimT = 0;
        this._fineRot = 0;
        this._syncVisuals();
    }

    getValue() { return this.pressure; }

    // ═══════════════════════════════════════════════════════
    // 动态刷新
    // ═══════════════════════════════════════════════════════

    _syncVisuals() {
        const ratio = this.max > 0 ? Math.max(0, Math.min(1, this.pressure / this.max)) : 0;
        const angle = -120 + ratio * 240;

        if (this._needle) this._needle.rotation(angle);
        if (this._gaugeReadout) this._gaugeReadout.text(this.pressure.toFixed(3));
        // 微调旋转手柄：只记录自身微调的转角（不随压力/手压杆转动）
        if (this._fineKnob) this._fineKnob.rotation(this._fineRot);

        if (this._reliefKnob) {
            this._reliefKnob.rotation(this.reliefOpen ? 45 : 0);
            if (this._reliefCap) this._reliefCap.fill(this.reliefOpen ? '#c0392b' : '#2c3e50');
        }
        if (this._reliefState) {
            this._reliefState.text(this.reliefOpen ? '泄压中' : '关闭');
            this._reliefState.fill(this.reliefOpen ? '#c0392b' : '#33495a');
        }

        if (this._pumpLever) {
            const k = this._pumpAnimT > 0 ? Math.sin((1 - this._pumpAnimT / 0.28) * Math.PI) : 0;
            this._pumpLever.rotation(12 * k);
        }

        if (this.sys && typeof this.sys.requestRedraw === 'function') this.sys.requestRedraw();
    }

    tick(dt) {
        let dirty = false;
        const step = (typeof dt === 'number' && dt > 0) ? dt : 1 / 20;

        // 泄压阀打开：压力按速率泄放到 0
        if (this.reliefOpen && this.pressure > 0) {
            const drop = this.max * 0.8 * step;
            this.pressure = Math.max(0, this.pressure - drop);
            dirty = true;
        }

        // 手压杆回弹动画
        if (this._pumpAnimT > 0) {
            this._pumpAnimT = Math.max(0, this._pumpAnimT - step);
            dirty = true;
        }

        if (dirty) this._syncVisuals();
    }

    // ═══════════════════════════════════════════════════════
    // 配置
    // ═══════════════════════════════════════════════════════

    getConfigFields() {
        return [
            { label: '器件名称 (ID)', key: 'id', type: 'text' },
            { label: '量程上限 (MPa)', key: 'max', type: 'number' },
            { label: '初始压力 (MPa)', key: 'pressure', type: 'number' },
        ];
    }

    onConfigUpdate(newConfig) {
        if (newConfig.id) this.id = newConfig.id;
        if (newConfig.max !== undefined) {
            const m = parseFloat(newConfig.max);
            if (isFinite(m) && m > 0) this.max = m;
        }
        if (newConfig.pressure !== undefined) {
            const p = parseFloat(newConfig.pressure);
            this.pressure = Math.max(0, Math.min(this.max, isFinite(p) ? p : 0));
        }
        this.config = { id: this.id, max: this.max, pressure: this.pressure };
        this._syncVisuals();
    }

    destroy() {
        super.destroy?.();
    }
}
