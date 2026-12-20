import { BaseComponent } from './BaseComponent.js';

/**
 * PushManualAutoSwitch —— 按压式「手动 / 自动」转换开关（本体符号，不接线）
 * ═══════════════════════════════════════════════════════════════════════════
 *  照参考图绘制（**窄版**）：上方一根**粗黑横条＝手柄**，条右侧竖排「手动」「自动」两个档位文字；
 *  条中心一根竖杆向下，杆端是一根**横向动触桥**（两端各一个实心动触点）；
 *  每一排的**左、右两端各一只静触点**（即开关的触点就在符号左右两边），触点外是一小段水平引线。
 *
 *         ┌──────────┐  手动      ← 手柄（粗黑横条），手动位在此高度
 *         └────┬─────┘  自动
 *              │                  ← 竖杆（手柄杆：长度 = 行程 + 15）
 *   ──○──────●══╪══●──────○──      ← 上排触点在左右两端（手动位由动触桥接通，填绿）
 *              │
 *   ──○───────────────○──          ← 下排触点在左右两端（未接通 → 空圆圈）
 *
 *  · **手动位**（默认，图 1）：动触桥压住**上排**左右两只触点 → 上排闭合（触点变绿加粗）。
 *  · **按下手柄（点一下）→ 自动位**（图 2）：手柄 + 竖杆 + 动触桥整块下移一个行程，
 *      动触桥压住**下排**左右两只触点 → 下排闭合、上排断开。
 *  · **手柄杆比行程长 15 px**：压下去（自动位）时手柄底部仍比上排触点高 15 px，
 *      既不会压住/遮住上排触点，也始终"露在外面"（真实按压式转换开关手柄不会压进去齐平）。
 *  · 再点一次（或点触点区）→ 弹回手动位。
 *
 *  ── 说明 ──
 *  · 本组件是**纯电路符号**，`type = 'ma_push_switch'` **不在 CircuitTopology 中**，
 *    不参与电气求解（按要求「不接线」摆放）；如需接线可自行补端口。
 *  · 部件 id：`plate`（手柄，覆盖弹起 / 压下两个高度）、`switch`（触点区）
 *    —— 用于工作流 `find` 定位与自动演示箭头指向；点击任一处即切换档位。
 * ═══════════════════════════════════════════════════════════════════════════
 */
