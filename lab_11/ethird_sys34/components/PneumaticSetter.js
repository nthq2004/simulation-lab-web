import { BaseComponent } from './BaseComponent.js';

/**
 * 气动定值器（PneumaticSetter）
 * ═══════════════════════════════════════════════════════════════════════
 *  作用：把来自气瓶的高压气源（2 MPa）减压并稳定为可调的标准气源输出，
 *        本工程默认输出 0.14 MPa，作为单杠杆式气动差压变送器的气源输入。
 *
 *  行为：输出压力 = min(进气压力, 设定压力)（与 PressRegulator 相同的气路模型，
 *        故 `type = 'regulator'`，由 PneumaticSolver 的 regulator 分支传播压力）。
 *
 *  端口：i（右侧进气，接气瓶/截止阀后的分配三通）
 *        o（左侧出气，接变送器气源输入 P）
 *
 *  交互：滚轮或按住圆形调节旋钮上下拖动可改变设定压力；
 *        也可右键 →「参数设置」精确设定（`setPressure`，MPa）。
 *
 *  遵循新组件模板：`_initGroups → _recalcGeometry → _initParameters → _init`，
 *  `_init` 内 `_drawStaticParts` + `_createDynamicNodes` + `_bindInteraction`，最后 `addPort`。
 */
