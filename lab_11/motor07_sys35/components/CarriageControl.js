import { BaseComponent } from './BaseComponent.js';

/**
 * CarriageControl — 小车自动往返控制的对象（工艺演示件）
 *
 * 组成：地面 + 左墙（限位开关 A）+ 右墙（限位开关 B）+ 小车（车身 + 两只带辐条的车轮）。
 *
 * ── 运动 ─────────────────────────────────────────────────────
 *  · 由主回路电动机 im01 的转向驱动：**正转（rpm > 0）→ 小车向右**，**反转（rpm < 0）→ 向左**；
 *  · 速度按电动机实际转速与额定转速之比缩放：额定转速下 **从最左到最右用时 travelTime（默认 20 s）**；
 *  · 车轮随位移滚动（辐条旋转，转向与滚动方向一致）。
 *
 * ── 限位开关 ─────────────────────────────────────────────────
 *  · 小车压上限位开关（车身端面进入舌片长度 swW 以内）→ 该开关**舌片宽度减半**、变红，表示"开关动作"；
 *  · 电路侧的 4 只触头（A 常开 / A 常闭 / B 常开 / B 常闭）通过 `isPressed('A' | 'B')` 读取本组件状态：
 *    动作时 **常开触点闭合、常闭触点断开**；
 *  · 小车被极限位置钳位，不会穿过墙壁；限位松开后舌片自动恢复原长。
 *
 * ── 公开 API ─────────────────────────────────────────────────
 *  isPressed(key)          key = 'A' | 'B'，返回该限位开关是否动作
 *  getCartRatio()          小车行程比例 0（最左）~ 1（最右）
 *  setCartRatio(r)         程序化设置小车位置（用于演示/复位）
 *  resetCart()             小车回到初始位置（config.startRatio）
 */
