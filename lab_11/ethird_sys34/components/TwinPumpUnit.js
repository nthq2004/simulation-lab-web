import { BaseComponent } from './BaseComponent.js';

/**
 * TwinPumpUnit — 双泵运行组件（两台泵并联运行示意，原理图风格）
 *
 * 界面照参考图：
 *   **左侧进口**：一根水平管路从中间引入，到竖直段后分上下两路（竖直段只在两条支路之间，
 *   上下都不冒头）；**右侧出口**与进口对称：两路汇合到竖直段，再从中间引出一根水平管路。
 *   每条支路自左向右为 **截止阀（默认打开）→ 泵（圆形，运行时叶片转动、绿色填充）
 *   → 压力开关（方框 + 立管）→ 单向阀（钢球 + 两条相切斜线，有流动时钢球填充）**；
 *   上支路对应「压力开关1」（方框在管路上方），下支路对应「压力开关2」（方框在管路下方）。
 *
 * ── 联动 ───────────────────────────────────────────────────
 *   `pumpIds`（默认 ['m1','m2']）：对应电动机转速 > 200 r/min 视为该泵运行；
 *   泵运行时：叶轮旋转、泵体绿色填充；该支路截止阀打开时管路呈橙色虚线并滚动（表示流动），
 *   单向阀钢球随之填充；截止阀关闭 → 该支路无流动，单向阀不填充。
 *
 * ── 部件 id（工作流定位用） ─────────────────────────────────
 *   `valve1` `valve2`（可点击：开/关截止阀）、`pump1` `pump2`、`check1` `check2`、`ps1` `ps2`
 */
