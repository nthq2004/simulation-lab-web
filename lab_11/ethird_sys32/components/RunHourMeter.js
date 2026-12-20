import { BaseComponent } from './BaseComponent.js';

/**
 * RunHourMeter —— 运行小时计时器（rh）
 * ═══════════════════════════════════════════════════════════════════════════
 *  空压机的运行小时累计表：线圈两端有电压（机组运行）时按真实时间累计，
 *  面板显示「HHHH.H h」。串在 KM 常开触点回路里，机组停机即停止累计。
 *
 *  ── 端口 ──  l（左）、r（右）
 *  ── 接口 ──  getHours() / resetHours()
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class RunHourMeter extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = Math.max(110, config.width  || 118);
        this.H = Math.max(52,  config.height || 62);
        this.width  = this.W;
        this.height = this.H;

        this.type  = 'resistor';            // 线圈类负载：求解器按电阻处理
        this.special = 'run_hour_meter';
        this.cache = 'fixed';

        this.currentResistance = config.resistance !== undefined ? parseFloat(config.resistance) : 2000;
        this.hours = config.hours !== undefined ? parseFloat(config.hours) : 0;
        this._onVoltage = 60;
        this._vBuf = [];
        this._vWin = 20;
        this._runFlag = false;

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = { id: this.id, label: this.label, hours: this.hours };

        this.addPort(2, this.H / 2, 'l', 'wire');
        this.addPort(this.W - 2, this.H / 2, 'r', 'wire', 'p');
    }

    _recalcGeometry() {
        this._cy = this.H / 2;
        this._box = { x: 10, y: this._cy - 17, w: this.W - 20, h: 34 };
    }

    _initParameters(config) {
        this.label = config.label || 'rh';
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
    }

    _drawStaticParts() {
        const g = this._staticGroup;
        const b = this._box;

        // 引线
        g.add(new Konva.Line({ points: [2, this._cy, b.x, this._cy], stroke: '#544f4f', strokeWidth: 2 }));
        g.add(new Konva.Line({ points: [b.x + b.w, this._cy, this.W - 2, this._cy], stroke: '#544f4f', strokeWidth: 2 }));
        this._terminal(2, this._cy);
        this._terminal(this.W - 2, this._cy);

        // 表体（暗底液晶）
        g.add(new Konva.Rect({
            x: b.x, y: b.y, width: b.w, height: b.h,
            fill: '#101418', stroke: '#333b42', strokeWidth: 2, cornerRadius: 4,
        }));
        g.add(new Konva.Text({
            x: b.x + 4, y: b.y + b.h + 4, width: b.w - 8,
            text: `运行小时计时器（${this.label}）`, fontSize: 11, fill: '#5b6b78',
            align: 'center', listening: false,
        }));
    }

    _createDynamicNodes() {
        const b = this._box;
        this._digits = new Konva.Text({
            x: b.x + 4, y: b.y + 7, width: b.w - 8,
            text: '0000.0 h', fontSize: 17, fontFamily: 'Consolas, monospace',
            fontStyle: 'bold', fill: '#3ce06a', align: 'center', listening: false,
        });
        this._dynamicGroup.add(this._digits);

        this._runDot = new Konva.Circle({ x: b.x + 7, y: b.y + 7, radius: 3, fill: '#2b3a30', listening: false });
        this._dynamicGroup.add(this._runDot);
    }

    _terminal(x, y) {
        this._staticGroup.add(new Konva.Circle({
            x, y, radius: 4,
            fillLinearGradientStartPoint: { x: -4, y: -4 },
            fillLinearGradientEndPoint:   { x: 4, y: 4 },
            fillLinearGradientColorStops: [0, '#d8c870', 0.5, '#f0e090', 1, '#b8a858'],
            stroke: '#908030', strokeWidth: 1,
        }));
    }

    tick(dt) {
        dt = dt || 1 / 20;
        const v = (this.sys && this.sys.getVoltageBetween)
            ? (this.sys.getVoltageBetween(`${this.id}_wire_l`, `${this.id}_wire_r`) || 0)
            : 0;
        this._vBuf.push(v * v);
        if (this._vBuf.length > this._vWin) this._vBuf.shift();
        const rms = Math.sqrt(this._vBuf.reduce((a, b) => a + b, 0) / Math.max(1, this._vBuf.length));

        const run = Math.abs(rms) > this._onVoltage;
        if (run) this.hours += dt / 3600;
        this._runFlag = run;

        this._digits.text(`${this.hours.toFixed(1).padStart(6, '0')} h`);
        this._runDot.fill(run ? '#3ce06a' : '#2b3a30');

        this.markDirty();
        this._refreshIfDirty();
    }

    getHours()    { return this.hours; }
    isRunning()   { return this._runFlag; }
    resetHours()  { this.hours = 0; this._digits.text('0000.0 h'); }

    getConfigFields() {
        return [
            { label: '位号', key: 'label', type: 'text', get: (c) => c.label },
            { label: '累计小时 (h)', key: 'hours', type: 'number', get: (c) => c.hours },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.hours !== undefined) this.hours = parseFloat(cfg.hours) || 0;
        this.config = { ...this.config, ...cfg };
    }
}

export default RunHourMeter;
