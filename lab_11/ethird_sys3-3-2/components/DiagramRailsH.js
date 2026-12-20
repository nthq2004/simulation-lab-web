import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramRailsH —— 控制回路上下母线与竖向抽头（原理图风格，竖立格式）
 * ═══════════════════════════════════════════════════════════════════════════
 *  一块「端子上、下母线」：上边一条水平母线（标号 1）、下边一条水平母线（标号 2），
 *  两条母线上按 `tapXs` 各引出若干竖向抽头端口，供各条竖向支路（rung）
 *  从上母线取电、回到下母线。
 *
 *  ── 端口 ───────────────────────────────────────────────────
 *    u1 … un —— 上母线抽头（自左向右对应 tapXs）
 *    d1 … dn —— 下母线抽头
 *  ── 可配置参数 ─────────────────────────────────────────────
 *    tapXs       : 抽头的组件内 x 坐标数组
 *    topLabel    : 上母线标号（默认 '1'）
 *    bottomLabel : 下母线标号（默认 '2'）
 *    dividerXs   : 需要画的竖向分隔线（如把记忆电路分区）
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class DiagramRailsH extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this._tapXs = Array.isArray(config.tapXs) && config.tapXs.length
            ? config.tapXs.map((v) => parseFloat(v))
            : [100, 300, 500];
        this.width  = Math.max(300, config.width  || 1600);
        this.height = Math.max(200, config.height || 900);
        // 上母线抽头与下母线抽头可分别给定（数量不必相同）
        this._topTapXs = Array.isArray(config.topTapXs) ? config.topTapXs.map(Number) : this._tapXs;
        this._botTapXs = Array.isArray(config.botTapXs) ? config.botTapXs.map(Number) : this._tapXs;
        this._dividerXs = Array.isArray(config.dividerXs) ? config.dividerXs.map(Number) : [];
        // 中间母线（如「KT1 延时闭合后的控制电源」母线 A）
        this._midTapXs = Array.isArray(config.midTapXs) ? config.midTapXs.map(Number) : [];
        this._midY = config.midY !== undefined ? parseFloat(config.midY) : 0;
        // 上母线的绘制范围（如只画 30 px 的一小段，其余由上母线 A 继续）
        this._topSpan = Array.isArray(config.topSpan) ? config.topSpan.map(Number) : null;
        // 母线 A 的绘制范围
        this._midSpan = Array.isArray(config.midSpan) ? config.midSpan.map(Number) : null;

        this.type = 'rails_h';
        this.special = 'diagram_rails_h';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            width: this.width,
            height: this.height,
            tapXs: this._tapXs,
            topLabel: this._topLabel,
            bottomLabel: this._bottomLabel,
        };

        this._topTapXs.forEach((x, i) => {
            this.addPort(x, this._topY, `u${i + 1}`, 'wire');
        });
        this._botTapXs.forEach((x, i) => {
            this.addPort(x, this._botY, `d${i + 1}`, 'wire');
        });
        this._midTapXs.forEach((x, i) => {
            this.addPort(x, this._midY, `m${i + 1}`, 'wire');
        });
    }

    _recalcGeometry() {
        this._railX1 = 30;
        this._railX2 = this.width - 30;
        this._topY = 22;
        this._botY = this.height - 22;
    }

    _initParameters(config) {
        this._topLabel = config.topLabel || '1';
        this._bottomLabel = config.bottomLabel || '2';
        this.label = config.label || '';
    }

    _init() {
        this._drawStaticParts();
    }

    _drawStaticParts() {
        const { _railX1, _railX2, _topY, _botY } = this;

        // 上下母线
        const topX1 = this._topSpan ? this._topSpan[0] : _railX1;
        const topX2 = this._topSpan ? this._topSpan[1] : _railX2;
        // 下母线：默认只画到首/末抽头（左右多余部分截掉）
        const bx1 = this._botSpan ? this._botSpan[0] : Math.min(...this._botTapXs);
        const bx2 = this._botSpan ? this._botSpan[1] : Math.max(...this._botTapXs);
        this._staticGroup.add(new Konva.Line({
            points: [topX1, _topY, topX2, _topY], stroke: '#111111', strokeWidth: 2.6,
        }));
        this._staticGroup.add(new Konva.Line({
            points: [bx1, _botY, bx2, _botY], stroke: '#111111', strokeWidth: 2.6,
        }));

        // 左端端号：'1' 标在母线 1 上方，'2' 标在下母线左端
        this._staticGroup.add(new Konva.Text({
            x: topX1 - 14, y: _topY - 26, width: 24, height: 20,
            text: String(this._topLabel), fontSize: 15, fontStyle: 'bold', fill: '#111111',
            align: 'center', verticalAlign: 'middle', listening: false,
        }));
        this._staticGroup.add(new Konva.Text({
            x: bx1 - 14, y: _botY + 4, width: 24, height: 20,
            text: String(this._bottomLabel), fontSize: 15, fontStyle: 'bold', fill: '#111111',
            align: 'center', verticalAlign: 'middle', listening: false,
        }));

        // 中间母线（母线 A）
        if (this._midTapXs.length) {
            const xs = this._midTapXs;
            const ms = this._midSpan || [Math.min(...xs), Math.max(...xs)];   // 端点开始、端点结束
            this._staticGroup.add(new Konva.Line({
                points: [ms[0], this._midY, ms[1], this._midY],
                stroke: '#111111', strokeWidth: 2.4,
            }));
            // 'A' 标在母线 A 的右端上方
            this._staticGroup.add(new Konva.Text({
                x: ms[1] - 20, y: this._midY - 26, width: 24, height: 20,
                text: 'A', fontSize: 15, fontStyle: 'bold', fill: '#111111',
                align: 'center', verticalAlign: 'middle', listening: false,
            }));
        }

        // 竖向分隔线
        this._dividerXs.forEach((x) => {
            this._staticGroup.add(new Konva.Line({
                points: [x, _topY, x, _botY], stroke: '#9aa5ad', strokeWidth: 1.2, dash: [8, 6],
            }));
        });
    }

    tick() { }

    getConfigFields() {
        return [
            { label: '上母线标号', key: 'topLabel', type: 'text' },
            { label: '下母线标号', key: 'bottomLabel', type: 'text' },
        ];
    }

    onConfigUpdate(cfg) {
        this.config = { ...this.config, ...cfg };
    }
}

export default DiagramRailsH;
