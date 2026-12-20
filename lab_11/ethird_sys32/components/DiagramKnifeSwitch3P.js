import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramKnifeSwitch3P — 三极刀开关（原理图风格，QS）
 *
 * 外形照教材主电路图：三相各一把刀片，三刀之间用虚线表示机械联动，
 * 左侧一根操作手柄；合闸时刀片竖直压在下方静触点上，分闸时刀片上抬约 35°。
 *
 * ── 电路模型 ───────────────────────────────────────────────
 *   type = 'ACB'（复用三极开关的求解通道：合闸 0.001Ω / 分闸 1e9Ω，
 *   CircuitUtils + DeviceStamps 已按 l1..l3 / t1..t3 处理），
 *   状态存 `_state`（'on' / 'off'）。
 *
 * ── 端口 ───────────────────────────────────────────────────
 *   l1 l2 l3 —— 上端（电源侧）
 *   t1 t2 t3 —— 下端（负载侧）
 *
 * ── 可配置参数 ─────────────────────────────────────────────
 *   label       : 位号（默认 'QS'）
 *   initState   : 初始状态 'off' / 'on'（默认 'off'）
 */
export class DiagramKnifeSwitch3P extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width = Math.max(170, config.width || 210);
        this.height = Math.max(150, config.height || 190);

        this.type = 'ACB';
        this.special = 'KNIFE3P';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            label: this.label,
            initState: this._state,
        };

        this._poleX.forEach((x, i) => {
            this.addPort(x, 2, ['l1', 'l2', 'l3'][i], 'wire');
            this.addPort(x, this.height - 2, ['t1', 't2', 't3'][i], 'wire', 'p');
        });
    }

    _recalcGeometry() {
        const W = this.width, H = this.height;
        const xs = [0.21, 0.5, 0.79].map((k) => Math.round(W * k));
        this._poleX = xs;
        this._topY = Math.round(H * 0.28);      // 上静触点
        this._botY = Math.round(H * 0.62);      // 下静触点
        this._linkY = Math.round(H * 0.80);     // 机械联动虚线
        this._contactR = 4.5;
    }

    _initParameters(config) {
        this.label = config.label || 'QS';
        this._state = config.initState === 'on' ? 'on' : 'off';
        this._openAng = -35;                    // 分闸角度（度）
        this._curAng = this._state === 'on' ? 0 : this._openAng;
        this._targetAng = this._curAng;
        this._animDur = 0.12;
        this._animT = 0;
        this._animating = false;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    _drawStaticParts() {
        const { _poleX: xs, _topY, _botY, _contactR: R } = this;

        xs.forEach((x) => {
            // 上引线 / 下引线
            this._staticGroup.add(new Konva.Line({
                points: [x, 2, x, _topY - R], stroke: '#111111', strokeWidth: 2.4,
            }));
            this._staticGroup.add(new Konva.Line({
                points: [x, _botY + R, x, this.height - 2], stroke: '#111111', strokeWidth: 2.4,
            }));
            // 上静触点
            this._staticGroup.add(new Konva.Circle({
                x, y: _topY, radius: R, fill: '#111111',
            }));
            // 下静触点（开口 U 形，示意夹口）
            this._staticGroup.add(new Konva.Arc({
                x, y: _botY, innerRadius: R - 1.6, outerRadius: R + 1.6,
                angle: 180, rotation: 0, stroke: '#111111', strokeWidth: 1.8,
            }));
        });

        // 机械联动虚线（三刀之间）
        this._staticGroup.add(new Konva.Line({
            points: [xs[0] - 26, this._linkY, xs[2] + 26, this._linkY],
            stroke: '#111111', strokeWidth: 1.6, dash: [14, 8],
        }));
        // 三根引出到虚线的小竖线
        xs.forEach((x) => {
            this._staticGroup.add(new Konva.Line({
                points: [x, this._linkY, x, this._linkY - 12],
                stroke: '#111111', strokeWidth: 1.2, dash: [4, 3],
            }));
        });
        // 左侧操作手柄
        this._staticGroup.add(new Konva.Line({
            points: [xs[0] - 26, this._linkY, xs[0] - 58, this._linkY + 14],
            stroke: '#111111', strokeWidth: 3, lineCap: 'round',
        }));
        this._staticGroup.add(new Konva.Circle({
            x: xs[0] - 58, y: this._linkY + 14, radius: 6, fill: '#111111',
        }));

        // 位号
        this._staticGroup.add(new Konva.Text({
            x: xs[0] - 62, y: 8, text: this.label,
            fontSize: 17, fontStyle: 'bold', fill: '#111111',
        }));
    }

    _createDynamicNodes() {
        this._blades = [];
        this._poleX.forEach((x) => {
            const g = new Konva.Group({
                x, y: this._topY, rotation: this._curAng,
            });
            // 刀片
            g.add(new Konva.Line({
                points: [0, this._contactR, 0, this._botY - this._topY - 3],
                stroke: '#111111', strokeWidth: 4, lineCap: 'round',
            }));
            // 刀口小圆
            g.add(new Konva.Circle({
                x: 0, y: this._botY - this._topY - 3, radius: 3.4, fill: '#111111',
            }));
            this._dynamicGroup.add(g);
            this._blades.push(g);
        });
    }

    _bindInteraction() {
        const hit = new Konva.Rect({
            x: 0, y: 0, width: this.width, height: this.height,
            fill: 'rgba(0,0,0,0)',
        });
        hit.on('click tap', (e) => {
            e.cancelBubble = true;
            this.toggle();
        });
        hit.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
        hit.on('mouseleave', () => { document.body.style.cursor = 'default'; });
        this._interactGroup.add(hit);
        this._parts = this._parts || {};
        this._parts.blade = { x: 0, y: 0, w: this.width, h: this.height, node: hit };
    }

    // ══════════════ 动作 ══════════════

    close() {
        if (this._state === 'on') return;
        this._state = 'on';
        this._startAnim(0);
    }

    open() {
        if (this._state === 'off') return;
        this._state = 'off';
        this._startAnim(this._openAng);
    }

    toggle() {
        if (this._state === 'on') this.open(); else this.close();
    }

    isClosed() { return this._state === 'on'; }

    // ACB 求解通道需要用到的空实现
    isTripped() { return false; }
    isGrounded() { return false; }
    trip() { this.open(); }
    resetTrip() { }

    _startAnim(target) {
        this._targetAng = target;
        this._angFrom = this._curAng;
        this._animT = 0;
        this._animating = true;
    }

    tick(dt) {
        if (this._animating) {
            this._animT += dt / this._animDur;
            if (this._animT >= 1) {
                this._animT = 1;
                this._animating = false;
            }
            const e = 0.5 - 0.5 * Math.cos(this._animT * Math.PI);
            this._curAng = this._angFrom + (this._targetAng - this._angFrom) * e;
            this._blades.forEach((g) => g.rotation(this._curAng));
            this.markDirty();
            this._refreshIfDirty();
        }
    }

    getConfigFields() {
        return [
            { label: '位号', key: 'label', type: 'text' },
            { label: '初始状态（on/off）', key: 'initState', type: 'text' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.label !== undefined) {
            this.label = cfg.label;
            this._staticGroup.destroyChildren();
            this._drawStaticParts();
            this._forceCacheFlush(true);
        }
        if (cfg.initState !== undefined) {
            if (cfg.initState === 'on') this.close(); else this.open();
        }
        this.config = { ...this.config, ...cfg };
    }
}
