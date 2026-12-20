import { BaseComponent } from './BaseComponent.js';

/**
 * PressureSimulator — 两路独立的控制滑油压力给定/模拟面板
 *
 * 两个测压点互相独立：
 *   · 通道 1：电机 1 所带泵的出口（供 KPL1）
 *   · 通道 2：电机 2 所带泵的出口（供 KPL2）
 * 每个通道：**该电机运行（转速 > 200 r/min）时压力上升 0.12 MPa/s（上限 0.60）**，
 * 停机后 **2 s 内线性泄压到 0**。
 * 通道可置 `leak = true`（1# 泵出口管路泄漏故障）：压力按 **0.01 MPa/s** 下降，
 * **泵仍在转也压不住**，最低 0.15 MPa —— 从 0.60 起约 30 s 降到 0.30 以下。
 *
 * 数据存 `sys.pressModels = { 1: { value, setpoint }, 2: { value, setpoint } }`，
 * 控制回路里的压力继电器触头（DemoPressureContact，按 `channel` 选通道）每帧按它开合。
 *
 * ── 可配置参数 ─────────────────────────────────────────────
 *   motorIds : 两个通道对应的电动机 id（默认 ['m1','m2']）
 *   setpoint : 压力继电器整定值 MPa（默认 0.30，两通道相同）
 *   initValue: 初始压力 MPa（默认 0.45）
 */
export class PressureSimulator extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width = Math.max(230, config.width || 250);
        this.height = Math.max(170, config.height || 196);

        this.type = 'pressure_sim';
        this.cache = false;            // 动态文字每帧刷新

        this._motorIds = Array.isArray(config.motorIds) && config.motorIds.length
            ? config.motorIds.slice() : ['m1', 'm2'];
        this._setpoint = config.setpoint !== undefined ? parseFloat(config.setpoint) : 0.30;
        const initValue = config.initValue !== undefined ? parseFloat(config.initValue) : 0.45;

        // 两个独立通道
        if (!sys.pressModels) {
            sys.pressModels = {
                1: { value: initValue, setpoint: this._setpoint },
                2: { value: initValue, setpoint: this._setpoint },
            };
        }
        sys.pressModels[1].setpoint = this._setpoint;
        sys.pressModels[2].setpoint = this._setpoint;
        // 兼容旧代码：sys.pressModel 指向通道 1
        sys.pressModel = sys.pressModels[1];

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            motorIds: this._motorIds,
            setpoint: this._setpoint,
            initValue,
        };
    }

    _recalcGeometry() {
        this._rowY = [62, 112];
    }

    _initParameters(config) {
        this.label = config.label || '';
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
    }

    _drawStaticParts() {
        const W = this.width, H = this.height;
        this._staticGroup.add(new Konva.Rect({
            x: 0, y: 0, width: W, height: H,
            fill: '#f7f8fa', stroke: '#333333', strokeWidth: 1.6, cornerRadius: 6,
        }));
        this._staticGroup.add(new Konva.Text({
            x: 10, y: 8, text: '控制滑油压力（两个测压点）', fontSize: 14, fontStyle: 'bold', fill: '#111111',
        }));
        // 两行标签
        ['P1 泵1出口', 'P2 泵2出口'].forEach((t, i) => {
            this._staticGroup.add(new Konva.Text({
                x: 10, y: this._rowY[i] - 12, text: t, fontSize: 12.5, fill: '#333333',
            }));
        });
        this._staticGroup.add(new Konva.Text({
            x: 10, y: H - 26, text: `整定值 ${this._setpoint.toFixed(2)} MPa（不可手调）`, fontSize: 11.5, fill: '#333333',
        }));
    }

    _createDynamicNodes() {
        this._txtVal = [];
        this._txtState = [];
        this._rowY.forEach((y, i) => {
            const v = new Konva.Text({
                x: 96, y: y - 16, text: '0.00', fontSize: 22, fontStyle: 'bold',
                fill: '#111111', fontFamily: 'Consolas, monospace',
            });
            const u = new Konva.Text({ x: 158, y: y - 8, text: 'MPa', fontSize: 11.5, fill: '#333333' });
            const st = new Konva.Text({
                x: 186, y: y - 7, text: '正常', fontSize: 11.5, fontStyle: 'bold', fill: '#1a7a30',
            });
            this._dynamicGroup.add(v, u, st);
            this._txtVal.push(v);
            this._txtState.push(st);
        });
    }

    _sync() {
        const ms = this.sys.pressModels || {};
        [1, 2].forEach((ch, i) => {
            const m = ms[ch] || { value: 0, setpoint: this._setpoint };
            this._txtVal[i].text(m.value.toFixed(2));
            const act = (m.value > m.setpoint);
            if (m.leak) {
                this._txtState[i].text('泄漏');
                this._txtState[i].fill('#c02020');
            } else {
                this._txtState[i].text(act ? '动作' : '正常');
                this._txtState[i].fill(act ? '#c02020' : '#1a7a30');
            }
        });
        this._refreshIfDirty();
    }

    tick(dt) {
        const ms = this.sys.pressModels;
        if (!ms) return;
        // 用真实时间步长（主循环按固定 1/20 调 tick，但会隔帧跳，实际速率会偏慢）
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        let d = this._lastMs !== undefined ? (now - this._lastMs) / 1000 : dt;
        this._lastMs = now;
        if (!isFinite(d) || d <= 0) d = dt || 0.05;
        if (d > 0.4) d = 0.4;
        [1, 2].forEach((ch) => {
            const m = ms[ch];
            if (!m) return;
            const motor = this.sys.comps && this.sys.comps[this._motorIds[ch - 1]];
            const running = motor && Math.abs(motor.rpm || 0) > 200;
            if (m.leak) {
                // 出口管路泄漏：压力持续下降（泵运行也压不住），最低 0.15 MPa
                m.value = Math.max(0.15, m.value - 0.01 * d);
                m._decayFrom = m.value;
                m._stopT = 0;
                return;
            }
            if (running) {
                // 电机运行：建压（0.12 MPa/s，上限 0.60）
                m.value = Math.min(0.60, m.value + 0.12 * d);
                m._decayFrom = m.value;
                m._stopT = 0;
            } else if (m.value > 0) {
                // 电机停止：2 s 内线性泄压到 0
                if (m._stopT === undefined) m._stopT = 0;
                if (m._decayFrom === undefined) m._decayFrom = m.value;
                m._stopT += d;
                const k = Math.min(1, m._stopT / 2);
                m.value = Math.max(0, m._decayFrom * (1 - k));
                if (k >= 1) { m.value = 0; m._decayFrom = 0; }
            } else {
                m._stopT = 0;
                m._decayFrom = 0;
            }
        });
        this._sync();
    }

    getConfigFields() {
        return [
            { label: '整定值 (MPa)', key: 'setpoint', type: 'number' },
            { label: '初始压力 (MPa)', key: 'initValue', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.setpoint !== undefined) {
            this._setpoint = parseFloat(cfg.setpoint);
            if (this.sys.pressModels) {
                this.sys.pressModels[1].setpoint = this._setpoint;
                this.sys.pressModels[2].setpoint = this._setpoint;
            }
        }
        if (cfg.initValue !== undefined && this.sys.pressModels) {
            const v = Math.min(0.60, Math.max(0, parseFloat(cfg.initValue)));
            this.sys.pressModels[1].value = v;
            this.sys.pressModels[2].value = v;
        }
        this._staticGroup.destroyChildren();
        this._drawStaticParts();
        this.config = { ...this.config, ...cfg };
    }
}
