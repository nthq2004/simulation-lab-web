// ─────────────────────────────────────────────────────────────────────────────
// DiagramWireLink —— 竖直导线（两端口内部导通的"连线延长器"）
//
// 用途：控制回路里出现「两只触头之间需要一条很长的竖直导线」时（例如 KM1 自锁触点
// 要绕过 KM2/KM3/KM4 三只常闭、再从下端回到母线），用本组件补上这段导线，
// 这样触头本身仍保持标准尺寸（100×80、跨 96），不会因为拉长引线而变形。
//
// 端口：a（上，y=2）、b（下，y=length−2）；内部等电位（CircuitTopology 中 'wire_link' 分支）。
// 配置：length（导线长度，px，默认 200）
// ─────────────────────────────────────────────────────────────────────────────

import { BaseComponent } from './BaseComponent.js';

export class DiagramWireLink extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = 20;
        this.height = Math.max(20, config.length || 200);

        this.type  = 'wire_link';
        this.cache = 'fixed';

        this._initGroups();
        this._draw();

        this.config = {
            id: this.id,
            length: this.height,
        };

        this.addPort(10, 2, 'a', 'wire');
        this.addPort(10, this.height - 2, 'b', 'wire', 'p');
    }

    _draw() {
        const g = this._staticGroup;
        const cx = 10;
        g.add(new Konva.Line({
            points: [cx, 2, cx, this.height - 2],
            stroke: '#6b7280', strokeWidth: 2.4, lineCap: 'round',
        }));
        [2, this.height - 2].forEach(y => {
            g.add(new Konva.Circle({
                x: cx, y, radius: 3.2,
                fill: '#f2d27a', stroke: '#8a7020', strokeWidth: 1,
            }));
        });
    }
}
