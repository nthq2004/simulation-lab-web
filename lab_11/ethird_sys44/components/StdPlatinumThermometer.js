import { BaseComponent } from './BaseComponent.js';

/**
 * StdPlatinumThermometer — 标准铂电阻温度计组件
 *
 * 说明：
 * - 下部探头与 PT100 相同（不锈钢探棒 + 六角安装螺母），插入干式电阻炉插槽后感受炉温；
 * - 上部 3 根引线接入数字液晶显示屏，精确显示温度（两位小数，℃）；
 * - 温度由干式电阻炉（DryResistanceFurnace.tick）调用 update(temp) 写入：
 *   探头在插槽内 → 炉膛温度；离开插槽 → 环境温度（20 ℃）。
 *
 * special = 'stdpt'，供干式电阻炉识别并耦合温度。
 */

const _AMBIENT = 20;

export class StdPlatinumThermometer extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.type = 'stdpt';
        this.special = 'stdpt';
        this.cache = 'fixed';

        this.W = 180;
        this.H = 286;
        this.width = this.W;
        this.height = this.H;

        this.temp = _AMBIENT;

        this._initGroups();
        this._drawStatic();
        this._createDynamic();
        this._registerParts();
        this.update(this.temp);
    }

    /** 兼容接口：干式电阻炉耦合温度时优先读 ambientTemp */
    get ambientTemp() { return _AMBIENT; }

    // ═══════════════════════════════════════════════════════════
    // 绘制
    // ═══════════════════════════════════════════════════════════

    _drawStatic() {
        const g = this._staticGroup;

        // 数字显示仪外壳
        g.add(new Konva.Rect({
            x: 10, y: 8, width: 160, height: 90,
            fillLinearGradientStartPoint: { x: 0, y: 8 },
            fillLinearGradientEndPoint: { x: 0, y: 98 },
            fillLinearGradientColorStops: [0, '#e6e9eb', 0.5, '#c3cad0', 1, '#9aa4ab'],
            stroke: '#2f3840', strokeWidth: 2, cornerRadius: 6,
        }));
        // 液晶屏黑底
        g.add(new Konva.Rect({
            x: 20, y: 18, width: 140, height: 50,
            fill: '#14211d', stroke: '#0a0f0d', strokeWidth: 1.5, cornerRadius: 3,
        }));
        // 仪表名称
        g.add(new Konva.Text({
            x: 10, y: 72, width: 160,
            text: '标准铂电阻温度计', fontSize: 11, fontStyle: 'bold',
            fill: '#1e2a32', align: 'center',
        }));

        // 3 根引线：显示屏下沿 → 探棒护套
        const wireTop = 98;
        const collarY = 150;
        const wires = [
            { x1: 58, c: '#e74c3c' },   // 红
            { x1: 92, c: '#3498db' },   // 蓝
            { x1: 126, c: '#3498db' },  // 蓝
        ];
        const targets = [87, 92, 97];
        wires.forEach((w, i) => {
            g.add(new Konva.Line({
                points: [w.x1, wireTop, targets[i], collarY],
                stroke: w.c, strokeWidth: 3.2, lineCap: 'round',
            }));
        });

        // 六角安装螺母 / 护套
        g.add(new Konva.Rect({
            x: 75, y: collarY, width: 40, height: 16,
            fill: '#7f8c8d', stroke: '#2c3e50', strokeWidth: 1.2, cornerRadius: 2,
        }));
        // 不锈钢探棒（与 PT100 相同的探头样式）
        this.probe = new Konva.Rect({
            x: 84, y: 166, width: 12, height: 94,
            fillLinearGradientStartPoint: { x: 84, y: 0 },
            fillLinearGradientEndPoint: { x: 96, y: 0 },
            fillLinearGradientColorStops: [0, '#95a5a6', 0.5, '#ffffff', 1, '#95a5a6'],
            stroke: '#7f8c8d', strokeWidth: 1,
            cornerRadius: [0, 0, 4, 4],
        });
        g.add(this.probe);

        // 探棒名称
        g.add(new Konva.Text({
            x: 102, y: 196, width: 74,
            text: '标准探头', fontSize: 10, fill: '#5d6d7e',
        }));
    }

    _createDynamic() {
        this.lcdText = new Konva.Text({
            x: 20, y: 22, width: 140, height: 42,
            text: `${_AMBIENT.toFixed(2)} ℃`, fontSize: 24, fontStyle: 'bold',
            fill: '#7cffb2', fontFamily: 'Consolas, monospace',
            align: 'center', verticalAlign: 'middle',
        });
        this._dynamicGroup.add(this.lcdText);
    }

    _registerParts() {
        this.addClickablePart('display', 10, 8, 160, 90);
        this.addClickablePart('probe', 78, 160, 24, 104);
    }

    // ═══════════════════════════════════════════════════════════
    // 温度更新（由干式电阻炉耦合调用）
    // ═══════════════════════════════════════════════════════════

    update(temp) {
        const v = Number(temp);
        this.temp = Number.isFinite(v) ? v : _AMBIENT;
        if (this.lcdText) this.lcdText.text(`${this.temp.toFixed(2)} ℃`);
    }

    tick(dt) {
        // 温度由炉膛耦合写入，本组件仅保持请求重绘
        if (this.sys && typeof this.sys.requestRedraw === 'function') this.sys.requestRedraw();
    }

    destroy() {
        super.destroy?.();
    }
}
