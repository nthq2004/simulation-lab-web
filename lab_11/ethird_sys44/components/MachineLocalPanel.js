import { BaseComponent } from './BaseComponent.js';
import { drawKnobBase, makeKnobHandle, knobAngles, knobDir, KNOB_R } from './KnobKit.js';

/**
 * MachineLocalPanel —— 机旁操作面板（页 2）
 * ═══════════════════════════════════════════════════════════════════════════
 *  两行，每行 3 只标准转换开关：
 *    电源（对应 QS1 / QS2）            2 档：断 / 合
 *    就地·遥控（对应 S12 / S22）        2 档：遥控 / 就地
 *    手·0·自（对应 S11 / S21）          3 档：自 / 0 / 手
 *
 *  · 面板旋钮**不保存自己的状态**：每帧读电路里对应元件的实际档位；
 *    点击旋钮 → 直接操作该元件（close/open 或 setPosition），因此天然双向同步。
 *  ── 配置 ──
 *    machines: [{ name, power, local, handauto }, …]
 *  ── 部件 id ──
 *    k-<i>-power / k-<i>-local / k-<i>-handauto
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class MachineLocalPanel extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);
        this._initGroups();

        this.W = Math.max(260, config.width || 330);
        this.H = Math.max(150, config.height || 200);
        this.width = this.W;
        this.height = this.H;

        this.type = 'local_panel';
        this.cache = false;

        this._machines = Array.isArray(config.machines) && config.machines.length
            ? config.machines
            : [
                { name: '1#', power: 'qf1', local: 's12', handauto: 's11' },
                { name: '2#', power: 'qf2', local: 's22', handauto: 's21' },
            ];

        this._knobs = [];
        this.group.draggable(true);      // 整块可拖动（在旋钮上按下时临时禁止）
        this._draw();
        this._bind();

        this.config = { id: this.id, machines: this._machines };
    }

    // ── 布局 ───────────────────────────────────────────────
    _layout() {
        const rows = this._machines.length;
        const colX = [this.W * 0.26, this.W * 0.55, this.W * 0.84];
        const rowY = rows === 2
            ? [this.H * 0.30, this.H * 0.74]
            : [this.H * 0.5];
        return { colX, rowY };
    }

    _draw() {
        const g = this._staticGroup;
        const { colX, rowY } = this._layout();
        const W = this.W;

        // 面板底板
        g.add(new Konva.Rect({
            x: 1, y: 1, width: W - 2, height: this.H - 2, cornerRadius: 8,
            fill: '#f4f7f9', stroke: '#8a97a1', strokeWidth: 1.6, listening: false,
        }));
        g.add(new Konva.Text({
            x: 8, y: 5, text: '机旁操作面板', fontSize: 14.5, fill: '#5b6b78', listening: false,
        }));

        const names = ['电源', '地点', '手·0·自'];
        this._machines.forEach((m, r) => {
            const y = rowY[r];
            // 行标号（1# / 2#）
            g.add(new Konva.Text({
                x: 4, y: y - 10, width: 26, text: m.name || `${r + 1}#`,
                fontSize: 17, fontStyle: 'bold', fill: '#1b6fa8', listening: false,
            }));
            colX.forEach((x, c) => {
                drawKnobBase(g, x, y, KNOB_R);
                // 开关名称（旋钮下方）
                g.add(new Konva.Text({
                    x: x - 46, y: y + KNOB_R + 6, width: 92, text: names[c],
                    fontSize: 13.5, fill: '#5b6b78', align: 'center', listening: false,
                    fontFamily: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Arial, sans-serif',
                }));
                // 档位名称（2 档：左上/右上；3 档：左/上/右）
                const labels = c === 0 ? ['OFF', 'ON'] : c === 1 ? ['就地', '遥控'] : ['手', '0', '自'];
                const angs = knobAngles(labels.length);
                labels.forEach((lb, i) => {
                    const a = angs[i] * Math.PI / 180;
                    const rr = KNOB_R + 13;
                    const lx = x + Math.sin(a) * rr;
                    const ly = y - Math.cos(a) * rr;
                    g.add(new Konva.Text({
                        x: lx - 22, y: ly - 8, width: 44, text: lb, fontSize: c === 0 ? 12.5 : 13,
                        fill: '#3d4a55', align: 'center', listening: false,
                        fontFamily: '"Microsoft YaHei", "PingFang SC", "Heiti SC", "SimHei", Arial, sans-serif',
                    }));
                });
            });
        });
    }

    _bind() {
        // 整块拖动热区（先加在交互层底部；旋钮热区随后加在其上）
        const plate = new Konva.Rect({
            x: 0, y: 0, width: this.W, height: this.H,
            fill: 'rgba(0,0,0,0.001)', stroke: null, listening: true,
        });
        this._interactGroup.add(plate);

        const { colX, rowY } = this._layout();
        this._machines.forEach((m, r) => {
            const keys = ['power', 'local', 'handauto'];
            keys.forEach((key, c) => {
                const handle = makeKnobHandle(colX[c], rowY[r], KNOB_R);
                this._dynamicGroup.add(handle);
                this._knobs.push({ handle, key, target: m[key], n: key === 'handauto' ? 3 : 2, idx: r * 3 + c });

                const hit = this.addClickablePart(`k-${r + 1}-${key}`,
                    colX[c] - KNOB_R - 4, rowY[r] - KNOB_R - 4, (KNOB_R + 4) * 2, (KNOB_R + 4) * 2);
                this._noDragOn(hit);
                hit.on('click tap', (e) => this._turn(m, key, c === 2 ? 3 : 2, hit, e));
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

    // ── 读目标状态 / 操作目标 ──────────────────────────────
    _comp(id) { return (this.sys && this.sys.comps) ? this.sys.comps[id] : null; }

    /** 该开关的档位数与「面板方向是否与电路相反」 */
    _spec(key) {
        if (key === 'power') return { n: 2, rev: false };
        if (key === 'local') return { n: 2, rev: true };    // 左=就地(电路 2 位)、右=遥控(电路 1 位)
        return { n: 3, rev: true };                          // 左=手(3)、中=0(2)、右=自(1)
    }

    _posOf(key, id) {
        const c = this._comp(id);
        if (!c) return 1;
        if (key === 'power') return (typeof c.isClosed === 'function' && c.isClosed()) ? 2 : 1;
        if (typeof c.getPosition === 'function') {
            const { n, rev } = this._spec(key);
            const p = c.getPosition();
            return rev ? (n + 1 - p) : p;
        }
        return 1;
    }

    _turn(machine, key, n, node, e) {
        const id = machine[key];
        const c = this._comp(id);
        if (!c) return;
        const dir = knobDir(node, e);
        if (key === 'power') {
            const on = (typeof c.isClosed === 'function') ? c.isClosed() : false;
            if (on && dir < 0) c.open && c.open();
            else if (!on && dir > 0) c.close && c.close();
            return;
        }
        const { n: nn, rev } = this._spec(key);
        const curPanel = this._posOf(key, id);              // 面板档位
        const nextPanel = Math.min(nn, Math.max(1, curPanel + (dir > 0 ? 1 : -1)));
        const target = rev ? (nn + 1 - nextPanel) : nextPanel;
        if (c.setPosition && c.getPosition() !== target) c.setPosition(target);
    }

    tick() {
        this._knobs.forEach((k) => {
            const pos = this._posOf(k.key, k.target);
            const angs = knobAngles(k.n);
            const a = angs[Math.min(k.n, Math.max(1, pos)) - 1];
            if (k.handle.rotation() !== a) k.handle.rotation(a);
        });
        this.markDirty();
        this._refreshIfDirty();
    }
}

export default MachineLocalPanel;
