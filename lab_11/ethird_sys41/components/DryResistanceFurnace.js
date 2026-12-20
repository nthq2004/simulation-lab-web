import { BaseComponent } from './BaseComponent.js';

/**
 * DryResistanceFurnace — 干式电阻炉（温度校准炉）组件
 *
 * 说明：
 * - 精确设定炉膛温度：设定值输入框（点击后出现输入框，输入数值按「回车」生效）、
 *   「+」「-」微调按钮（每次 ±1 ℃）、电源开关；
 * - 炉膛顶部有 2 个插槽，可插入 PT100 铂电阻（RealPT100）与标准铂电阻温度计（StdPlatinumThermometer）；
 *   探头（comp.probe）落在插槽范围内即感受炉膛温度，离开插槽则回到环境温度；
 * - 状态：currentTemp（实际炉温）、targetTemp（设定温度）、isOn（电源开关）。
 *   通电时炉温以 HEAT_RATE / COOL_RATE 逼近设定值并精确停在设定值；断电后向环境温度回落。
 *
 * 可点击部件（addClickablePart）：
 *   power / set-input / set-plus / set-minus / lcd / slot-1 / slot-2
 */

export const FURNACE_MIN_TEMP = 0;
export const FURNACE_MAX_TEMP = 300;

const _fmt = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));

