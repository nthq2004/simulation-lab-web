import { BaseComponent } from '../components/BaseComponent.js';
import { ContactorDevice } from './ContactorDevice.js';

export class ContactorCoil extends BaseComponent {
    static DeviceClass = ContactorDevice;

    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(50, config.width  || 70);
        this.height = Math.max(40, config.height || 50);

        this.type  = 'ContactorDevice';
        this.special = 'contactcoil';
        this.cache = 'fixed';

        this._coilResistance = config.coilResistance || 1000;
        this._coilInductance = config.coilInductance || 0.5;
        // 线圈额定电压（V）：决定接触器吸合/释放阈值（0.85Un / 0.7Un）。
        // 缺省按 DC24V 控制线圈处理；须回写 deviceRef，否则设备默认 220V 阈值。
        this._ratedVoltage = config.ratedCoilVoltage !== undefined
            ? parseFloat(config.ratedCoilVoltage)
            : (config.ratedVoltage !== undefined ? parseFloat(config.ratedVoltage) : 24);
        this._energized = false;
        this._animT = 0;
        this._animDur = 0.12;
        this._animating = false;

        this._vBuf = new Array(20).fill(0);
        this._vBufIdx = 0;
        this._vBufSum = 0;
        this._vBufCount = 0;

        this._initGroups();
        this._drawStatic();
        this._createDynamic();
        this._init();

        this.config = {
            deviceid: config.deviceid,
            coilResistance: this._coilResistance,
            coilInductance: this._coilInductance,
        };

        const cy = this.height / 2;
        this.addPort(0, cy, 'a1', 'wire');
        this.addPort(this.width, cy, 'a2', 'wire', 'p');
    }

    _drawStatic() {
        const W = this.width, H = this.height;
        const cy = H / 2;

        // 线圈本体（面积缩小，居中）
        const bw = 40, bh = 30;
        const bx = (W - bw) / 2, by = (H - bh) / 2;
        this._coilBox = { bx, by, bw, bh };

        // 左右引线（从端口到线圈本体）——静态
        this._staticGroup.add(new Konva.Line({
            points: [0, cy, bx, cy],
            stroke: '#555', strokeWidth: 1.5, listening: false,
        }));
        this._staticGroup.add(new Konva.Line({
            points: [bx + bw, cy, W, cy],
            stroke: '#555', strokeWidth: 1.5, listening: false,
        }));
    }

    _createDynamic() {
        const { bx, by, bw, bh } = this._coilBox;

        // 线圈本体矩形：得电时需填充淡红。静态组是一次性位图缓存、运行时不再重建，
        // 故本体矩形必须放在 _dynamicGroup 才能逐帧刷新填充色（in-place 更新）。
        this._staticFrame = new Konva.Rect({
            x: bx, y: by, width: bw, height: bh,
            stroke: '#555', strokeWidth: 1.5, cornerRadius: 3,
            fill: '#f5f5f0',
        });
        this._dynamicGroup.add(this._staticFrame);

        // 位号：放在线圈本体「右侧」（竖置时＝屏幕右侧），组件旋转时文字反向旋转保持水平
        this._drawLabel(bx, by, bw, bh);

        // 得电加粗红框
        this._activeFrame = new Konva.Rect({
            x: bx - 3, y: by - 3, width: bw + 6, height: bh + 6,
            stroke: '#e03030', strokeWidth: 4, cornerRadius: 5,
            visible: false,
        });
        this._dynamicGroup.add(this._activeFrame);
    }

    /** 位号：画在线圈本体右侧（竖置的组件 → 屏幕右侧） */
    _drawLabel(bx, by, bw, bh) {
        const rot = (this.group && typeof this.group.rotation === 'function') ? this.group.rotation() : 0;
        const txt = this.config.deviceid || this.label || 'KM';
        const lw = 52, lh = 18;
        const lbl = new Konva.Text({
            text: txt, width: lw, height: lh,
            fontSize: 15, fontStyle: 'bold', fill: '#333',
            align: 'center', verticalAlign: 'middle', listening: false,
        });
        lbl.offsetX(lw / 2);
        lbl.offsetY(lh / 2);
        if (Math.abs(rot) > 1) {
            // 旋转后：局部 (x, -y) → 屏幕右方
            lbl.x(bx + bw / 2);
            lbl.y(-(bw / 2 + 12));
            lbl.rotation(-rot);
        } else {
            lbl.x(bx + bw + 6 + lw / 2);
            lbl.y(by + bh / 2);
        }
        this._dynamicGroup.add(lbl);
    }

    _init() {}

    getValue() {
        return this._coilResistance;
    }

    tick(dt) {
        if (this._faultCoilOpen) {
            if (this.deviceRef) this.deviceRef.setVoltage(0);
        } else if (this.deviceRef && this.sys.getVoltageBetween) {
            const vRaw = this.sys.getVoltageBetween(`${this.id}_wire_a1`, `${this.id}_wire_a2`);
            if (vRaw !== undefined && isFinite(vRaw)) {
                // 直流线圈快速释放：原始线圈电压连续多帧接近 0 时清空 RMS 缓冲，
                // 避免 20 点平均导致直流接触器释放滞后（交流线圈每周期仅极短暂
                // 过零，不会连续 3 帧 <2V，故不受影响）。
                this._zeroRun = (Math.abs(vRaw) < 2) ? (this._zeroRun || 0) + 1 : 0;
                if (this._zeroRun >= 3) {
                    this._vBuf.fill(0);
                    this._vBufSum = 0;
                    this._vBufCount = 20;
                    this.deviceRef.setVoltage(0);
                }

                const v2 = vRaw * vRaw;
                const old = this._vBuf[this._vBufIdx];
                this._vBuf[this._vBufIdx] = v2;
                this._vBufSum = this._vBufSum - old + v2;
                this._vBufIdx = (this._vBufIdx + 1) % 20;
                if (this._vBufCount < 20) this._vBufCount++;

                if (this._vBufCount >= 20) {
                    const vRms = Math.sqrt(this._vBufSum / 20);
                    this.deviceRef.setVoltage(vRms);
                    // 同步线圈额定电压到设备状态机（吸合/释放阈值依据）
                    if (typeof this.deviceRef.setRatedVoltage === 'function' && this._ratedVoltage > 0) {
                        this.deviceRef.setRatedVoltage(this._ratedVoltage);
                    }
                }
            }
        }

        const pickup = this.deviceRef ? this.deviceRef.isPickup() : false;
        // 得电：粗红实线外框 + 内部淡红背景填充
        if (pickup !== this._lastPickup) {
            this._lastPickup = pickup;
            this._activeFrame.visible(pickup);
            this._staticFrame.fill(pickup ? '#ffcccc' : '#f5f5f0');
        }

        this.markDirty();
        this._refreshIfDirty();
    }

    getConfigFields() {
        return [
            { label: '线圈额定电压 (V)', key: 'ratedCoilVoltage', type: 'number' },
            { label: '线圈电阻 (Ω)', key: 'coilResistance', type: 'number' },
            { label: '线圈电感 (H)', key: 'coilInductance', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.ratedCoilVoltage !== undefined) this._ratedVoltage = parseFloat(cfg.ratedCoilVoltage);
        if (cfg.coilResistance !== undefined) this._coilResistance = parseFloat(cfg.coilResistance);
        if (cfg.coilInductance !== undefined) this._coilInductance = parseFloat(cfg.coilInductance);
        this.config = { ...this.config, ...cfg };
    }

    destroy() { super.destroy?.(); }
}