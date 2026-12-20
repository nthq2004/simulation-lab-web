import { BaseComponent } from './BaseComponent.js';

/**
 * AirReceiver —— 空气瓶（含两台空压机进气口 + 三路用气出口）
 * ═══════════════════════════════════════════════════════════════════════════
 *  左侧：两个进气口，各由「一台空压机 + 一只手动截止阀（默认开）」组成
 *  右侧：出口汇管一分为三，每路一只手动截止阀（1# 默认开，2#、3# 默认关）
 *
 *  压力模型（每帧 tick）：
 *    · 某台空压机主接触器吸合、其进气阀打开、卸放阀得电（加载）
 *        → 压力按 fillRate 上升（每台独立累加）；
 *    · 吸合但卸放阀失电（空载）→ 按 idleRate 微量上升；
 *    · **每打开一路用气出口 → 耗气 = 0.4 × fillRate**（所以：
 *        1 路开 → 耗 0.4，单台（1.0）仍能升压；
 *        2 路开 → 耗 0.8，单台仍能升压；
 *        3 路开 → 耗 1.2，单台压不住 → 压力下降 → 备用机自动投入）；
 *    · 压力范围 0 ~ maxPressure（默认 3.4 MPa）。
 *
 *  滑油压力：**每台空压机各一个**（默认 0.30 MPa；运行 0.32；故障低低 0.05），
 *            显示在各自压缩机下方；`getPressure('oil')` 供 KP3 使用（取两台中的较高者）。
 *
 *  ── 对外接口 ───────────────────────────────────────────────
 *    getPressure('air' | 'oil')     当前压力（MPa）
 *    getOilPressureOf(i)            第 i 台（0/1）的滑油压力
 *    setOilLow(on) / isOilLow()     滑油压力低低模拟
 *    setInlet(i, on) / getInlet(i)  进气手动阀
 *    setOutlet(i, on) / getOutlet(i) 用气手动阀
 *    setUseAir(on) / getUseAir()    用气量增大（等效三路全开）
 *    getRunningCount()              当前运行台数
 *  ── 可点击部件 ─────────────────────────────────────────────
 *    in1 in2 —— 两个进气手动阀
 *    use1 use2 use3 —— 三路用气手动阀
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class AirReceiver extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(300, config.width  || 340);
        this.height = Math.max(360, config.height || 430);

        this.type  = 'air_receiver';
        this.cache = false;                       // 阀门开度/指针/滑油数值每帧变化

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            label: this.label,
            initPressure: this._startP,
            maxPressure: this._maxP,
        };
    }

    _recalcGeometry() {
        const W = this.width, H = this.height;
        this._g = {
            gauge:  { cx: W * 0.50, cy: 64, r: 44 },
            tank:   { x: W * 0.34, y: 128, w: W * 0.34, h: H - 252 },
            comp:   { cx: 40, r: 22 },
            inValve:{ cx: 92 },
            inlet:  [{ cy: 172 }, { cy: H - 148 }],
            manifold: { x: W * 0.76 },
            out:    [{ cy: 152 }, { cy: 216 }, { cy: 280 }],
            outValve: { cx: W * 0.86 },
        };
    }

    _initParameters(config) {
        this.label = config.label || '空气瓶';
        this._machines = Array.isArray(config.machines) && config.machines.length
            ? config.machines.map((m) => ({ contactor: m.contactor, valve: m.valve }))
            : [{ contactor: 'KM1', valve: 'y1' }, { contactor: 'KM2', valve: 'y2' }];
        this._fillRate  = config.fillRate  !== undefined ? parseFloat(config.fillRate)  : 0.05;
        this._idleRate  = config.idleRate  !== undefined ? parseFloat(config.idleRate)  : 0.004;
        // 每路用气出口的耗气系数（× fillRate）：0.4 → 1 路 0.4、2 路 0.8、3 路 1.2
        this._useFactor = config.usePerOutlet !== undefined ? parseFloat(config.usePerOutlet) : 0.4;
        this._startP    = config.initPressure !== undefined ? parseFloat(config.initPressure) : 2.2;
        this._maxP      = config.maxPressure  !== undefined ? parseFloat(config.maxPressure)  : 3.4;
        this._oilRun    = config.oilPressure !== undefined ? parseFloat(config.oilPressure) : 0.32;
        this._oilIdle   = config.oilPressureIdle !== undefined ? parseFloat(config.oilPressureIdle) : 0;   // 机带滑油泵：停机时油压为 0
        this._oilLow    = config.oilLowPressure !== undefined ? parseFloat(config.oilLowPressure) : 0.05;

        this.pressure    = this._startP;
        this._inlets     = [true, true];          // 两个进气阀默认开启
        this._outlets    = [true, false, false];  // 1# 出口默认开启
        this._oil        = [this._oilIdle, this._oilIdle];
        this._running    = [false, false];
        this._oilFault   = [false, false];        // 各台滑油压力低低（故障按台独立）
        this.oilLowFault = false;                 // 兼容旧接口：第 1 台
        this.useOpen     = false;
        this._clogOn     = false;                 // 滑油滤器堵塞（延时后油压下降）
        this._clogIdx    = 0;                     // 堵塞发生的机号（0 = 1#）
        this._clogT      = 0;
        this._clogDelay  = config.clogDelay !== undefined ? parseFloat(config.clogDelay) : 10;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    /** 手动截止阀符号（两三角 + 阀杆 + 手轮），返回 {group, fill} 供着色 */
    _valve(g, cx, cy, A, B, id) {
        const col = '#3d4a55';
        // 两个三角形（顶点相交于阀芯中心），导通时整体填绿
        const triL = new Konva.Line({
            points: [cx - A, cy - B, cx - A, cy + B, cx, cy],
            closed: true, stroke: col, strokeWidth: 2, fill: 'rgba(0,0,0,0)', listening: false,
        });
        const triR = new Konva.Line({
            points: [cx + A, cy - B, cx + A, cy + B, cx, cy],
            closed: true, stroke: col, strokeWidth: 2, fill: 'rgba(0,0,0,0)', listening: false,
        });
        g.add(triL);
        g.add(triR);
        // 阀杆：从**阀芯中心**穿过上顶点连到手轮（长度比原来短 8 px）
        g.add(new Konva.Line({ points: [cx, cy, cx, cy - B - 8], stroke: col, strokeWidth: 2, listening: false }));
        g.add(new Konva.Circle({ x: cx, y: cy - B - 12, radius: 6.5, stroke: col, strokeWidth: 2, listening: false }));
        if (id) {
            this._valveTris = this._valveTris || {};
            this._valveTris[id] = [triL, triR];
        }
        return [triL, triR];
    }

    /** 空压机符号：圆 + 内部活塞 */
    _compressor(g, cx, cy, r, idx) {
        const col = '#22303c';
        const circle = new Konva.Circle({ x: cx, y: cy, radius: r, fill: '#ffffff', stroke: col, strokeWidth: 2.2, listening: false });
        this._compCircles = this._compCircles || [];
        this._compCircles[idx] = circle;
        g.add(circle);
        g.add(new Konva.Rect({ x: cx - 7, y: cy - 9, width: 14, height: 12, fill: '#dfe8ee', stroke: col, strokeWidth: 1.6, listening: false }));
        g.add(new Konva.Line({ points: [cx, cy + 3, cx, cy + 11], stroke: col, strokeWidth: 2, listening: false }));
        g.add(new Konva.Line({ points: [cx - 6, cy + 11, cx + 6, cy + 11], stroke: col, strokeWidth: 2, listening: false }));
        g.add(new Konva.Text({
            x: cx - r, y: cy - r - 17, width: r * 2, text: `${idx + 1}#`,
            fontSize: 12, fontStyle: 'bold', fill: '#333', align: 'center', listening: false,
        }));
    }

    // ── 静态 ──────────────────────────────────────────────
    _drawStaticParts() {
        const g = this._staticGroup;
        const G = this._g;
        const line = '#22303c';
        const pipe = '#8a97a1';
        this._valveTris = {};        // 重绘前清空引用表
        this._compCircles = [];

        // ① 压力表
        const ga = G.gauge;
        g.add(new Konva.Circle({ x: ga.cx, y: ga.cy, radius: ga.r, fill: '#ffffff', stroke: line, strokeWidth: 2.4 }));
        g.add(new Konva.Circle({ x: ga.cx, y: ga.cy, radius: ga.r - 5, fill: '#fbfcfd', stroke: '#b9c6cf', strokeWidth: 1 }));
        for (let k = 0; k <= 8; k++) {
            const a = (-135 + 270 * (k / 8)) * Math.PI / 180;
            const r1 = ga.r - 9, r2 = ga.r - (k % 2 === 0 ? 16 : 12);
            g.add(new Konva.Line({
                points: [ga.cx + r1 * Math.sin(a), ga.cy - r1 * Math.cos(a),
                         ga.cx + r2 * Math.sin(a), ga.cy - r2 * Math.cos(a)],
                stroke: '#3d4a55', strokeWidth: k % 2 === 0 ? 1.8 : 1.1, listening: false,
            }));
        }
        g.add(new Konva.Text({
            x: ga.cx - ga.r - 74, y: ga.cy + 4, width: 66,
            text: 'MPa', fontSize: 11.5, fill: '#5b6b78', align: 'right', listening: false,
        }));
        g.add(new Konva.Text({
            x: ga.cx - ga.r - 10, y: ga.cy - ga.r - 17, width: ga.r * 2 + 20,
            text: '排气压力', fontSize: 11.5, fill: '#5b6b78', align: 'center', listening: false,
        }));

        // ② 瓶体
        const t = G.tank;
        g.add(new Konva.Rect({
            x: t.x, y: t.y, width: t.w, height: t.h,
            fill: '#eef3f7', stroke: line, strokeWidth: 2, cornerRadius: 16,
        }));
        [t.y, t.y + t.h].forEach((y) => {
            g.add(new Konva.Ellipse({
                x: t.x + t.w / 2, y, radiusX: t.w / 2, radiusY: 12,
                fill: '#eef3f7', stroke: line, strokeWidth: 2,
            }));
        });
        g.add(new Konva.Text({
            x: t.x, y: t.y + t.h / 2 - 34, width: t.w, text: this.label, fontSize: 19,
            fontStyle: 'bold', fill: '#1b6fa8', align: 'center', listening: false,
        }));
        g.add(new Konva.Text({
            x: t.x, y: t.y + t.h / 2 - 6, width: t.w, text: '压缩空气', fontSize: 13,
            fill: '#5b6b78', align: 'center', listening: false,
        }));

        // ③ 两个进气口：空压机 + 手动截止阀 + 管路
        G.inlet.forEach((row, i) => {
            const y = row.cy;
            this._compressor(g, G.comp.cx, y, G.comp.r, i);
            // 压缩机 → 阀 → 瓶体
            g.add(new Konva.Line({ points: [G.comp.cx + G.comp.r, y, G.inValve.cx - 16, y], stroke: pipe, strokeWidth: 3, listening: false }));
            this._valve(g, G.inValve.cx, y, 16, 11, `in${i + 1}`);
            g.add(new Konva.Line({ points: [G.inValve.cx + 16, y, t.x, y], stroke: pipe, strokeWidth: 3, listening: false }));
        });

        // ④ 出口汇管一分为三
        const mx = G.manifold.x;
        g.add(new Konva.Line({ points: [t.x + t.w, G.out[1].cy, mx, G.out[1].cy], stroke: pipe, strokeWidth: 3, listening: false }));
        g.add(new Konva.Line({ points: [mx, G.out[0].cy, mx, G.out[2].cy], stroke: pipe, strokeWidth: 3, listening: false }));
        G.out.forEach((row, i) => {
            const y = row.cy;
            g.add(new Konva.Line({ points: [mx, y, G.outValve.cx - 16, y], stroke: pipe, strokeWidth: 3, listening: false }));
            this._valve(g, G.outValve.cx, y, 16, 11, `use${i + 1}`);
            g.add(new Konva.Line({ points: [G.outValve.cx + 16, y, G.outValve.cx + 38, y], stroke: pipe, strokeWidth: 3, listening: false }));
            g.add(new Konva.Line({
                points: [G.outValve.cx + 30, y - 6, G.outValve.cx + 40, y, G.outValve.cx + 30, y + 6],
                stroke: pipe, strokeWidth: 2.4, lineCap: 'round', listening: false,
            }));
            g.add(new Konva.Text({
                x: G.outValve.cx - 26, y: y + 12, width: 86,
                text: `用气${i + 1}`, fontSize: 11.5, fill: '#5b6b78', align: 'center', listening: false,
            }));
        });
    }

    // ── 动态 ──────────────────────────────────────────────
    _createDynamicNodes() {
        const G = this._g;

        this._needleGrp = new Konva.Group({ x: G.gauge.cx, y: G.gauge.cy, rotation: -135 });
        this._needleGrp.add(new Konva.Line({
            points: [0, 0, 0, -(G.gauge.r - 14)], stroke: '#d0342c', strokeWidth: 3, lineCap: 'round', listening: false,
        }));
        this._needleGrp.add(new Konva.Circle({ x: 0, y: 0, radius: 4.5, fill: '#d0342c', listening: false }));
        this._dynamicGroup.add(this._needleGrp);

        this._pText = new Konva.Text({
            x: G.gauge.cx - G.gauge.r - 74, y: G.gauge.cy - 18, width: 66,
            text: '2.20', fontSize: 17, fontStyle: 'bold', fill: '#1b6fa8', align: 'right', listening: false,
        });
        this._dynamicGroup.add(this._pText);

        // 各压缩机的滑油压力数值
        this._oilText = G.inlet.map((row) => {
            const txt = new Konva.Text({
                x: 2, y: row.cy + G.comp.r + 6, width: G.comp.r * 2 + 40,
                text: '滑油 0.30', fontSize: 11.5, fill: '#5b6b78', listening: false,
            });
            this._dynamicGroup.add(txt);
            return txt;
        });

        // 阀门/压缩机的状态填充在 _updateDynamic() 里按开度着色
    }

    _bindInteraction() {
        const G = this._g;
        const mkIn = (i) => {
            const hit = this.addClickablePart(`in${i + 1}`, G.inValve.cx - 30, G.inlet[i].cy - 34, 60, 68);
            hit.on('click tap', () => this.setInlet(i, !this._inlets[i]));
        };
        const mkOut = (i) => {
            const hit = this.addClickablePart(`use${i + 1}`, G.outValve.cx - 30, G.out[i].cy - 34, 60, 68);
            hit.on('click tap', () => this.setOutlet(i, !this._outlets[i]));
        };
        [0, 1].forEach(mkIn);
        [0, 1, 2].forEach(mkOut);
    }

    // ── 主循环 ────────────────────────────────────────────
    tick(dt) {
        dt = dt || 1 / 20;
        const dm = this.sys && this.sys.deviceManager;

        let loaded = 0, running = 0;
        this._machines.forEach((m, i) => {
            const d = dm && dm.get ? dm.get(m.contactor) : null;
            const run = !!(d && d.isPickup && d.isPickup());
            this._running[i] = run;
            if (!run) return;
            running++;
            if (!this._inlets[i]) return;                       // 进气阀关 → 不向空气瓶充气
            const v = this.sys.comps ? this.sys.comps[m.valve] : null;
            const on = !!(v && (typeof v.isLoaded === 'function' ? v.isLoaded() : v.isOpen));
            if (on) loaded++;
        });

        // 充气
        if (loaded > 0) this.pressure += this._fillRate * loaded * dt;
        else if (running > 0) this.pressure += this._idleRate * running * dt;

        // 耗气：每打开一路出口 = 0.4 × fillRate
        const openOut = this._outlets.filter(Boolean).length;
        this.pressure -= this._fillRate * this._useFactor * openOut * dt;
        this.pressure = Math.max(0, Math.min(this._maxP, this.pressure));

        // 滑油滤器堵塞：延时后**该台**滑油压力低低（供 KP3 → KT3 → KA4 低油压保护）
        if (this._clogOn && !this._oilFault[this._clogIdx]) {
            this._clogT += dt;
            if (this._clogT >= this._clogDelay) this._oilFault[this._clogIdx] = true;
        }

        // 每台空压机各自的滑油压力
        this._machines.forEach((m, i) => {
            const target = this._oilFault[i] ? this._oilLow : (this._running[i] ? this._oilRun : this._oilIdle);
            this._oil[i] += (target - this._oil[i]) * Math.min(1, dt * (this._oilFault[i] ? 3.0 : 1.1));
            if (this._oil[i] < 0.002) this._oil[i] = 0;
        });

        this._updateDynamic();
        this.markDirty();
        this._refreshIfDirty();
    }

    _updateDynamic() {
        const frac = Math.max(0, Math.min(1, this.pressure / 4));
        this._needleGrp.rotation(-135 + 270 * frac);
        this._pText.text(this.pressure.toFixed(2));

        this._oil.forEach((v, i) => {
            const t = this._oilText[i];
            if (!t) return;
            t.text(`滑油 ${v.toFixed(2)}`);
            // 只有"机组在运行而油压过低"才标红；停机时油压为 0 属正常
            t.fill((this._running[i] && v < 0.12) ? '#d0342c' : '#5b6b78');
        });

        // 压缩机：运行 → 绿填充
        (this._compCircles || []).forEach((c, i) => {
            c.fill(this._running[i] ? '#c8e6c9' : '#ffffff');
        });

        // 截止阀：导通 → 两三角填绿
        const paint = (ids, states) => {
            ids.forEach((id, i) => {
                const tris = (this._valveTris || {})[id];
                if (!tris) return;
                const f = states[i] ? '#2ecc40' : 'rgba(0,0,0,0)';
                tris.forEach((tr) => tr.fill(f));
            });
        };
        paint(['in1', 'in2'], this._inlets);
        paint(['use1', 'use2', 'use3'], this._outlets);
    }

    // ── 公开接口 ──────────────────────────────────────────
    /**
     * ch = 'air'  → 空气瓶压力
     * ch = 'oil'  → 滑油压力（两台中的较高者，供 KP3 使用）
     */
    getPressure(ch) {
        if (ch === 'oil') return Math.max(this._oil[0] || 0, this._oil[1] || 0);
        return this.pressure;
    }
    getAirPressure() { return this.pressure; }
    getOilPressure() { return this.getPressure('oil'); }
    getOilPressureOf(i) { return this._oil[i] || 0; }
    getRunningCount() { return this._running.filter(Boolean).length; }

    setInlet(i, on) { if (i >= 0 && i < 2) { this._inlets[i] = !!on; this._updateDynamic(); } }
    getInlet(i) { return !!this._inlets[i]; }
    setOutlet(i, on) { if (i >= 0 && i < 3) { this._outlets[i] = !!on; this._updateDynamic(); } }
    getOutlet(i) { return !!this._outlets[i]; }
    getOpenOutletCount() { return this._outlets.filter(Boolean).length; }

    /** 用气量增大（故障演示）：等效三路出口全开 */
    setUseAir(on) {
        this.useOpen = !!on;
        this._outlets = on ? [true, true, true] : [true, false, false];
        this._updateDynamic();
    }
    toggleUse() { this.setUseAir(!this.useOpen); }
    getUseAir() { return this.getOpenOutletCount() > 1; }

    /** 某台滑油压力低低（idx：0 = 1#，1 = 2#） */
    setOilLow(on, idx = 0) {
        this._oilFault[idx] = !!on;
        this.oilLowFault = this._oilFault[0];
    }
    isOilLow(idx = 0) { return !!this._oilFault[idx]; }

    /** 滑油滤器堵塞：clogDelay（默认 10 s）后该台滑油压力降到低压值 */
    setOilClog(on, idx = 0) {
        this._clogOn = !!on;
        this._clogIdx = idx;
        this._clogT = 0;
        if (!on) { this._oilFault[idx] = false; this.oilLowFault = this._oilFault[0]; }   // 修复后油压恢复
    }
    isOilClog() { return !!this._clogOn; }

    reset() {
        this.pressure = this._startP;
        this._inlets = [true, true];
        this._outlets = [true, false, false];
        this._oil = [this._oilIdle, this._oilIdle];
        this._oilFault = [false, false];
        this.oilLowFault = false;
        this.useOpen = false;
        this._clogOn = false;
        this._clogT = 0;
        this._updateDynamic();
    }

    getConfigFields() {
        return [
            { label: '名称', key: 'label', type: 'text', get: (c) => c.label },
            { label: '初始压力 (MPa)', key: 'initPressure', type: 'number', get: (c) => c.pressure },
            { label: '加载升压 (MPa/s)', key: 'fillRate', type: 'number' },
            { label: '每路用气系数 (×升压)', key: 'usePerOutlet', type: 'number' },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.fillRate !== undefined) this._fillRate = parseFloat(cfg.fillRate) || this._fillRate;
        if (cfg.usePerOutlet !== undefined) this._useFactor = parseFloat(cfg.usePerOutlet);
        if (cfg.initPressure !== undefined) this.pressure = parseFloat(cfg.initPressure);
        this.config = { ...this.config, ...cfg };
        this._staticGroup.destroyChildren();
        this._dynamicGroup.destroyChildren();
        this._drawStaticParts();
        this._createDynamicNodes();
        this.markDirty();
        this._refreshIfDirty(true);
    }
}

export default AirReceiver;
