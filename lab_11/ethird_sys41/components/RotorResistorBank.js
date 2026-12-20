// ─────────────────────────────────────────────────────────────────────────────
// RotorResistorBank —— 绕线式异步电动机「转子串电阻起动器」（三级电阻箱）
//
// 按参考图绘制：转子三相（K/L/M）各串三段电阻 1R / 2R / 3R，三相电阻的另一端在
// 箱内接成星点；接触器以**横向短接**的方式把整段电阻短接（触头横跨在电阻上、下端
// 之间的旁通线上）：
//   KM2 短接 1R → KM3 短接 2R → KM4 短接 3R（逐级切除）
//
// 本组件不含电气求解（转子回路不参与 MNA），而是：
//   ① 读取 KM2 / KM3 / KM4 三个接触器的吸合状态（接触器线圈在控制回路里）；
//   ② 按「未短接的段」累加外串电阻，折算到定子后写入绕线式电动机
//      （WoundRotorMotor.setRotorResistance），从而改变电机的机械特性：
//      外串电阻越大 → 起动电流越小、起动转矩越大（s_m = R₂/(X₁+X₂) 增大）。
//
// 配置：
//   motorId    绕线式电动机组件 id
//   contactors { km2, km3, km4 }  三个短接接触器的线圈组件 id
//   devices    { km2:'KM2', ... } 对应设备 id（线圈组件取不到时兜底）
//   stageR     [1R, 2R, 3R] 每段电阻「折算到定子」的等效电阻（Ω）
// ─────────────────────────────────────────────────────────────────────────────

import { BaseComponent } from './BaseComponent.js';

const C_ON   = '#2ecc40';   // 已短接（绿色）
const C_OFF  = '#8a929a';   // 未短接（灰）
const C_WIRE = '#6b7280';   // 箱内引线

