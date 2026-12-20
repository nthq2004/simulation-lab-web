import { BaseComponent } from '../components/BaseComponent.js';
import { ContactorDevice } from './ContactorDevice.js';

export class AuxNOContact extends BaseComponent {
    static DeviceClass = ContactorDevice;

    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(80, config.width  || 100);
        this.height = Math.max(60, config.height || 80);

        this.type  = 'ContactorDevice';
        this.special = 'nocontact';
        this.cache = 'fixed';

        this._isClosed = false;
        this._curBladeAng = -22.5;

        // span：端子跨距（可选，默认 = width）。用于需要"长引线"绕过若干触点的并联（自锁）支路。
        // 触头符号（两静触点 + 刀臂）按 span 等比展开，因此整条支路看起来就是一只标准常开触头。
        // ⚠ 必须在 _recalcGeometry() / _init() 之前确定。
        this._span = (config.span && parseFloat(config.span) > this.width)
            ? parseFloat(config.span) : this.width;

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        // limit: 'A' | 'B' —— 行程（限位）开关触点：不绑定接触器设备，
        //        由小车组件的限位开关状态驱动（见 CarriageControl.isPressed）
        this.config = {
            deviceid: config.limit ? null : (config.deviceid || 'KM'),
            limit:    config.limit || null,
            label:    config.label || null,
            labelShift: config.labelShift,
        };

        this.addPort(2, this.height / 2 - 10, 'com', 'wire');
        this.addPort(this._span - 2, this.height / 2 - 10, 'no', 'wire', 'p');
    }

    _recalcGeometry() {
        const H = this.height;
        const W = Math.max(this.width, this._span || this.width);   // 有效跨距
        this._spanW = W;
        this._cx = W / 2;
        // 左右静触点间距缩至原 2/3（span 生效时整只触头随跨距等比展开）
        const _gap = (W - 40) * 2 / 3;
        this._leftX = (W - _gap) / 2;
        this._rightX = (W + _gap) / 2;
        this._pivotY = H / 2 - 10;
        this._contactR = 5;  // 触点半径
    }

    _initParameters(config) {}


    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
    }

    _drawStaticParts() {
        const W = this.width, H = this.height;
        const cy = this._pivotY;
        const color = '#888';
        const devId = this.config.label || this.config.deviceid || 'KM';

        // 左端子 → 左静触头
        this._staticGroup.add(new Konva.Line({
            points: [2, cy, this._leftX, cy],
            stroke: color, strokeWidth: 2,
        }));

        // 右端子 → 右静触头（span 生效时右引线加长到 span-2）
        this._staticGroup.add(new Konva.Line({
            points: [this._rightX, cy, (this._span || W) - 2, cy],
            stroke: color, strokeWidth: 2,
        }));

        // 左静触头（小圆点）
        this._staticGroup.add(new Konva.Circle({
            x: this._leftX, y: cy, radius: 4,
            fill: color, stroke: '#908030', strokeWidth: 0.8,
        }));

        // 右静触头（小圆点）
        this._staticGroup.add(new Konva.Circle({
            x: this._rightX, y: cy, radius: 4,
            fill: color, stroke: '#908030', strokeWidth: 0.8,
        }));

        // 端子圆点
        this._drawTerminal(2, cy, color);
        this._drawTerminal((this._span || W) - 2, cy, color);

        // 标签
        const lbl = new Konva.Text({
            x: 0, y: -2, width: W,
            text: devId , fontSize: 14, fill: '#333', align: 'center',fontStyle:'bold',
        });
        const _rot = (this.group && typeof this.group.rotation === 'function') ? this.group.rotation() : 0;
        if (_rot) {
            lbl.offsetX(W / 2);
            lbl.offsetY(8);
            lbl.x(W / 2);
            lbl.y(-2 + 9);
            lbl.rotation(-_rot);
        }
        this._staticGroup.add(lbl);
    }

    _drawTerminal(x, y, color) {
        this._staticGroup.add(new Konva.Circle({
            x, y, radius: 4,
            fillLinearGradientStartPoint: { x: -4, y: -4 },
            fillLinearGradientEndPoint:   { x: 4, y: 4 },
            fillLinearGradientColorStops: [0, '#d8c870', 0.5, '#f0e090', 1, '#b8a858'],
            stroke: '#908030', strokeWidth: 1,
        }));
    }

    _createDynamicNodes() {
        // 旋转触点臂（围绕右端子旋转）
        this._bladeGroup = new Konva.Group({
            x: this._rightX,
            y: this._pivotY,
            rotation: this._curBladeAng,
        });

        // 刀片线
        this._bladeGroup.add(new Konva.Line({
            points: [0, 0, -(this._rightX - this._leftX), 0],
            stroke: '#e03030', strokeWidth: 2.5, lineCap: 'round',
        }));

        // 动触点小半圆（面向左侧静触点）
        this._bladeGroup.add(new Konva.Arc({
            x: -(this._rightX - this._leftX), y: 0,
            innerRadius: 0, outerRadius: this._contactR,
            angle: 180, rotation: 180,
            fill: '#e8c86a', stroke: '#e03030', strokeWidth: 1.5,
        }));

        // 限位（行程）开关符号：动触臂上的小三角 —— 一条边与动触臂重合、另一条边垂直于动触臂
        if (this.config && this.config.limit) {
            const d = (this._rightX - this._leftX) * 0.45;
            this._bladeGroup.add(new Konva.Line({
                points: [0, 0, -d, 0, -d, 18],
                closed: true,
                stroke: '#e03030', strokeWidth: 2,
                fill: 'rgba(0,0,0,0)',
                lineJoin: 'round',
            }));
        }

        this._dynamicGroup.add(this._bladeGroup);
    }

    getValue() {
        return this._isClosed ? 0.01 : 10000000;
    }

    tick(dt) {
        const pickup = this._limitClosed();
        const targetAng = pickup ? -5 : -22.5;

        if (Math.abs(this._curBladeAng - targetAng) > 0.5) {
            const diff = targetAng - this._curBladeAng;
            // 行程开关触头动作要"快"（限位一碰即动作），辅助触头保持原有缓动
            const rate = (this.config && this.config.limit) ? 0.7 : 0.30;
            this._curBladeAng += diff * rate;
            if (Math.abs(this._curBladeAng - targetAng) < 0.5) {
                this._curBladeAng = targetAng;
            }
            this._bladeGroup.rotation(this._curBladeAng);
        }

        this._isClosed = Math.abs(this._curBladeAng) - 5<2;

        this.markDirty();
        this._refreshIfDirty();
    }

    /**
     * 触点是否被驱动：
     *  · 普通辅助触点 —— 由所绑定的接触器（deviceRef）是否吸合决定；
     *  · 行程（限位）开关触点 —— 由小车组件的限位开关动作状态决定（动作 → 常开闭合）。
     */
    _limitClosed() {
        if (this.config && this.config.limit) {
            const cc = this.sys && this.sys.comps ? this.sys.comps['carriage'] : null;
            return !!(cc && typeof cc.isPressed === 'function' && cc.isPressed(this.config.limit));
        }
        return this.deviceRef ? this.deviceRef.getContactClosed() : false;
    }

    getConfigFields() { return []; }

    onConfigUpdate(cfg) {
        this.config = { ...this.config, ...cfg };
        this._staticGroup.destroyChildren();
        this._dynamicGroup.destroyChildren();
        this._drawStaticParts();
        this._createDynamicNodes();
        this._refreshCache?.();
    }

    destroy() { super.destroy?.(); }
}
