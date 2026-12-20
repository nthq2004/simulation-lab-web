// ─────────────────────────────────────────────────────────────────────────────
// WoundRotorMotor —— 绕线式（滑环）三相异步电动机
//
// 与笼型电动机（InductionMotor2）的电气模型完全相同（type = 'induction_motor'，
// 由 CircuitSolver / DeviceStamps 的简化三变量模型求解），区别在于**转子回路可以
// 外串电阻**：
//
//   R₂(等效) = R₂(内部) + R₂(外串，折算到定子)
//
// 外串电阻由「转子串电阻起动器」（RotorResistorBank）根据 KM2/KM3/KM4 三个短接
// 接触器的吸合状态逐级切除，通过 setRotorResistance() 写进本组件。
// 于是：起动瞬间转子回路总电阻最大 → 起动电流减小、起动转矩增大（临界转差率
// s_m = R₂/(X₁+X₂) 大于 1）；每短接一段电阻，机械特性向自然特性靠拢、转速逐级上升。
//
// 端口：
//   u1 / v1 / w1  定子三相进线（顶部）
//   u2 / v2 / w2  定子三相尾端（左侧，绕组内部星形接法，由项目接线短接成星点）
//   k  / l  / m   转子三相滑环出线（底部），接转子串电阻起动器
// 端子 u2/v2/w2 必须可靠短接（星点），否则三相绕组开路、电机不起动。
// ─────────────────────────────────────────────────────────────────────────────

import { BaseComponent } from './BaseComponent.js';

// 转子 / 旋转磁场图形的视觉转速系数（实际转速的 12%）——
// 20fps 下 1400 r/min（约 23 转/秒）直接画会导致频闪看不出转动，故按比例减速；
// 减速后与真实转速仍保持正比（起动、停机过程图形转速同步变化）。
const VIS_SPEED = 0.12;

