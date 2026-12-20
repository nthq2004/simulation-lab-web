import { BaseComponent } from './BaseComponent.js';
import { drawKnobBase, makeKnobHandle, knobAngles, knobDir, KNOB_R } from './KnobKit.js';

/**
 * RemotePanel —— 遥控操作面板（页 2）
 * ═══════════════════════════════════════════════════════════════════════════
 *  第 1 行：1# 的 5 只状态指示灯（电源 / 运行 / 高温 / 低油压 / 过载）
 *  第 2 行：2# 的 5 只状态指示灯
 *  第 3 行：1# 手·0·自（S13）→ 1# 主用灯 → S0 → 2# 主用灯 → 2# 手·0·自（S23）
 *
 *  指示灯含义（config.lamps[i]）：
 *    power → 该机控制电源（端子 1/2 有电，即 QS 合闸）
 *    run   → 主接触器吸合（空压机运行）
 *    hot   → KA13 得电（排气温度高）
 *    oil   → KA14 得电（滑油压力低）
 *    ovl   → KA15 得电（过载）
 *  第 3 行旋钮与 S13 / S0 / S23 双向同步；主用灯按 S0 档位（1 位 → 1# 主用，2 位 → 2# 主用）。
 *  ── 部件 id ──
 *    lamp-<i>-<key>、knob-ha1 / knob-s0 / knob-ha2
 * ═══════════════════════════════════════════════════════════════════════════
 */
// 指示灯配色：默认暗色、点亮亮色
const LAMP_STYLE = {
    power: { off: '#c8cccc', on: '#ffffff' },   // 电源：灰 → 亮白
    run:   { off: '#1f4d2a', on: '#2ecc40' },   // 运行：暗绿 → 亮绿
    hot:   { off: '#5a1b1b', on: '#ff4d4d' },   // 高温：暗红 → 亮红
    oil:   { off: '#5a1b1b', on: '#ff4d4d' },   // 低油压：暗红 → 亮红
    ovl:   { off: '#5a1b1b', on: '#ff4d4d' },   // 过载：暗红 → 亮红
};

