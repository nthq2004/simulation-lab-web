import { BaseComponent } from './BaseComponent.js';

/**
 * DumpValve —— 卸放阀（电磁阀）Y
 * ═══════════════════════════════════════════════════════════════════════════
 *  空压机出口的卸放（卸载）电磁阀：
 *    · 线圈**失电** → 卸放阀打开 → 排气放空 → **卸载**（空载起动用）；
 *    · 线圈**得电** → 卸放阀关闭 → 排气进入气瓶 → **加载**。
 *  动作由 KT2（空载起动延时）与 KT3（滑油低压延时）控制。
 *
 *  ── 外观 ──  只画线圈方框（与接触器线圈同尺寸/同引线长度）+ 右侧位号 + 下方状态文字；
 *              阀体符号、机械联动虚线、下方引线均已删除（按图纸简化）。
 *  ── 端口 ──  l（线圈进线）、r（线圈出线）
 *  ── 电气 ──  type = 'resistor'（线圈内阻，求解器按电阻处理）
 *  ── 接口 ──  isEnergized() / isLoaded()（得电＝加载）
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class DumpValve extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = Math.max(70, config.width  || 100);
        this.H = Math.max(40, config.height || 60);
        this.width  = this.W;
        this.height = this.H;

        this.type  = 'resistor';
        this.special = 'dump_valve';
        this.cache = 'fixed';

        this.currentResistance = config.coilResistance !== undefined ? parseFloat(config.coilResistance) : 1210;
        this.label = config.label || 'Y';
        this._on = false;
        this._vBuf = [];
        this._vWin = 20;

        this._initGroups();
        this._recalcGeometry();
        this._init();

        this.config = { id: this.id, label: this.label, coilResistance: this.currentResistance };

        this.addPort(2, this._cy, 'l', 'wire');
        this.addPort(this.W - 2, this._cy, 'r', 'wire', 'p');
    }

    _recalcGeometry() {
        const BW = 40, BH = 30;                 // 与 ContactorCoil 完全一致
        const cy = this.H / 2;
        this._cy = cy;
        this._box = { x: (this.W - BW) / 2, y: cy - BH / 2, w: BW, h: BH };
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    _drawStaticParts() {
        const g = this._staticGroup;
        const b = this._box;
        const C = '#555';

        // 左右引线（与接触器线圈同样长度： (W-40)/2 ）
        g.add(new Konva.Line({ points: [2, this._cy, b.x, this._cy], stroke: C, strokeWidth: 1.5, listening: false }));
        g.add(new Konva.Line({ points: [b.x + b.w, this._cy, this.W - 2, this._cy], stroke: C, strokeWidth: 1.5, listening: false }));
    }

    _createDynamicNodes() {
        const b = this._box;
        const x = b.x, y = b.y, w = b.w, h = b.h;

        // 线圈方框（得电时变红底）
        this._frame = new Konva.Rect({
            x, y, width: w, height: h, cornerRadius: 3,
            fill: '#f5f5f0', stroke: '#555', strokeWidth: 1.5,
        });
        this._dynamicGroup.add(this._frame);

        // 方框内再套一个小矩形（电磁阀符号，与中间继电器 KA 的空框区分开）
        this._inner = new Konva.Rect({
            x: x + 6, y: y + 6, width: w - 12, height: h - 12,
            cornerRadius: 2, fill: 'rgba(0,0,0,0)',
            stroke: '#555', strokeWidth: 1.4, listening: false,
        });
        this._dynamicGroup.add(this._inner);

        const rot = (this.group && typeof this.group.rotation === 'function') ? this.group.rotation() : 0;
        const lw = 56, lh = 18;

        // 位号：线圈右侧（竖置组件 → 屏幕右侧）
        const lbl = new Konva.Text({
            text: this.label, width: lw, height: lh, fontSize: 15, fontStyle: 'bold',
            fill: '#333', align: 'center', verticalAlign: 'middle', listening: false,
        });
        lbl.offsetX(lw / 2);
        lbl.offsetY(lh / 2);

        // 状态文字（加载 / 卸载）：位号下方
        this._state = new Konva.Text({
            text: '卸载', width: lw + 26, height: 16, fontSize: 11, fontStyle: 'bold',
            fill: '#c0392b', align: 'center', verticalAlign: 'middle', listening: false,
        });
        this._state.offsetX((lw + 26) / 2);
        this._state.offsetY(8);

        if (Math.abs(rot) > 1) {
            // 旋转后：局部 −y → 屏幕右方；局部 +x → 屏幕下方
            lbl.x(x + w / 2);
            lbl.y(-(w / 2 + 12));
            lbl.rotation(-rot);
            this._state.x(x + w / 2 + 18);
            this._state.y(-(w / 2 + 12));
            this._state.rotation(-rot);
        } else {
            lbl.x(x + w + 6 + lw / 2);
            lbl.y(y + h / 2 - 6);
            this._state.x(x + w + 6 + (lw + 26) / 2);
            this._state.y(y + h / 2 + 10);
        }
        this._dynamicGroup.add(lbl, this._state);
    }

    _bindInteraction() {
        this.addClickablePart('coil', this._box.x - 4, this._box.y - 4, this._box.w + 8, this._box.h + 8);
    }

    tick(dt) {
        dt = dt || 1 / 20;
        const v = (this.sys && this.sys.getVoltageBetween)
            ? (this.sys.getVoltageBetween(`${this.id}_wire_l`, `${this.id}_wire_r`) || 0)
            : 0;
        this._vBuf.push(v * v);
        if (this._vBuf.length > this._vWin) this._vBuf.shift();
        const rms = Math.sqrt(this._vBuf.reduce((a, b) => a + b, 0) / Math.max(1, this._vBuf.length));

        const on = Math.abs(rms) > 110;          // 220 V 线圈，>110 V 视为得电
        if (on !== this._on) {
            this._on = on;
            this._frame.fill(on ? '#e2453c' : '#f5f5f0');
            this._state.text(on ? '加载' : '卸载');
            this._state.fill(on ? '#1e8449' : '#c0392b');
        }
        this.markDirty();
        this._refreshIfDirty();
    }

    isEnergized() { return this._on; }
    isLoaded()    { return this._on; }             // 得电＝关闭卸放阀＝加载

    getConfigFields() {
        return [
            { label: '位号', key: 'label', type: 'text', get: (c) => c.label },
            { label: '线圈内阻 (Ω)', key: 'coilResistance', type: 'number', get: (c) => c.currentResistance },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.coilResistance !== undefined) this.currentResistance = parseFloat(cfg.coilResistance) || this.currentResistance;
        this.config = { ...this.config, ...cfg };
    }
}

export default DumpValve;
