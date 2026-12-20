import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramSelectorSwitch — 转换开关（原理图风格，单刀多掷）
 *
 * 外形照教材控制电路图：左侧公共端 com 引出到转轴，转轴上的动刀片
 * 摆向右侧若干个静触点（t1…tn），每个静触点上方标出档位名称
 * （如「遥」「自」或「运」「备」）。当前接通的档位静触点填绿。
 *
 * ── 电路模型 ───────────────────────────────────────────────
 *   type = 'SPNT'（CircuitTopology 按 `_position` 把 com 与 `t{_position}` 短接）
 *
 * ── 端口 ───────────────────────────────────────────────────
 *   com —— 公共端（左侧）
 *   t1 … tn —— 各档位触点（右侧，自上而下）
 *
 * ── 操作 ───────────────────────────────────────────────────
 *   点击右半区 → 顺时针换下一档；点击左半区 → 逆时针换上一档；
 *   到端点不循环（最小档再点左侧仍停在最小档）。
 *
 * ── 可配置参数 ─────────────────────────────────────────────
 *   label       : 位号（默认 'SA'）
 *   throwLabels : 档位名称数组（默认 ['T1','T2']）
 *   initPosition: 初始档位（1 起）
 */
export class DiagramSelectorSwitch extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this._throwLabels = Array.isArray(config.throwLabels) && config.throwLabels.length
            ? config.throwLabels.slice()
            : ['T1', 'T2'];
        this._nThrows = this._throwLabels.length;
        // 档位数决定高度：每档纵向间隔 52，上下各留 40
        this._gap = 52;
        // ── 外观微调（按图纸需要）──
        this._leadUpShrink   = Number(config.leadUpShrink   || 0);  // com 引线（竖置后=上引线）缩短量
        this._leadDownShrink = Number(config.leadDownShrink || 0);  // 档位引线（竖置后=下引线）缩短量
        this._bladeShrink    = Number(config.bladeShrink    || 0);  // 动触臂线条缩短量（触点仍落在静触点上）
        this._bladeScale     = config.bladeScale !== undefined ? Number(config.bladeScale) : 1;  // 动触臂长度缩放
        this._gapPx          = config.gapPx !== undefined ? Number(config.gapPx) : null;          // 档位间距（像素，覆盖默认）
        this._labelOffsets   = Array.isArray(config.labelOffsets) ? config.labelOffsets : null;
        this._redThrows      = Array.isArray(config.redThrows) ? config.redThrows.map(Number) : [];
        this.width = Math.max(150, config.width || 200);
        this.height = Math.max(110, (this._nThrows - 1) * this._gap + 80);

        this.type = 'SPNT';
        this.special = 'SELECTOR';
        // 位图缓存会被整页缩放放大 → 中文小字发虚，故本组件不走静态位图缓存
        this.cache = false;

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            label: this.label,
            throwLabels: this._throwLabels,
            initPosition: this._position,
        };

        this.addPort(0, this._comY, 'com', 'wire');
        this._throwY.forEach((y, i) => {
            this.addPort(this._throwPortX, y, `t${i + 1}`, 'wire');
        });
    }

    _recalcGeometry() {
        const W = this.width;
        const k = this._bladeScale > 0 ? this._bladeScale : 1;   // 动触臂长度比例
        // 动触臂变短 → 档位间距、整体高度按同一比例缩小（下方静触点随之上移）
        this._gap = this._gapPx !== null ? this._gapPx : Math.round(52 * k);
        this.height = Math.max(56, (this._nThrows - 1) * this._gap + Math.round(80 * k));
        this._comY = this.height / 2;
        this._pivotX = Math.round(W * 0.34) - this._leadUpShrink;     // 上引线缩短 → 转轴靠近 com 端口
        const baseX = Math.round(W * 0.74) + this._leadDownShrink;    // 下引线缩短后的触点位置（按满臂长）
        this._throwX = this._pivotX + Math.round((baseX - this._pivotX) * k);  // 动触点仍落在静触点上
        // 下引线（静触点 → 档位端口）保持原长：端口随静触点一起内移
        this._leadLen    = Math.max(10, W - baseX);
        this._throwPortX = this._throwX + this._leadLen;
        const mid = (this._nThrows - 1) / 2;
        this._throwY = [];
        for (let i = 0; i < this._nThrows; i++) {
            this._throwY.push(Math.round(this._comY + (i - mid) * this._gap));
        }
        this._contactR = 4.6;
    }

    _initParameters(config) {
        this.label = config.label || 'SA';
        const p = parseInt(config.initPosition);
        this._position = (p >= 1 && p <= this._nThrows) ? p : 1;
        this._bladeAng = this._angOf(this._position);
        this._animTarget = this._bladeAng;
        this._animFrom = this._bladeAng;
        this._animT = 1;
        this._animating = false;
        this._animDur = 0.10;
    }

    _angOf(pos) {
        const y = this._throwY[pos - 1];
        const dx = this._throwX - this._pivotX;
        const dy = y - this._comY;
        return Math.atan2(dy, dx) * 180 / Math.PI;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    _drawStaticParts() {
        const { _comY, _pivotX, _throwX, _throwY, _contactR: R } = this;

        // com 引线
        this._staticGroup.add(new Konva.Line({
            points: [0, _comY, _pivotX, _comY], stroke: '#111111', strokeWidth: 2.2,
        }));
        // 转轴
        this._staticGroup.add(new Konva.Circle({
            x: _pivotX, y: _comY, radius: R * 0.9, fill: '#111111',
        }));

        // 各档位静触点 + 引线 + 名称
        _throwY.forEach((y, i) => {
            const isRed = this._redThrows.indexOf(i + 1) >= 0;
            const clr = isRed ? '#e01b1b' : '#111111';
            this._staticGroup.add(new Konva.Line({
                points: [_throwX, y, this._throwPortX, y], stroke: clr, strokeWidth: 2.2,
            }));
            this._staticGroup.add(new Konva.Circle({
                x: _throwX, y, radius: R, fill: clr,
            }));
            const off = (this._labelOffsets && this._labelOffsets[i]) || [0, 0];
            this._staticGroup.add(new Konva.Text({
                x: _throwX - 24 + (off[0] || 0), y: y - 30 + (off[1] || 0), width: 48,
                text: this._throwLabels[i] || `T${i + 1}`,
                fontSize: 16, fontStyle: 'bold',
                fontFamily: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Arial, sans-serif',
                fill: isRed ? '#d81b1b' : '#111111',
                align: 'center', wrap: 'none',
            }));
        });

        // 位号：竖置（rotation 90）时放在上端引线的左边；横置时放左上角
        {
            const rot = (this.group && typeof this.group.rotation === 'function') ? this.group.rotation() : 0;
            if (Math.abs(rot) > 1) {
                const lw = 46, lh = 18;
                const t = new Konva.Text({
                    text: this.label, width: lw, height: lh, fontSize: 17, fontStyle: 'bold',
                    fontFamily: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Arial, sans-serif',
                    fill: '#111111', align: 'center', verticalAlign: 'middle', listening: false,
                });
                t.offsetX(lw / 2);
                t.offsetY(lh / 2);
                // 局部 (x, y) → 屏幕 (−y, x)：取负的 y 得到屏幕左侧
                t.x(8);
                t.y(this._comY + 8 + lw / 2);
                t.rotation(-rot);
                this._staticGroup.add(t);
            } else {
                this._staticGroup.add(new Konva.Text({
                    x: 2, y: 2, text: this.label, fontSize: 17, fontStyle: 'bold',
                    fontFamily: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Arial, sans-serif',
                    fill: '#111111',
                }));
            }
        }
    }

    _createDynamicNodes() {
        const { _pivotX, _comY, _throwX } = this;
        this._blade = new Konva.Group({
            x: _pivotX, y: _comY, rotation: this._bladeAng,
        });
        this._bladeLine = new Konva.Line({
            points: [4, 0, _throwX - _pivotX, 0], stroke: '#111111', strokeWidth: 3.4, lineCap: 'round',
        });
        this._blade.add(this._bladeLine);
        this._bladeTip = new Konva.Circle({
            x: _throwX - _pivotX, y: 0, radius: 3, fill: '#111111',
        });
        this._blade.add(this._bladeTip);
        this._syncBlade();
        this._dynamicGroup.add(this._blade);

        // 档位选中高亮
        this._glows = [];
        this._throwY.forEach((y, i) => {
            const g = new Konva.Circle({
                x: _throwX, y, radius: 9,
                fill: 'rgba(40, 190, 70, 0.55)',
                visible: (i + 1) === this._position,
                listening: false,
            });
            this._dynamicGroup.add(g);
            this._glows.push(g);
        });
        // 高亮放到触点下面
        this._glows.forEach((g) => g.moveToBottom());
    }

    _bindInteraction() {
        const hit = new Konva.Rect({
            x: 0, y: 0, width: this._throwPortX + 4, height: this.height,
            fill: 'rgba(0,0,0,0)',
        });
        hit.on('click tap', (e) => {
            e.cancelBubble = true;
            const stage = this.group.getStage();
            const ptr = stage && stage.getPointerPosition ? stage.getPointerPosition() : null;
            let dir = 1;
            if (ptr) {
                const local = this.group.getAbsoluteTransform().copy().invert().point(ptr);
                dir = local.x >= this.width / 2 ? 1 : -1;
            }
            this.cyclePosition(dir);
        });
        hit.on('mouseenter', () => { document.body.style.cursor = 'pointer'; });
        hit.on('mouseleave', () => { document.body.style.cursor = 'default'; });
        this._interactGroup.add(hit);
        this._parts = this._parts || {};
        this._parts.handle = { x: 0, y: 0, w: this._throwPortX + 4, h: this.height, node: hit };
    }

    /**
     * 按当前档位的静触点动态设定动触臂长度：
     * 臂长 = 转轴到该静触点的实际距离 → 动触点始终与静触点重合
     */
    _syncBlade() {
        if (!this._bladeLine || !this._bladeTip) return;
        const y = this._throwY[this._position - 1];
        const dx = this._throwX - this._pivotX;
        const dy = (y === undefined ? this._comY : y) - this._comY;
        const len = Math.max(8, Math.hypot(dx, dy)) - this._bladeShrink;
        this._bladeLine.points([4, 0, len, 0]);
        this._bladeTip.x(len);
    }

    // ══════════════ 档位 ══════════════

    getPosition() { return this._position; }

    /** 顺时针(+1)/逆时针(-1) 换档：到端点不循环 */
    cyclePosition(dir = 1) {
        const next = Math.min(this._nThrows, Math.max(1, this._position + (dir > 0 ? 1 : -1)));
        if (next !== this._position) this.setPosition(next);
    }

    setPosition(pos) {
        const p = Math.min(this._nThrows, Math.max(1, parseInt(pos) || 1));
        if (p === this._position) return;
        this._position = p;
        this._syncBlade();
        this._startAnim(this._angOf(p));
        this._glows.forEach((g, i) => g.visible((i + 1) === p));
        this.markDirty();
        this._refreshIfDirty();
    }

    isOnThrow(i) { return this._position === i; }

    _startAnim(target) {
        this._animFrom = this._bladeAng;
        this._animTarget = target;
        this._animT = 0;
        this._animating = true;
    }

    tick(dt) {
        if (!this._animating) return;
        this._animT += dt / this._animDur;
        if (this._animT >= 1) {
            this._animT = 1;
            this._animating = false;
        }
        const e = 0.5 - 0.5 * Math.cos(this._animT * Math.PI);
        this._bladeAng = this._animFrom + (this._animTarget - this._animFrom) * e;
        this._blade.rotation(this._bladeAng);
        this.markDirty();
        this._refreshIfDirty();
    }

    getConfigFields() {
        return [
            { label: '位号', key: 'label', type: 'text' },
            { label: '初始档位（1 起）', key: 'initPosition', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.initPosition !== undefined) this.setPosition(parseInt(cfg.initPosition));
        this._staticGroup.destroyChildren();
        this._drawStaticParts();
        this._forceCacheFlush(true);
        this.config = { ...this.config, ...cfg };
    }
}
