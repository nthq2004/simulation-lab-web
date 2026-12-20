import { BaseComponent } from './BaseComponent.js';

/**
 * ManualAutoSwitch —— 手动 / 自动 转换开关（双刀联动，**纯电路符号**）
 * ═══════════════════════════════════════════════════════════════════════════
 *  画法完全照参考图（两只镜像的单刀双掷符号并排，共 6 个接线端）：
 *
 *         tl ┐        ┌ tr                 tl / tr —— 上排 2 个端子（手动位）
 *            │  ○ ○   │
 *      ┌─────┘  ╲     └──────┐             left  —— 左端子（第 1 刀公共端）
 *     left      ○  ╱         right          right —— 右端子（第 2 刀公共端）
 *            │  ○   ╲
 *         bl ┘        └ br                 bl / br —— 下排 2 个端子（自动位）
 *
 *  · **默认合于手动位**（图 1）：left ↔ tl、tr ↔ right ——
 *      第 1 刀刀臂由左端子上摆，触头压在上方定触头上；第 2 刀镜像，刀臂由右端子上摆。
 *  · **点击动触臂（或开关任意处）→ 合于下面位置**（图 2）：left ↔ bl、br ↔ right，
 *      两把刀臂同时下摆到底部定触头上（机械联动，永远同档）。
 *  · 再点一次回手动位。
 *
 *  ── 端口（6 个）──
 *    left  / tl / bl   第 1 刀：公共端（左）/ 手动位（左上）/ 自动位（左下）
 *    right / tr / br   第 2 刀：公共端（右）/ 手动位（右上）/ 自动位（右下）
 *
 *  电气行为由 `tools/CircuitTopology.js` 的 `ma_switch` 分支处理：
 *    手动位 → union(left, tl)、union(right, tr)
 *    自动位 → union(left, bl)、union(right, br)
 *
 *  部件 id：`switch`（整只符号）、`p1` / `p2`（两把动触臂）
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class ManualAutoSwitch extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = Math.max(172, config.width  || 192);
        this.H = Math.max(162, config.height || 182);
        this.width  = this.W;
        this.height = this.H;

        this.type  = 'ma_switch';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = { id: this.id, label: this.label, position: this._pos };

        // 6 个端子
        this.addPort(this.P.left.x,  this.P.left.y,  'left',  'wire', 'p');
        this.addPort(this.P.tlPort.x, this.P.tlPort.y, 'tl',   'wire');
        this.addPort(this.P.blPort.x, this.P.blPort.y, 'bl',   'wire');
        this.addPort(this.P.right.x, this.P.right.y, 'right', 'wire', 'p');
        this.addPort(this.P.trPort.x, this.P.trPort.y, 'tr',   'wire');
        this.addPort(this.P.brPort.x, this.P.brPort.y, 'br',   'wire');
    }

    // ═══════════════════════════════════════════════════════════
    // 几何：所有坐标集中在 P 表（改版面只改这里）
    // ═══════════════════════════════════════════════════════════
    _recalcGeometry() {
        const W = this.W, H = this.H;
        const PAD_X  = 6;                   // 左右端子距组件边缘
        const PAD_T  = 12;                  // 上排端子距组件上边缘
        const LEAD_H = 39;                  // 左右引线水平长度（各再减 4）
        const VLEAD  = 31;                  // 上下引线高度
        const TIP_DX = 32.5, TIP_DY = 35;   // 动触点相对转轴的偏移
        //   上排 / 下排触点之间的距离 = 2 × TIP_DY = 70（再减少 8）

        const MID = PAD_T + VLEAD + TIP_DY;     // = 86，左右引线高度（组件垂直居中）
        const LP = { x: PAD_X + LEAD_H, y: MID };          // 第 1 刀转轴
        const RP = { x: W - PAD_X - LEAD_H, y: MID };      // 第 2 刀转轴

        const t1 = { x: LP.x + TIP_DX, y: MID - TIP_DY };  // 第 1 刀上触点（动、静重合）
        const b1 = { x: LP.x + TIP_DX, y: MID + TIP_DY };  // 第 1 刀下触点
        const t2 = { x: RP.x - TIP_DX, y: MID - TIP_DY };  // 第 2 刀上触点
        const b2 = { x: RP.x - TIP_DX, y: MID + TIP_DY };  // 第 2 刀下触点

        const len = Math.round(Math.hypot(TIP_DX, TIP_DY));

        this.P = {
            MID, leadH: LEAD_H, vLead: VLEAD,
            left:  { x: PAD_X, y: MID },
            right: { x: W - PAD_X, y: MID },
            // 4 个端子：就在触点正上／正下方（引线严格垂直）
            tlPort: { x: t1.x, y: t1.y - VLEAD },
            trPort: { x: t2.x, y: t2.y - VLEAD },
            blPort: { x: b1.x, y: b1.y + VLEAD },
            brPort: { x: b2.x, y: b2.y + VLEAD },
            p1: { pivot: LP, topC: t1, botC: b1, len },
            p2: { pivot: RP, topC: t2, botC: b2, len },
        };
    }

    /** 刀臂角度（度）：手动位向上、自动位向下（两把刀镜像） */
    _angleOf(pole, pos) {
        const p = this.P[pole] || this.P.p1;
        const c = (pos === 'manual') ? p.topC : p.botC;
        const dx = c.x - p.pivot.x, dy = c.y - p.pivot.y;
        return Math.atan2(dy, dx) * 180 / Math.PI;
    }

    _initParameters(config) {
        this.label = config.label || '手动 / 自动 转换开关 SA';
        this._pos = (config.position === 'auto') ? 'auto' : 'manual';
        this._ang1 = this._angleOf('p1', this._pos);
        this._ang2 = this._angleOf('p2', this._pos);
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    // ═══════════════════════════════════════════════════════════
    // 静态绘制
    // ═══════════════════════════════════════════════════════════
    _drawStaticParts() {
        const g = this._staticGroup;
        const P = this.P, MID = P.MID;
        const C = '#111111';           // 符号线条颜色（黑白电路图风格）

        // SA 标注放在器件中间；左上标「手动」、左下标「自动」
        g.add(new Konva.Text({
            x: 0, y: this.P.MID - 10, width: this.W,
            text: 'SA', fontSize: 13, fontStyle: 'bold', align: 'center',
            fontFamily: 'Microsoft YaHei', fill: '#333333',
        }));
        g.add(new Konva.Text({
            x: 19, y: 14, text: '手动', fontSize: 12, fontStyle: 'bold',
            fontFamily: 'Microsoft YaHei', fill: '#1a6b2a',
        }));
        g.add(new Konva.Text({
            x: 19, y: this.H - 52, text: '自动', fontSize: 12, fontStyle: 'bold',
            fontFamily: 'Microsoft YaHei', fill: '#8a4b00',
        }));


        // ── 左右公共端引线 ──
        g.add(new Konva.Line({ points: [P.left.x, MID, P.p1.pivot.x, MID], stroke: C, strokeWidth: 3, lineCap: 'round' }));
        g.add(new Konva.Line({ points: [P.right.x, MID, P.p2.pivot.x, MID], stroke: C, strokeWidth: 3, lineCap: 'round' }));
        // 公共端转轴小圆
        g.add(new Konva.Circle({ x: P.p1.pivot.x, y: MID, radius: 3, fill: C }));
        g.add(new Konva.Circle({ x: P.p2.pivot.x, y: MID, radius: 3, fill: C }));

        // ── 上下引线（严格垂直：端子与触点同 x）──
        const P2 = this.P, VL = P2.vLead;
        [[P2.tlPort, P2.p1.topC, -1], [P2.trPort, P2.p2.topC, -1],
         [P2.blPort, P2.p1.botC, 1],  [P2.brPort, P2.p2.botC, 1]].forEach(([port, c, dir]) => {
            g.add(new Konva.Line({
                points: [c.x, c.y + dir * 8, port.x, port.y],
                stroke: C, strokeWidth: 3, lineCap: 'round',
            }));
        });
    }

    // ═══════════════════════════════════════════════════════════
    // 动态：两把动触臂（含端部动触头小圆）
    // ═══════════════════════════════════════════════════════════
    _createDynamicNodes() {
        // 4 个静触点（与动触点重合；接触的一对填绿）
        this._fixedDots = [
            this._mkFixed(this.P.p1.topC), this._mkFixed(this.P.p2.topC),
            this._mkFixed(this.P.p1.botC), this._mkFixed(this.P.p2.botC),
        ];
        this._arm1 = this._createArm(this.P.p1, this._ang1);
        this._arm2 = this._createArm(this.P.p2, this._ang2);
        this._applyContactLook();
    }

    _mkFixed(c) {
        const dot = new Konva.Circle({ x: c.x, y: c.y, radius: 7, fill: '#ffffff', stroke: '#111111', strokeWidth: 3 });
        this._dynamicGroup.add(dot);
        return dot;
    }

    _createArm(p, ang) {
        const group = new Konva.Group({ x: p.pivot.x, y: p.pivot.y, rotation: ang });
        group.add(new Konva.Line({
            points: [0, 0, p.len, 0],
            stroke: '#c0392b', strokeWidth: 3.4, lineCap: 'round',
        }));
        // 动触点小圆（刀臂末端，与静触点重合）
        const dot = new Konva.Circle({ x: p.len, y: 0, radius: 5.5, fill: '#ffffff', stroke: '#c0392b', strokeWidth: 3 });
        group.add(dot);
        group._dot = dot;
        this._dynamicGroup.add(group);
        return group;
    }

    /** 触头着色：接触的一对（静 + 动）都填绿，另一对保持白色 */
    _applyContactLook() {
        const GREEN = '#2ecc40';
        const up = this._pos === 'manual';
        const F = this._fixedDots;
        if (!F || F.length < 4) return;
        // 0/1 = 上排（左、右），2/3 = 下排
        F[0].fill(up ? GREEN : '#ffffff');
        F[1].fill(up ? GREEN : '#ffffff');
        F[2].fill(up ? '#ffffff' : GREEN);
        F[3].fill(up ? '#ffffff' : GREEN);
        if (this._arm1 && this._arm1._dot) { this._arm1._dot.fill(GREEN); this._arm1._dot.stroke('#1a6b2a'); }
        if (this._arm2 && this._arm2._dot) { this._arm2._dot.fill(GREEN); this._arm2._dot.stroke('#1a6b2a'); }
    }

    _bindInteraction() {
        const P = this.P;
        // 只登记两把动触臂与它们之间的联动区（不铺满整块，避免符号上盖一层淡绿底）
        const topY = P.p1.topC.y, botY = P.p1.botC.y, hgt = botY - topY + 28;
        this.addClickablePart('p1', P.p1.pivot.x - 8, topY - 14, 70, hgt);
        this.addClickablePart('p2', P.p2.pivot.x - 62, topY - 14, 70, hgt);
        this.addClickablePart('handle', P.p1.pivot.x - 12, topY - 14, P.p2.pivot.x - P.p1.pivot.x + 24, hgt);

        ['p1', 'p2', 'handle'].forEach(id => {
            const hit = this.getClickablePartNode(id);
            if (hit) hit.on('click tap', (e) => { e.cancelBubble = true; this.toggle(); });
        });
    }

    // ═══════════════════════════════════════════════════════════
    // 主循环
    // ═══════════════════════════════════════════════════════════
    tick(dt) {
        dt = dt || 1 / 20;
        const t1 = this._angleOf('p1', this._pos);
        const t2 = this._angleOf('p2', this._pos);
        const k = Math.min(1, dt * 18);
        if (Math.abs(t1 - this._ang1) > 0.2) {
            this._ang1 += (t1 - this._ang1) * k;
            this._ang2 += (t2 - this._ang2) * k;
            this._arm1.rotation(this._ang1);
            this._arm2.rotation(this._ang2);
        }
        this.markDirty();
        this._refreshIfDirty();
    }

    // ═══════════════════════════════════════════════════════════
    // 公开 API
    // ═══════════════════════════════════════════════════════════
    getPosition() { return this._pos; }
    isManual()    { return this._pos === 'manual'; }
    isAuto()      { return this._pos === 'auto'; }

    setPosition(pos) {
        const next = (pos === 'auto') ? 'auto' : 'manual';
        if (next === this._pos) return this._pos;
        this._pos = next;
        this.config = { ...this.config, position: next };
        this._applyContactLook();
        this.markDirty();
        this._refreshIfDirty(true);
        return this._pos;
    }

    toggle() {
        return this.setPosition(this._pos === 'manual' ? 'auto' : 'manual');
    }

    getConfigFields() {
        return [
            { label: '位号/名称', key: 'label', type: 'text', get: c => c.label },
            {
                label: '初始位置', key: 'position', type: 'select', get: c => c._pos,
                options: [{ label: '手动（上）', value: 'manual' }, { label: '自动（下）', value: 'auto' }],
            },
        ];
    }

    onConfigUpdate(cfg = {}) {
        if (cfg.label !== undefined) this.label = cfg.label;
        if (cfg.position !== undefined) this.setPosition(cfg.position);
        this.config = Object.assign({}, this.config, { label: this.label, position: this._pos });
        this.markDirty();
        this._refreshIfDirty(true);
    }
}

export default ManualAutoSwitch;
