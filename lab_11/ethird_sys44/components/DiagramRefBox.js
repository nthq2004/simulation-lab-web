import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramRefBox —— 虚线参考框（跨页说明用）
 * ═══════════════════════════════════════════════════════════════════════════
 *  在控制电路页上标出「另一台机组的主/备用控制电路」的位置，与纸质图纸上
 *  用虚线框表示对称部分的做法一致。框内只画说明文字，不参与电气仿真。
 *
 *  ── 可配置参数 ─────────────────────────────────────────────
 *    title    : 标题（如「2# 机组 主/备用控制电路」）
 *    lines    : 说明文字数组
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class DiagramRefBox extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(200, config.width  || 420);
        this.height = Math.max(120, config.height || 240);

        this.type = 'ref_box';
        this.cache = 'fixed';

        this._title = config.title || '参考电路';
        this._lines = Array.isArray(config.lines) ? config.lines.slice() : [];

        this._initGroups();
        this._init();
        this.config = { id: this.id, title: this._title, lines: this._lines };
    }

    _init() {
        const W = this.width, H = this.height;
        const g = this._staticGroup;

        g.add(new Konva.Rect({
            x: 2, y: 2, width: W - 4, height: H - 4,
            stroke: '#66707a', strokeWidth: 2, dash: [9, 7], fill: 'rgba(240,244,247,0.55)',
            cornerRadius: 4,
        }));
        g.add(new Konva.Text({
            x: 12, y: 10, width: W - 24, text: this._title,
            fontSize: 15, fontStyle: 'bold', fill: '#1b6fa8', listening: false,
        }));
        this._lines.forEach((ln, i) => {
            g.add(new Konva.Text({
                x: 12, y: 40 + i * 26, width: W - 24, text: ln,
                fontSize: 13, fill: '#3d4a55', lineHeight: 1.25, listening: false,
            }));
        });
    }

    tick() { }
}

export default DiagramRefBox;