export class RemotePanel extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);
        this._initGroups();

        this.W = Math.max(330, config.width || 600);
        this.H = Math.max(175, config.height || 200);
        this.width = this.W;
        this.height = this.H;

        this.type = 'remote_panel';
        this.cache = false;

        this._lampsCfg = Array.isArray(config.lamps) && config.lamps.length ? config.lamps : [
            { name: '1#', power: 'qf1', run: 'KM1', hot: 'KA13', oil: 'KA14', ovl: 'KA15' },
            { name: '2#', power: 'qf2', run: 'KM2', hot: 'KA23', oil: 'KA24', ovl: 'KA25' },
        ];
        this._s0 = config.s0 || 's10';
        this._ha = config.handauto || ['s13', 's23'];

        this.group.draggable(true);      // 整块可拖动（在旋钮上按下时临时禁止）
        this._draw();
        this._bind();
        this._lamps = [];
        this._knobs = [];
        this._makeDynamic();

        this.config = { id: this.id };
    }

    _comp(id) { return (this.sys && this.sys.comps) ? this.sys.comps[id] : null; }
    _devOn(id) {
        const d = this.sys && this.sys.deviceManager ? this.sys.deviceManager.get(id) : null;
        if (!d) return false;
        if (typeof d.isPickup === 'function') return !!d.isPickup();
        if (typeof d.isEnergized === 'function') return !!d.isEnergized();
        return false;
    }

    // ── 布局 ───────────────────────────────────────────────
    _layout() {
        const W = this.W, H = this.H;
        const padX = 46;
        const colW = (W - padX - 10) / 5;
        return {
            rows: [Math.max(26, H * 0.15), Math.max(26, H * 0.15) + 52, Math.max(26, H * 0.15) + 115],
            padX,
            colW,
            lampX: (i) => padX + colW * (i + 0.5),
        };
    }

    _draw() {
        const g = this._staticGroup;
        const W = this.W, H = this.H;
        const L = this._layout();

        g.add(new Konva.Rect({
            x: 1, y: 1, width: W - 2, height: H - 2, cornerRadius: 8,
            fill: '#f4f7f9', stroke: '#8a97a1', strokeWidth: 1.6, listening: false,
        }));
        g.add(new Konva.Text({
            x: 8, y: 5, text: '遥控操作面板', fontSize: 14.5, fill: '#5b6b78', listening: false,
        }));

        const cb = '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Arial, sans-serif';
        const lampNames = ['电源', '运行', '高温', '低油压', '过载'];

        // 第 1、2 行：状态指示灯
        this._lampsCfg.forEach((m, r) => {
            const y = L.rows[r];
            g.add(new Konva.Text({
                x: 4, y: y - 7, width: 32, text: m.name || `${r + 1}#`,
                fontSize: 16, fontStyle: 'bold', fill: '#1b6fa8', listening: false,
            }));
            lampNames.forEach((nm, i) => {
                const x = L.lampX(i);
                g.add(new Konva.Text({
                    x: x - 34, y: y + 13, width: 68, text: nm, fontSize: 12.5,
                    fill: '#5b6b78', align: 'center', listening: false, fontFamily: cb,
                }));
            });
        });

        // 第 3 行：手·0·自 + 主用灯 + S0 + 主用灯 + 手·0·自
        const y3 = L.rows[2];
        const cx0 = W / 2;
        const xs = [cx0 - 132, cx0 - 66, cx0, cx0 + 66, cx0 + 132];
        drawKnobBase(g, xs[0], y3, KNOB_R);
        drawKnobBase(g, xs[2], y3, KNOB_R);
        drawKnobBase(g, xs[4], y3, KNOB_R);
        const lab3 = [
            { x: xs[0], t: '1# 手·0·自', dy: 0 }, { x: xs[1], t: '1# 主用', dy: -15 },
            { x: xs[2], t: 'S0', dy: 0 }, { x: xs[3], t: '2# 主用', dy: -15 }, { x: xs[4], t: '2# 手·0·自', dy: 0 },
        ];
        lab3.forEach((lb) => {
            g.add(new Konva.Text({
                x: lb.x - 42, y: y3 + KNOB_R + 8 + (lb.dy || 0), width: 84, text: lb.t, fontSize: 12.5,
                fill: '#5b6b78', align: 'center', listening: false, fontFamily: cb,
            }));
        });
        // S0 / 手·0·自 的档位名
        [xs[0], xs[4]].forEach((x) => {
            ['手', '0', '自'].forEach((lb, i) => {
                const a = knobAngles(3)[i] * Math.PI / 180;
                const rr = KNOB_R + 13;
                g.add(new Konva.Text({
                    x: x + Math.sin(a) * rr - 14, y: y3 - Math.cos(a) * rr - 7, width: 28,
                    text: lb, fontSize: 13, fill: '#3d4a55', align: 'center', listening: false, fontFamily: cb,
                }));
            });
        });
        [-45, 45].forEach((deg, i) => {
            const a = deg * Math.PI / 180;
            const rr = KNOB_R + 13;
            g.add(new Konva.Text({
                x: xs[2] + Math.sin(a) * rr - 20, y: y3 - Math.cos(a) * rr - 8, width: 40,
                text: i === 0 ? '1#' : '2#', fontSize: 13.5, fill: '#3d4a55', align: 'center',
                listening: false, fontFamily: cb,
            }));
        });
    }

    _makeDynamic() {
        const L = this._layout();
        const y3 = L.rows[2];
        const cx0 = this.W / 2;
        const xs = [cx0 - 132, cx0 - 66, cx0, cx0 + 66, cx0 + 132];

        // 指示灯
        const lampKeys = ['power', 'run', 'hot', 'oil', 'ovl'];
        this._lampsCfg.forEach((m, r) => {
            lampKeys.forEach((k, i) => {
                const c = new Konva.Circle({
                    x: L.lampX(i), y: L.rows[r] - 4, radius: 9,
                    fill: (LAMP_STYLE[k] || {}).off || '#dfe4e8',
                    stroke: '#8a97a1', strokeWidth: 1.4, listening: false,
                });
                this._dynamicGroup.add(c);
                this._lamps.push({ node: c, key: k, cfg: m });
            });
        });

        // 主用指示灯
        this._mainLamps = [0, 1].map((i) => {
            const c = new Konva.Circle({
                x: xs[i === 0 ? 1 : 3], y: y3 - 4, radius: 9,
                fill: '#1f4d2a', stroke: '#8a97a1', strokeWidth: 1.4, listening: false,
            });
            this._dynamicGroup.add(c);
            return c;
        });

        // 三个旋钮
        this._knobs = [
            { handle: makeKnobHandle(xs[0], y3, KNOB_R), target: this._ha[0], n: 3, rev: true },
            { handle: makeKnobHandle(xs[2], y3, KNOB_R), target: this._s0, n: 2, rev: false },
            { handle: makeKnobHandle(xs[4], y3, KNOB_R), target: this._ha[1], n: 3, rev: true },
        ];
        this._knobs.forEach((k) => this._dynamicGroup.add(k.handle));
    }

    _bind() {
        // 整块拖动热区（先加在交互层底部；旋钮热区随后加在其上）
        const plate = new Konva.Rect({
            x: 0, y: 0, width: this.W, height: this.H,
            fill: 'rgba(0,0,0,0.001)', stroke: null, listening: true,
        });
        this._interactGroup.add(plate);

        const L = this._layout();
        const y3 = L.rows[2];
        const cx0 = this.W / 2;
        const xs = [cx0 - 132, cx0 - 66, cx0, cx0 + 66, cx0 + 132];
        const targets = [this._ha[0], this._s0, this._ha[1]];
        [0, 2, 4].forEach((x, i) => {
            const hit = this.addClickablePart(`knob-${i}`,
                xs[x] - KNOB_R - 4, y3 - KNOB_R - 4, (KNOB_R + 4) * 2, (KNOB_R + 4) * 2);
            this._noDragOn(hit);
            hit.on('click tap', (e) => {
                const c = this._comp(targets[i]);
                if (!c || !c.setPosition) return;
                const n = i === 1 ? 2 : 3;
                const rev = i !== 1;                          // 手0自 反向
                let curPanel = c.getPosition ? c.getPosition() : 1;
                if (rev) curPanel = n + 1 - curPanel;
                const dir = knobDir(hit, e);
                const nextPanel = Math.min(n, Math.max(1, curPanel + (dir > 0 ? 1 : -1)));
                const target = rev ? (n + 1 - nextPanel) : nextPanel;
                if (c.setPosition && c.getPosition() !== target) c.setPosition(target);
            });
        });
    }

    /** 在旋钮上按下时不拖动整块面板（松手恢复） */
    _noDragOn(hit) {
        hit.on('mousedown touchstart', () => {
            this.group.draggable(false);
            const stage = this.group.getStage();
            if (stage) {
                const back = () => { this.group.draggable(true); stage.off('mouseup touchend', back); };
                stage.on('mouseup touchend', back);
            }
        });
    }

    tick() {
        // 指示灯
        this._lamps.forEach((l) => {
            let on = false;
            if (l.key === 'power') {
                const c = this._comp(l.cfg.power);
                on = !!(c && c.isClosed && c.isClosed());
            } else {
                on = this._devOn(l.cfg[l.key]);
            }
            const st = LAMP_STYLE[l.key] || { off: '#dfe4e8', on: '#2ecc40' };
            l.node.fill(on ? st.on : st.off);
        });

        // 主用指示灯：S0 1 位 → 1# 主用；2 位 → 2# 主用
        const s0 = this._comp(this._s0);
        const pos = s0 && s0.getPosition ? s0.getPosition() : 1;
        this._mainLamps[0].fill(pos === 1 ? '#2ecc40' : '#1f4d2a');
        this._mainLamps[1].fill(pos === 2 ? '#2ecc40' : '#1f4d2a');

        // 旋钮位置
        this._knobs.forEach((k) => {
            const c = this._comp(k.target);
            let p = (c && c.getPosition) ? c.getPosition() : 1;
            if (k.rev) p = k.n + 1 - p;                       // 面板方向与电路相反
            const a = knobAngles(k.n)[Math.min(k.n, Math.max(1, p)) - 1];
            if (k.handle.rotation() !== a) k.handle.rotation(a);
        });

        this.markDirty();
        this._refreshIfDirty();
    }
}

export default RemotePanel;