export class RotorResistorBank extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = Math.max(200, config.width  || 280);
        this.height = Math.max(230, config.height || 290);

        this.type  = 'rotor_bank';
        this.cache = 'fixed';

        this._motorId    = config.motorId || 'wr-motor';
        this._contactors = Object.assign({ km2: 'km2-coil', km3: 'km3-coil', km4: 'km4-coil' }, config.contactors || {});
        this._devices    = Object.assign({ km2: 'KM2', km3: 'KM3', km4: 'KM4' }, config.devices || {});
        this._stageR     = (Array.isArray(config.stageR) && config.stageR.length === 3)
            ? config.stageR.map(v => Math.max(0, Number(v) || 0))
            : [3.0, 1.5, 0.8];

        // 电气顺序：1R（KM2 先短接）→ 2R（KM3）→ 3R（KM4）
        // 图中自上而下画的是 3R、2R、1R，故绘制时用 _rowOf() 换算行号
        this._stages = [
            { key: '1R', dev: 'km2', label: 'KM2' },
            { key: '2R', dev: 'km3', label: 'KM3' },
            { key: '3R', dev: 'km4', label: 'KM4' },
        ];

        this._shorted = [false, false, false];
        this._rext = this._stageR[0] + this._stageR[1] + this._stageR[2];

        this._initGroups();
        this._recalcGeometry();
        this._drawStatic();
        this._createDynamic();
        this._applyVisual();

        this.config = {
            id: this.id,
            motorId: this._motorId,
            contactors: this._contactors,
            stageR: this._stageR.slice(),
        };

        // 三个转子进线端子（顶部，位于标题下方）
        this.addPort(this._cols[0], 26, 'k', 'wire', 'p');
        this.addPort(this._cols[1], 26, 'l', 'wire', 'p');
        this.addPort(this._cols[2], 26, 'm', 'wire', 'p');

        this.addClickablePart('body', 4, 4, this.width - 8, this.height - 8);
    }

    _recalcGeometry() {
        const W = this.width;
        // 三列等间距：相邻列间隙较原尺寸各减少 15px（原 120 → 105）
        this._colGap = 105;
        const totalSpan = this._colGap * 2;                 // 210
        const margin    = Math.max(12, Math.round((W - totalSpan - 48) / 2));
        this._cols = [margin + 8, margin + 8 + this._colGap, margin + 8 + this._colGap * 2];

        this._resW  = 16;                                   // 电阻宽（原 24 的 2/3）
        this._resH  = 34;                                   // 电阻高
        this._rowY  = [56, 120, 184];                       // 3R / 2R / 1R 顶边
        this._bypDy = 12;                                   // 横向短接线上偏量
        this._bypX  = 20;                                   // 横向短接线右端
        this._starY = 240;                                  // 星点母线
    }

    /** 电气段序号 → 绘制行号（0 = 3R 在最上） */
    _rowOf(si) { return 2 - si; }

    // ═══════════════════════════════════════════════════════════════
    // 静态部分（箱体、引线、星点、文字）
    // ═══════════════════════════════════════════════════════════════
    _drawStatic() {
        const g = this._staticGroup;
        const W = this.width, H = this.height;

        g.add(new Konva.Rect({
            x: 2, y: 2, width: W - 4, height: H - 4,
            stroke: '#c3c9d1', strokeWidth: 1.4, dash: [7, 4], cornerRadius: 6,
        }));
        // 标题画在箱体外面的右上角
        g.add(new Konva.Text({
            x: W - 132, y: -18, width: 126, text: '转子电阻箱（三级）',
            fontSize: 12.5, fontStyle: 'bold', fill: '#33404d', align: 'right',
            stroke: '#f7f9fa', strokeWidth: 3, fillAfterStrokeEnabled: true,
        }));

        this._cols.forEach(cx => {
            // 整列竖线：端子 → 星点（电阻本体由动态层覆盖其上）
            g.add(new Konva.Line({
                points: [cx, 26, cx, this._starY], stroke: C_WIRE, strokeWidth: 2,
            }));
            // 端子
            g.add(new Konva.Circle({
                x: cx, y: 26, radius: 4, fill: '#f2d27a', stroke: '#8a7020', strokeWidth: 1,
            }));
        });

        ['K', 'L', 'M'].forEach((t, i) => {
            g.add(new Konva.Text({
                x: this._cols[i] - 17, y: 31, width: 12, text: t,
                fontSize: 10, fontStyle: 'bold', fill: '#8a5a10', align: 'right',
                stroke: '#f7f9fa', strokeWidth: 2.5, fillAfterStrokeEnabled: true,
            }));
        });

        // 星点
        g.add(new Konva.Line({
            points: [this._cols[0], this._starY, this._cols[2], this._starY],
            stroke: C_WIRE, strokeWidth: 2.4,
        }));
        this._cols.forEach(cx => {
            g.add(new Konva.Circle({ x: cx, y: this._starY, radius: 3.2, fill: C_WIRE }));
        });
        g.add(new Konva.Text({
            x: this._cols[2] + 8, y: this._starY - 8, width: 40, text: '星点',
            fontSize: 11, fill: '#55606b',
        }));
    }

    // ═══════════════════════════════════════════════════════════════
    // 动态部分：电阻本体、横向短接触头、状态文字
    // ═══════════════════════════════════════════════════════════════
    _createDynamic() {
        const g = this._dynamicGroup;
        this._taps = [];
        this._resBodies = [];

        // 每行一个 KM 位号（画在箱体右侧外部，与参考图一致）
        this._kmLabels = [];
        this._stages.forEach((st, si) => {
            const yTop = this._rowY[this._rowOf(si)];
            const lbl = new Konva.Text({
                x: this._cols[2] + 26, y: yTop + 10, width: 48, text: st.label,
                fontSize: 11, fontStyle: 'bold', fill: '#33404d', listening: false,
            });
            g.add(lbl);
            this._kmLabels[si] = lbl;
        });

        // ── 电阻本体（三相各三级）──
        this._cols.forEach(cx => {
            this._stages.forEach((st, si) => {
                const yTop = this._rowY[this._rowOf(si)];
                const body = new Konva.Rect({
                    x: cx - this._resW / 2, y: yTop, width: this._resW, height: this._resH,
                    fill: '#fdf8ec', stroke: '#6b7280', strokeWidth: 1.6, cornerRadius: 2,
                    listening: false,
                });
                g.add(body);
                this._resBodies.push({ si, body });
                g.add(new Konva.Text({
                    x: cx - this._resW / 2 - 2, y: yTop + 10, width: this._resW + 4, text: st.key,
                    fontSize: 9, fontStyle: 'bold', fill: '#7a5a00', align: 'center',
                    listening: false,
                }));
            });
        });

        // ── 每级短接：一条横向母线 + 两只常开辅助触头（照接触器常开辅助触头画法）──
        //    列 1~列 2 之间一个、列 2~列 3 之间一个；闭合后三相该级的上端连成一体。
        const c0 = this._cols[0], c1 = this._cols[1], c2 = this._cols[2];
        this._stages.forEach((st, si) => {
            const yTop = this._rowY[this._rowOf(si)];
            const by   = yTop - this._bypDy;          // 横向母线的 y

            // 三相电阻上端 → 横向母线（短竖引线）
            [c0, c1, c2].forEach(cx => {
                g.add(new Konva.Line({
                    points: [cx, yTop, cx, by], stroke: C_OFF, strokeWidth: 2,
                    listening: false,
                }));
            });

            // 两只触头：分别位于「列1-列2」「列2-列3」的正中间（触点跨 28px）
            const half = 14, mid = this._colGap / 2;
            const xL1 = c0 + mid - half, xR1 = c0 + mid + half;
            const xL2 = c1 + mid - half, xR2 = c1 + mid + half;

            // 横向母线（触头处断开，分三段）
            const segs = [
                [c0, by, xL1, by],
                [xR1, by, xL2, by],
                [xR2, by, c2, by],
            ].map(pts => {
                const l = new Konva.Line({
                    points: pts, stroke: C_OFF, strokeWidth: 2, lineCap: 'round',
                    listening: false,
                });
                g.add(l);
                return l;
            });

            // 常开辅助触头：左右静触点（小圆点）+ 动触臂（绕右触点旋转）
            const mkNO = (xL, xR) => {
                const dots = [xL, xR].map(x => {
                    const c = new Konva.Circle({ x, y: by, radius: 3.2, fill: C_OFF, listening: false });
                    g.add(c);
                    return c;
                });
                const blade = new Konva.Line({
                    points: [xR, by, xL, by - 9],
                    stroke: C_OFF, strokeWidth: 2.4, lineCap: 'round', listening: false,
                });
                g.add(blade);
                return { dots, blade, xL, xR };
            };

            this._taps.push({
                si, by,
                segs,
                contacts: [mkNO(xL1, xR1), mkNO(xL2, xR2)],
            });
        });

        this._sumText = new Konva.Text({
            x: 10, y: this._starY + 14, width: this.width - 20,
            text: '', fontSize: 12, fontStyle: 'bold', fill: '#a05000',
        });
        g.add(this._sumText);

        this._stageText = new Konva.Text({
            x: 10, y: this._starY + 32, width: this.width - 20,
            text: '', fontSize: 11, fill: '#33404d',
        });
        g.add(this._stageText);
    }

    // ═══════════════════════════════════════════════════════════════
    // 状态读取
    // ═══════════════════════════════════════════════════════════════
    _pickup(dev) {
        const compId = this._contactors[dev];
        const comp = compId ? this.sys?.comps?.[compId] : null;
        if (comp && comp.deviceRef && typeof comp.deviceRef.isPickup === 'function') {
            return !!comp.deviceRef.isPickup();
        }
        const d = this.sys?.deviceManager?.get?.(this._devices[dev]);
        return !!(d && typeof d.isPickup === 'function' && d.isPickup());
    }

    /** 已短接的级数（0~3） */
    getShortedStages() {
        return this._shorted.filter(Boolean).length;
    }

    /** 当前外串电阻合计（折算到定子，Ω） */
    getReferredResistance() {
        return this._rext;
    }

    tick(dt) {
        let changed = false;
        const next = this._stages.map(st => this._pickup(st.dev));
        for (let i = 0; i < 3; i++) if (next[i] !== this._shorted[i]) changed = true;
        this._shorted = next;

        const rext = this._stages.reduce((s, st, i) => s + (this._shorted[i] ? 0 : this._stageR[i]), 0);
        if (Math.abs(rext - this._rext) > 1e-6) changed = true;
        this._rext = rext;

        const motor = this.sys?.comps?.[this._motorId];
        if (motor && typeof motor.setRotorResistance === 'function') {
            motor.setRotorResistance(rext);
        }

        if (changed) this._applyVisual();
        this.markDirty();
        this._refreshIfDirty();
    }

    _applyVisual() {
        if (!this._taps) return;
        this._taps.forEach(t => {
            const on = this._shorted[t.si];
            const color = on ? C_ON : C_OFF;
            t.segs.forEach(seg => {
                seg.stroke(color);
                seg.strokeWidth(on ? 2.8 : 2);
            });
            t.contacts.forEach(c => {
                c.dots.forEach(d => d.fill(color));
                c.blade.stroke(color);
                c.blade.strokeWidth(on ? 2.8 : 2.4);
                // 闭合：刀臂压平接通；断开：刀臂斜置（绕右静触点）
                c.blade.points(on ? [c.xR, t.by, c.xL, t.by] : [c.xR, t.by, c.xL, t.by - 9]);
            });
        });
        (this._kmLabels || []).forEach((lbl, si) => {
            lbl.fill(this._shorted[si] ? '#1a7a3a' : '#33404d');
        });
        this._resBodies.forEach(r => {
            r.body.fill(this._shorted[r.si] ? '#dff5e2' : '#fdf8ec');
        });

        const n = this.getShortedStages();
        this._sumText.text(`外串电阻 ≈ ${this._rext.toFixed(2)} Ω（折算到定子）`);
        this._sumText.fill(this._rext > 0.01 ? '#a05000' : '#1a7a3a');
        this._stageText.text(n === 0
            ? '三级电阻全部接入（起动状态）'
            : n >= 3
                ? '三级电阻已全部切除（转入自然特性）'
                : `已短接 ${this._stages.filter((s, i) => this._shorted[i]).map(s => s.key).join('、')}（${n}/3 级）`);
    }
}
