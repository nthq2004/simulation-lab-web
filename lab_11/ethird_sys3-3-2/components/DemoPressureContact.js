import { BaseComponent } from './BaseComponent.js';

/**
 * DemoPressureContact — 控制回路里的压力继电器触头（原理图风格）
 *
 * 只画一只触头（常开或常闭），上方标位号（KPL1 / KPL2），触头下方为压力继电器的
 * 执行元件（竖杆 + 方框），符号与教材图一致。
 *
 * 触头状态由 `sys.pressModel`（压力给定模型，见 PressureSimulator）决定：
 *   `sense: 'high'`（默认）：压力 **高于** 整定值 → 动作
 *   `sense: 'low'`         ：压力 **低于** 整定值 → 动作
 *   常开触头（NO）：动作时闭合；常闭触头（NC）：动作时断开
 *
 * ── 电路模型 ───────────────────────────────────────────────
 *   type = 'kp_contact'（CircuitTopology 按 `_closed` 短接 l/r）
 *
 * ── 端口 ───────────────────────────────────────────────────
 *   l / r —— 触头两端
 *
 * ── 可配置参数 ─────────────────────────────────────────────
 *   label : 位号（默认 'KPL'）
 *   kind  : 'NO' | 'NC'
 *   sense : 'high' | 'low'（动作方向，默认 'high' = 压力高闭合）
 */