export class WoundRotorMotor extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(180, config.width  || 210);
        this.height = Math.max(170, config.height || 190);

        this.type  = 'induction_motor';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id:        this.id,
            label:     this.label,
            R1:        this.R1,
            Lsigma1:   this.Lsigma1,
            Rc:        this.Rc,
            Lm:        this.Lm,
            R2:        this._R2int,
            Lsigma2:   this.Lsigma2,
            polePairs: this.polePairs,
            J:         this.J,
            B:         this.B,
            loadTorque: this.loadTorque,
        };

        // ── 端口 ──
        this.addPort(this._tp.u1.x, this._tp.u1.y, 'u1', 'wire', 'p');
        this.addPort(this._tp.v1.x, this._tp.v1.y, 'v1', 'wire', 'p');
        this.addPort(this._tp.w1.x, this._tp.w1.y, 'w1', 'wire', 'p');
        this.addPort(this._tp.u2.x, this._tp.u2.y, 'u2', 'wire', 'p');
        this.addPort(this._tp.v2.x, this._tp.v2.y, 'v2', 'wire', 'p');
        this.addPort(this._tp.w2.x, this._tp.w2.y, 'w2', 'wire', 'p');
        this.addPort(this._tp.k.x,  this._tp.k.y,  'k',  'wire', 'p');
        this.addPort(this._tp.l.x,  this._tp.l.y,  'l',  'wire', 'p');
        this.addPort(this._tp.m.x,  this._tp.m.y,  'm',  'wire', 'p');

        // 识别用热区（工作流 find / 自动演示箭头定位）
        this.addClickablePart('body', 6, 14, this.width - 12, this.height - 40);
    }

    // ═══════════════════════════════════════════════════════════════
    // 几何
    // ═══════════════════════════════════════════════════════════════
    _recalcGeometry() {
        const W = this.width, H = this.height;

        this._cx = Math.round(W / 2);
        this._cy = Math.round(H * 0.46);
        this._rOut = Math.min(62, Math.round(H * 0.33));
        this._rIn  = this._rOut - 18;
        this._rRot = this._rIn - 11;

        this._tp = {
            // 定子三相进线（顶部）
            u1: { x: Math.round(W * 0.29), y: 8 },
            v1: { x: this._cx,             y: 8 },
            w1: { x: Math.round(W * 0.71), y: 8 },
            // 定子三相尾端（左侧，接成星点）
            u2: { x: 7, y: Math.round(H * 0.30) },
            v2: { x: 7, y: Math.round(H * 0.46) },
            w2: { x: 7, y: Math.round(H * 0.62) },
            // 转子滑环出线（底部）
            k:  { x: this._cx - 25, y: H - 8 },
            l:  { x: this._cx,      y: H - 8 },
            m:  { x: this._cx + 25, y: H - 8 },
        };

        // 滑环：三只同心小环（画在转子下方，示意滑环与电刷）
        this._rings = [
            { cx: this._cx - 14, cy: this._cy + this._rRot + 14, key: 'k', color: '#e03030' },
            { cx: this._cx,      cy: this._cy + this._rRot + 14, key: 'l', color: '#20a030' },
            { cx: this._cx + 14, cy: this._cy + this._rRot + 14, key: 'm', color: '#2050e0' },
        ];
    }

    // ═══════════════════════════════════════════════════════════════
    // 参数
    // ═══════════════════════════════════════════════════════════════
    _initParameters(config) {
        this.label = config.label || 'M';
        this.function = config.function || '绕线式异步电动机';
        this._showName = config.label !== undefined && config.label !== '';

        this.R1      = config.R1      !== undefined ? config.R1      : 0.50;
        this.Lsigma1 = config.Lsigma1 !== undefined ? config.Lsigma1 : 0.00334;
        this.Rc      = config.Rc      !== undefined ? config.Rc      : 300;
        this.Lm      = config.Lm      !== undefined ? config.Lm      : 0.0796;
        this._R2int  = config.R2      !== undefined ? config.R2      : 0.46;
        this._R2ext  = 0;                       // 转子外串电阻（折算到定子，Ω）
        this.Lsigma2 = config.Lsigma2 !== undefined ? config.Lsigma2 : 0.00334;

        this.polePairs = config.polePairs !== undefined ? config.polePairs : 2;
        this.remanenceFlux = config.remanenceFlux !== undefined ? config.remanenceFlux : 0;
        this.J = config.J !== undefined ? config.J : 1.0;
        this.B = config.B !== undefined ? config.B : 0.02;
        this.loadTorque = config.loadTorque !== undefined ? config.loadTorque : 20;
        this.loadType = config.loadType || 'constant';
        this.fanK = config.fanK || 0;
        this.forcePositiveSeq = true;
        this.simpleModel = true;

        this.ratedPower = config.ratedPower !== undefined ? config.ratedPower : 10;
        this.ratedSpeed = config.ratedSpeed !== undefined ? config.ratedSpeed : 1440;

        this._omega_m    = 0;
        this._theta_m    = 0;
        this._theta_r    = 0;
        this._Te         = 0;
        this._omega_sync = 2 * Math.PI * 50 / this.polePairs;
        this.slip        = 1;
        this._fieldAngle = 0;
        this._visAngle   = 0;      // 转子图形的视觉角度（按 VIS_SPEED 减速，避免 20fps 频闪）
        this._phaseSeq   = 1;

        this._iuPrev = 0; this._ivPrev = 0; this._iwPrev = 0;
        this._magVuPrev = 0; this._magVvPrev = 0; this._magVwPrev = 0;
        this._magIuPrev = 0; this._magIvPrev = 0; this._magIwPrev = 0;

        this.phaseCurrents = { u: 0, v: 0, w: 0 };
        this.rpm = 0;
    }

    /** 转子等效电阻 = 内部 + 外串（折算到定子）。求解器与转矩公式都读这个值 */
    get R2() { return (this._R2int || 0) + (this._R2ext || 0); }
    set R2(v) { this._R2int = v; }

    /**
     * 由转子串电阻起动器写入当前外串电阻（折算到定子，Ω）
     * @param {number} r
     */
    setRotorResistance(r) {
        const v = Math.max(0, Number(r) || 0);
        if (Math.abs(v - this._R2ext) > 1e-6) {
            this._R2ext = v;
            this.markDirty();
        }
    }

    getRotorResistance() { return this._R2ext; }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
    }

    // ═══════════════════════════════════════════════════════════════
    // 静态绘制
    // ═══════════════════════════════════════════════════════════════
    _drawStaticParts() {
        const g = this._staticGroup;
        const cx = this._cx, cy = this._cy;

        // 定子铁心
        g.add(new Konva.Ring({
            x: cx, y: cy,
            innerRadius: this._rIn, outerRadius: this._rOut,
            fill: '#c9ced6', stroke: '#7d838a', strokeWidth: 1.4,
        }));
        // 定子齿槽（三相用三种颜色交替）
        const slots = 12;
        const rI = this._rIn + 2, rO = this._rOut - 3;
        const colors = ['#e03030', '#20a030', '#2050e0'];
        for (let i = 0; i < slots; i++) {
            const a = (i / slots) * Math.PI * 2;
            const a1 = a - Math.PI / slots * 0.42, a2 = a + Math.PI / slots * 0.42;
            g.add(new Konva.Line({
                closed: true,
                points: [
                    cx + rI * Math.cos(a1), cy + rI * Math.sin(a1),
                    cx + rO * Math.cos(a1), cy + rO * Math.sin(a1),
                    cx + rO * Math.cos(a2), cy + rO * Math.sin(a2),
                    cx + rI * Math.cos(a2), cy + rI * Math.sin(a2),
                ],
                fill: colors[i % 3], stroke: '#6a7078', strokeWidth: 0.4, opacity: 0.85,
            }));
        }
        // 定子内孔
        g.add(new Konva.Circle({
            x: cx, y: cy, radius: this._rIn,
            fill: '#eef1f6', stroke: '#9aa0a8', strokeWidth: 1,
        }));

        // 中心铭牌文字
        g.add(new Konva.Text({
            x: cx - 40, y: cy - 22, width: 80,
            text: 'M', fontSize: 24, fontStyle: 'bold',
            fill: '#1a252f', align: 'center',
        }));
        g.add(new Konva.Text({
            x: cx - 40, y: cy + 4, width: 80,
            text: '3~', fontSize: 15, fontStyle: 'bold',
            fill: '#1a252f', align: 'center',
        }));

        // ── 滑环（三只小环 + 电刷）──
        const rY = this._cy + this._rRot + 14;
        this._rings.forEach(r => {
            g.add(new Konva.Circle({
                x: r.cx, y: r.cy, radius: 4.6,
                fill: '#fff6d8', stroke: r.color, strokeWidth: 2,
            }));
        });

        // ── 端子 + 引线 ──
        const drawTerm = (p, color, label, lx, ly, align) => {
            g.add(new Konva.Circle({
                x: p.x, y: p.y, radius: 4,
                fill: '#f2d27a', stroke: '#8a7020', strokeWidth: 1,
            }));
            g.add(new Konva.Text({
                x: p.x + lx, y: p.y + ly, width: 22,
                text: label, fontSize: 12.5, fontStyle: 'bold',
                fill: color, align,
            }));
        };

        // 定子进线引线（顶部 → 定子外圆）
        const leadTo = (p, ang) => {
            const ax = cx + this._rIn * Math.cos(ang);
            const ay = cy + this._rIn * Math.sin(ang);
            g.add(new Konva.Line({
                points: [p.x, p.y, ax, ay], stroke: '#6b7280', strokeWidth: 2,
            }));
        };
        drawTerm(this._tp.u1, '#c02020', 'U1', -6, -15, 'center');
        drawTerm(this._tp.v1, '#1a8a2a', 'V1', -10, -15, 'center');
        drawTerm(this._tp.w1, '#1a3fb0', 'W1', -14, -15, 'center');
        leadTo(this._tp.u1, -Math.PI * 0.72);
        leadTo(this._tp.v1, -Math.PI * 0.50);
        leadTo(this._tp.w1, -Math.PI * 0.28);

        // 定子尾端（左侧，星形接法的三个尾端）
        drawTerm(this._tp.u2, '#c02020', 'U2', -26, -8, 'right');
        drawTerm(this._tp.v2, '#1a8a2a', 'V2', -26, -8, 'right');
        drawTerm(this._tp.w2, '#1a3fb0', 'W2', -26, -8, 'right');
        // 定子尾端引线：一直引到定子铁心（绕组）上，不悬空
        const ringMid = (this._rOut + this._rIn) / 2;          // 定子绕组（环带）半径
        [this._tp.u2, this._tp.v2, this._tp.w2].forEach(p => {
            const dy = p.y - cy;
            // 引线水平引到定子环带上的对应点（圆方程求 x）
            const xEdge = cx - Math.sqrt(Math.max(0, this._rOut * this._rOut - dy * dy));
            const xEnd  = Math.min(cx - 2, xEdge + (this._rOut - ringMid) * 0.55);
            g.add(new Konva.Line({
                points: [p.x, p.y, xEnd, p.y], stroke: '#6b7280', strokeWidth: 2,
            }));
            g.add(new Konva.Circle({
                x: xEnd, y: p.y, radius: 2.4, fill: '#6b7280',
            }));
        });
        g.add(new Konva.Text({
            x: 2, y: this._tp.w2.y + 14, width: 40, text: '星点',
            fontSize: 10.5, fill: '#8a5a10',
        }));

        // 转子滑环出线（滑环 → 底部端子）
        const keyColor = { k: '#c02020', l: '#1a8a2a', m: '#1a3fb0' };
        ['k', 'l', 'm'].forEach((key, i) => {
            const ring = this._rings[i];
            const p = this._tp[key];
            g.add(new Konva.Line({
                points: [ring.cx, ring.cy + 4, ring.cx, p.y - 22, p.x, p.y - 22, p.x, p.y],
                stroke: keyColor[key], strokeWidth: 2,
            }));
            g.add(new Konva.Circle({
                x: p.x, y: p.y, radius: 4,
                fill: '#f2d27a', stroke: '#8a7020', strokeWidth: 1,
            }));
        });
        g.add(new Konva.Text({
            x: 2, y: this.height - 16, width: 40, text: '转子',
            fontSize: 11, fill: '#8a5a10',
        }));

        // 位号
        if (this._showName) {
            g.add(new Konva.Text({
                x: 0, y: this.height + 2, width: this.width,
                text: this.label, align: 'center',
                fontSize: 16, fontStyle: 'bold', fill: '#1a252f',
            }));
        }
    }

    // ═══════════════════════════════════════════════════════════════
    // 动态层
    // ═══════════════════════════════════════════════════════════════
    _createDynamicNodes() {
        const cx = this._cx, cy = this._cy;

        // 旋转磁场（定子通电时显示）
        this._fieldGroup = new Konva.Group({ x: cx, y: cy, listening: false });
        const numPoles = this.polePairs * 2;
        const arcAngle = 180 / this.polePairs;
        for (let i = 0; i < numPoles; i++) {
            const isN = i % 2 === 0;
            this._fieldGroup.add(new Konva.Arc({
                x: 0, y: 0,
                innerRadius: this._rRot + 2, outerRadius: this._rIn - 2,
                angle: arcAngle, rotation: i * arcAngle,
                fill: isN ? '#e03030' : '#303030',
                opacity: 0.45,
            }));
        }
        this._dynamicGroup.add(this._fieldGroup);

        // 转子（三组绕组，随机械角旋转）
        this._rotorGroup = new Konva.Group({ x: cx, y: cy, listening: false });
        this._rotorGroup.add(new Konva.Circle({
            x: 0, y: 0, radius: this._rRot,
            fill: '#dfe3e9', stroke: '#8b9199', strokeWidth: 1.2,
        }));
        const rw = ['#e03030', '#20a030', '#2050e0'];
        for (let i = 0; i < 3; i++) {
            const a = i * 2 * Math.PI / 3;
            this._rotorGroup.add(new Konva.Arc({
                x: 0, y: 0,
                innerRadius: this._rRot * 0.52, outerRadius: this._rRot * 0.86,
                angle: 46, rotation: (a * 180 / Math.PI) - 23,
                fill: rw[i], opacity: 0.8,
            }));
        }
        this._rotorGroup.add(new Konva.Circle({
            x: 0, y: 0, radius: Math.max(4, this._rRot * 0.18),
            fill: '#b8bec6', stroke: '#8b9199', strokeWidth: 1,
        }));
        this._dynamicGroup.add(this._rotorGroup);

        // 滑环高亮（外串电阻全部切除后熄灭）
        this._ringGlow = [];
        this._rings.forEach(r => {
            const c = new Konva.Circle({
                x: r.cx, y: r.cy, radius: 7.4,
                stroke: '#f39c12', strokeWidth: 2, fill: null, visible: false,
            });
            this._dynamicGroup.add(c);
            this._ringGlow.push(c);
        });

    }

    // ═══════════════════════════════════════════════════════════════
    // 求解器接口（与 InductionMotor2 简化模型一致）
    // ═══════════════════════════════════════════════════════════════
    _preSolve(dt) {
        const sysFreq = (this.sys?.voltageSolver?._systemFreq) || 50;
        this._omega_sync = 2 * Math.PI * sysFreq / this.polePairs;

        let loadT = 0;
        const absOmega = Math.abs(this._omega_m);
        if (this.loadType === 'fan') {
            loadT = this.fanK * this._omega_m * absOmega;
            this.loadTorque = Math.abs(loadT);
        } else if (absOmega > 0.001) {
            loadT = this.loadTorque * Math.sign(this._omega_m);
        }
        this._appliedLoadTorque = loadT;

        if (this._omega_m < 0) this._omega_m = 0;

        this._updateSlip();
        this._Te = this._computeTe();

        const accel = (this._Te - loadT - this.B * this._omega_m) / this.J;
        this._omega_m += accel * dt;

        if (Math.abs(this._omega_m) < 0.5) {
            const stallLoad = this.loadType === 'fan' ? 0 : this.loadTorque;
            if (stallLoad > Math.abs(this._Te)) this._omega_m = 0;
        }

        this._theta_m += this._omega_m * dt;
        this._theta_r = this.polePairs * this._theta_m;
        this._updateSlip();
        this.rpm = this._omega_m * 60 / (2 * Math.PI);
    }

    _updateSlip() {
        const absSync = Math.abs(this._omega_sync);
        this.slip = absSync > 0.001 ? (this._omega_sync - this._omega_m) / this._omega_sync : 1;
        if (Math.abs(this.slip) < 0.0001) this.slip = this.slip >= 0 ? 0.0001 : -0.0001;
        if (this.slip < -0.05) this.slip = -0.05;
    }

    _computeTe() {
        const omegaSync = this._omega_sync || 0;
        if (Math.abs(omegaSync) < 1e-6) return 0;
        const Vrms = this._Vrms || 0;
        const Vrms_sq = Vrms * Vrms;
        let slip = this.slip || 1;
        if (Math.abs(slip) < 0.0001) slip = slip >= 0 ? 0.0001 : -0.0001;

        const R1 = this.R1 || 0.5;
        const R2 = this.R2 || 0.46;
        const sysFreq = (this.sys?.voltageSolver?._systemFreq) || 50;
        const X_total = 2 * Math.PI * sysFreq * ((this.Lsigma1 || 0.003) + (this.Lsigma2 || 0.003));
        const R_load = R1 + R2 / slip;
        const Z_sq = R_load * R_load + X_total * X_total;

        let te = (Z_sq > 1e-12) ? (3 * Vrms_sq * (R2 / slip)) / (omegaSync * Z_sq) : 0;

        const sqrt_term = Math.sqrt(R1 * R1 + X_total * X_total);
        const absOmega = Math.abs(omegaSync);
        if (absOmega > 1e-6) {
            const T_mag = (3 * Vrms_sq) / (2 * absOmega * (R1 + sqrt_term));
            const limit = T_mag * 1.2;
            te = Math.max(-limit, Math.min(limit, te));
        }
        return te;
    }

    _postSolve(iu, iv, iw) {
        const IM_MAX = 300;
        const clamp = (v) => Math.max(-IM_MAX, Math.min(IM_MAX, v));
        this._iuPrev = clamp(iu);
        this._ivPrev = clamp(iv);
        this._iwPrev = clamp(iw);
        this.phaseCurrents = { u: clamp(iu), v: clamp(iv), w: clamp(iw) };
    }

    _setTorque(te) { this._Te = te; }

    getOmegaM() { return this._omega_m; }
    getSpeed() { return Math.round(this._omega_m * 60 / (2 * Math.PI)); }
    getOmegaSync() { return this._omega_sync; }

    // ═══════════════════════════════════════════════════════════════
    // tick
    // ═══════════════════════════════════════════════════════════════
    tick(dt) {
        this._updateDynamic(dt || 1 / 20);
        this.markDirty();
        this._refreshIfDirty();
    }

    _updateDynamic(dt) {
        const solver = this.sys?.voltageSolver;
        const getV = (port) => {
            if (!solver) return 0;
            const ci = solver.portToCluster.get(`${this.id}_wire_${port}`);
            return ci !== undefined ? (solver.nodeVoltages.get(ci) || 0) : 0;
        };
        const Vmax = Math.max(
            Math.abs(getV('u1') - getV('u2')),
            Math.abs(getV('v1') - getV('v2')),
            Math.abs(getV('w1') - getV('w2')),
        );
        const energized = Vmax > 15 && Math.abs(this._omega_sync) > 1;

        this._fieldGroup.visible(energized);
        if (energized) {
            // 视觉转速：实际转速 × VIS_SPEED（避免 20fps 下高转速导致的频闪）
            this._fieldAngle += this._omega_sync * VIS_SPEED * dt;
            this._fieldAngle %= 2 * Math.PI;
            this._fieldGroup.rotation(this._fieldAngle * 180 / Math.PI);
        }

        // 转子图形：同样按 VIS_SPEED 减速，保证低速时与实际转速同比例、高速时不频闪；停机后图形停住
        this._visAngle += this._omega_m * VIS_SPEED * dt;
        this._visAngle %= 2 * Math.PI;
        this._rotorGroup.rotation(this._visAngle * 180 / Math.PI);

        // 滑环：外串电阻未切除时点亮（表示电流经滑环流入外串电阻）
        const glow = this._R2ext > 0.01;
        this._ringGlow.forEach(c => c.visible(glow));
    }

    // ═══════════════════════════════════════════════════════════════
    // 配置
    // ═══════════════════════════════════════════════════════════════
    getConfigFields() {
        return [
            { label: '位号/名称',            key: 'label',      type: 'text'   },
            { label: '定子电阻 R1 (Ω)',       key: 'R1',         type: 'number' },
            { label: '内部转子电阻 R2 (Ω)',   key: 'R2',         type: 'number' },
            { label: '定子漏感 Lσ1 (H)',      key: 'Lsigma1',    type: 'number' },
            { label: '转子漏感 Lσ2 (H)',      key: 'Lsigma2',    type: 'number' },
            { label: '励磁电感 Lm (H)',       key: 'Lm',         type: 'number' },
            { label: '铁损电阻 Rc (Ω)',       key: 'Rc',         type: 'number' },
            { label: '极对数',               key: 'polePairs',  type: 'number' },
            { label: '转动惯量 J (kg·m²)',    key: 'J',          type: 'number' },
            { label: '粘滞系数 B (N·m·s)',    key: 'B',          type: 'number' },
            { label: '负载转矩 (N·m)',        key: 'loadTorque', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.label      !== undefined) { this.label = cfg.label; this._showName = cfg.label !== ''; }
        if (cfg.R1         !== undefined) this.R1 = parseFloat(cfg.R1);
        if (cfg.R2         !== undefined) this._R2int = parseFloat(cfg.R2);
        if (cfg.Lsigma1    !== undefined) this.Lsigma1 = parseFloat(cfg.Lsigma1);
        if (cfg.Lsigma2    !== undefined) this.Lsigma2 = parseFloat(cfg.Lsigma2);
        if (cfg.Lm         !== undefined) this.Lm = parseFloat(cfg.Lm);
        if (cfg.Rc         !== undefined) this.Rc = parseFloat(cfg.Rc);
        if (cfg.polePairs  !== undefined) this.polePairs = parseInt(cfg.polePairs);
        if (cfg.J          !== undefined) this.J = parseFloat(cfg.J);
        if (cfg.B          !== undefined) this.B = parseFloat(cfg.B);
        if (cfg.loadTorque !== undefined) this.loadTorque = parseFloat(cfg.loadTorque);

        this.config = { ...this.config, ...cfg };
        this._recalcGeometry();
        this._staticGroup.destroyChildren();
        this._dynamicGroup.destroyChildren();
        this._drawStaticParts();
        this._createDynamicNodes();
        this._refreshCache();
    }
}