export class TwinPumpUnit extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width = Math.max(420, config.width || 520);
        this.height = Math.max(240, config.height || 300);

        this.type = 'twin_pump';
        this.cache = false;             // 叶轮旋转、流动虚线需要每帧重绘

        this._pumpIds = Array.isArray(config.pumpIds) && config.pumpIds.length
            ? config.pumpIds.slice() : ['m1', 'm2'];
        this._valveOpen = [true, true];  // 截止阀默认打开
        this._running = [false, false];
        this._flow = [false, false];
        this._phase = 0;

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            pumpIds: this._pumpIds,
        };
    }

    _recalcGeometry() {
        const W = this.width;
        const H = this.height;

        this._yB = [Math.round(H * 0.34), Math.round(H * 0.70)];   // 上 / 下支路
        this._yMid = Math.round((this._yB[0] + this._yB[1]) / 2);  // 进 / 出口高度

        this._xIn = 10;                 // 进口管起点（左端）
        this._xLeft = 66;               // 左汇流竖直段（只在两支路之间）
        this._xRight = W - 66;          // 右汇流竖直段
        this._xOut = W - 10;            // 出口管终点（右端）

        this._xValve = 138;
        this._xPump = 222;
        this._xPS = 296;                // 压力开关方框中心
        this._xCheck = 350;             // 单向阀尖端（上游管口）

        this._rPump = 30;
        this._rCheck = 11;
    }

    /** 单向阀斜线与水平线的夹角（26.9°，与气动系统图的单向阀一致） */
    _checkTheta() { return 26.9 * Math.PI / 180; }

    /** 尖端到球心的水平距离（球与两条斜线相切反算） */
    _checkDX() { return this._rCheck / Math.sin(this._checkTheta()); }

    _initParameters(config) {
        this.label = config.label || '';
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
        this._sync();
    }

    // ── 静态：压力开关方框与立管、泵体圆、截止阀阀杆手轮、标注 ──
    _drawStaticParts() {
        const { _yB, _xValve, _xPump, _xPS, _rPump } = this;

        _yB.forEach((y, i) => {
            const up = (i === 0);                       // 上支路的压力开关在上方
            const boxW = 34, boxH = 28;
            const boxY = up ? y - 54 : y + 26;
            const bx = _xPS - boxW / 2;

            // 方框
            this._staticGroup.add(new Konva.Rect({
                x: bx, y: boxY, width: boxW, height: boxH,
                stroke: '#111111', strokeWidth: 2.4, fill: '#ffffff',
            }));
            // 立管（方框与管路之间）
            this._staticGroup.add(new Konva.Line({
                points: [_xPS, up ? boxY + boxH : boxY, _xPS, y],
                stroke: '#111111', strokeWidth: 2.4,
            }));
            // 立管与支路的连接点
            this._staticGroup.add(new Konva.Circle({ x: _xPS, y, radius: 3.2, fill: '#111111' }));
            // 标注
            this._staticGroup.add(new Konva.Text({
                x: bx + boxW + 8, y: boxY + 6, text: `压力开关${i + 1}`,
                fontSize: 15, fill: '#111111',
            }));

            // 泵体圆
            this._staticGroup.add(new Konva.Circle({
                x: _xPump, y, radius: _rPump, stroke: '#111111', strokeWidth: 2.4, fill: '#ffffff',
            }));

            // 截止阀：阀杆一直连到阀芯（两三角的公共顶点）+ 手轮
            this._staticGroup.add(new Konva.Line({
                points: [_xValve, y - 30, _xValve, y],
                stroke: '#111111', strokeWidth: 2.2, lineCap: 'round',
            }));
            this._staticGroup.add(new Konva.Line({
                points: [_xValve - 11, y - 30, _xValve + 11, y - 30],
                stroke: '#111111', strokeWidth: 2.6, lineCap: 'round',
            }));
        });
    }

    // ── 动态：进/出口管、汇流竖直段、支路管路、截止阀三角、叶轮、单向阀 ──
    _createDynamicNodes() {
        const { _yB, _yMid, _xIn, _xLeft, _xRight, _xOut, _xValve, _xPump, _xPS, _xCheck, _rPump } = this;

        const mkLine = (pts) => {
            const ln = new Konva.Line({ points: pts, stroke: '#8fd18f', strokeWidth: 3.4, lineCap: 'round' });
            this._dynamicGroup.add(ln);
            return ln;
        };

        // 进口：水平引入 → 左竖直段（只在两支路之间，上下不冒头）
        this._pipeIn = mkLine([_xIn, _yMid, _xLeft, _yMid]);
        this._manifoldL = mkLine([_xLeft, _yB[0], _xLeft, _yB[1]]);
        // 出口：右竖直段 → 水平引出
        this._manifoldR = mkLine([_xRight, _yB[0], _xRight, _yB[1]]);
        this._pipeOut = mkLine([_xRight, _yMid, _xOut, _yMid]);

        this._pipes = [];          // 各支路管段（每支路 4 段）
        this._valveTris = [];
        this._pumpFills = [];
        this._blades = [];
        this._checks = [];

        _yB.forEach((y, i) => {
            const segs = [
                [_xLeft, y, _xValve - 20, y],
                [_xValve + 20, y, _xPump - _rPump, y],
                [_xPump + _rPump, y, _xCheck, y],
                [_xCheck + this._checkDX() + this._rCheck, y, _xRight, y],
            ];
            segs.forEach((p) => this._pipes.push(mkLine(p)));

            // 截止阀：两个三角形顶点相交于阀芯（开 → 绿填充）
            const g = new Konva.Group({ x: _xValve, y });
            g.add(new Konva.Line({
                points: [-18, -12, -18, 12, 0, 0], closed: true,
                stroke: '#111111', strokeWidth: 2, fill: '#2ecc40', lineJoin: 'round',
            }));
            g.add(new Konva.Line({
                points: [18, -12, 18, 12, 0, 0], closed: true,
                stroke: '#111111', strokeWidth: 2, fill: '#2ecc40', lineJoin: 'round',
            }));
            this._dynamicGroup.add(g);
            this._valveTris.push(g);

            // 泵体填充（运行时绿色）
            const fill = new Konva.Circle({
                x: _xPump, y, radius: _rPump - 1.4, fill: 'rgba(46,204,64,0.45)', visible: false, listening: false,
            });
            this._dynamicGroup.add(fill);
            this._pumpFills.push(fill);

            // 叶轮（三片，整体旋转）
            const blade = new Konva.Group({ x: _xPump, y, rotation: 0 });
            for (let k = 0; k < 3; k++) {
                const a = (k * 120 - 90) * Math.PI / 180;
                blade.add(new Konva.Line({
                    points: [0, 0, Math.cos(a) * (_rPump - 7), Math.sin(a) * (_rPump - 7)],
                    stroke: '#111111', strokeWidth: 3.4, lineCap: 'round',
                }));
            }
            blade.add(new Konva.Circle({ x: 0, y: 0, radius: 4, fill: '#111111' }));
            this._dynamicGroup.add(blade);
            this._blades.push(blade);

            // 单向阀：钢球 + 两条与球相切的斜线（尖端＝上游管口，斜线越过切点再延伸）
            const chk = new Konva.Group({ x: _xCheck, y });
            const r = this._rCheck;
            const dx = this._checkDX();
            chk.add(new Konva.Circle({
                x: dx, y: 0, radius: r, fill: '#ffffff', stroke: '#111111', strokeWidth: 2.2,
            }));                                        // 球先画，斜线后画
            const L = r / Math.tan(this._checkTheta()) + 14;
            [-1, 1].forEach((sgn) => {
                const a = sgn * this._checkTheta();
                chk.add(new Konva.Line({
                    points: [0, 0, L * Math.cos(a), L * Math.sin(a)],
                    stroke: '#111111', strokeWidth: 2.4, lineCap: 'round',
                }));
            });
            this._dynamicGroup.add(chk);
            this._checks.push(chk);
        });
    }

    _bindInteraction() {
        const { _yB, _xValve, _xPump, _xPS, _xCheck, _rPump } = this;
        this._parts = this._parts || {};
        _yB.forEach((y, i) => {
            // 截止阀：可点击开关
            const hit = new Konva.Rect({
                x: _xValve - 26, y: y - 32, width: 52, height: 64, fill: 'rgba(0,0,0,0)',
            });
            hit.on('click tap', (e) => { e.cancelBubble = true; this.toggleValve(i + 1); });
            hit.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
            hit.on('mouseleave', () => { document.body.style.cursor = 'default'; });
            this._interactGroup.add(hit);
            this._parts[`valve${i + 1}`] = { x: _xValve - 26, y: y - 32, w: 52, h: 64, node: hit };

            // 泵 / 压力开关 / 单向阀：仅作识别用热区
            const mk = (pid, x, yy, w, h) => {
                const r = new Konva.Rect({ x, y: yy, width: w, height: h, fill: 'rgba(0,0,0,0)' });
                this._interactGroup.add(r);
                this._parts[pid] = { x, y: yy, w, h, node: r };
            };
            mk(`pump${i + 1}`, _xPump - _rPump, y - _rPump, _rPump * 2, _rPump * 2);
            mk(`check${i + 1}`, _xCheck - 4, y - 18, this._checkDX() + this._rCheck + 6, 36);
            mk(`ps${i + 1}`, _xPS - 18, (i === 0 ? y - 56 : y + 24), 36, 32);
        });
    }

    // ── 状态 ──
    isValveOpen(i) { return !!this._valveOpen[i - 1]; }
    isPumpRunning(i) { return !!this._running[i - 1]; }
    isFlowing(i) { return !!this._flow[i - 1]; }

    setValve(i, open) {
        const k = i - 1;
        if (k < 0 || k > 1) return;
        this._valveOpen[k] = !!open;
        this._sync();
    }

    toggleValve(i) {
        this.setValve(i, !this.isValveOpen(i));
    }

    _sync() {
        const { _yB } = this;
        _yB.forEach((y, i) => {
            const open = this._valveOpen[i];
            const run = this._running[i];
            const flow = open && run;
            this._flow[i] = flow;

            // 截止阀：开 → 绿，关 → 白
            this._valveTris[i].getChildren().forEach((t) => {
                if (t instanceof Konva.Line) t.fill(open ? '#2ecc40' : '#ffffff');
            });
            // 泵体：运行 → 绿色填充
            this._pumpFills[i].visible(run);
            // 单向阀：有流动 → 钢球填充
            this._checks[i].getChildren().forEach((t) => {
                if (t instanceof Konva.Circle) t.fill(flow ? '#9fe0a8' : '#ffffff');
            });
            // 支路管路：流动 → 橙色虚线（滚动），否则浅绿实线
            this._pipes.slice(i * 4, i * 4 + 4).forEach((ln) => {
                if (flow) {
                    ln.stroke('#f0a020'); ln.dash([9, 7]); ln.dashOffset(-this._phase);
                } else {
                    ln.stroke('#8fd18f'); ln.dash([]); ln.dashOffset(0);
                }
            });
        });

        // 进 / 出口与两段汇流竖直管：任一支路有流动 → 橙色虚线滚动
        const anyFlow = this._flow[0] || this._flow[1];
        [this._pipeIn, this._pipeOut, this._manifoldL, this._manifoldR].forEach((m) => {
            if (anyFlow) {
                m.stroke('#f0a020'); m.dash([8, 6]); m.dashOffset(-this._phase);
            } else {
                m.stroke('#8fd18f'); m.dash([]); m.dashOffset(0);
            }
        });
        this._refreshIfDirty();
    }

    tick(dt) {
        const sys = this.sys;
        if (!sys || !sys.comps) return;
        const running = [0, 1].map((i) => {
            const c = sys.comps[this._pumpIds[i]];
            return !!(c && Math.abs(c.rpm || 0) > 200);
        });
        const changed = running[0] !== this._running[0] || running[1] !== this._running[1];
        this._running = running;

        const d = (typeof dt === 'number' && dt > 0) ? dt : 0.05;
        this._phase = (this._phase + 2) % 1000;

        // 叶轮旋转（运行中才转）
        running.forEach((run, i) => {
            if (run) this._blades[i].rotation((this._blades[i].rotation() + 110 * d) % 360);
        });

        if (changed) {
            this._sync();
        } else if (this._flow[0] || this._flow[1]) {
            // 流动虚线滚动
            this._pipes.forEach((ln, idx) => {
                if (this._flow[Math.floor(idx / 4)]) ln.dashOffset(-this._phase);
            });
            [this._pipeIn, this._pipeOut, this._manifoldL, this._manifoldR].forEach((m) => m.dashOffset(-this._phase));
            this._refreshIfDirty();
        }
    }

    getConfigFields() {
        return [
            { label: '1# 泵电动机 id', key: 'pump1', type: 'text' },
            { label: '2# 泵电动机 id', key: 'pump2', type: 'text' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.pump1 !== undefined) this._pumpIds[0] = String(cfg.pump1);
        if (cfg.pump2 !== undefined) this._pumpIds[1] = String(cfg.pump2);
        this.config = { ...this.config, pumpIds: this._pumpIds };
    }
}
