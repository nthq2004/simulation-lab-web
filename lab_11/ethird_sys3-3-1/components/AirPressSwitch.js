import { BaseComponent } from './BaseComponent.js';

/**
 * AirPressSwitch —— 双位压力开关的电触头（电路符号）
 * ═══════════════════════════════════════════════════════════════════════════
 *  用途：空压机排气压力继电器 KP1（主用 / 备用两只，整定值不同）、
 *        滑油压力继电器 KP3。
 *
 *  ── 动作规律（双位，带回差）─────────────────────────────
 *    mode = 'low'（低压闭合，KP1 用）：
 *        p ≤ low   → 闭合（起机信号）
 *        p ≥ high  → 断开（停机信号）
 *        两者之间  → 保持原状态（回差）
 *    mode = 'high'（高压闭合，KP3 用）：
 *        p ≥ high  → 闭合（滑油压力正常）
 *        p ≤ low   → 断开（滑油压力低低）
 *
 *  ── 端口 ──  l（左）、r（右）
 *  ── 联动 ──  source 指向气瓶组件（AirReceiver），channel = 'air' | 'oil'
 *  ── 电气 ──  type = 'kp_contact'（闭合时 l–r 短接，见 tools/CircuitTopology.js）
 *  ── 部件 ──  contact
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class AirPressSwitch extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = Math.max(96,  config.width  || 118);
        this.H = Math.max(78,  config.height || 96);
        this.width  = this.W;
        this.height = this.H;

        this.type  = 'kp_contact';
        this.cache = 'fixed';

        // 标注位移（屏幕像素、向下为正）：实测压力 / 整定值
        this._pressDy = Number(config.pressLabelDy) || 0;
        this._setDy   = Number(config.setLabelDy) || 0;

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            label: this.label,
            mode: this.mode,
            low: this.low,
            high: this.high,
            source: this.source,
            channel: this.channel,
        };

        this.addPort(2, this.G.cy, 'l', 'wire');
        this.addPort(this.W - 2, this.G.cy, 'r', 'wire', 'p');
    }

    _recalcGeometry() {
        const W = this.W, H = this.H;
        const gap = (W - 44) * 2 / 3;
        const cy  = H / 2 - 8;
        const leftX  = (W - gap) / 2;
        const rightX = (W + gap) / 2;
        this.G = {
            cy, leftX, rightX,
            bladeLen: rightX - leftX,
            contactR: 5,
            angClosed: 5,
            angOpen: 25,
            box: { x: W / 2 - 9, y: 2, w: 18, h: 13 },
        };
    }

    _initParameters(config) {
        this.label   = config.label || 'KP1';
        this.sub     = config.sub   || '';                 // 主 / 从 下标
        this.mode    = (String(config.mode || 'low').toLowerCase() === 'high') ? 'high' : 'low';
        this.low     = config.low  !== undefined ? parseFloat(config.low)  : 2.5;
        this.high    = config.high !== undefined ? parseFloat(config.high) : 3.0;
        this.source  = config.source  || 'air';
        this.channel = config.channel || 'air';

        this.value = 0;
        this._closed = (this.mode === 'low') ? false : true;
        this._dir = (this.mode === 'low') ? 1 : 1;
        this._bladeAng = this._targetAng();
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
        this._poll();
        this._bladeAng = this._targetAng();
        this._blade.rotation(this._bladeAng);
        this._updateStem();
    }

    _targetAng() {
        const G = this.G;
        const a = this._closed ? G.angClosed : G.angOpen;
        return a * (this._dir || 1);
    }

    /** 屏幕坐标位移 → 组件局部坐标（兼容 rotation） */
    _shiftLocal(sx, sy) {
        const rot = ((this.group && this.group.rotation()) || 0) * Math.PI / 180;
        return { x: sx * Math.cos(rot) + sy * Math.sin(rot), y: -sx * Math.sin(rot) + sy * Math.cos(rot) };
    }

    _drawStaticParts() {
        const g = this._staticGroup;
        const G = this.G;
        const C = '#e03030';

        g.add(new Konva.Line({ points: [2, G.cy, G.leftX, G.cy], stroke: C, strokeWidth: 2 }));
        g.add(new Konva.Line({ points: [G.rightX, G.cy, this.W - 2, G.cy], stroke: C, strokeWidth: 2 }));
        g.add(new Konva.Circle({ x: G.leftX, y: G.cy, radius: 4, fill: C, stroke: '#908030', strokeWidth: 0.8 }));
        g.add(new Konva.Circle({ x: G.rightX, y: G.cy, radius: 4, fill: C, stroke: '#908030', strokeWidth: 0.8 }));
        this._terminal(2, G.cy);
        this._terminal(this.W - 2, G.cy);

        // 位号 + 主/从 下标
        const cx = this.W / 2;
        g.add(new Konva.Text({
            x: cx - 26, y: this.H - 40, text: this.label, fontSize: 15, fontStyle: 'bold',
            fontFamily: 'Times New Roman', fill: '#333333', listening: false,
        }));
        if (this.sub) {
            // 竖置（rotation 90）时局部 +x = 屏幕向下：位号下方的「主 / 从」再下移 15 px
            g.add(new Konva.Text({
                x: cx + 27, y: this.H - 34, text: this.sub, fontSize: 14, fontStyle: 'bold',
                fontFamily: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Times New Roman, serif',
                fill: '#333333', listening: false,
            }));
        }
        // 整定值
        const _so = this._shiftLocal(0, this._setDy);
        g.add(new Konva.Text({
            x: 0 + _so.x, y: this.H - 20 + _so.y, width: this.W, text: `${this.low}~${this.high} MPa`,
            fontSize: 11, fill: '#5b6b78', align: 'center', listening: false,
        }));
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

    _createDynamicNodes() {
        const G = this.G;

        this._blade = new Konva.Group({ x: G.rightX, y: G.cy, rotation: this._bladeAng });
        this._blade.add(new Konva.Line({
            points: [0, 0, -G.bladeLen, 0], stroke: '#e03030', strokeWidth: 2.5, lineCap: 'round',
        }));
        this._blade.add(new Konva.Arc({
            x: -G.bladeLen, y: 0, innerRadius: 0, outerRadius: G.contactR,
            angle: 180, rotation: 0, fill: '#e8c86a', stroke: '#e03030', strokeWidth: 1.5,
        }));
        this._dynamicGroup.add(this._blade);

        this._dynamicGroup.add(new Konva.Rect({
            x: G.box.x, y: G.box.y, width: G.box.w, height: G.box.h,
            fill: '#ffffff', stroke: '#e03030', strokeWidth: 2,
        }));
        this._stem = new Konva.Line({ points: [0, 0, 0, 0], stroke: '#e03030', strokeWidth: 2 });
        this._dynamicGroup.add(this._stem);
        this._updateStem();

        // 实测压力（便于观察动作点）
        const _po = this._shiftLocal(0, this._pressDy);
        this._pText = new Konva.Text({
            x: 0 + _po.x, y: -13 + _po.y, width: this.W, text: '0.00 MPa', fontSize: 11.5,
            fill: '#1b6fa8', align: 'center', listening: false,
        });
        this._dynamicGroup.add(this._pText);
    }

    _midY() {
        const G = this.G;
        const rad = this._bladeAng * Math.PI / 180;
        return G.cy + (G.bladeLen / 2) * Math.sin(rad) * -1;
    }

    _updateStem() {
        const G = this.G;
        const cx = this.W / 2;
        this._stem.points([cx, G.box.y + G.box.h, cx, this._midY()]);
    }

    _bindInteraction() {
        this.addClickablePart('contact', 0, 0, this.W, this.H);
    }

    tick(dt) {
        dt = dt || 1 / 20;
        this._poll();

        const target = this._targetAng();
        if (Math.abs(target - this._bladeAng) > 0.2) {
            this._bladeAng += (target - this._bladeAng) * Math.min(1, dt * 14);
            this._blade.rotation(this._bladeAng);
            this._updateStem();
        }
        this.markDirty();
        this._refreshIfDirty();
    }

    _poll() {
        const src = (this.sys && this.sys.comps) ? this.sys.comps[this.source] : null;
        let p = 0;
        if (src) {
            if (this.channel === 'oil1' || this.channel === 'oil2') {
                const idx = this.channel === 'oil2' ? 1 : 0;
                p = (typeof src.getOilPressureOf === 'function') ? src.getOilPressureOf(idx)
                    : (typeof src.getPressure === 'function' ? src.getPressure('oil') : 0);
            } else if (typeof src.getPressure === 'function') {
                p = src.getPressure(this.channel);
            }
        }
        this.value = p;

        if (this.mode === 'low') {
            if (p <= this.low) this._closed = true;
            else if (p >= this.high) this._closed = false;
        } else {
            if (p >= this.high) this._closed = true;
            else if (p <= this.low) this._closed = false;
        }
        if (this._pText) {
            this._pText.text(`${p.toFixed(2)} MPa`);
            this._pText.fill(this._closed ? '#1e8449' : '#c0392b');
        }
    }

    isClosed()  { return this._closed; }
    getValue_() { return this.value; }
    getMode()   { return this.mode; }

    getConfigFields() {
        return [
            { label: '位号', key: 'label', type: 'text', get: (c) => c.label },
            { label: '下标（主/从）', key: 'sub', type: 'text' },
            {
                label: '动作方式', key: 'mode', type: 'select', get: (c) => c.mode,
                options: [
                    { label: '低压闭合 / 高压断开（KP1）', value: 'low' },
                    { label: '高压闭合 / 低压断开（KP3）', value: 'high' },
                ],
            },
            { label: '下限 (MPa)', key: 'low', type: 'number', get: (c) => c.low },
            { label: '上限 (MPa)', key: 'high', type: 'number', get: (c) => c.high },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.sub !== undefined) this.sub = cfg.sub;
        if (cfg.mode !== undefined) {
            const m = (String(cfg.mode).toLowerCase() === 'high') ? 'high' : 'low';
            if (m !== this.mode) {
                this.mode = m;
                this._staticGroup.destroyChildren();
                this._drawStaticParts();
            }
        }
        if (cfg.low !== undefined) this.low = parseFloat(cfg.low);
        if (cfg.high !== undefined) this.high = parseFloat(cfg.high);
        this.config = { ...this.config, ...cfg };
        this._poll();
        this.markDirty();
        this._refreshIfDirty(true);
    }
}

export default AirPressSwitch;
