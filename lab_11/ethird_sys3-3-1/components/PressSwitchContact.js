import { BaseComponent } from './BaseComponent.js';

/**
 * PressSwitchContact —— 压力继电器 KP 的单个触头（电路符号）
 * ═══════════════════════════════════════════════════════════════════════════
 *  同一个压力继电器 KP（装在水柜柜顶）的两个触头，在电路里各画一只：
 *
 *    kind = 'NC'（KP_H，**常闭**）：水位不超过上限时闭合，**超过上限断开**（停泵信号）
 *    kind = 'NO'（KP_L，**常开**）：水位**低于下限时闭合**（启泵信号），否则断开
 *
 *  上、下限之间：KP_H 闭合、KP_L 断开 —— 这一段就是双位控制的切换差（保持原状态）。
 *
 *  符号画法与「停止按钮」相同（左右接线端 + 静触点 + 斜置动触臂 + 端部动触点小半圆），
 *  但**没有下方的按钮帽**，而是在**动触臂中心往上带一个小矩形**（压力继电器执行元件，
 *  由竖杆连着触臂）。触头闭合时动触点压在左静触点上，断开时触臂被顶起。
 *
 *  ── 端口 ──   l（左）、r（右）
 *  ── 联动 ──   sourceTank 指向水柜组件，读取水位与上/下限
 *  ── 电气 ──   `tools/CircuitTopology.js` 的 `kp_contact` 分支：闭合时 l 与 r 短接
 *  ── 部件 ──   `contact`
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class PressSwitchContact extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = Math.max(80,  config.width  || 100);
        this.H = Math.max(78,  config.height || 90);
        this.width  = this.W;
        this.height = this.H;

        this.type  = 'kp_contact';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            label: this.label,
            kind: this.kind,
            sourceTank: this.sourceTank,
        };

        this.addPort(2, this.G.cy, 'l', 'wire');
        this.addPort(this.W - 2, this.G.cy, 'r', 'wire', 'p');
    }

    // ═══════════════════════════════════════════════════════════
    // 几何（照「停止按钮」符号）
    // ═══════════════════════════════════════════════════════════
    _recalcGeometry() {
        const W = this.W, H = this.H;
        const gap = (W - 40) * 2 / 3;          // 左右静触点间距（与起动/停止按钮同宽）
        const cy  = H / 2 - 12;                // 触臂高度（引线加倍后整体下移）
        const leftX  = (W - gap) / 2;
        const rightX = (W + gap) / 2;

        this.G = {
            cy, leftX, rightX,
            bladeLen: rightX - leftX,
            contactR: 5,
            angClosed: 5,                      // 闭合：触臂基本水平压在左静触点上
            angOpen: 25,                       // 断开：触臂被顶起
            box: { x: W / 2 - 9, y: 2, w: 18, h: 13 },        // 执行元件小矩形（引线长度 = 2×原值）
        };
    }

    _initParameters(config) {
        this.kind = (String(config.kind || 'NC').toUpperCase() === 'NO') ? 'NO' : 'NC';
        this.label = config.label || 'KP';
        this.sourceTank = config.sourceTank || 'tank';

        this.level = 50;
        this.lowLimit = 30;
        this.highLimit = 70;

        // 常闭照「停止按钮」画（动触点在上、压在静触点上）；
        // 常开照「起动按钮」画（动觸点在下方，闭合时向上抬起压住静触点）
        this._dir = (this.kind === 'NO') ? -1 : 1;
        this._closed = this.kind === 'NC';     // 常闭默认闭合
        this._bladeAng = this._targetAng();
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
        this._poll();
    }

    /** 下标：常闭 H、常开 L */
    _sub() { return this.kind === 'NC' ? 'H' : 'L'; }

    /** 当前应停的刀臂角度（常开取负，动触点在下方） */
    _targetAng() {
        const G = this.G;
        const a = this._closed ? G.angClosed : G.angOpen;
        return a * (this._dir || 1);
    }

    // ═══════════════════════════════════════════════════════════
    // 静态绘制（左右接线端 + 静触点 + 标注）
    // ═══════════════════════════════════════════════════════════
    _drawStaticParts() {
        const g = this._staticGroup;
        const G = this.G;
        const C = '#e03030';                   // 与按钮符号同色系

        // 左端子 → 左静触点；右端子 → 右静触点
        g.add(new Konva.Line({ points: [2, G.cy, G.leftX, G.cy], stroke: C, strokeWidth: 2 }));
        g.add(new Konva.Line({ points: [G.rightX, G.cy, this.W - 2, G.cy], stroke: C, strokeWidth: 2 }));
        g.add(new Konva.Circle({ x: G.leftX, y: G.cy, radius: 4, fill: C, stroke: '#908030', strokeWidth: 0.8 }));
        g.add(new Konva.Circle({ x: G.rightX, y: G.cy, radius: 4, fill: C, stroke: '#908030', strokeWidth: 0.8 }));

        // 端子圆点
        this._terminal(2, G.cy);
        this._terminal(this.W - 2, G.cy);

        // 标注 KP + 下标 H / L
        const cx = this.W / 2;
        g.add(new Konva.Text({
            x: cx - 22, y: this.H - 28, text: this.label, fontSize: 16, fontStyle: 'bold',
            fontFamily: 'Times New Roman', fill: '#333333',
        }));
        g.add(new Konva.Text({
            x: cx + (this.label.length > 2 ? 12 : 2), y: this.H - 21, text: this._sub(),
            fontSize: 11, fontStyle: 'bold', fontFamily: 'Times New Roman', fill: '#333333',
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

    // ═══════════════════════════════════════════════════════════
    // 动态：执行元件小矩形 + 竖杆 + 动触臂
    // ═══════════════════════════════════════════════════════════
    _createDynamicNodes() {
        const G = this.G;

        // 动触臂（绕右静触点旋转）
        this._blade = new Konva.Group({ x: G.rightX, y: G.cy, rotation: this._bladeAng });
        this._blade.add(new Konva.Line({
            points: [0, 0, -G.bladeLen, 0],
            stroke: '#e03030', strokeWidth: 2.5, lineCap: 'round',
        }));
        // 端部动触点小半圆（常闭朝上、常开朝下，与停止/起动按钮一致）
        this._blade.add(new Konva.Arc({
            x: -G.bladeLen, y: 0,
            innerRadius: 0, outerRadius: G.contactR,
            angle: 180, rotation: (this._dir < 0) ? 180 : 0,
            fill: '#e8c86a', stroke: '#e03030', strokeWidth: 1.5,
        }));
        this._dynamicGroup.add(this._blade);

        // 执行元件小矩形（动触臂中心上方）
        this._dynamicGroup.add(new Konva.Rect({
            x: G.box.x, y: G.box.y, width: G.box.w, height: G.box.h,
            fill: '#ffffff', stroke: '#e03030', strokeWidth: 2,
        }));

        // 竖杆：自矩形底边接到动触臂中点（长度随触臂角度实时变化）
        this._stem = new Konva.Line({ points: [0, 0, 0, 0], stroke: '#e03030', strokeWidth: 2 });
        this._dynamicGroup.add(this._stem);
        this._updateStem();
    }

    /** 动触臂中点的世界 y（按当前转角计算） */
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

    // ═══════════════════════════════════════════════════════════
    // 主循环
    // ═══════════════════════════════════════════════════════════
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
        const tank = this.sys && this.sys.comps ? this.sys.comps[this.sourceTank] : null;
        if (tank) {
            if (typeof tank.getLevel === 'function') this.level = tank.getLevel();
            if (typeof tank.getLowLimit === 'function') this.lowLimit = tank.getLowLimit();
            if (typeof tank.getHighLimit === 'function') this.highLimit = tank.getHighLimit();
        }
        this._closed = (this.kind === 'NC')
            ? this.level <= this.highLimit + 1e-9      // 常闭：不超过上限即闭合
            : this.level < this.lowLimit;              // 常开：低于下限才闭合
    }

    // ═══════════════════════════════════════════════════════════
    // 公开 API
    // ═══════════════════════════════════════════════════════════
    isClosed() { return this._closed; }
    getKind()  { return this.kind; }
    getLevel() { return this.level; }

    getConfigFields() {
        return [
            { label: '位号/名称', key: 'label', type: 'text', get: c => c.label },
            {
                label: '触头型式', key: 'kind', type: 'select', get: c => c.kind,
                options: [
                    { label: '常闭 NC（水位超上限断开）', value: 'NC' },
                    { label: '常开 NO（水位低于下限闭合）', value: 'NO' },
                ],
            },
            { label: '联动水柜 id', key: 'sourceTank', type: 'text', get: c => c.sourceTank },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.kind !== undefined) {
            const k = (String(cfg.kind).toUpperCase() === 'NO') ? 'NO' : 'NC';
            if (k !== this.kind) {
                this.kind = k;
                this._staticGroup.destroyChildren();
                this._drawStaticParts();
            }
        }
        if (cfg.sourceTank !== undefined) this.sourceTank = cfg.sourceTank;
        this.config = Object.assign({}, this.config, { label: this.label, kind: this.kind, sourceTank: this.sourceTank });
        this._poll();
        this.markDirty();
        this._refreshIfDirty(true);
    }
}

export default PressSwitchContact;