export class PushManualAutoSwitch extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = Math.max(96, config.width  || 98);      // 窄版：宽度约为原版的一半
        this.H = Math.max(150, config.height || 162);
        this.width  = this.W;
        this.height = this.H;

        this.type  = 'ma_push_switch';
        this.cache = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = { id: this.id, label: this.label, position: this._pos };

        // 4 个引出的电气触点（左右两边、上下两排各一只）：
        //   tl / tr —— 上排左、右触点（手动位由动触桥接通）
        //   bl / br —— 下排左、右触点（自动位由动触桥接通）
        this.addPort(this.P.LEAD_X1, this.P.ROW_A, 'tl', 'wire');
        this.addPort(this.P.LEAD_X2, this.P.ROW_A, 'tr', 'wire');
        this.addPort(this.P.LEAD_X1, this.P.ROW_B, 'bl', 'wire');
        this.addPort(this.P.LEAD_X2, this.P.ROW_B, 'br', 'wire');
    }

    // ═══════════════════════════════════════════════════════════
    // 几何：全部集中在 P 表（改版面只改这里）
    // ═══════════════════════════════════════════════════════════
    _recalcGeometry() {
        const W = this.W;
        const CX = W / 2;

        const CONT_DX  = 20;   // 左右静触点距中线 → 触点就在符号左右两边（与引出的端子留出间距）
        const RING_R   = 6.5;  // 静触点圆圈半径
        const DOT_R    = 4;    // 动触点半径

        const BAR_W    = 62;   // 手柄横条宽（比触点跨距略宽）
        const BAR_H    = 6;    // 手柄横条厚（原 12 → 减半）
        const BAR_COLOR = '#9fd3ee';   // 手柄颜色：淡蓝
        const DY       = 42;   // 行程 = 上下两排触点间距 = 手柄压下量（两排触点间距已减 10 px）
        const HANDLE_EXTRA = 15;   // 手柄杆比行程长 15 px：压下后仍露出 15 px
        const ROW_A    = 86;   // 上排静触点（手动位）
        const ROW_B    = ROW_A + DY;                     // 下排静触点（自动位）= 128

        // 手柄底边：手动位 = ROW_A − (DY + 15)；压下后 = ROW_A − 15（始终高出上排触点 15 px）
        const barBottomManual = ROW_A - DY - HANDLE_EXTRA;
        const barBottomAuto   = ROW_A - HANDLE_EXTRA;

        this.P = {
            CX, CONT_DX, RING_R, DOT_R,
            BAR_W, BAR_H, BAR_COLOR, DY, HANDLE_EXTRA,
            ROW_A, ROW_B,
            BAR_TOP: barBottomManual - BAR_H,     // 手动位手柄横条上边缘（= 23）
            BAR_BOTTOM_MANUAL: barBottomManual,   // = 29
            BAR_BOTTOM_AUTO: barBottomAuto,       // = 71
            LEAD_X1: 8,                           // 左右引线外端（＝引出的电气触点）
            LEAD_X2: W - 8,
            labelX: CX + BAR_W / 2 + 10,          // 档位文字在手柄右侧（略超出符号右缘）
            labelY0: barBottomManual - BAR_H - 6, // 手动：手柄弹起位置的上方（已上移 10 px）
            labelY1: barBottomManual - BAR_H - 6 + 30, // 自动：紧排在其下（照参考图）
        };
    }

    _initParameters(config) {
        this.label = config.label || '手动 / 自动 转换开关';
        this._pos = (config.position === 'auto') ? 'auto' : 'manual';
        this._curDY = (this._pos === 'auto') ? this.P.DY : 0;
    }

    _init() {
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    // ═══════════════════════════════════════════════════════════
    // 静态：左右两端引线（两排，各左右一小段）
    // ═══════════════════════════════════════════════════════════
    _drawStaticParts() {
        const g = this._staticGroup;
        const P = this.P;
        const C = '#111111';

        [P.ROW_A, P.ROW_B].forEach(y => {
            g.add(new Konva.Line({
                points: [P.LEAD_X1, y, P.CX - P.CONT_DX, y],
                stroke: C, strokeWidth: 3, lineCap: 'round',
            }));
            g.add(new Konva.Line({
                points: [P.CX + P.CONT_DX, y, P.LEAD_X2, y],
                stroke: C, strokeWidth: 3, lineCap: 'round',
            }));
        });
    }

    // ═══════════════════════════════════════════════════════════
    // 动态：左右静触点 + 手柄组件（横条 / 竖杆 / 动触桥）+ 档位文字
    // ═══════════════════════════════════════════════════════════
    _createDynamicNodes() {
        const P = this.P;
        const d = this._dynamicGroup;

        // 两排 ×（左、右）各一只静触点 —— 触点就在符号左右两边
        this._rings = [[], []];
        [P.ROW_A, P.ROW_B].forEach((y, row) => {
            [-1, 1].forEach(sgn => {
                const ring = new Konva.Circle({
                    x: P.CX + sgn * P.CONT_DX, y, radius: P.RING_R,
                    fill: '#ffffff', stroke: '#111111', strokeWidth: 2.6,
                });
                d.add(ring);
                this._rings[row].push(ring);
            });
        });

        // ── 手柄组件（整块随档位上下平移）──
        this._moving = new Konva.Group({ x: 0, y: this._curDY });

        // 手柄横条（淡蓝色）
        this._moving.add(new Konva.Rect({
            x: P.CX - P.BAR_W / 2, y: P.BAR_TOP,
            width: P.BAR_W, height: P.BAR_H,
            fill: P.BAR_COLOR, stroke: '#5aa7cf', strokeWidth: 1.2, cornerRadius: 1,
        }));
        // 手柄竖杆：横条下缘 → 动触桥（手动位时落在上排）
        this._moving.add(new Konva.Line({
            points: [P.CX, P.BAR_TOP + P.BAR_H, P.CX, P.ROW_A],
            stroke: '#111111', strokeWidth: 3, lineCap: 'round',
        }));
        // 动触桥（横杆，两端顶住左右触点）
        this._moving.add(new Konva.Line({
            points: [P.CX - P.CONT_DX, P.ROW_A, P.CX + P.CONT_DX, P.ROW_A],
            stroke: '#c0392b', strokeWidth: 3.6, lineCap: 'round',
        }));
        // 两端动触点
        this._dots = [-1, 1].map(sgn => {
            const dot = new Konva.Circle({
                x: P.CX + sgn * P.CONT_DX, y: P.ROW_A, radius: P.DOT_R,
                fill: '#2ecc40', stroke: '#1a6b2a', strokeWidth: 1.5,
            });
            this._moving.add(dot);
            return dot;
        });
        d.add(this._moving);

        // 档位文字：手动（手柄弹起时对准）、自动（手柄压下时对准）
        this._txtManual = new Konva.Text({
            x: P.labelX, y: P.labelY0, text: '手动', fontSize: 13, fontStyle: 'bold',
            fontFamily: 'Microsoft YaHei', fill: '#1a6b2a',
        });
        this._txtAuto = new Konva.Text({
            x: P.labelX, y: P.labelY1, text: '自动', fontSize: 13, fontStyle: 'bold',
            fontFamily: 'Microsoft YaHei', fill: '#a0a0a0',
        });
        d.add(this._txtManual);
        d.add(this._txtAuto);

        this._applyLook();
    }

    /** 触点与档位文字着色：当前工作那一排描边加粗变绿，另一排敞开 */
    _applyLook() {
        const auto = this._pos === 'auto';
        const live = { stroke: '#1a6b2a', strokeWidth: 3.2, fill: '#eafbe9' };
        const off  = { stroke: '#111111', strokeWidth: 2.6, fill: '#ffffff' };

        if (this._rings) {
            this._rings[0].forEach(r => {
                const s = auto ? off : live;
                r.stroke(s.stroke); r.strokeWidth(s.strokeWidth); r.fill(s.fill);
            });
            this._rings[1].forEach(r => {
                const s = auto ? live : off;
                r.stroke(s.stroke); r.strokeWidth(s.strokeWidth); r.fill(s.fill);
            });
        }
        if (this._txtManual) {
            this._txtManual.fill(auto ? '#a0a0a0' : '#1a6b2a');
            this._txtAuto.fill(auto ? '#8a4b00' : '#a0a0a0');
        }
    }

    _bindInteraction() {
        const P = this.P;
        // 手柄热区：覆盖弹起 / 压下两个高度（"按下去"）
        this.addClickablePart('plate',
            P.CX - P.BAR_W / 2 - 8, P.BAR_TOP - 8,
            P.BAR_W + 16, P.DY + P.BAR_H + 16);
        // 触点区热区
        this.addClickablePart('switch',
            P.LEAD_X1, P.ROW_A - 24,
            P.LEAD_X2 - P.LEAD_X1, (P.ROW_B - P.ROW_A) + 48);

        ['plate', 'switch'].forEach(id => {
            const hit = this.getClickablePartNode(id);
            if (hit) hit.on('click tap', (e) => { e.cancelBubble = true; this.toggle(); });
        });
    }

    // ═══════════════════════════════════════════════════════════
    // 主循环：手柄组件按档位平滑上下移动
    // ═══════════════════════════════════════════════════════════
    tick(dt) {
        dt = dt || 1 / 20;
        const target = (this._pos === 'auto') ? this.P.DY : 0;

        if (Math.abs(this._curDY - target) > 0.3 && this._moving) {
            this._curDY += (target - this._curDY) * Math.min(1, dt * 16);
            if (Math.abs(target - this._curDY) < 0.3) this._curDY = target;
            this._moving.y(this._curDY);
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
        this._applyLook();
        this.markDirty();
        this._refreshIfDirty(true);
        return this._pos;
    }

    toggle() { return this.setPosition(this._pos === 'manual' ? 'auto' : 'manual'); }

    /** 按下 → 自动位 */
    pressDown()  { return this.setPosition('auto'); }
    /** 弹出 → 手动位 */
    releaseUp()  { return this.setPosition('manual'); }

    getConfigFields() {
        return [
            { label: '位号/名称', key: 'label', type: 'text', get: c => c.label },
            {
                label: '初始位置', key: 'position', type: 'select', get: c => c._pos,
                options: [{ label: '手动（弹起）', value: 'manual' }, { label: '自动（按下）', value: 'auto' }],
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

export default PushManualAutoSwitch;