export class DryResistanceFurnace extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.type = 'thermostat';
        this.special = 'dry_furnace';
        this.cache = 'fixed';

        this.W = 460;
        this.H = 312;
        this.width = this.W;
        this.height = this.H;

        // 物理状态
        this.ambientTemp = 20;
        this.currentTemp = 20;
        const t0 = (config && typeof config.targetTemp === 'number') ? config.targetTemp : 20;
        this.targetTemp = Math.min(FURNACE_MAX_TEMP, Math.max(FURNACE_MIN_TEMP, t0));
        this.isOn = false;          // 电源开关
        this.isHeating = false;     // 兼容旧字段：= 电源开关状态
        this.heaterActive = false;  // 正在加热（元件发红）

        this.HEAT_RATE = 10;        // ℃/s
        this.COOL_RATE = 5;         // ℃/s（通电降温到设定值）
        this.OFF_COOL_RATE = 1.5;   // ℃/s（断电回落环境温度）

        // 几何（本地坐标）
        this.SLOTS = [
            { x: 245, y: 90, w: 44, h: 125 },   // 插槽 1（PT100）
            { x: 345, y: 90, w: 44, h: 125 },   // 插槽 2（标准铂电阻温度计）
        ];
        this._slotHit = [
            { x: 236, y: 80, w: 62, h: 142 },
            { x: 336, y: 80, w: 62, h: 142 },
        ];
        this._setBox = { x: 20, y: 172, w: 110, h: 34 };
        this._editor = null;
        this._closedEditor = null;

        this._initGroups();
        this._drawStatic();
        this._createDynamic();
        this._registerParts();
        this._updateVisuals(true);
    }

    // ═══════════════════════════════════════════════════════════
    // 绘制
    // ═══════════════════════════════════════════════════════════

    _drawStatic() {
        const g = this._staticGroup;

        // 炉体
        g.add(new Konva.Rect({
            x: 0, y: 70, width: 460, height: 210,
            fillLinearGradientStartPoint: { x: 0, y: 70 },
            fillLinearGradientEndPoint: { x: 0, y: 280 },
            fillLinearGradientColorStops: [0, '#dfe4e7', 0.5, '#b9c1c6', 1, '#8e989e'],
            stroke: '#2f3b44', strokeWidth: 2.5, cornerRadius: 10,
        }));
        // 顶部护边
        g.add(new Konva.Rect({
            x: 206, y: 66, width: 250, height: 18,
            fill: '#8e989e', stroke: '#2f3b44', strokeWidth: 2, cornerRadius: 5,
        }));

        // 炉膛块
        g.add(new Konva.Rect({
            x: 212, y: 80, width: 238, height: 190,
            fill: '#566067', stroke: '#30373b', strokeWidth: 2, cornerRadius: 6,
        }));
        // 两个插槽（顶部开口的深孔）
        this.SLOTS.forEach((s, i) => {
            g.add(new Konva.Rect({
                x: s.x - 3, y: s.y - 6, width: s.w + 6, height: 10,
                fill: '#2b3237', cornerRadius: 3,
            }));
            g.add(new Konva.Rect({
                x: s.x, y: s.y, width: s.w, height: s.h,
                fillLinearGradientStartPoint: { x: s.x, y: 0 },
                fillLinearGradientEndPoint: { x: s.x + s.w, y: 0 },
                fillLinearGradientColorStops: [0, '#161b1f', 0.5, '#3a434a', 1, '#161b1f'],
                stroke: '#11161a', strokeWidth: 1.5, cornerRadius: 5,
            }));
            g.add(new Konva.Text({
                x: s.x - 8, y: s.y + s.h + 5, width: s.w + 16,
                text: i === 0 ? '插槽 1' : '插槽 2',
                fontSize: 12, fontStyle: 'bold', fill: '#f0f3f5', align: 'center',
            }));
        });
        g.add(new Konva.Text({
            x: 218, y: 240, width: 230,
            text: 'PT100  /  标准铂电阻温度计 插入口',
            fontSize: 11, fill: '#d8dfe3', align: 'center',
        }));

        // 控制面板
        g.add(new Konva.Rect({
            x: 10, y: 80, width: 190, height: 190,
            fill: '#eef1f2', stroke: '#7f8c8d', strokeWidth: 1.5, cornerRadius: 6,
        }));

        // 文字标注
        g.add(new Konva.Text({ x: 22, y: 86, text: '炉膛温度', fontSize: 11, fontStyle: 'bold', fill: '#34495e' }));
        // LCD 底
        g.add(new Konva.Rect({ x: 20, y: 104, width: 168, height: 44, fill: '#172220', stroke: '#000', strokeWidth: 1.5, cornerRadius: 3 }));
        g.add(new Konva.Text({ x: 22, y: 154, text: '设定温度', fontSize: 11, fontStyle: 'bold', fill: '#34495e' }));
        // 设定输入框底
        g.add(new Konva.Rect({
            x: this._setBox.x, y: this._setBox.y, width: this._setBox.w, height: this._setBox.h,
            fill: '#ffffff', stroke: '#2c3e50', strokeWidth: 1.6, cornerRadius: 3,
        }));
        // + / - 按钮底
        g.add(new Konva.Rect({ x: 136, y: 172, width: 25, height: 34, fill: '#2e8b57', stroke: '#1f5e3a', strokeWidth: 1.2, cornerRadius: 4 }));
        g.add(new Konva.Text({ x: 136, y: 174, width: 25, text: '+', fontSize: 24, fontStyle: 'bold', fill: '#ffffff', align: 'center' }));
        g.add(new Konva.Rect({ x: 165, y: 172, width: 25, height: 34, fill: '#a93226', stroke: '#7b241c', strokeWidth: 1.2, cornerRadius: 4 }));
        g.add(new Konva.Text({ x: 165, y: 178, width: 25, text: '-', fontSize: 24, fontStyle: 'bold', fill: '#ffffff', align: 'center' }));

        // 电源开关底 + 文字
        g.add(new Konva.Rect({ x: 20, y: 218, width: 72, height: 34, fill: '#bdc3c7', stroke: '#7f8c8d', strokeWidth: 1.2, cornerRadius: 17 }));
        g.add(new Konva.Text({ x: 100, y: 227, text: '电源', fontSize: 12, fontStyle: 'bold', fill: '#34495e' }));

        // 设备名称
        g.add(new Konva.Text({
            x: 0, y: 288, width: 460,
            text: '干式电阻炉（温度校准炉）',
            fontSize: 14, fontStyle: 'bold', fill: '#2c3e50', align: 'center',
        }));
    }

    _createDynamic() {
        const d = this._dynamicGroup;

        // 炉膛温度读数（LCD）
        this.tempDisplay = new Konva.Text({
            x: 22, y: 112, width: 164, height: 30,
            text: '20.0 ℃', fontSize: 23, fontStyle: 'bold', fill: '#7cffb2',
            fontFamily: 'Consolas, monospace', align: 'center', verticalAlign: 'middle',
        });
        d.add(this.tempDisplay);

        // 设定值文字（输入框内）
        this.setDisplay = new Konva.Text({
            x: this._setBox.x, y: this._setBox.y + 6, width: this._setBox.w, height: 22,
            text: `${_fmt(this.targetTemp)} ℃`, fontSize: 17, fontStyle: 'bold', fill: '#111111',
            fontFamily: 'Consolas, monospace', align: 'center', verticalAlign: 'middle',
        });
        d.add(this.setDisplay);

        // 电源开关滑块 + 状态字
        this.powerKnob = new Konva.Circle({ x: 37, y: 235, radius: 12, fill: '#c0392b' });
        d.add(this.powerKnob);
        this.powerText = new Konva.Text({ x: 20, y: 254, width: 72, text: '关', fontSize: 9, fill: '#555', align: 'center' });
        d.add(this.powerText);

        // 加热元件辉光（炉膛块内）
        this.heaterGlow = new Konva.Rect({
            x: 216, y: 84, width: 230, height: 182, cornerRadius: 5,
            fill: 'rgba(255, 90, 40, 0.18)', visible: false, listening: false,
        });
        d.add(this.heaterGlow);
        // 省电：把辉光置于插槽之下（用 zIndex 调整）
        this.heaterGlow.zIndex(0);

        // 加热状态小灯（面板内）
        this.statusLamp = new Konva.Circle({ x: 183, y: 235, radius: 7, fill: '#c8cccc' });
        d.add(this.statusLamp);
    }

    _updateVisuals(force) {
        if (this.tempDisplay) this.tempDisplay.text(`${this.currentTemp.toFixed(1)} ℃`);
        if (this.setDisplay) this.setDisplay.text(`${_fmt(this.targetTemp)} ℃`);
        if (this.powerKnob) {
            this.powerKnob.x(this.isOn ? 74 : 37);
            this.powerKnob.fill(this.isOn ? '#27ae60' : '#c0392b');
        }
        if (this.powerText) this.powerText.text(this.isOn ? '开' : '关');
        if (this.heaterGlow) this.heaterGlow.visible(!!this.heaterActive);
        if (this.statusLamp) this.statusLamp.fill(this.heaterActive ? '#ff4d4d' : (this.isOn ? '#f1c40f' : '#c8cccc'));
        if (force) this._refreshCache();
        if (this.sys && typeof this.sys.requestRedraw === 'function') this.sys.requestRedraw();
    }

    // ═══════════════════════════════════════════════════════════
    // 部件注册（自动演示"箭头指到部件 → 模拟点击"）
    // ═══════════════════════════════════════════════════════════

    _registerParts() {
        const s1 = this.addClickablePart('slot-1', this.SLOTS[0].x - 4, this.SLOTS[0].y - 4, this.SLOTS[0].w + 8, this.SLOTS[0].h + 20);
        if (s1) s1.on('click', () => {});
        const s2 = this.addClickablePart('slot-2', this.SLOTS[1].x - 4, this.SLOTS[1].y - 4, this.SLOTS[1].w + 8, this.SLOTS[1].h + 20);
        if (s2) s2.on('click', () => {});

        this.addClickablePart('lcd', 20, 104, 168, 44);

        const setHit = this.addClickablePart('set-input', this._setBox.x, this._setBox.y, this._setBox.w, this._setBox.h, true);
        if (setHit) setHit.on('click', () => this.openSetInput());

        const plus = this.addClickablePart('set-plus', 136, 172, 25, 34, true);
        if (plus) plus.on('click', () => this.adjustTargetTemp(+1));

        const minus = this.addClickablePart('set-minus', 165, 172, 25, 34, true);
        if (minus) minus.on('click', () => this.adjustTargetTemp(-1));

        const pw = this.addClickablePart('power', 20, 218, 72, 34, true);
        if (pw) pw.on('click', () => this.togglePower());
    }

    // ═══════════════════════════════════════════════════════════
    // 设定输入框（点击 → 输入数值 → 回车生效）
    // ═══════════════════════════════════════════════════════════

    openSetInput() {
        if (this._editor) { try { this._editor.focus(); } catch (e) { /* ignore */ } return this._editor; }
        const stage = this.sys && this.sys.stage;
        if (!stage) return null;
        const container = stage.container();
        const rect = container.getBoundingClientRect();
        const kw = rect.width / stage.width();
        const kh = rect.height / stage.height();
        const tl = this.group.getAbsoluteTransform().point({ x: this._setBox.x, y: this._setBox.y });
        const br = this.group.getAbsoluteTransform().point({ x: this._setBox.x + this._setBox.w, y: this._setBox.y + this._setBox.h });
        const left = rect.left + tl.x * kw;
        const top = rect.top + tl.y * kh;
        const w = Math.max(40, (br.x - tl.x) * kw);
        const h = Math.max(20, (br.y - tl.y) * kh);

        const inp = document.createElement('input');
        inp.id = 'furnace_set_input';
        inp.type = 'text';
        inp.inputMode = 'decimal';
        inp.value = _fmt(this.targetTemp);
        inp.title = '输入设定温度后按回车生效';
        Object.assign(inp.style, {
            position: 'fixed', left: `${left}px`, top: `${top}px`,
            width: `${w}px`, height: `${h}px`, fontSize: '16px', textAlign: 'center',
            boxSizing: 'border-box', zIndex: '9999', border: '2px solid #1395eb',
            fontFamily: 'Consolas, monospace', padding: '0',
        });
        document.body.appendChild(inp);
        this._editor = inp;

        let closed = false;
        const done = (commit) => {
            if (closed) return;
            closed = true;
            if (commit) {
                const v = parseFloat(String(inp.value).trim());
                if (Number.isFinite(v)) this.setTargetTemp(v);
            }
            if (inp.parentNode) inp.parentNode.removeChild(inp);
            if (this._editor === inp) this._editor = null;
            this._updateVisuals();
        };
        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); done(true); }
            else if (e.key === 'Escape') { e.preventDefault(); done(false); }
        });
        // 失焦仅关闭（回车才生效）
        inp.addEventListener('blur', () => done(false));
        setTimeout(() => { try { inp.focus(); inp.select(); } catch (e) { /* ignore */ } }, 0);
        return inp;
    }

    closeSetInput() {
        if (this._editor && this._editor.parentNode) this._editor.parentNode.removeChild(this._editor);
        this._editor = null;
    }

    // ═══════════════════════════════════════════════════════════
    // 公开操作接口
    // ═══════════════════════════════════════════════════════════

    /** 设定温度（0~300 ℃，保留 1 位小数） */
    setTargetTemp(t) {
        let v = Number(t);
        if (!isFinite(v)) return;
        v = Math.round(v * 10) / 10;
        v = Math.min(FURNACE_MAX_TEMP, Math.max(FURNACE_MIN_TEMP, v));
        this.targetTemp = v;
        this._updateVisuals();
    }

    /** 设定值微调（「+」「-」按钮每次 ±1 ℃） */
    adjustTargetTemp(delta) {
        this.setTargetTemp(this.targetTemp + (Number(delta) || 0));
    }

    /** 电源开关 */
    setPower(on) {
        const v = !!on;
        if (v === this.isOn) return;
        this.isOn = v;
        this.isHeating = v;
        this._updateVisuals();
    }

    togglePower() {
        this.setPower(!this.isOn);
    }

    /** 兼容旧接口：setHeating / setToggling */
    setHeating(on) { this.setPower(on); }

    /** 直接设定炉膛温度（演示复位用） */
    setCurrentTemp(t) {
        const v = Number(t);
        if (!isFinite(v)) return;
        this.currentTemp = Math.min(FURNACE_MAX_TEMP, Math.max(this.ambientTemp, v));
        this._updateVisuals();
    }

    getSlotCenter(index) {
        const s = this.SLOTS[index] || this.SLOTS[0];
        const pt = this.group.getAbsoluteTransform().point({ x: s.x + s.w / 2, y: s.y + s.h / 2 });
        return { x: pt.x, y: pt.y };
    }

    getSlotRects() {
        return this._slotHit.map(s => {
            const tl = this.group.getAbsoluteTransform().point({ x: s.x, y: s.y });
            const br = this.group.getAbsoluteTransform().point({ x: s.x + s.w, y: s.y + s.h });
            return { x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y };
        });
    }

    getConfigFields() {
        return [
            { key: 'targetTemp', label: '设定温度 (℃)', type: 'number', min: FURNACE_MIN_TEMP, max: FURNACE_MAX_TEMP, step: 1 },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg && cfg.targetTemp !== undefined) this.setTargetTemp(cfg.targetTemp);
    }

    // ═══════════════════════════════════════════════════════════
    // 物理更新 + 探头耦合
    // ═══════════════════════════════════════════════════════════

    tick(dt) {
        if (dt === undefined || !isFinite(dt)) dt = 0.05;
        dt = Math.min(Math.max(dt, 0), 0.25);

        const prev = this.currentTemp;
        let t = this.currentTemp;
        if (this.isOn) {
            const d = this.targetTemp - t;
            if (Math.abs(d) < 0.02) {
                t = this.targetTemp;
            } else {
                const rate = d > 0 ? this.HEAT_RATE : this.COOL_RATE;
                t += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
            }
        } else {
            const d = this.ambientTemp - t;
            if (Math.abs(d) < 0.02) {
                t = this.ambientTemp;
            } else {
                t += Math.sign(d) * Math.min(Math.abs(d), this.OFF_COOL_RATE * dt);
            }
        }
        this.currentTemp = t;

        const wasHeating = this.heaterActive;
        this.heaterActive = this.isOn && this.currentTemp < this.targetTemp - 0.05;
        if (Math.abs(prev - t) > 0.0001 || wasHeating !== this.heaterActive) {
            this._updateVisuals();
        } else if (this.sys && typeof this.sys.requestRedraw === 'function') {
            this.sys.requestRedraw();
        }

        this._coupleProbes();
    }

    /** 把炉温耦合到插入插槽的探头（PT100 / 标准铂电阻温度计 / 热电偶） */
    _coupleProbes() {
        const comps = this.sys && this.sys.comps;
        if (!comps) return;
        const rects = this.getSlotRects();
        for (const comp of Object.values(comps)) {
            if (!comp || comp === this) continue;
            if (!comp.probe || typeof comp.update !== 'function') continue;
            if (comp.special !== 'pt100' && comp.special !== 'stdpt' && comp.type !== 'tc') continue;
            let inside = false;
            try {
                const pr = comp.probe.getClientRect();
                inside = rects.some(r => !(
                    pr.x > r.x + r.width || pr.x + pr.width < r.x ||
                    pr.y > r.y + r.height || pr.y + pr.height < r.y
                ));
            } catch (e) { /* ignore */ }
            if (comp.type === 'tc') {
                comp.update(inside ? this.currentTemp - this.ambientTemp : 0);
            } else {
                comp.update(inside ? this.currentTemp : this.ambientTemp);
            }
        }
    }

    destroy() {
        this.closeSetInput();
        super.destroy?.();
    }
}