export class PneumaticSetter extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = config.width  || 230;
        this.height = config.height || 140;

        this.type  = 'regulator';        // 气路：i → o，输出 = min(输入, 设定)
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            setPressure: this.setPressure,
            unit: this.displayUnit,
        };

        const portY = this._portY;
        // 出气口在左（o），进气口在右（i）
        this.addPort(10, portY, 'o', 'pipe');
        this.addPort(this.width - 10, portY, 'i', 'pipe', 'in');
    }

    _recalcGeometry() {
        this.w = this.width;
        this.h = this.height;
        this._portY = 84;
        this._viewX = this.w / 2;
        this._viewY = 70;
        // 设定旋钮：靠右侧；再下移 20px（y=94），避开加宽后的左侧显示面板
        const bodyRight = this.w - 34;
        this._knobCx = bodyRight - 20;
        this._knobCy = 84;
    }

    _initParameters(config) {
        this.setPressure    = (config.setPressure !== undefined) ? parseFloat(config.setPressure) : 0.14;
        this.minSet         = 0;
        this.maxSet         = 0.5;
        this.inputPressure  = 0;
        this.outputPressure = 0;
        this.displayUnit    = config.unit || 'MPa';
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
        this.update();
    }

    // ═══════════════════════════════════════════════════════════════════
    // 静态部件
    // ═══════════════════════════════════════════════════════════════════

    _drawStaticParts() {
        const g = this._staticGroup;

        g.add(new Konva.Text({
            x: 0, y: 2, width: this.w, text: '气动定值器',
            fontSize: 13, align: 'center', fontStyle: 'bold', fill: '#1f2d3d',
        }));

        // 横向进出气管
        g.add(new Konva.Rect({
            x: 0, y: this._portY - 7, width: this.w, height: 14,
            fillLinearGradientStartPoint: { x: 0, y: this._portY - 7 },
            fillLinearGradientEndPoint: { x: 0, y: this._portY + 7 },
            fillLinearGradientColorStops: [0, '#aeb6bf', 0.5, '#eceff1', 1, '#aeb6bf'],
            stroke: '#7f8c8d', strokeWidth: 1,
        }));

        // 机体
        g.add(new Konva.Rect({
            x: 34, y: 28, width: this.w - 68, height: 92,
            fillLinearGradientStartPoint: { x: 34, y: 28 },
            fillLinearGradientEndPoint: { x: this.w - 34, y: 120 },
            fillLinearGradientColorStops: [0, '#cfd8dc', 0.45, '#f5f7f8', 1, '#9aa6ad'],
            stroke: '#546e7a', strokeWidth: 2, cornerRadius: 6,
        }));
        // 上盖与螺钉
        g.add(new Konva.Rect({
            x: 42, y: 34, width: this.w - 84, height: 16,
            fill: '#90a4ae', stroke: '#607d8b', strokeWidth: 1, cornerRadius: 3,
        }));
        g.add(new Konva.Circle({ x: 50, y: 42, radius: 3, fill: '#546e7a' }));
        g.add(new Konva.Circle({ x: this.w - 50, y: 42, radius: 3, fill: '#546e7a' }));

        // 设定值 LCD 框（左侧显示面板加宽 30px：82 → 112，避免数值/单位换行）
        g.add(new Konva.Rect({
            x: 44, y: 54, width: 112, height: 58,
            fill: '#102027', stroke: '#37474f', strokeWidth: 1.5, cornerRadius: 3,
        }));
        g.add(new Konva.Text({
            x: 44, y: 55, width: 56, text: '设定', fontSize: 14, align: 'center', fill: '#90caf9',
        }));
        g.add(new Konva.Text({
            x: 100, y: 55, width: 56, text: '输出', fontSize: 14, align: 'center', fill: '#a5d6a7',
        }));

    }

    _createDynamicNodes() {
        const dg = this._dynamicGroup;

        this._setText = new Konva.Text({
            x: 44, y: 69, width: 56, text: '0.14',
            fontSize: 16, fontFamily: 'Consolas, monospace', fontStyle: 'bold',
            fill: '#4dd0e1', align: 'center',
        });
        this._outText = new Konva.Text({
            x: 100, y: 69, width: 56, text: '0.00',
            fontSize: 16, fontFamily: 'Consolas, monospace', fontStyle: 'bold',
            fill: '#69f0ae', align: 'center',
        });
        this._unitText = new Konva.Text({
            x: 44, y: 90, width: 110, text: 'MPa', fontSize: 14, fill: '#b0bec5', align: 'right',
        });
        dg.add(this._setText, this._outText, this._unitText);

        // 调节旋钮（可视）
        const knob = new Konva.Group({ x: this._knobCx, y: this._knobCy });
        knob.add(new Konva.Circle({
            radius: 18, fill: '#eceff1', stroke: '#455a64', strokeWidth: 2,
        }));
        knob.add(new Konva.Circle({
            radius: 12, fill: '#cfd8dc', stroke: '#607d8b', strokeWidth: 1,
        }));
        this._pointer = new Konva.Line({
            points: [0, 0, 0, -14], stroke: '#c0392b', strokeWidth: 2.5, lineCap: 'round',
        });
        knob.add(this._pointer);
        dg.add(knob);
        this._knobGroup = knob;
    }

    _bindInteraction() {
        // 旋钮热区（滚轮 + 拖动）
        const hit = this.addClickablePart('knob', this._knobCx - 22, this._knobCy - 22, 44, 44);
        hit.on('wheel', (e) => {
            e.cancelBubble = true;
            const dir = (e.evt && e.evt.deltaY > 0) ? -1 : 1;
            this._stepSet(dir * 0.01);
        });
        hit.on('mousedown touchstart', (e) => {
            e.cancelBubble = true;
            const stage = this.group.getStage();
            if (!stage) return;
            const startY = (e.evt && e.evt.clientY !== undefined) ? e.evt.clientY : null;
            let lastY = startY;
            this.group.draggable(false);
            const onMove = (ev) => {
                if (startY === null) return;
                const y = (ev.evt && ev.evt.clientY !== undefined) ? ev.evt.clientY : null;
                if (y === null || lastY === null) return;
                const dy = lastY - y;
                lastY = y;
                this._stepSet(dy * 0.001);
            };
            const onUp = () => {
                stage.off('mousemove touchmove', onMove);
                stage.off('mouseup touchend', onUp);
                this.group.draggable(true);
            };
            stage.on('mousemove touchmove', onMove);
            stage.on('mouseup touchend', onUp);
        });
        hit.on('click tap', (e) => { e.cancelBubble = true; this.sys.lastClickedId = this.id; });
    }

    _stepSet(delta) {
        const v = Math.max(this.minSet, Math.min(this.maxSet, this.setPressure + delta));
        if (Math.abs(v - this.setPressure) < 1e-9) return;
        this.setPressure = +v.toFixed(4);
        this.update();
    }

    // ═══════════════════════════════════════════════════════════════════
    // 动态更新
    // ═══════════════════════════════════════════════════════════════════

    update() {
        this.outputPressure = Math.min(this.inputPressure || 0, this.setPressure || 0);
        if (this._setText) {
            this._setText.text(this.setPressure.toFixed(2));
            this._outText.text(this.outputPressure.toFixed(3));
            const ratio = Math.max(0, Math.min(1, this.setPressure / this.maxSet));
            if (this._pointer) this._pointer.rotation(-120 + ratio * 240);
            this._outText.fill(this.outputPressure >= this.setPressure - 1e-5 ? '#69f0ae' : '#ffd54f');
        }
        this.config = { ...this.config, setPressure: this.setPressure, unit: this.displayUnit };
        this.markDirty();
        this._refreshIfDirty();
    }

    getValue() { return this.outputPressure; }

    // ═══════════════════════════════════════════════════════════════════
    // 配置
    // ═══════════════════════════════════════════════════════════════════

    getConfigFields() {
        return [
            { label: '器件名称 (ID)', key: 'id', type: 'text' },
            { label: '设定压力 (MPa)', key: 'setPressure', type: 'number' },
        ];
    }

    onConfigUpdate(newConfig) {
        if (newConfig.id) this.id = newConfig.id;
        if (newConfig.setPressure !== undefined && !Number.isNaN(parseFloat(newConfig.setPressure))) {
            const v = parseFloat(newConfig.setPressure);
            this.setPressure = Math.max(this.minSet, Math.min(this.maxSet, v));
        }
        this.config = { ...this.config, id: this.id, setPressure: this.setPressure };
        this.update();
    }

    destroy() {
        super.destroy?.();
    }
}
