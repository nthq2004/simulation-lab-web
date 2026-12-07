import { BaseComponent } from './BaseComponent.js';

/**
 * PressureWaterTank —— 密封式压力水柜（被控对象）
 * ═══════════════════════════════════════════════════════════════════════════
 *  用途：船舶密封式压力水柜双位（两位式）自动控制教学的被控对象。
 *
 *  结构（照「密封式压力水柜示意图」）：
 *    · 柜体：上部气空间（穹顶）+ 下部水空间，柜内水位可在 0 ~ 100 % 之间变化；
 *    · 入口（进水）：水泵从左侧吸入，出水口向上送入柜底 —— 水泵由**电路中的
 *      水泵电机**带动，电机运行（转速 > speedThreshold）则抽水，水位按
 *      fillRate（默认 4 %/s）上升；
 *    · 出口（用水）：柜左侧出水管 + 截止阀，阀门打开时水位按 drainRate
 *      （默认 2 %/s）下降；阀门导通时两只三角形填充绿色；
 *    · 柜顶右侧装**压力继电器 KP**（只画符号「KP」，其电触头由
 *      `DualPressureSwitch` 双位压力开关组件给出）。
 *
 *  水位 ↔ 刻度：水柱高度与 25/50/75 % 刻度线、上/下限虚线**使用同一映射**
 *  （`bottom − (level/100) × usable`），因此在 70 % 时水位必然低于 75 % 刻度。
 *
 *  交互：点击「出口阀」→ 开 / 关用水阀。
 *  部件 id（工作流 find / op.part 用）：`tank` `pump` `valve` `kp`
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class PressureWaterTank extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(300, config.width  || 380);
        this.height = Math.max(360, config.height || 470);

        this.type  = 'pressure_water_tank_obj';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            label: this.label,
            sourceMotor: this.sourceMotor,
            speedThreshold: this.speedThreshold,
            lowLimit: this.lowLimit,
            highLimit: this.highLimit,
            fillRate: this.fillRate,
            drainRate: this.drainRate,
            initialLevel: this.initialLevel,
            valveOpen: this.valveOpen,
        };
    }

    // ═══════════════════════════════════════════════════════════
    // 几何
    // ═══════════════════════════════════════════════════════════
    _recalcGeometry() {
        // 柜体（矩形部分）
        this.tx = 78;
        this.ty = 122;
        this.tw = 190;
        this.th = 288;                  // 柜底 = 410
        this.domeH = 46;                // 穹顶高度（气空间）
        // 水柱映射的可用高度：与刻度线、上下限虚线共用（70 % 必然低于 75 % 刻度）
        this.usable = this.th + this.domeH * 0.7;
        this.bottom = this.ty + this.th - 3;

        // 水泵（柜底正下方，进水）
        this.pumpCX = this.tx + this.tw / 2;
        this.pumpCY = this.ty + this.th + 62;   // 472
        this.pumpR  = 26;

        // 吸水管（左侧进泵）/ 出水管（泵顶 → 柜底）
        this.suctionX = 14;

        // 出口（用水）管 + 截止阀（位于左下，对应 8 % 水位的高度）
        this.outletY = this.bottom - 0.08 * this.usable;
        this.valveX  = 44;
        this.valveHalf = 17;                        // 阀芯到三角形顶点
        this.outletEndX = 14;

        // 压力继电器 KP（柜顶右侧）
        this.kpBox = { x: 208, y: 46, w: 92, h: 42 };
        this.kpPipeX = this.kpBox.x + 26;
    }

    _initParameters(config) {
        this.label = config.label || '密封式压力水柜';

        this.sourceMotor    = config.sourceMotor || 'im01';
        this.speedThreshold = config.speedThreshold !== undefined ? parseFloat(config.speedThreshold) : 20;

        this.lowLimit  = config.lowLimit  !== undefined ? parseFloat(config.lowLimit)  : 30;
        this.highLimit = config.highLimit !== undefined ? parseFloat(config.highLimit) : 70;

        this.fillRate  = config.fillRate  !== undefined ? parseFloat(config.fillRate)  : 4;
        this.drainRate = config.drainRate !== undefined ? parseFloat(config.drainRate) : 2;

        this.initialLevel = config.initialLevel !== undefined ? parseFloat(config.initialLevel) : 50;
        this.level = Math.max(0, Math.min(100, this.initialLevel));
        this._levelShown = this.level;

        this.valveOpen = !!config.valveOpen;

        this.pumpRunning = false;
        this._pumpAngle = 0;
        this._lastRpm = 0;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
        this._applyValveLook();
        this._updateWater(true);
    }

    /** 水位（%）→ 画布 y */
    _yOfLevel(pct) {
        return this.bottom - (Math.max(0, Math.min(100, pct)) / 100) * this.usable;
    }

    // ═══════════════════════════════════════════════════════════
    // 静态绘制
    // ═══════════════════════════════════════════════════════════
    _drawStaticParts() {
        const { tx, ty, tw, th, domeH } = this;
        const g = this._staticGroup;
        const PIPE = '#3f8fd0';

        // 标题（按要求左移 50、下移 40）
        g.add(new Konva.Text({
            x: -16, y: 62, width: 250,
            text: this.label, fontSize: 15, fontStyle: 'bold',
            fontFamily: 'Microsoft YaHei', fill: '#1a3a5a', align: 'center',
        }));

        // 柜体轮廓（矩形 + 穹顶）
        g.add(new Konva.Shape({
            sceneFunc: (ctx, shape) => {
                ctx.beginPath();
                ctx.moveTo(tx, ty);
                ctx.bezierCurveTo(tx, ty - domeH, tx + tw, ty - domeH, tx + tw, ty);
                ctx.lineTo(tx + tw, ty + th);
                ctx.lineTo(tx, ty + th);
                ctx.closePath();
                ctx.fillStrokeShape(shape);
            },
            fill: '#eef4f8', stroke: '#2c5a7a', strokeWidth: 2.5, listening: false,
        }));

        // 气空间 / 水空间 标注
        g.add(new Konva.Text({ x: tx + tw / 2 - 26, y: ty + 14, text: '气空间', fontSize: 12, fill: '#6b8299' }));
        g.add(new Konva.Text({ x: tx + tw / 2 - 26, y: ty + th - 26, text: '水空间', fontSize: 12, fill: '#2f6f9e' }));

        // 柜内刻度（25 / 50 / 75 %，与水柱同一映射）
        for (let i = 1; i <= 3; i++) {
            const yy = this._yOfLevel(i * 25);
            g.add(new Konva.Line({ points: [tx + tw - 22, yy, tx + tw - 6, yy], stroke: '#8fb4cc', strokeWidth: 1 }));
            g.add(new Konva.Text({ x: tx + tw - 56, y: yy - 6, text: `${i * 25}%`, fontSize: 9, fill: '#4b7a9b' }));
        }

        // ── 进水：左侧吸水管 → 水泵 → 向上送入柜底（泵体无底座）──
        const px = this.pumpCX;
        g.add(new Konva.Line({
            points: [this.suctionX, this.pumpCY, px - this.pumpR, this.pumpCY],
            stroke: PIPE, strokeWidth: 7, lineCap: 'round',
        }));
        g.add(new Konva.Line({
            points: [px, this.pumpCY - this.pumpR, px, ty + th],
            stroke: PIPE, strokeWidth: 7, lineCap: 'round',
        }));
        g.add(new Konva.Text({ x: this.suctionX + 6, y: this.pumpCY - 24, text: '进水', fontSize: 12, fontStyle: 'bold', fill: '#2f6f9e' }));

        // 水泵外壳（叶轮在动态层）
        const pg = new Konva.Group({ x: this.pumpCX, y: this.pumpCY });
        g.add(pg);
        pg.add(new Konva.Circle({ radius: this.pumpR, fill: '#5a7a9a', stroke: '#2a3a5a', strokeWidth: 2.5 }));
        pg.add(new Konva.Circle({ radius: this.pumpR - 7, fill: '#8fb0c8', stroke: '#3a5a7a', strokeWidth: 1.5 }));

        // ── 出口（用水）管：分两段，中间让开阀体（不画穿阀门的管子）──
        const oy = this.outletY;
        const vx = this.valveX;
        const gap = this.valveHalf + 3;   // 管口贴住阀体两端，不穿过截止阀中部
        // 水箱侧（右）：柜壁 → 阀体右端
        g.add(new Konva.Line({ points: [tx, oy, vx + gap, oy], stroke: PIPE, strokeWidth: 7, lineCap: 'round' }));
        // 用水侧（左）：阀体左端 → 出口
        g.add(new Konva.Line({ points: [vx - gap, oy, this.outletEndX, oy], stroke: PIPE, strokeWidth: 7, lineCap: 'round' }));
        // 阀体轮廓（三角形在动态层，便于开阀时填绿）
        g.add(new Konva.Line({ points: [vx, oy - 2, vx, oy - 22], stroke: '#2c5a7a', strokeWidth: 2 }));
        g.add(new Konva.Line({ points: [vx - 9, oy - 22, vx + 9, oy - 22], stroke: '#2c5a7a', strokeWidth: 2.4 }));
        g.add(new Konva.Text({ x: 8, y: oy - 26, text: '用水', fontSize: 12, fontStyle: 'bold', fill: '#2f6f9e' }));

        // ── 压力继电器 KP（柜顶右侧，只标 KP）──
        const kp = this.kpBox;
        g.add(new Konva.Line({
            points: [this.kpPipeX, kp.y + kp.h, this.kpPipeX, this.ty - 16],
            stroke: '#2c5a7a', strokeWidth: 3,
        }));
        g.add(new Konva.Rect({
            x: kp.x, y: kp.y, width: kp.w, height: kp.h,
            fill: '#ffffff', stroke: '#2c5a7a', strokeWidth: 2, cornerRadius: 4,
        }));
        g.add(new Konva.Text({
            x: kp.x, y: kp.y, width: kp.w, height: kp.h,
            text: 'KP', fontSize: 17, fontStyle: 'bold', fill: '#1a3a5a',
            align: 'center', verticalAlign: 'middle',
        }));
    }

    // ═══════════════════════════════════════════════════════════
    // 动态节点
    // ═══════════════════════════════════════════════════════════
    _createDynamicNodes() {
        const d = this._dynamicGroup;
        const { tx, ty, tw, th, domeH } = this;

        // 水位（裁剪在柜体轮廓内）
        this._waterClip = new Konva.Group({
            clipFunc: (ctx) => {
                ctx.beginPath();
                ctx.moveTo(tx, ty);
                ctx.bezierCurveTo(tx, ty - domeH, tx + tw, ty - domeH, tx + tw, ty);
                ctx.lineTo(tx + tw, ty + th);
                ctx.lineTo(tx, ty + th);
                ctx.closePath();
            },
        });
        this._waterFill = new Konva.Rect({
            x: tx + 2, y: this.bottom, width: tw - 4, height: 0,
            fill: '#4a9fdc', opacity: 0.75,
        });
        this._waterClip.add(this._waterFill);
        d.add(this._waterClip);

        // 上限 / 下限虚线与标注（与水柱同一映射）
        this._hiLine = new Konva.Line({ points: [], stroke: '#cc3333', strokeWidth: 1.6, dash: [6, 4] });
        this._loLine = new Konva.Line({ points: [], stroke: '#2a8acc', strokeWidth: 1.6, dash: [6, 4] });
        this._hiText = new Konva.Text({ text: '', fontSize: 10, fontStyle: 'bold', fill: '#cc3333' });
        this._loText = new Konva.Text({ text: '', fontSize: 10, fontStyle: 'bold', fill: '#2a8acc' });
        d.add(this._hiLine, this._loLine, this._hiText, this._loText);

        // 水位读数（柜体左侧）
        this._levelValText = new Konva.Text({
            x: 2, y: 176, width: 72, text: '50.0%',
            fontSize: 17, fontStyle: 'bold', fill: '#0d5b8c',
        });
        d.add(new Konva.Text({ x: 2, y: 156, width: 72, text: '水位', fontSize: 12, fill: '#4b7a9b' }));
        d.add(this._levelValText);

        // 用水阀：两个三角形（开阀时填绿）
        const oy = this.outletY, vx = this.valveX, hw = this.valveHalf;
        this._valveTri = [
            new Konva.Line({ points: [vx - hw, oy - 9, vx - hw, oy + 9, vx, oy], closed: true, fill: '#ffffff', stroke: '#2c5a7a', strokeWidth: 1.8 }),
            new Konva.Line({ points: [vx + hw, oy - 9, vx + hw, oy + 9, vx, oy], closed: true, fill: '#ffffff', stroke: '#2c5a7a', strokeWidth: 1.8 }),
        ];
        this._valveTri.forEach(t => d.add(t));

        // 水泵叶轮
        this._impeller = new Konva.Group({ x: this.pumpCX, y: this.pumpCY });
        for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2;
            this._impeller.add(new Konva.Line({
                points: [0, 0, Math.cos(a) * (this.pumpR - 6), Math.sin(a) * (this.pumpR - 6)],
                stroke: '#2a3a5a', strokeWidth: 3, lineCap: 'round',
            }));
        }
        this._impeller.add(new Konva.Circle({ radius: 5, fill: '#c9b25a', stroke: '#8a7530', strokeWidth: 1.2 }));
        d.add(this._impeller);

        // 水泵状态（泵体右侧，无底部标注）
        this._pumpText = new Konva.Text({
            x: this.pumpCX + this.pumpR + 8, y: this.pumpCY - 22, width: 110,
            text: '水泵 停止', fontSize: 12, fontStyle: 'bold', fill: '#888',
        });
        d.add(this._pumpText);
    }

    _bindInteraction() {
        this.addClickablePart('tank',  this.tx, this.ty, this.tw, this.th);
        this.addClickablePart('pump',  this.pumpCX - this.pumpR - 8, this.pumpCY - this.pumpR - 8, 2 * this.pumpR + 16, 2 * this.pumpR + 16);
        this.addClickablePart('valve', this.valveX - 20, this.outletY - 26, 40, 52);
        this.addClickablePart('kp',    this.kpBox.x, this.kpBox.y, this.kpBox.w, this.kpBox.h);

        const hit = this.getClickablePartNode('valve');
        if (hit) hit.on('click tap', (e) => { e.cancelBubble = true; this.toggleValve(); });
    }

    // ═══════════════════════════════════════════════════════════
    // 主循环
    // ═══════════════════════════════════════════════════════════
    tick(dt) {
        dt = dt || 1 / 20;

        const motor = this.sys && this.sys.comps ? this.sys.comps[this.sourceMotor] : null;
        let rpm = 0;
        if (motor) {
            if (typeof motor.getSpeed === 'function') rpm = motor.getSpeed() || 0;
            else if (typeof motor.rpm === 'number') rpm = motor.rpm;
        }
        this._lastRpm = rpm;
        this.pumpRunning = Math.abs(rpm) > this.speedThreshold;

        // 离心泵：出水量随电机转速变化（停车惰走时进水量逐渐减小，不会一直满流量）
        const spdK = this.pumpRunning ? Math.min(1, Math.max(0.3, Math.abs(rpm) / 1400)) : 0;
        const fill  = this.fillRate * spdK;
        const drain = this.valveOpen ? this.drainRate : 0;
        this.level = Math.max(0, Math.min(100, this.level + (fill - drain) * dt));

        if (this.pumpRunning) {
            this._pumpAngle = (this._pumpAngle + dt * 520) % 360;
            this._impeller.rotation(this._pumpAngle);
        }

        this._updateWater();
        this._applyValveLook();

        this.markDirty();
        this._refreshIfDirty();
    }

    /** 水位、上下限标注、读数、水泵状态（in-place 更新） */
    _updateWater(force = false) {
        const { tx, tw } = this;
        this._levelShown += (this.level - this._levelShown) * 0.5;
        if (Math.abs(this._levelShown - this.level) < 0.2) this._levelShown = this.level;

        const waterTop = this._yOfLevel(this._levelShown);
        this._waterFill.y(waterTop);
        this._waterFill.height(Math.max(0, this.bottom - waterTop));

        this._levelValText.text(`${this.level.toFixed(1)}%`);
        this._levelValText.fill(this.level < this.lowLimit ? '#c0392b'
            : (this.level > this.highLimit ? '#c0392b' : '#0d5b8c'));

        const yHi = this._yOfLevel(this.highLimit);
        const yLo = this._yOfLevel(this.lowLimit);
        this._hiLine.points([tx + 2, yHi, tx + tw - 2, yHi]);
        this._loLine.points([tx + 2, yLo, tx + tw - 2, yLo]);
        this._hiText.text(`上限 ${this.highLimit}%`); this._hiText.y(yHi - 14); this._hiText.x(tx + 8);
        this._loText.text(`下限 ${this.lowLimit}%`); this._loText.y(yLo + 3);  this._loText.x(tx + 8);

        this._pumpText.text(this.pumpRunning ? '水泵 运行中' : '水泵 停止');
        this._pumpText.fill(this.pumpRunning ? '#0a810a' : '#888');

        if (force) this.markDirty();
    }

    /** 用水阀外观：开 = 两三角绿填充 */
    _applyValveLook() {
        const col = this.valveOpen ? '#2ecc40' : '#ffffff';
        if (this._valveTri) this._valveTri.forEach(t => t.fill(col));
    }

    // ═══════════════════════════════════════════════════════════
    // 公开 API
    // ═══════════════════════════════════════════════════════════
    getLevel() { return this.level; }
    getLowLimit() { return this.lowLimit; }
    getHighLimit() { return this.highLimit; }
    isPumpRunning() { return this.pumpRunning; }
    isValveOpen() { return this.valveOpen; }
    getMotorRpm() { return this._lastRpm; }

    setLevel(p) {
        this.level = Math.max(0, Math.min(100, parseFloat(p) || 0));
        this._levelShown = this.level;
        this._updateWater(true);
        this._refreshIfDirty(true);
    }

    setLimits(low, high) {
        if (low !== undefined) this.lowLimit = Math.max(0, Math.min(100, parseFloat(low)));
        if (high !== undefined) this.highLimit = Math.max(0, Math.min(100, parseFloat(high)));
        if (this.lowLimit > this.highLimit) this.lowLimit = this.highLimit;
        this._updateWater(true);
        this._refreshIfDirty(true);
    }

    setValve(open) {
        this.valveOpen = !!open;
        this._applyValveLook();
        this.markDirty();
        this._refreshIfDirty(true);
    }

    toggleValve() {
        this.setValve(!this.valveOpen);
        return this.valveOpen;
    }

    openValve()  { this.setValve(true); }
    closeValve() { this.setValve(false); }

    getConfigFields() {
        return [
            { label: '位号/名称', key: 'label', type: 'text', get: c => c.label },
            { label: '联动水泵电机 id', key: 'sourceMotor', type: 'text', get: c => c.sourceMotor },
            { label: '电机运行阈值 (r/min)', key: 'speedThreshold', type: 'number', get: c => c.speedThreshold },
            { label: '下限水位 (%)', key: 'lowLimit', type: 'number', get: c => c.lowLimit },
            { label: '上限水位 (%)', key: 'highLimit', type: 'number', get: c => c.highLimit },
            { label: '进水速率 (%/s)', key: 'fillRate', type: 'number', get: c => c.fillRate },
            { label: '用水速率 (%/s)', key: 'drainRate', type: 'number', get: c => c.drainRate },
            { label: '初始水位 (%)', key: 'initialLevel', type: 'number', get: c => c.level },
            {
                label: '用水阀', key: 'valveOpen', type: 'select', get: c => c.valveOpen,
                options: [{ label: '关闭', value: false }, { label: '打开', value: true }],
            },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.sourceMotor !== undefined) this.sourceMotor = cfg.sourceMotor;
        if (cfg.speedThreshold !== undefined) this.speedThreshold = parseFloat(cfg.speedThreshold) || 0;
        if (cfg.lowLimit !== undefined && cfg.highLimit !== undefined) this.setLimits(cfg.lowLimit, cfg.highLimit);
        if (cfg.fillRate !== undefined) this.fillRate = Math.max(0, parseFloat(cfg.fillRate) || 0);
        if (cfg.drainRate !== undefined) this.drainRate = Math.max(0, parseFloat(cfg.drainRate) || 0);
        if (cfg.initialLevel !== undefined) this.setLevel(cfg.initialLevel);
        if (cfg.valveOpen !== undefined) this.setValve(cfg.valveOpen === true || cfg.valveOpen === 'true');
        this.config = Object.assign({}, this.config, {
            label: this.label, sourceMotor: this.sourceMotor, speedThreshold: this.speedThreshold,
            lowLimit: this.lowLimit, highLimit: this.highLimit, fillRate: this.fillRate,
            drainRate: this.drainRate, initialLevel: this.level, valveOpen: this.valveOpen,
        });
        this.markDirty();
        this._refreshIfDirty(true);
    }
}

export default PressureWaterTank;