export class DemoPressureContact extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width = Math.max(96, config.width || 118);
        this.height = Math.max(76, config.height || 84);

        this.type = 'kp_contact';
        this.special = 'KPL';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            label: this.label,
            kind: this._kind,
            sense: this._sense,
            channel: this._channel,
        };

        this.addPort(2, this._cy, 'l', 'wire');
        this.addPort(this.width - 2, this._cy, 'r', 'wire', 'p');
    }

    _recalcGeometry() {
        const W = this.width, H = this.height;
        this._cy = Math.round(H * 0.52);
        this._contactR = 4.6;
        const gap = (W - 40) * 0.62;
        this._leftX = (W - gap) / 2;
        this._rightX = (W + gap) / 2;      // 转轴侧
    }

    _initParameters(config) {
        this.label = config.label || 'KPL';
        this._kind = config.kind === 'NC' ? 'NC' : 'NO';
        this._sense = config.sense === 'low' ? 'low' : 'high';
        this._channel = (config.channel === 2) ? 2 : 1;      // 测压点：1=泵1出口，2=泵2出口
        this._actuated = false;
        this._closed = this._kind === 'NC';
        this._angClosed = this._kind === 'NC' ? 4 : 0;
        this._curAng = this._closed ? this._angClosed : -28;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._syncFromModel();
    }

    _drawStaticParts() {
        const { _cy, _leftX, _rightX, _contactR: R } = this;

        // 左右引线
        this._staticGroup.add(new Konva.Line({
            points: [2, _cy, _leftX, _cy], stroke: '#111111', strokeWidth: 2.2,
        }));
        this._staticGroup.add(new Konva.Line({
            points: [_rightX, _cy, this.width - 2, _cy], stroke: '#111111', strokeWidth: 2.2,
        }));
        // 静触点（左）与转轴（右）
        this._staticGroup.add(new Konva.Circle({ x: _leftX, y: _cy, radius: R, fill: '#111111' }));
        this._staticGroup.add(new Konva.Circle({ x: _rightX, y: _cy, radius: R, fill: '#111111' }));

        // 执行元件：触头下方的方框（压力继电器）；连到动触臂中间的那根线在动态层
        const cx = this.width / 2;
        this._rectTop = { x: cx, y: _cy + 20 };
        this._staticGroup.add(new Konva.Rect({
            x: cx - 11, y: _cy + 20, width: 22, height: 14,
            stroke: '#111111', strokeWidth: 1.8, fill: 'rgba(0,0,0,0)',
        }));

        // 位号
        this._staticGroup.add(new Konva.Text({
            x: 0, y: 2, width: this.width, align: 'center',
            text: this.label, fontSize: 14, fontStyle: 'bold', fill: '#111111',
        }));
    }

    _createDynamicNodes() {
        const { _rightX, _cy } = this;
        this._blade = new Konva.Group({
            x: _rightX, y: _cy, rotation: this._curAng,
        });
        const len = Math.abs(_rightX - this._leftX);
        this._blade.add(new Konva.Line({
            points: [0, 0, -len, 0], stroke: '#111111', strokeWidth: 3, lineCap: 'round',
        }));
        this._blade.add(new Konva.Circle({ x: -len, y: 0, radius: 3, fill: '#111111' }));
        this._dynamicGroup.add(this._blade);

        // 执行元件连到动触臂中间：随触臂角度实时延长/缩短（不冒出触臂上方）
        this._bladeLen = len;
        this._stem = new Konva.Line({
            points: [this._rectTop.x, this._rectTop.y, this._rectTop.x, this._rectTop.y],
            stroke: '#111111', strokeWidth: 1.8, lineCap: 'round',
        });
        this._dynamicGroup.add(this._stem);
        this._updateStem();
    }

    /** 动触臂在 x = cx 处的 y（组件坐标）：触臂随角度转动，交点随之上下移动 */
    _bladeYAt(x) {
        const rad = this._curAng * Math.PI / 180;
        const dx = -this._bladeLen * Math.cos(rad);
        if (Math.abs(dx) < 1e-6) return this._cy;
        const t = (x - this._rightX) / dx;
        return this._cy + t * (-this._bladeLen * Math.sin(rad));
    }

    /** 刷新「方框 ↔ 动触臂」的连线：**始终保持竖直**，只改变长度 */
    _updateStem() {
        if (!this._stem) return;
        const cx = this._rectTop.x;
        const yBlade = this._bladeYAt(cx);
        const y1 = Math.min(yBlade, this._rectTop.y);
        const y2 = Math.max(yBlade, this._rectTop.y);
        this._stem.points([cx, y1, cx, y2]);
    }

    _syncFromModel() {
        const ms = this.sys && this.sys.pressModels;
        const m = (ms && ms[this._channel]) || (this.sys && this.sys.pressModel) || { value: 0.45, setpoint: 0.30 };
        this._value = m.value;
        this._setpoint = m.setpoint;
        const act = this._sense === 'low'
            ? m.value < m.setpoint
            : m.value > m.setpoint;
        this._actuated = act;
        const closed = (this._kind === 'NC') ? !act : act;
        if (closed !== this._closed) {
            this._closed = closed;
            const ang = closed ? this._angClosed : -28;
            if (this._blade) {
                this._curAng = ang;
                this._blade.rotation(ang);
                this._updateStem();
            }
            this.markDirty();
            this._refreshIfDirty();
        }
    }

    tick() {
        this._syncFromModel();
    }

    isClosed() { return this._closed; }
    isActuated() { return this._actuated; }

    getConfigFields() {
        return [
            { label: '位号', key: 'label', type: 'text' },
            { label: '触头类型（NO/NC）', key: 'kind', type: 'text' },
            { label: '动作方向（high=压力高，low=压力低）', key: 'sense', type: 'text' },
            { label: '测压点通道（1=泵1出口，2=泵2出口）', key: 'channel', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.kind !== undefined) this._kind = cfg.kind === 'NC' ? 'NC' : 'NO';
        if (cfg.sense !== undefined) this._sense = cfg.sense === 'low' ? 'low' : 'high';
        if (cfg.channel !== undefined) this._channel = (parseInt(cfg.channel) === 2) ? 2 : 1;
        this._staticGroup.destroyChildren();
        this._drawStaticParts();
        this._forceCacheFlush(true);
        this._syncFromModel();
        this.config = { ...this.config, ...cfg };
    }
}
