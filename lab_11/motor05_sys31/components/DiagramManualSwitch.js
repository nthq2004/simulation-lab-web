import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramManualSwitch —— 手动开关（单刀，**纯电路符号**）
 * ═══════════════════════════════════════════════════════════════════════════
 *  画法照教材中的手动开关符号（与「起动 / 停止按钮」同一套字号线宽，同为 100 × 80）：
 *
 *        l ─────○╱─────────── r
 *
 *  · **断开**（默认）：刀片以左端铰点为轴抬起约 26°，右静触点悬空；
 *  · **闭合**：刀片落平、端部动触点压在右静触点上，两只触点填充绿色；
 *  · 点击符号任意处即分 / 合（再点一次还原）。符号上不画合 / 分状态文字。
 *
 *  ── 端口（2 个）──
 *    l —— 左端子（01）；r —— 右端子（02）
 *
 *  ── 电气行为 ──
 *    type = 'switch'，由 `tools/CircuitTopology.js` 的 `switch` 分支处理：
 *    闭合（isOn = true）时 l 与 r 短接（理想开关，无压降）；断开时两端口开路。
 *    未接线时符号照常显示，不影响其它回路。
 *
 *  部件 id：`switch`（整只符号，供工作流 find / 自动演示点击定位）
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class DiagramManualSwitch extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = Math.max(80,  config.width  || 100);   // 与起动 / 停止按钮同宽
        this.H = Math.max(70,  config.height || 80);    // 与起动 / 停止按钮同高
        this.width  = this.W;
        this.height = this.H;

        this.type    = 'switch';
        this.special = 'MANUAL-SW';
        this.cache   = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = { id: this.id, label: this.label, isOn: this._isOn };

        this.addPort(2, this._cy, 'l', 'wire');
        this.addPort(this.W - 2, this._cy, 'r', 'wire', 'p');
    }

    // ═══════════════════════════════════════════════════════════
    // 几何：所有坐标集中在 G 表（改版面只改这里）
    // ═══════════════════════════════════════════════════════════
    _recalcGeometry() {
        const W = this.W, H = this.H;
        const cy = Math.round(H / 2 - 10);          // 接触线（与起动 / 停止按钮的触头同一高度）
        const leftX  = Math.round(W * 0.28);        // 左转轴（刀片铰点）
        const rightX = Math.round(W * 0.72);        // 右静触点

        this._cy = cy;
        this.G = {
            cy, leftX, rightX,
            bladeLen: rightX - leftX,       // 刀片长度（两触点间距）
            closeAng: 0,                    // 闭合：刀片水平
            openAng: -26,                   // 断开：刀片抬起
            dotR: 4.5,                      // 触点小圆半径
        };
    }

    _initParameters(config) {
        this.label = config.label || 'QS';
        this._isOn = config.isOn !== undefined ? !!parseInt(config.isOn) : false;   // 默认断开
        this._bladeAng = this._isOn ? this.G.closeAng : this.G.openAng;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    // ═══════════════════════════════════════════════════════════
    // 静态绘制：左右引线 + 端子 + 铰点 + 位号
    // ═══════════════════════════════════════════════════════════
    _drawStaticParts() {
        const g = this._staticGroup;
        const G = this.G;
        const C = '#111111';

        // 左端子 → 铰点；右静触点 → 右端子
        g.add(new Konva.Line({ points: [2, G.cy, G.leftX, G.cy], stroke: C, strokeWidth: 3, lineCap: 'round' }));
        g.add(new Konva.Line({ points: [G.rightX, G.cy, this.W - 2, G.cy], stroke: C, strokeWidth: 3, lineCap: 'round' }));

        // 铰点（刀片转轴）
        g.add(new Konva.Circle({ x: G.leftX, y: G.cy, radius: 3.2, fill: C }));

        // 端子（金色圆点，与起动 / 停止按钮同款）
        this._terminal(2, G.cy);
        this._terminal(this.W - 2, G.cy);

        // 位号（左上角）
        this._labelText = new Konva.Text({
            x: 4, y: 8,
            text: this.label,
            fontSize: 14, fontStyle: 'bold', fontFamily: 'Microsoft YaHei',
            fill: '#333333',
        });
        g.add(this._labelText);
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

    // ═══════════════════════════════════════════════════════════
    // 动态：右静触点 + 刀片（端部动触点）
    // ═══════════════════════════════════════════════════════════
    _createDynamicNodes() {
        const G = this.G;

        // 右静触点
        this._fixedDot = new Konva.Circle({
            x: G.rightX, y: G.cy, radius: G.dotR,
            fill: '#ffffff', stroke: '#111111', strokeWidth: 3,
        });
        this._dynamicGroup.add(this._fixedDot);

        // 刀片组（绕左铰点旋转）
        this._blade = new Konva.Group({ x: G.leftX, y: G.cy, rotation: this._bladeAng });
        this._bladeLine = new Konva.Line({
            points: [0, 0, G.bladeLen, 0],
            stroke: '#c0392b', strokeWidth: 3.4, lineCap: 'round',
        });
        this._blade.add(this._bladeLine);

        // 端部动触点（与右静触点重合时即为“闭合”）
        this._tipDot = new Konva.Circle({
            x: G.bladeLen, y: 0, radius: G.dotR,
            fill: '#ffffff', stroke: '#c0392b', strokeWidth: 3,
        });
        this._blade.add(this._tipDot);

        this._dynamicGroup.add(this._blade);

        this._applyLook();
    }

    /** 触点着色：闭合时两只触点填绿，断开时白色 */
    _applyLook() {
        const on = this._isOn;
        const GREEN = '#2ecc40';
        const DARK  = '#1a6b2a';
        if (!this._fixedDot) return;
        this._fixedDot.fill(on ? GREEN : '#ffffff');
        this._fixedDot.stroke(on ? DARK : '#111111');
        this._tipDot.fill(on ? GREEN : '#ffffff');
        this._tipDot.stroke(on ? DARK : '#c0392b');
    }

    _bindInteraction() {
        // 命中区只覆盖符号本体（引线 + 刀片摆动范围 + 触点），
        // 不铺满整块，避免整只符号上盖一层淡绿底，也便于自动演示箭头指向刀片中心。
        const G = this.G;
        const hit = this.addClickablePart('switch', 20, 2, 60, 36);
        if (hit) hit.on('click tap', (e) => { e.cancelBubble = true; this.toggle(); });
    }

    // ═══════════════════════════════════════════════════════════
    // 主循环（刀片角度插值）
    // ═══════════════════════════════════════════════════════════
    tick(dt) {
        dt = dt || 1 / 20;
        const target = this._isOn ? this.G.closeAng : this.G.openAng;
        if (Math.abs(target - this._bladeAng) > 0.2) {
            this._bladeAng += (target - this._bladeAng) * Math.min(1, dt * 16);
            this._blade.rotation(this._bladeAng);
        }
        this.markDirty();
        this._refreshIfDirty();
    }

    // ═══════════════════════════════════════════════════════════
    // 公开 API
    // ═══════════════════════════════════════════════════════════
    get isOn() { return this._isOn; }
    set isOn(v) { this.setSwitch(!!v); }

    isClosed() { return this._isOn; }

    /** 设定分 / 合状态（不做动画判定，闭锁值立即生效） */
    setSwitch(on) {
        const next = !!on;
        if (next === this._isOn) return this._isOn;
        this._isOn = next;
        this.config = { ...this.config, isOn: next };
        this._applyLook();
        this.markDirty();
        this._refreshIfDirty(true);
        return this._isOn;
    }

    toggle()  { return this.setSwitch(!this._isOn); }
    close()   { return this.setSwitch(true); }
    open()    { return this.setSwitch(false); }

    /** 供电路求解：闭合近似 0Ω（拓扑已短接），断开按高阻处理 */
    getValue() { return this._isOn ? 0.01 : 1e9; }

    getConfigFields() {
        return [
            { label: '位号/名称', key: 'label', type: 'text', get: c => c.label },
            { label: '初始状态（1=合，0=分）', key: 'isOn', type: 'number', get: c => (c._isOn ? 1 : 0) },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) {
            this.label = String(cfg.label);
            if (this._labelText) this._labelText.text(this.label);
        }
        if (cfg.isOn !== undefined) this.setSwitch(!!parseInt(cfg.isOn));
        this.config = Object.assign({}, this.config, { label: this.label, isOn: this._isOn });
        this.markDirty();
        this._refreshIfDirty(true);
    }
}

export default DiagramManualSwitch;