export class CarriageControl extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(520, config.width  || 900);
        this.height = Math.max(200, config.height || 300);

        this.type  = 'carriage_control';
        this.cache = 'fixed';
        this.label = config.label || '小车';

        // ── 运动参数 ──
        this._travelTime = Number(config.travelTime) > 0 ? Number(config.travelTime) : 20;  // 最左→最右 (s)
        this._ratedRpm   = Number(config.ratedRpm)   > 0 ? Number(config.ratedRpm)   : 1440;
        this._startRatio = Number.isFinite(config.startRatio) ? config.startRatio : 0.35;

        this._wheelAng = 0;              // 车轮累计转角 (rad)
        this._aPressed = false;
        this._bPressed = false;

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            label:      this.label,
            travelTime: this._travelTime,
            ratedRpm:   this._ratedRpm,
            startRatio: this._startRatio,
        };
    }

    _recalcGeometry() {
        const W = this.width, H = this.height;

        // 地面 / 墙体
        this._groundY = H - 46;
        this._wallT   = 7;
        this._xWallL  = 96;
        this._xWallR  = W - 96;

        // 小车
        this._cartW  = 170;
        this._cartH  = 62;
        this._wheelR = 20;

        // 限位开关舌片
        this._swW = 26;
        this._swH = 10;

        // 车身高度
        this._cartBottom = this._groundY - this._wheelR * 2;
        this._cartTop    = this._cartBottom - this._cartH;
        this._barY       = this._cartTop + this._cartH * 0.35;   // 舌片高度（车身偏上）

        // 墙体只比小车高 10 px
        this._wallTop = this._cartTop - 10;

        // 行程：顶住（已被压短的）限位开关即到达极限位置，不能再前进
        const innerL = this._xWallL + this._wallT / 2;
        const innerR = this._xWallR - this._wallT / 2;
        this._cartMinX = innerL + this._swW / 2;
        this._cartMaxX = innerR - this._cartW - this._swW / 2;
        this._cartX    = this._cartMinX + (this._cartMaxX - this._cartMinX) * this._startRatio;
        this._vMax     = (this._cartMaxX - this._cartMinX) / this._travelTime;   // px/s
    }

    _initParameters(config) {}

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
    }

    // ─── 静态层：地面 + 两侧墙壁 + 限位开关名称 ───
    _drawStaticParts() {
        const g = this._staticGroup;

        // 地面（只在两侧墙之间，不向外延伸）
        g.add(new Konva.Line({
            points: [
                this._xWallL - this._wallT / 2, this._groundY,
                this._xWallR + this._wallT / 2, this._groundY,
            ],
            stroke: '#1a1a1a', strokeWidth: 6, lineCap: 'butt',
        }));

        // 左侧墙 / 右侧墙
        g.add(new Konva.Line({
            points: [this._xWallL, this._wallTop, this._xWallL, this._groundY],
            stroke: '#1a1a1a', strokeWidth: 7,
        }));
        g.add(new Konva.Line({
            points: [this._xWallR, this._wallTop, this._xWallR, this._groundY],
            stroke: '#1a1a1a', strokeWidth: 7,
        }));

        // 限位开关名称（墙外侧）
        g.add(new Konva.Text({
            x: 2, y: this._barY - 9, width: this._xWallL - 14,
            text: '限位开关A', fontSize: 13.5, fill: '#333', align: 'right',
        }));
        g.add(new Konva.Text({
            x: this._xWallR + 14, y: this._barY - 9, width: this.width - this._xWallR - 16,
            text: '限位开关B', fontSize: 13.5, fill: '#333', align: 'left',
        }));
    }

    // ─── 动态层：小车（车身 + 车轮）+ 两只限位开关舌片 ───
    _createDynamicNodes() {
        const GY = this._groundY, R = this._wheelR;

        // 小车
        this._cartGroup = new Konva.Group({ x: this._cartX, y: 0 });
        this._cartGroup.add(new Konva.Rect({
            x: 0, y: this._cartTop, width: this._cartW, height: this._cartH,
            fill: '#fafafa', stroke: '#1a1a1a', strokeWidth: 3, cornerRadius: 2,
        }));
        this._cartGroup.add(new Konva.Rect({
            x: 12, y: this._cartTop + 12, width: this._cartW - 24, height: 6,
            fill: '#dcdcdc',
        }));

        // 两只车轮（可旋转，辐条显示滚动）
        this._wheels = [];
        [0.28, 0.72].forEach(ratio => {
            const wg = new Konva.Group({ x: this._cartW * ratio, y: GY - R });
            wg.add(new Konva.Circle({ radius: R, fill: '#eeeeee', stroke: '#1a1a1a', strokeWidth: 3 }));
            wg.add(new Konva.Line({ points: [-(R - 3), 0, R - 3, 0], stroke: '#1a1a1a', strokeWidth: 2 }));
            wg.add(new Konva.Line({ points: [0, -(R - 3), 0, R - 3], stroke: '#1a1a1a', strokeWidth: 2 }));
            wg.add(new Konva.Circle({ radius: R * 0.26, fill: '#fafafa', stroke: '#1a1a1a', strokeWidth: 2 }));
            this._cartGroup.add(wg);
            this._wheels.push(wg);
        });
        this._dynamicGroup.add(this._cartGroup);

        // 限位开关舌片（画在小车之上，动作变短后仍可见）
        this._swA = new Konva.Rect({
            x: this._xWallL + this._wallT / 2,
            y: this._barY - this._swH / 2,
            width: this._swW, height: this._swH,
            fill: '#1a1a1a',
        });
        this._swB = new Konva.Rect({
            x: this._xWallR - this._wallT / 2 - this._swW,
            y: this._barY - this._swH / 2,
            width: this._swW, height: this._swH,
            fill: '#1a1a1a',
        });
        this._dynamicGroup.add(this._swA);
        this._dynamicGroup.add(this._swB);
    }

    // ─── 动态刷新 ───
    _updateDynamic() {
        // 小车位置与车轮滚动
        if (this._cartGroup.x() !== this._cartX) this._cartGroup.x(this._cartX);
        const deg = this._wheelAng * 180 / Math.PI;
        this._wheels.forEach(w => w.rotation(deg));

        // 限位开关：动作时舌片宽度减半 + 变红
        const wA = this._aPressed ? this._swW / 2 : this._swW;
        if (Math.abs(this._swA.width() - wA) > 0.01) {
            this._swA.width(wA);
            this._swA.fill(this._aPressed ? '#d81e1e' : '#1a1a1a');
        }
        const wB = this._bPressed ? this._swW / 2 : this._swW;
        if (Math.abs(this._swB.width() - wB) > 0.01) {
            this._swB.width(wB);
            this._swB.x(this._xWallR - this._wallT / 2 - wB);
            this._swB.fill(this._bPressed ? '#d81e1e' : '#1a1a1a');
        }
    }

    tick(dt) {
        const dtv = (typeof dt === 'number' && dt > 0) ? dt : 1 / 20;

        // 用真实经过时间推进小车（物理循环实际帧率可能低于 20 fps，
        // 用固定 dt 会让"全程 20 s"变成 30 s 以上；此处按墙钟时间走）。
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        let dtr = this._lastNow ? (now - this._lastNow) / 1000 : dtv;
        this._lastNow = now;
        if (!Number.isFinite(dtr) || dtr < 0) dtr = dtv;
        if (dtr > 0.25) dtr = 0.25;   // 掉帧/切标签页时避免瞬移

        // ── 由电动机转向驱动 ──
        const motor = this.sys && this.sys.comps ? this.sys.comps['im01'] : null;
        let v = 0;
        if (motor) {
            const rpm = (typeof motor.getSpeed === 'function') ? motor.getSpeed() : (motor.rpm || 0);
            if (Math.abs(rpm) > 1) {
                const k = Math.min(1, Math.abs(rpm) / this._ratedRpm);
                v = Math.sign(rpm) * this._vMax * k;
            }
        }

        if (v !== 0) {
            const nx = this._cartX + v * dtr;
            this._cartX = Math.max(this._cartMinX, Math.min(this._cartMaxX, nx));
            this._wheelAng += (v * dtr) / this._wheelR;
            const TAU = Math.PI * 2;
            if (this._wheelAng > TAU || this._wheelAng < -TAU) this._wheelAng %= TAU;
        }

        // ── 限位开关动作判定：车身端面压到舌片（距墙面 ≤ 舌片原长）即动作 ──
        //    极限位置已按"压短后的舌片"留出 swW/2，因此顶住时车身正好停住、不再前进
        const aP = this._cartX <= this._cartMinX + this._swW / 2;
        const bP = this._cartX >= this._cartMaxX - this._swW / 2;
        if (aP !== this._aPressed || bP !== this._bPressed) {
            this._aPressed = aP;
            this._bPressed = bP;
            this._updateDynamic();
            this.markDirty();
            this._refreshIfDirty();
            return;
        }

        this._updateDynamic();
        this.markDirty();
        this._refreshIfDirty();
    }

    // ─── 公开 API ───
    /**
     * 可识别部件中心（画布绝对坐标）：cart / sw-a / sw-b / track（随小车位置实时计算），
     * 供工作流 find / op 的箭头精确定位。
     */
    getClickablePartCenter(partId) {
        let lx, ly;
        if (partId === 'cart') {
            lx = this._cartX + this._cartW / 2;
            ly = (this._cartTop + this._groundY) / 2;
        } else if (partId === 'sw-a') {
            lx = this._xWallL + this._wallT / 2 + (this._aPressed ? this._swW / 4 : this._swW / 2);
            ly = this._barY;
        } else if (partId === 'sw-b') {
            lx = this._xWallR - this._wallT / 2 - (this._bPressed ? this._swW / 4 : this._swW / 2);
            ly = this._barY;
        } else if (partId === 'track') {
            lx = (this._cartMinX + this._cartMaxX + this._cartW) / 2;
            ly = this._groundY;
        } else {
            return super.getClickablePartCenter ? super.getClickablePartCenter(partId) : null;
        }
        if (this.group && typeof this.group.getAbsoluteTransform === 'function') {
            const pt = this.group.getAbsoluteTransform().point({ x: lx, y: ly });
            return { x: pt.x, y: pt.y };
        }
        return { x: this.group.x() + lx, y: this.group.y() + ly };
    }

    isPressed(key) {
        return key === 'A' ? this._aPressed : (key === 'B' ? this._bPressed : false);
    }

    getCartRatio() {
        const span = this._cartMaxX - this._cartMinX;
        return span > 0 ? (this._cartX - this._cartMinX) / span : 0;
    }

    setCartRatio(ratio) {
        const k = Math.max(0, Math.min(1, Number(ratio) || 0));
        this._cartX = this._cartMinX + (this._cartMaxX - this._cartMinX) * k;
        this._aPressed = this._cartX <= this._cartMinX + this._swW / 2;
        this._bPressed = this._cartX >= this._cartMaxX - this._swW / 2;
        this._updateDynamic();
        this.markDirty();
        this._refreshIfDirty(true);
    }

    resetCart() {
        this._wheelAng = 0;
        this.setCartRatio(this._startRatio);
    }

    getConfigFields() {
        return [
            { key: 'travelTime', label: '全程往返时间 (s)', type: 'number' },
            { key: 'ratedRpm',   label: '电动机额定转速 (r/min)', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.travelTime > 0) this._travelTime = Number(cfg.travelTime);
        if (cfg.ratedRpm > 0) this._ratedRpm = Number(cfg.ratedRpm);
        this._vMax = (this._cartMaxX - this._cartMinX) / this._travelTime;
        this.config = { ...this.config, ...cfg };
    }
}
