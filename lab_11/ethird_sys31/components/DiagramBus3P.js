import { BaseComponent } from './BaseComponent.js';

/**
 * DiagramBus3P — 三相电源母线（原理图风格）
 *
 * 三条水平细母线（L1 / L2 / L3），每相沿母线均匀分布若干抽头端口，
 * 抽头在三相之间依次错开（与教材主电路图一致）。
 * 同一相上的全部端口在求解器中等电位（type = 'busbar_3p'，
 * CircuitTopology 内按 _portsPerBar 把已连线端口 union 成同一簇）。
 *
 * ── 端口 ───────────────────────────────────────────────
 *   l1_1 … l1_n —— L1 相抽头
 *   l2_1 … l2_n —— L2 相抽头
 *   l3_1 … l3_n —— L3 相抽头
 *
 * ── 可配置参数 ─────────────────────────────────────────
 *   portsPerBar : 每相抽头数（默认 4）
 *   step        : 抽头水平步距 px（默认 320）
 */
export class DiagramBus3P extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this._portsPerBar = Math.max(2, Math.min(12, parseInt(config.portsPerBar) || 4));
        this._step = Math.max(140, parseFloat(config.step) || 320);
        this._pad = 46;

        this.width = this._pad * 2 + this._step * (this._portsPerBar - 1) + 60;
        this.height = Math.max(96, config.height || 96);

        this.type = 'busbar_3p';
        this.special = 'diagram_bus';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            portsPerBar: this._portsPerBar,
            step: this._step,
        };

        this._rebuildPorts();
    }

    _recalcGeometry() {
        // 三条母线 y 位置
        this._barY = [24, 50, 76];
        // 抽头 x：第 j 相整体右移 j*34（错开）
        const mk = (ph) => {
            const arr = [];
            for (let i = 0; i < this._portsPerBar; i++) {
                arr.push(this._pad + i * this._step + ph * 34);
            }
            return arr;
        };
        this._tapX = [mk(0), mk(1), mk(2)];
    }

    _initParameters(config) {
        this.label = config.label || '';
    }

    _init() {
        this._drawStaticParts();
        this._bindInteraction();
    }

    _drawStaticParts() {
        const W = this.width;

        // 三条母线（细黑线）
        this._barY.forEach((y) => {
            this._staticGroup.add(new Konva.Line({
                points: [0, y, W, y],
                stroke: '#111111', strokeWidth: 2.6, lineCap: 'round',
            }));
        });

        // 每相抽头：实心结点
        this._tapX.forEach((xs, ph) => {
            const y = this._barY[ph];
            xs.forEach((x) => {
                this._staticGroup.add(new Konva.Circle({
                    x, y, radius: 4.2, fill: '#111111',
                }));
                // 抽头下引短线（示意接入）
                this._staticGroup.add(new Konva.Line({
                    points: [x, y, x, y + 12],
                    stroke: '#111111', strokeWidth: 2,
                }));
            });
            // 相别标注
            this._staticGroup.add(new Konva.Text({
                x: 4, y: y - 22,
                text: ['L1', 'L2', 'L3'][ph],
                fontSize: 14, fontStyle: 'bold', fill: '#111111',
            }));
        });
    }

    _bindInteraction() {
        // 一名为「母线」的整块拖动热区（不抢端口点击）
        const plate = new Konva.Rect({
            x: 0, y: 0, width: this.width, height: this.height,
            fill: 'rgba(0,0,0,0)', listening: false,
        });
        this._staticGroup.add(plate);
    }

    _rebuildPorts() {
        this.ports.forEach((p) => { try { p.node.destroy(); } catch (e) { /* ignore */ } });
        this.ports = [];
        this._tapX.forEach((xs, ph) => {
            xs.forEach((x, i) => {
                this.addPort(x, this._barY[ph], `l${ph + 1}_${i + 1}`, 'wire');
            });
        });
    }

    getConfigFields() {
        return [
            { label: '每相抽头数', key: 'portsPerBar', type: 'number' },
            { label: '抽头步距 (px)', key: 'step', type: 'number' },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.portsPerBar !== undefined) this._portsPerBar = Math.max(2, Math.min(12, parseInt(cfg.portsPerBar)));
        if (cfg.step !== undefined) this._step = Math.max(140, parseFloat(cfg.step));
        this.width = this._pad * 2 + this._step * (this._portsPerBar - 1) + 60;
        this._recalcGeometry();
        this._staticGroup.destroyChildren();
        this._drawStaticParts();
        this._rebuildPorts();
        this.config = { ...this.config, portsPerBar: this._portsPerBar, step: this._step };
    }

    tick() { }
}
