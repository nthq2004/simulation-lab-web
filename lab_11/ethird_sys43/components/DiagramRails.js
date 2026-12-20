import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramRails — 控制回路左右母线与端子引下（原理图风格）
 *
 * 一块「端子排」：左边一条竖直母线（顶部标号 1）、右边一条竖直母线（标号 2），
 * 两条母线上各按 `tapYs` 引出若干抽头端口，供各条支路（rung）从左母线取电、
 * 回到右母线。纯图形 + 端口，无电气元件（母线与端口同电位由导线保证）。
 *
 * ── 端口 ───────────────────────────────────────────────────
 *   l1 … ln —— 左母线抽头（自上而下对应 tapYs）
 *   r1 … rn —— 右母线抽头
 *
 * ── 可配置参数 ─────────────────────────────────────────────
 *   tapYs      : 抽头的组件内 y 坐标数组（与各元件所在行对齐）
 *   leftLabel  : 左母线端子标号（默认 '1'）
 *   rightLabel : 右母线端子标号（默认 '2'）
 */
export class DiagramRails extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this._tapYs = Array.isArray(config.tapYs) && config.tapYs.length
            ? config.tapYs.map((v) => parseFloat(v))
            : [100, 200, 300];
        this._tapCount = this._tapYs.length;
        this._supplyPorts = !!config.supplyPorts;
        this._stopAtLastTap = config.stopAtLastTap !== false;
        this.width = Math.max(200, config.width || 860);
        this._supplyX = config.supplyX !== undefined ? parseFloat(config.supplyX) : this.width / 2;
        this._supplyGap = config.supplyGap !== undefined ? parseFloat(config.supplyGap) : 34;
        this.height = Math.max(200, Math.max(...this._tapYs) + 60);

        this.type = 'rails';
        this.special = 'diagram_rails';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            width: this.width,
            tapYs: this._tapYs,
            leftLabel: this._leftLabel,
            rightLabel: this._rightLabel,
            supplyPorts: this._supplyPorts,
            supplyX: this._supplyX,
        };

        this._tapYs.forEach((y, i) => {
            this.addPort(this._railXL, y, `l${i + 1}`, 'wire');
            this.addPort(this._railXR, y, `r${i + 1}`, 'wire');
        });
        if (this._supplyPorts) {
            this.addPort(this._supXL, this._supY, 'dp', 'wire', 'p');
            this.addPort(this._supXR, this._supY, 'dn', 'wire');
        }
    }

    _recalcGeometry() {
        this._railXL = 18;
        this._railXR = this.width - 18;
        this._topY = 46;
        this._botY = this._stopAtLastTap ? this._tapYs[this._tapYs.length - 1] : this.height - 12;
        this._supXL = Math.round(this._supplyX - this._supplyGap);
        this._supXR = Math.round(this._supplyX + this._supplyGap);
        this._supY = 24;
    }

    _initParameters(config) {
        this._leftLabel = config.leftLabel || '1';
        this._rightLabel = config.rightLabel || '2';
        this.label = config.label || '';
    }

    _init() {
        this._drawStaticParts();
    }

    _drawStaticParts() {
        const { _railXL, _railXR, _topY, _botY } = this;

        // 两条竖直母线
        this._staticGroup.add(new Konva.Line({
            points: [_railXL, _topY, _railXL, _botY], stroke: '#111111', strokeWidth: 2.6,
        }));
        this._staticGroup.add(new Konva.Line({
            points: [_railXR, _topY, _railXR, _botY], stroke: '#111111', strokeWidth: 2.6,
        }));

        // 顶部端子（空心圆 + 标号）
        [[_railXL, this._leftLabel], [_railXR, this._rightLabel]].forEach(([x, txt]) => {
            this._staticGroup.add(new Konva.Circle({
                x, y: 24, radius: 11, fill: '#ffffff', stroke: '#111111', strokeWidth: 2,
            }));
            this._staticGroup.add(new Konva.Text({
                x: x - 11, y: 16, width: 22,
                text: String(txt), fontSize: 14, fontStyle: 'bold',
                fill: '#111111', align: 'center',
            }));
            this._staticGroup.add(new Konva.Line({
                points: [x, 35, x, _topY], stroke: '#111111', strokeWidth: 2.4,
            }));
        });

        // 桥式整流的直流供电端子：+ / − 标号与引线端子**重合**在端口位置
        if (this._supplyPorts) {
            [['dp', this._supXL, '+'], ['dn', this._supXR, '−']].forEach(([, x, txt]) => {
                this._staticGroup.add(new Konva.Text({
                    x: x - 9, y: this._supY - 9, width: 18, height: 18,
                    align: 'center', verticalAlign: 'middle',
                    text: txt, fontSize: 16, fontStyle: 'bold', fill: '#111111',
                }));
            });
        }
    }

    tick() { }

    getConfigFields() {
        return [
            { label: '左侧端子标号', key: 'leftLabel', type: 'text' },
            { label: '右侧端子标号', key: 'rightLabel', type: 'text' },
        ];
    }

    onConfigUpdate(cfg) {
        this.config = { ...this.config, ...cfg };
    }
}
