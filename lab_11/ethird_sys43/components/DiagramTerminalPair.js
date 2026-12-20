import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramTerminalPair — 端子对（原理图风格，上下排列）
 *
 * 主电路上引出控制回路电源的两只端子（如标注 1 在上、2 在下；3 在上、4 在下），
 * 画成两个上下排列的带编号空心圆端子，各引出一只端口。
 *
 * ── 端口 ───────────────────────────────────────────────────
 *   a —— 上方端子（标号 1 / 3）
 *   b —— 下方端子（标号 2 / 4）
 *
 * ── 可配置参数 ─────────────────────────────────────────────
 *   labels : 两个端子的标号（默认 ['1','2']，a 在上、b 在下）
 */
export class DiagramTerminalPair extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width = Math.max(60, config.width || 90);
        this.height = Math.max(90, config.height || 118);

        this.type = 'terminal_pair';
        this.cache = 'fixed';

        this._labels = Array.isArray(config.labels) && config.labels.length >= 2
            ? [String(config.labels[0]), String(config.labels[1])]
            : ['1', '2'];

        this._initGroups();
        this._recalcGeometry();
        this._init();

        this.config = { id: this.id, labels: this._labels };

        this.addPort(this._cx, this._y1, 'a', 'wire');
        this.addPort(this._cx, this._y2, 'b', 'wire', 'p');
    }

    _recalcGeometry() {
        this._r = 11;
        this._cx = Math.round(this.width / 2);
        this._y1 = 26;                      // 上方端子（1 / 3）
        this._y2 = Math.max(88, this.height - 30);   // 下方端子（2 / 4）
    }

    _init() {
        this._drawStaticParts();
    }

    _drawStaticParts() {
        const { _cx, _y1, _y2, _r } = this;
        [[_y1, this._labels[0]], [_y2, this._labels[1]]].forEach(([y, txt]) => {
            this._staticGroup.add(new Konva.Circle({
                x: _cx, y, radius: _r, fill: '#ffffff', stroke: '#111111', strokeWidth: 2,
            }));
            this._staticGroup.add(new Konva.Text({
                x: _cx + _r + 6, y: y - 9,
                text: txt, fontSize: 15, fontStyle: 'bold', fill: '#111111',
            }));
        });
    }

    tick() { }
}
