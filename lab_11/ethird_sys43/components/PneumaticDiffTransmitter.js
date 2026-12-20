import { BaseComponent } from './BaseComponent.js';

/**
 * 单杠杆式气动差压变送器（PneumaticDiffTransmitter）
 * ═══════════════════════════════════════════════════════════════════════
 *  原理示意（照原理图绘制的单杠杆力平衡式气动差压变送器）：
 *    · 下方膜盒左室为负压室 L、右室为正压室 H，差压 Δp = p(H) − p(L) 使膜盒产生力，
 *      经单杠杆以支点（中部斜线支点）为轴传到上端挡板/喷嘴；
 *    · 喷嘴背压经气动放大器（右上蓝色方块）放大后输出 0.02~0.1 MPa 气压；
 *    · 输出气压同时反馈到杠杆中部的波纹管（黄色），构成力平衡；
 *    · 弹簧右侧红色旋钮为**调零旋钮**（改变挡板/喷嘴初始间隙 → 输出零点平移）；
 *    · 波纹管左侧的白色滑块可沿杠杆**上下移动**改变量程：
 *      **往上移动 → 量程增大**（有效测量范围变大，同一差压下输出变小）。
 *
 *  气路端口（4 个 pipe 端口，均为组件本地坐标）：
 *    s  — 气源输入（右上，接气动定值器 0.14 MPa 输出）
 *    o  — 输出气压接口（右侧，向下箭头）
 *    h  — 正压室（下方右侧）
 *    l  — 负压室（下方左侧）
 *
 *  物理模型：
 *    Δp = p(H) − p(L)
 *    有效量程 = max × rangeAdj（默认 0~0.5 MPa）
 *    pOut = outMin + (outMax − outMin) × Δp / 有效量程 + zeroAdj
 *           （再钳位到 0 ~ 气源压力 pS）
 *    默认 outMin = 0.02 MPa、outMax = 0.10 MPa；无气源（pS ≈ 0）时输出为 0。
 *
 *  交互：
 *    · 调零旋钮 `zero-inc` / `zero-dec`：按住连续增大 / 减小零点（松开停止）；
 *    · 量程滑块 `range`：按住沿杠杆上下拖动改变量程（上移增大、下移减小）；
 *      也可直接按住杠杆上的滑块上下拖动（mousedown → stage mousemove → mouseup）。
 *
 *  遵循新组件模板：`_initGroups → _recalcGeometry → _initParameters → _init`，
 *  `_init` 内 `_drawStaticParts` + `_createDynamicNodes` + `_bindInteraction`，最后 `addPort`。
 *  静态图形入 `_staticGroup`，动态读数/波纹管/滑块入 `_dynamicGroup`（in-place 更新），
 *  交互热区与滑块手柄入 `_interactGroup`；不使用 shadowColor / shadowBlur / shadowOpacity。
 */
export class PneumaticDiffTransmitter extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.width  = config.width  || 360;
        this.height = config.height || 460;

        this.type    = 'pneumo_diff_transmitter';
        this.special = 'pneumo_diff';
        this.cache   = 'fixed';

        this._initGroups();
        this._recalcGeometry();
        this._initParameters(config);
        this._init();

        this.config = {
            id: this.id,
            min: this.min, max: this.max,
            outMin: this.outMin, outMax: this.outMax,
            ampTurn: this.ampTurn, ampStart: this.ampStart, ampGain: this.ampGain,
            unit: this.unit,
        };

        // ── 四个气压端口（本地坐标）──
        // 负压室 L（下方左侧）、正压室 H（下方右侧）
        // 气源输入 P（右上）、输出气压 O（放大器输出管末端）
        const dx = this._drawOffsetX || 0;
        this.addPort(this.G.l.x + dx, this.G.l.y, 'l', 'pipe', 'in');
        this.addPort(this.G.h.x + dx, this.G.h.y, 'h', 'pipe', 'in');
        this.addPort(this.G.s.x + dx, this.G.s.y, 's', 'pipe', 'in');
        this.addPort(this.G.o.x + dx, this.G.o.y, 'o', 'pipe');

        // 初始显示（未接气源：输出 0）
        this.syncPressures({ pSupply: 0, pH: 0, pL: 0, pOut: 0 });
    }

    // ═══════════════════════════════════════════════════════════════════
    // 几何 / 参数
    // ═══════════════════════════════════════════════════════════════════

    _recalcGeometry() {
        const W = this.width, H = this.height;
        const leverX = 113;
        const leverW = 10;
        const leverPivotY = 358;     // 杠杆支点（红色弹性膜片中心；杠杆下端 398 → 支点下方高 40px）
        const knobRailTop = leverPivotY - 250;   // 量程滑块上端：距支点 250px（量程 0.5 MPa）
        const knobRailBot = leverPivotY - 100;   // 量程滑块下端：距支点 100px（量程 0.2 MPa）
        const pivotY = 272;          // （已取消原网状支点，保留字段仅兼容）
        // 差压膜盒（照结构图：蓝色框架 + 红色弹性膜片 + 1/3 处硬芯/工字结构 + 2/3 处杠杆）
        // 膜盒宽度为原 78 的两倍（156）；杠杆仍位于膜盒 2/3 处、硬芯/工字结构位于 1/3 处
        const capsule = { x: 9, y: 270, w: 156, h: 170 };
        const capMidY = capsule.y + 126;  // 倒工字与红色连接片中心线（396，上下对称中心）
        const portY = capsule.y + 122;    // 低/高压入口中心线（392）
        const coreCenterX = capsule.x + capsule.w / 3 - 15;  // 硬芯/工字/硅油/膜片初始整体左移 15px（46）

        this.G = {
            W, H,
            leverX, leverW,
            leverTop: -8, leverBottom: 398,   // 杠杆高度增加 50px（上端 42 → -8）
            knobRailTop, knobRailBot,
            knobTravel: knobRailBot - knobRailTop,
            pivotY,
            capsule,
            capMidY,
            portY,
            coreCenterX,
            leverPivotY,                      // 杠杆支点（红色弹性膜片中心）
            coreX: capsule.x + capsule.w / 3,   // 工字硬芯中心在 1/3 处
            // 气源/输出、测量室端口：
            //   s 气源输入位于放大器右侧（气源入口）；
            //   o 输出气压接口位于放大器底部向下 80px 管道末端；
            s: { x: W - 8, y: 81 },
            o: { x: 259, y: 190 },
            l: { x: capsule.x - 26, y: portY },
            h: { x: capsule.x + capsule.w + 26, y: portY },
            // 调零旋钮（弹簧右侧）：弹簧宽度缩为原来的 2/3（85 → 56.7），左端连到杠杆边缘
            zeroKnob: { x: 189, y: 49, r: 11 },
            spring: { x1: leverX + leverW / 2, y: 49, x2: 175 },
            // 气动放大器（蓝色方框，整体上移 100px；右侧为气源入口、底部为输出）
            relay: { x: 226, y: 52, w: 66, h: 58 },
            // 背压室 / 喷嘴 / 恒节流孔（背压室整体上移 50px，与杠杆顶端挡板同高）
            bpc: { x: 204, y: -27, w: 60, h: 38 },
            nozzle: { tipX: 132, backX: 152, axisY: -8, backHalf: 8 },
            orifice: { cx: 285, cy: -8, halfW: 10, halfH: 9 },
            supplyBranchX: 306,                // 气源立管
            // 放大器输出向下管道：向下 40px 处向左引出至反馈波纹管；向下 80px 直接放输出接口
            fbJunction: { x: 259 - 3.5, y: 150 },   // 分支起点（立管左壁，形成圆滑分支口）
            feedbackElbowX: 214,
            baffleCenterY: -8,                 // 挡板中心高度（与喷嘴同轴）
            gapUmPerPx: 1.9,                   // 开距显示换算：初始 10px = 19 μm
            pipeFillColor: '#cfe8ff',          // 管路有气时内部淡蓝色填充
            // 放大器输出接口下方的 推力—膜片位移特性图（图2，宽高较 116×84 放大 30%）
            fig2: {
                x: 150, y: 240, w: 151, h: 109,
                ox: 174, oy: 324, plotW: 109, plotH: 66,
                turnX: 206, startX: 248, endX: 283,
                s0Y: 288, endY: 262, redTop: 254, labelY: 328,
            },
            // 左上角 喷嘴挡板开距 h — 背压室压力 p 关系图
            chart: {
                x: -48, y: 4, w: 186, h: 123,
                ox: -18, oy: 106, plotW: 136, plotH: 86,
                hMax: 60, pMax: 0.14,
            },
            readout: { x: -28, y: 230, w: 112, h: 90 },
        };
    }

    _initParameters(config) {
        this.min    = config.min    !== undefined ? parseFloat(config.min)    : 0;
        this.max    = config.max    !== undefined ? parseFloat(config.max)    : 0.5;
        this.outMin = config.outMin !== undefined ? parseFloat(config.outMin) : 0.02;
        this.outMax = config.outMax !== undefined ? parseFloat(config.outMax) : 0.1;
        this.unit   = config.unit || 'MPa';
        // 气动放大器参数：转折压力（接触阀杆）、起步压力（阀杆开始移动）、放大倍数
        const parseNum = (v, dv) => {
            const n = parseFloat(v);
            return (v !== undefined && !Number.isNaN(n)) ? n : dv;
        };
        this.ampTurn  = Math.max(0, parseNum(config.ampTurn, 0.01));
        this.ampStart = Math.max(0, parseNum(config.ampStart, 0.02));
        this.ampGain  = Math.max(0.01, parseNum(config.ampGain, 1));

        // 调零：输出零点偏移（MPa，相对 0.02 MPa 基准上下平移）
        this.zeroAdj  = 0;
        // 量程：滑块距支点 100px ~ 250px 对应量程 0.2 ~ 0.5 MPa
        // rangeAdj 为相对 max 的倍数：有效量程(MPa) = max × rangeAdj ∈ [0.2, 0.5]
        this.rangeMin = 0.2 / this.max;    // 滑块最下端（距支点 100px，量程 0.2 MPa）
        this.rangeMax = 0.5 / this.max;    // 滑块最上端（距支点 250px，量程 0.5 MPa）
        // 默认有效量程 = 配置的差压量程上限 max（rangeAdj = 1）
        this.rangeAdj = Math.max(this.rangeMin, Math.min(this.rangeMax, 1.0));

        // 滑块位置 0（最下）… 1（最上）
        this.knobPos = (this.rangeAdj - this.rangeMin) / (this.rangeMax - this.rangeMin);

        // 实时压力状态（由 PneumaticSolver 同步）
        this.supply    = 0;
        this.hPress    = 0;
        this.lPress    = 0;
        this.press     = 0;          // 实测差压 MPa
        this.outPressure = 0;        // 输出气压 MPa

        // 按住微调参数
        this._zeroStep  = 0.0004;    // MPa / 50ms
        this._rangeStep = 0.002;     // rangeAdj / 50ms
        this._trimTimer = null;
        this._drag = null;
    }

    _init() {
        // 整体右移 60px，给左上角放大的 h—p 特性图留出清晰区域
        this._drawOffsetX = 60;
        this._staticGroup.x(this._drawOffsetX);
        this._dynamicGroup.x(this._drawOffsetX);
        this._interactGroup.x(this._drawOffsetX);
        this._drawStaticParts();
        this._createDynamicNodes();
        this._bindInteraction();
    }

    /** 折线等距偏移（正/负 off 得到两侧平行线；用于空心双线管道） */
    _offsetPolyline(pts, off) {
        const n = pts.length / 2;
        if (n < 2) return pts.slice();
        const P = [];
        for (let i = 0; i < n; i++) P.push({ x: pts[i * 2], y: pts[i * 2 + 1] });
        const segN = [];
        for (let i = 0; i < n - 1; i++) {
            const dx = P[i + 1].x - P[i].x, dy = P[i + 1].y - P[i].y;
            const L = Math.hypot(dx, dy) || 1;
            segN.push({ x: -dy / L * off, y: dx / L * off });
        }
        const out = [];
        for (let i = 0; i < n; i++) {
            let ox = 0, oy = 0;
            if (i === 0) {
                ox = segN[0].x; oy = segN[0].y;
            } else if (i === n - 1) {
                ox = segN[n - 2].x; oy = segN[n - 2].y;
            } else {
                const n1 = segN[i - 1], n2 = segN[i];
                const dotU = (n1.x * n2.x + n1.y * n2.y) / (off * off);
                const denom = 1 + dotU;
                if (Math.abs(denom) < 1e-6) { ox = n1.x; oy = n1.y; }
                else { const k = 1 / denom; ox = (n1.x + n2.x) * k; oy = (n1.y + n2.y) * k; }
            }
            out.push(P[i].x + ox, P[i].y + oy);
        }
        return out;
    }

    /** 在 parent 上绘制由两根平行线组成的空心气体管道 */
    _addHollowPipe(parent, pts, opts = {}) {
        const width = opts.width || 7;
        const stroke = opts.stroke || '#1f6fd0';
        const strokeWidth = opts.strokeWidth || 1.6;
        const half = width / 2;
        [this._offsetPolyline(pts, half), this._offsetPolyline(pts, -half)].forEach(arr => {
            parent.add(new Konva.Line({
                points: arr, stroke, strokeWidth, lineJoin: 'miter', lineCap: 'butt', listening: false,
            }));
        });
    }

    /** 关系图曲线：供气 0.14MPa 时，开距 h(μm) 对应的背压室压力 p(MPa)（h=19μm → 0.020MPa，h=7μm → 0.100MPa） */
    _curveBp(h) {
        const he = Math.max(0, h);
        if (he <= 19) return 0.14 * Math.exp(-Math.pow(he / 13, 1.758));
        return 0.02 * (0.55 * Math.exp(-(he - 19) / 18) + 0.45 * Math.pow(19 / he, 1.2));
    }

    /** 由背压室压力反查开距 h(μm)（沿同一条 h—p 特性曲线，保证工作点始终落在曲线上） */
    _gapFromBp(p) {
        const hiH = 60, loH = 0.5;
        if (p <= this._curveBp(hiH)) return hiH;
        if (p >= this._curveBp(loH)) return loH;
        let lo = loH, hi = hiH;
        for (let i = 0; i < 30; i++) {
            const mid = (lo + hi) / 2;
            if (this._curveBp(mid) > p) lo = mid; else hi = mid;
        }
        return (lo + hi) / 2;
    }

    _chartX(h) {
        const c = this.G.chart;
        return c.ox + Math.max(0, Math.min(c.hMax, h)) / c.hMax * c.plotW;
    }

    _chartY(p) {
        const c = this.G.chart;
        return c.oy - Math.max(0, Math.min(c.pMax, p)) / c.pMax * c.plotH;
    }

    // ═══════════════════════════════════════════════════════════════════
    // 静态部件
    // ═══════════════════════════════════════════════════════════════════

    _drawStaticParts() {
        const G = this.G;
        const g = this._staticGroup;

        // 标题（标注放在特性图下方、杠杆左侧，视觉位置约 x=4~140）
        g.add(new Konva.Text({
            x: -56, y: 146, width: 136, text: '单杠杆式气动\n差压变送器',
            fontSize: 11.5, lineHeight: 1.25, align: 'center', fontStyle: 'bold', fill: '#1f2d3d',
        }));

        // 读数框底板（文字在动态层）
        g.add(new Konva.Rect({
            x: G.readout.x, y: G.readout.y, width: G.readout.w, height: G.readout.h,
            fill: '#0d1b2a', stroke: '#3b4b5a', strokeWidth: 1, cornerRadius: 3,
        }));

        // ── 气动原理示意部分（照原理图重绘，所有气体管路均为双线空心管道）：
        //    挡板在杠杆顶端（动态层随杠杆转动）→ 喷嘴 ← 背压室 ← 恒节流孔 ← 气源；
        //    背压室输出接放大器信号入口；放大器右侧为气源入口，
        //    底部输出经三通：一路反馈至波纹管，一路去底部中央输出接口 ──
        const C_PNEU = '#1f6fd0';
        const relay = G.relay;
        const bpc = G.bpc;
        const noz = G.nozzle;
        const ori = G.orifice;
        const brX = G.supplyBranchX;
        const PH = 3.5;                            // 空心管道半宽
        const addWall = (pts) => g.add(new Konva.Line({
            points: pts, stroke: C_PNEU, strokeWidth: 1.6, lineJoin: 'miter', lineCap: 'butt', listening: false,
        }));

        // 标注（挡板在杠杆顶端，文字固定在初始位置附近）
        g.add(new Konva.Text({
            x: 89, y: -21, text: '挡板', fontSize: 10, fill: '#333333',
        }));
        g.add(new Konva.Text({
            x: 126, y: 3, width: 32, text: '喷嘴', fontSize: 10, align: 'center', fill: '#333333',
        }));

        // ── 背压室（方框，已上移 50px）──
        g.add(new Konva.Rect({
            x: bpc.x, y: bpc.y, width: bpc.w, height: bpc.h,
            fill: '#ffffff', stroke: '#2c3e50', strokeWidth: 2.2, cornerRadius: 1,
        }));
        g.add(new Konva.Text({
            x: bpc.x, y: bpc.y, width: bpc.w, height: bpc.h,
            text: '背压室', fontSize: 10.5, align: 'center', verticalAlign: 'middle',
            fill: '#1f2d3d', fontStyle: 'bold',
        }));

        // 喷嘴（收敛形喷口，指向杠杆顶端挡板）与 喷嘴→背压室 空心导管
        this._addHollowPipe(g, [noz.backX, noz.axisY, bpc.x, noz.axisY], { width: 7, stroke: C_PNEU });
        g.add(new Konva.Line({
            points: [
                noz.tipX, noz.axisY,
                noz.backX - 8, noz.axisY - noz.backHalf,
                noz.backX, noz.axisY - noz.backHalf,
                noz.backX, noz.axisY + noz.backHalf,
                noz.backX - 8, noz.axisY + noz.backHalf,
            ],
            closed: true, fill: '#d6eaf8', stroke: C_PNEU, strokeWidth: 2, lineJoin: 'round',
        }));

        // 背压室输出 → 气动放大器信号入口（顶部）
        this._addHollowPipe(g, [248, bpc.y + bpc.h, 248, relay.y], { width: 7, stroke: C_PNEU });
        g.add(new Konva.Text({
            x: 253, y: 24, width: 44, text: '信号入口', fontSize: 9.5, align: 'left', fill: '#333333',
        }));

        // ── 气源：右侧进入放大器（气源入口），同时向上经恒节流孔进入背压室 ──
        // 手工绘制 T 形分支管壁：水平主管上壁在立管处断开，立管两壁与断口相接
        const sY = G.s.y;
        const aRx = relay.x + relay.w;            // 放大器右缘（进气端）
        const chR = bpc.x + bpc.w;                 // 背压室右缘
        // 水平主管下壁（连续）
        addWall([aRx, sY + PH, G.s.x, sY + PH]);
        // 水平主管上壁（在立管两侧断开）
        addWall([aRx, sY - PH, brX - PH, sY - PH]);
        addWall([brX + PH, sY - PH, G.s.x, sY - PH]);
        // 立管内壁（向上后左转至背压室）
        addWall([brX - PH, sY - PH, brX - PH, ori.cy + PH, chR, ori.cy + PH]);
        // 立管外壁
        addWall([brX + PH, sY - PH, brX + PH, ori.cy - PH, chR, ori.cy - PH]);
        // （恒节流孔的两个黑色小矩形画在动态层管中气填充之上，见 _createDynamicNodes）
        g.add(new Konva.Text({
            x: 268, y: -25, width: 52, text: '恒节流孔', fontSize: 9.5, align: 'center', fill: '#333333',
        }));
        g.add(new Konva.Text({
            x: 324, y: 96, width: 34, text: '气源 P', fontSize: 9.5, fill: C_PNEU, fontStyle: 'bold',
        }));

        // ── 气动放大器（图3 符号：方框内 上压板—倒三角膜片—阀杆—球阀—斜金属片）──
        g.add(new Konva.Rect({
            x: relay.x, y: relay.y, width: relay.w, height: relay.h,
            fill: '#8fd3f0', stroke: '#3d6b84', strokeWidth: 2, cornerRadius: 2,
        }));
        {
            const cx = relay.x + relay.w / 2;          // 259
            const sy = relay.y;                        // 52
            // 阀杆上方的弹性膜片：从左到右的一条横线
            g.add(new Konva.Line({
                points: [relay.x, sy + 10, relay.x + relay.w, sy + 10],
                stroke: '#111111', strokeWidth: 2, lineCap: 'round', listening: false,
            }));
            // 倒三角膜片
            g.add(new Konva.Line({
                points: [cx - 8, sy + 13, cx + 8, sy + 13, cx, sy + 25],
                closed: true, fill: '#ffffff', stroke: '#111111', strokeWidth: 1.8, lineJoin: 'round',
            }));
            // 阀杆
            g.add(new Konva.Line({
                points: [cx, sy + 25, cx, sy + 38],
                stroke: '#111111', strokeWidth: 2.2, lineCap: 'round',
            }));
            // 下球阀
            g.add(new Konva.Circle({
                x: cx, y: sy + 43, radius: 4.6,
                fill: '#ffffff', stroke: '#111111', strokeWidth: 1.8,
            }));
            // 斜置金属片（自球阀右下引出到右壁）
            g.add(new Konva.Line({
                points: [cx + 3.8, sy + 45, relay.x + relay.w, sy + 34],
                stroke: '#111111', strokeWidth: 2, lineCap: 'round',
            }));
        }
        g.add(new Konva.Text({
            x: 266, y: 111, width: 36, text: '放大器', fontSize: 9.5, align: 'left',
            fill: '#123246', fontStyle: 'bold',
        }));

        // 放大器输出：底部向下管道 —— 向下 40px 处向左引出至反馈波纹管的支管，
        // 向下 80px 处直接作为输出接口 O（不再继续下引管路）
        const tx = relay.x + relay.w / 2;          // 输出竖管中心（259）
        const ty0 = relay.y + relay.h;             // 放大器底部（110）
        const fbY = G.fbJunction.y;                // 向下 40px 分支高度（150）
        // 竖管右壁（连续）
        addWall([tx + PH, ty0, tx + PH, G.o.y]);
        // 竖管左壁（在 40px 分支口处断开，与动态反馈支管管壁相接）
        addWall([tx - PH, ty0, tx - PH, fbY - PH]);
        addWall([tx - PH, fbY + PH, tx - PH, G.o.y]);
        g.add(new Konva.Text({
            x: 186, y: 160, width: 56, text: '反馈波纹管', fontSize: 9.5, align: 'center', fill: '#333333',
        }));

        // （原网状支点/支架已删除：杠杆以膜盒顶部红色弹性膜片为转动支点）

        // ── 下方差压膜盒（照参考框图：蓝色外框轮廓 / 红色弹性膜片与连接片 / 黑色 T-倒工字-倒T / 黄色弹簧金属膜片）──
        const cap = G.capsule;
        const midY = G.capMidY;           // 横向倒工字与红色连接片中心线（398）
        const coreX = G.coreX;            // 硬芯 / 倒工字结构在 1/3 处；杠杆在 2/3 处
        const portY = G.portY;            // 左右气动差压输入口中心线（412）
        const C_FRAME = '#2aa3e8';
        const C_BLACK = '#111111';
        const C_RED = '#e53935';
        const C_OIL = '#f5e63a';
        const CAP_SY = 2 / 3, CAP_ANCHOR = G.capMidY;
        const capG = new Konva.Group({ x: 0, y: CAP_ANCHOR * (1 - CAP_SY), scaleY: CAP_SY });
        g.add(capG);

        // 外框轮廓尺寸（蓝色线条框架，厚度为原来的 3 倍 = 12px；左右侧壁开口高度为原 1/3 = 10px）
        const frameL = cap.x;
        const frameR = cap.x + cap.w;
        const frameBottom = cap.y + cap.h;
        const FRAME_W = 12;                 // 外框线条厚度（4 → 12）
        const shoulderY = cap.y + 82;       // 左肩横线（352，T 字横线嵌入此框线）
        const rightShoulderY = cap.y + 82;  // 右肩横线（352，与外框顶部齐平）
        const neckTop = CAP_ANCHOR + (G.leverPivotY - CAP_ANCHOR) / CAP_SY - 3;   // 旧坐标：缩放后红色膜片中心对准杠杆支点
        const neckLeft = G.leverX - 26;
        const neckRight = G.leverX + 24;
        const gapHalf = 5;                  // 开口高度 10px（原 30px 的 1/3）
        const gapTop = portY - gapHalf;
        const gapBot = portY + gapHalf;

        // 外框左、右上半轮廓（颈部顶端不画横框：该处由红色弹性膜片本身作为密封口，无框架与它并行）
        capG.add(new Konva.Line({
            points: [
                frameL, gapTop, frameL, shoulderY, neckLeft, shoulderY, neckLeft, neckTop,
            ],
            stroke: C_FRAME, strokeWidth: FRAME_W, lineCap: 'butt', lineJoin: 'round', tension: 0,
        }));
        capG.add(new Konva.Line({
            points: [
                neckRight, neckTop, neckRight, rightShoulderY, frameR, rightShoulderY, frameR, gapTop,
            ],
            stroke: C_FRAME, strokeWidth: FRAME_W, lineCap: 'butt', lineJoin: 'round', tension: 0,
        }));
        // 外框下半轮廓（U 形：左右开口下缘 → 底边）
        capG.add(new Konva.Line({
            points: [
                frameL, gapBot, frameL, frameBottom, frameR, frameBottom, frameR, gapBot,
            ],
            stroke: C_FRAME, strokeWidth: FRAME_W, lineCap: 'butt', lineJoin: 'round',
        }));

        // 左右缺口即引出通道：两根横线（无竖线封闭）从缺口内沿向外引出 20px 至气动接口
        const frameInnerL = frameL + FRAME_W / 2;
        const frameInnerR = frameR - FRAME_W / 2;
        capG.add(new Konva.Line({
            points: [frameInnerL, portY - 4, G.l.x, portY - 4],
            stroke: C_FRAME, strokeWidth: 2, lineCap: 'butt',
        }));
        capG.add(new Konva.Line({
            points: [frameInnerL, portY + 4, G.l.x, portY + 4],
            stroke: C_FRAME, strokeWidth: 2, lineCap: 'butt',
        }));
        capG.add(new Konva.Line({
            points: [frameInnerR, portY - 4, G.h.x, portY - 4],
            stroke: C_FRAME, strokeWidth: 2, lineCap: 'butt',
        }));
        capG.add(new Konva.Line({
            points: [frameInnerR, portY + 4, G.h.x, portY + 4],
            stroke: C_FRAME, strokeWidth: 2, lineCap: 'butt',
        }));

        // 蒙盖/硅油腔/金属膜片/硬芯 T-倒T-倒工字均为动态件（见 _createDynamicNodes；
        // 初始整体左移 15px 与 T 字结构对称，倒工字移动时金属膜片与硅油随之变形）

        // ── 红色弹性膜片（顶部横线，密封并作为杠杆转动支点；支点中心 = neckTop+2 = 298，距杠杆下端 398 为 100px）──
        capG.add(new Konva.Rect({
            x: neckLeft - 8, y: neckTop, width: (neckRight - neckLeft) + 16, height: 6,
            fill: C_RED, stroke: '#7f0000', strokeWidth: 1,
        }));

        // 室名标注（下方，避开加厚后的外框底边）
        g.add(new Konva.Text({
            x: cap.x - 24, y: cap.y + cap.h + 2, width: 76, text: '负压室 L',
            fontSize: 9.5, align: 'center', fill: '#c0392b', fontStyle: 'bold',
        }));
        g.add(new Konva.Text({
            x: cap.x + cap.w - 52, y: cap.y + cap.h + 2, width: 76, text: '正压室 H',
            fontSize: 9.5, align: 'center', fill: '#1f6fd0', fontStyle: 'bold',
        }));

        // （右侧结构文字标注已按要求全部删除）
        // 膜盒标签：放在膜盒左上角
        g.add(new Konva.Text({
            x: cap.x + 2, y: cap.y + 56, width: 70, text: '差压膜盒',
            fontSize: 11, fontStyle: 'bold', fill: '#333333',
        }));

        this._staticLabelRangeY = G.knobRailTop - 46;

        // ── 左上角：喷嘴挡板开距 h 与背压室压力 p 的关系图（宽高各放大 50%）──
        {
            const ch = G.chart;
            const cg = new Konva.Group({ x: -(this._drawOffsetX || 0), y: 0 });
            g.add(cg);
            cg.add(new Konva.Rect({
                x: ch.x, y: ch.y, width: ch.w, height: ch.h,
                fill: '#ffffff', stroke: '#9aa7b0', strokeWidth: 1.2, cornerRadius: 3,
            }));
            // 坐标轴
            cg.add(new Konva.Arrow({
                points: [ch.ox, ch.oy, ch.ox, ch.oy - ch.plotH - 8],
                stroke: '#2c3e50', strokeWidth: 1.4, pointerLength: 4.2, pointerWidth: 3.2,
                fill: '#2c3e50', listening: false,
            }));
            cg.add(new Konva.Arrow({
                points: [ch.ox, ch.oy, ch.ox + ch.plotW + 9, ch.oy],
                stroke: '#2c3e50', strokeWidth: 1.4, pointerLength: 4.2, pointerWidth: 3.2,
                fill: '#2c3e50', listening: false,
            }));
            // 关系曲线
            const curvePts = [];
            for (let h = 0; h <= 60; h += 0.5) {
                curvePts.push(this._chartX(h), this._chartY(this._curveBp(h)));
            }
            cg.add(new Konva.Line({
                points: curvePts, stroke: '#1f2d3d', strokeWidth: 2.2,
                lineJoin: 'round', lineCap: 'round', listening: false,
            }));
            // 标注（顶部与右侧为放大后的清晰字号）
            cg.add(new Konva.Text({ x: ch.ox - 9, y: ch.y + 4, text: 'p', fontSize: 9.5, fontStyle: 'bold', fill: '#2c3e50' }));
            cg.add(new Konva.Text({ x: ch.ox + ch.plotW - 28, y: ch.oy + 11, width: 40, text: 'h(微米)', fontSize: 8.5, fill: '#2c3e50' }));
            cg.add(new Konva.Text({ x: ch.x + 1, y: this._chartY(0.100) - 9, width: 24, text: '0.10', fontSize: 8, align: 'right', fill: '#2c3e50' }));
            cg.add(new Konva.Text({ x: ch.x + 1, y: this._chartY(0.020) - 9, width: 24, text: '0.02', fontSize: 8, align: 'right', fill: '#2c3e50' }));
            cg.add(new Konva.Text({ x: this._chartX(7) - 4, y: ch.oy + 2, width: 14, text: '7', fontSize: 8, fill: '#2c3e50' }));
            cg.add(new Konva.Text({ x: this._chartX(19) - 7, y: ch.oy + 2, width: 18, text: '19', fontSize: 8, fill: '#2c3e50' }));
            cg.add(new Konva.Text({ x: ch.ox + 32, y: ch.y + 12, text: 'd=0.325 mm', fontSize: 8, fill: '#34495e' }));
            cg.add(new Konva.Text({ x: ch.ox + 32, y: ch.y + 23, text: 'D=1.038 mm', fontSize: 8, fill: '#34495e' }));
        }

        // ── 放大器输出接口下方：推力—膜片位移特性图（图2；距输出接口 20px，宽高放大 30%）──
        {
            const f2 = G.fig2;
            g.add(new Konva.Rect({
                x: f2.x, y: f2.y, width: f2.w, height: f2.h,
                fill: '#ffffff', stroke: '#9aa7b0', strokeWidth: 1.2, cornerRadius: 2,
            }));
            // 坐标轴
            g.add(new Konva.Arrow({
                points: [f2.ox, f2.oy, f2.ox, f2.y + 11], stroke: '#2c3e50', strokeWidth: 1.4,
                pointerLength: 4, pointerWidth: 3, fill: '#2c3e50', listening: false,
            }));
            g.add(new Konva.Arrow({
                points: [f2.ox, f2.oy, f2.ox + f2.plotW + 10, f2.oy], stroke: '#2c3e50', strokeWidth: 1.4,
                pointerLength: 4, pointerWidth: 3, fill: '#2c3e50', listening: false,
            }));
            // 特性折线：I 上升 → II 水平（阀杆不移动）→ III 上升（阀杆与金属片一起移动）
            g.add(new Konva.Line({
                points: [f2.ox, f2.oy, f2.turnX, f2.s0Y, f2.startX, f2.s0Y, f2.endX, f2.endY],
                stroke: '#1f2d3d', strokeWidth: 2.2, lineJoin: 'round', lineCap: 'round', listening: false,
            }));
            // 灰色辅助虚线
            g.add(new Konva.Line({
                points: [f2.ox, f2.s0Y, f2.turnX, f2.s0Y], stroke: '#7f8c8d', strokeWidth: 0.9, dash: [3, 2.4], listening: false,
            }));
            g.add(new Konva.Line({
                points: [f2.turnX, f2.s0Y, f2.turnX, f2.oy], stroke: '#7f8c8d', strokeWidth: 0.9, dash: [3, 2.4], listening: false,
            }));
            g.add(new Konva.Line({
                points: [f2.startX, f2.s0Y, f2.startX, f2.oy], stroke: '#7f8c8d', strokeWidth: 0.9, dash: [3, 2.4], listening: false,
            }));
            // 标注（转折压力/起步压力文字改为动态显示参数数值）
            g.add(new Konva.Text({ x: f2.x + 6, y: f2.y + 5, text: 's', fontSize: 10, fill: '#2c3e50' }));
            g.add(new Konva.Text({ x: f2.x + 4, y: f2.s0Y - 13, text: 's0', fontSize: 9, fill: '#2c3e50' }));
            g.add(new Konva.Text({ x: f2.ox - 12, y: f2.oy - 13, text: 'O', fontSize: 9, fill: '#2c3e50' }));
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // 动态节点
    // ═══════════════════════════════════════════════════════════════════

    _createDynamicNodes() {
        const G = this.G;
        const dg = this._dynamicGroup;

        // ── 管路内部填充（有气时淡蓝色）：动态层、内缩约 1px 避免盖住管壁 ──
        this._pipeFillGroup = new Konva.Group({ listening: false });
        dg.add(this._pipeFillGroup);
        this._pipeFills = [];
        const FILL_H = 2.5;
        const addFillRect = (x, y, w, h) => {
            const r = new Konva.Rect({ x, y, width: w, height: h, fill: 'rgba(0,0,0,0)', listening: false });
            this._pipeFillGroup.add(r);
            this._pipeFills.push(r);
            return r;
        };
        {
            const relay = G.relay, bpc = G.bpc, noz = G.nozzle, ori = G.orifice;
            const sY = G.s.y, aRx = relay.x + relay.w, chR = bpc.x + bpc.w, brX = G.supplyBranchX;
            const tx = relay.x + relay.w / 2, ty0 = relay.y + relay.h;
            // 喷嘴 → 背压室
            addFillRect(noz.backX, noz.axisY - FILL_H, bpc.x - noz.backX, FILL_H * 2);
            // 气源水平主管（气源口 → 放大器）、立管（→ 背压室）与顶部横管
            addFillRect(aRx, sY - FILL_H, G.s.x - aRx, FILL_H * 2);
            addFillRect(brX - FILL_H, ori.cy - FILL_H, FILL_H * 2, sY - ori.cy + FILL_H);
            addFillRect(chR, ori.cy - FILL_H, brX - chR, FILL_H * 2);
            // 背压室 → 放大器信号入口
            addFillRect(248 - FILL_H, bpc.y + bpc.h, FILL_H * 2, relay.y - (bpc.y + bpc.h));
            // 放大器输出竖管（到 80px 处输出接口）
            addFillRect(tx - FILL_H, ty0, FILL_H * 2, G.o.y - ty0);
            // 动态反馈支管的填充多边形
            this._feedbackFill = new Konva.Line({
                points: [], closed: true, fill: 'rgba(0,0,0,0)', stroke: '', strokeWidth: 0,
                listening: false,
            });
            this._pipeFillGroup.add(this._feedbackFill);
            this._pipeFills.push(this._feedbackFill);
        }
        // 恒节流孔：空心管道内两个小矩形（一上一下，中间仅留极窄缝隙）
        {
            const oRectW = 18, oRectH = 3.5, oGap = 2;
            const ori = G.orifice;
            dg.add(new Konva.Rect({
                x: ori.cx - oRectW / 2, y: ori.cy - oGap / 2 - oRectH,
                width: oRectW, height: oRectH, fill: '#111111', cornerRadius: 0.5, listening: false,
            }));
            dg.add(new Konva.Rect({
                x: ori.cx - oRectW / 2, y: ori.cy + oGap / 2,
                width: oRectW, height: oRectH, fill: '#111111', cornerRadius: 0.5, listening: false,
            }));
        }

        // 读数框文字
        this._readoutText = new Konva.Text({
            x: G.readout.x + 6, y: G.readout.y + 4,
            width: G.readout.w - 12,
            text: '', fontSize: 16, lineHeight: 1.25, fontStyle: 'bold',
            fontFamily: 'Consolas, monospace', fill: '#7dffb2',
        });
        dg.add(this._readoutText);

        // ── 动态开距 / 压力显示 ──
        this._gapText = new Konva.Text({
            x: 52, y: -41, width: 122, text: '开距 19.0 μm', fontSize: 13.5,
            align: 'center', fontStyle: 'bold', fill: '#1f2d3d',
        });
        dg.add(this._gapText);
        this._bpText = new Konva.Text({
            x: 180, y: -41, width: 126, text: '背压 0.020 MPa', fontSize: 13,
            align: 'center', fontStyle: 'bold', fill: '#1f2d3d',
        });
        dg.add(this._bpText);
        this._outPressText = new Konva.Text({
            x: 262, y: 158, width: 104, text: '输出 0.000 MPa', fontSize: 13.5,
            fontStyle: 'bold', fill: '#1f6fd0',
        });
        dg.add(this._outPressText);
        // 关系图上的唯一红色工作点与随动横向/纵向虚线（抵消整体右移，定位在左上角图上）
        this._chartDynG = new Konva.Group({ x: -(this._drawOffsetX || 0), y: 0, listening: false });
        dg.add(this._chartDynG);
        this._opGuideH = new Konva.Line({
            points: [], stroke: '#e53935', strokeWidth: 1.1, dash: [4, 3], listening: false, visible: false,
        });
        this._opGuideV = new Konva.Line({
            points: [], stroke: '#e53935', strokeWidth: 1.1, dash: [4, 3], listening: false, visible: false,
        });
        this._opDot = new Konva.Circle({
            x: this._chartX(19), y: this._chartY(0.020), radius: 3.2,
            fill: '#e53935', stroke: '#ffffff', strokeWidth: 1, listening: false, visible: false,
        });
        this._chartDynG.add(this._opGuideH, this._opGuideV, this._opDot);
        // 图2：转折压力/起步压力处直接标注参数数值；红色动态虚线随背压室压力横向移动
        {
            const f2 = G.fig2;
            this._fig2Val1Text = new Konva.Text({
                x: f2.turnX - 21, y: f2.labelY, width: 42, text: '0.01', fontSize: 9,
                align: 'center', fill: '#2c3e50',
            });
            this._fig2Val2Text = new Konva.Text({
                x: f2.startX - 21, y: f2.labelY, width: 42, text: '0.02', fontSize: 9,
                align: 'center', fill: '#2c3e50',
            });
            this._fig2RedLine = new Konva.Line({
                points: [f2.startX, f2.redTop, f2.startX, f2.oy],
                stroke: '#e53935', strokeWidth: 1.6, dash: [5, 3], listening: false, visible: false,
            });
            dg.add(this._fig2RedLine, this._fig2Val1Text, this._fig2Val2Text);
        }

        // （量程动态标签已按要求删除）

        // 反馈波纹管（黄色手风琴状，随量程滑块上下移动）
        this._bellowsG = new Konva.Group({ x: 124, y: this._knobY() });
        this._bellowsG.add(new Konva.Shape({
            x: 0, y: -16, width: 72, height: 32,
            fill: '#e8e337', stroke: '#333333', strokeWidth: 2,
            sceneFunc: (ctx, shape) => {
                const w = shape.width(), h = shape.height();
                ctx.beginPath();
                ctx.moveTo(0, 0);
                // 上边锯齿
                const pleats = 4;
                for (let i = 0; i < pleats; i++) {
                    const x0 = w * i / pleats, x1 = w * (i + 0.5) / pleats, x2 = w * (i + 1) / pleats;
                    ctx.lineTo(x1, -6);
                    ctx.lineTo(x2, 0);
                }
                ctx.lineTo(w, h);
                for (let i = pleats - 1; i >= 0; i--) {
                    const x1 = w * (i + 0.5) / pleats, x2 = w * i / pleats;
                    ctx.lineTo(x1, h + 6);
                    ctx.lineTo(x2, h);
                }
                ctx.closePath();
                ctx.fillStrokeShape(shape);
            },
        }));
        // 波纹管左侧接口（接到杠杆上的滑块）
        this._bellowsG.add(new Konva.Line({
            points: [0, 0, -10, 0], stroke: '#333333', strokeWidth: 3,
        }));
        // 反馈波纹管作为杠杆附件（见下方加入 _leverGroup，随杠杆同步转动）

        // ── 动态件：硬芯 T/倒T、硅油腔与 4 个金属膜片、倒工字结构（含红色连接片）──
        const cap = G.capsule;
        const midY = G.capMidY;
        const coreC = G.coreCenterX;              // 初始整体左移 15px 后的中心（46）
        const T_TOP = cap.y + 76, T_BAR_H = 12;
        const H_TOP = midY - 12, H_BOT = midY + 12;
        const T_BOT = cap.y + 164;
        const yTop = T_TOP + T_BAR_H;
        const yBot = T_BOT;
        const C_BLACK = '#111111';
        const C_OIL = '#f5e63a';
        this._oilGeom = { center: coreC, yTop, yBot, H_TOP, H_BOT };
        // 膜盒内部结构整体纵向压缩为原来的 2/3（以原有的中间对称线 capMidY 为不动轴）
        const CAP_SY = 2 / 3, CAP_ANCHOR = G.capMidY;
        this._mechGroup = new Konva.Group({ x: 0, y: CAP_ANCHOR * (1 - CAP_SY), scaleY: CAP_SY });

        // 黄色硅油腔 + 4 个弹簧式金属膜片（动态变形：上端随 T 字固定，下端随倒工字移动）
        this._oilShape = new Konva.Line({
            points: [], closed: true, fill: C_OIL,
            stroke: '#111111', strokeWidth: 1.4, lineJoin: 'round',
        });
        this._mechGroup.add(this._oilShape);

        // 固定硬芯：上 T 字（横线嵌入外框顶边、竖线宽 8px）+ 下倒 T 字，初始中心 coreC（左移 15px）
        this._fixedCoreGroup = new Konva.Group({ x: 0, y: 0 });
        this._fixedCoreGroup.add(new Konva.Rect({
            x: coreC - 18, y: T_TOP, width: 36, height: T_BAR_H,
            fill: C_BLACK, stroke: '#000000', strokeWidth: 1,
        }));   // 上 T 字横线
        this._fixedCoreGroup.add(new Konva.Rect({
            x: coreC - 4, y: yTop, width: 8, height: (midY - 9) - yTop,
            fill: C_BLACK, stroke: '#000000', strokeWidth: 1,
        }));   // 上 T 字竖杆（宽 8）
        this._fixedCoreGroup.add(new Konva.Rect({
            x: coreC - 3, y: midY + 9, width: 6, height: T_BOT - (midY + 9),
            fill: C_BLACK, stroke: '#000000', strokeWidth: 1,
        }));   // 下倒 T 字竖杆
        this._fixedCoreGroup.add(new Konva.Rect({
            x: coreC - 18, y: T_BOT, width: 36, height: 12,
            fill: C_BLACK, stroke: '#000000', strokeWidth: 1,
        }));   // 下倒 T 字底横（嵌入外框底边）
        this._mechGroup.add(this._fixedCoreGroup);

        // 倒工字结构（可左右移动）：整体加宽（左右竖线宽 9.75px），
        // 使最大位移由 10.5px 减半为 5.25px，杠杆极限旋转角度约为原来的一半
        const hBarW = 9.75;
        this._hShiftMax = 15 - hBarW;            // 5.25px（与倒 T 竖线接触时的最大位移）
        this._hGroup = new Konva.Group({ x: 0, y: 0 });
        this._hGroup.add(new Konva.Rect({
            x: coreC - 18, y: midY - 2.5, width: 36, height: 5,
            fill: C_BLACK, stroke: '#000000', strokeWidth: 1,
        }));
        this._hGroup.add(new Konva.Rect({
            x: coreC - 18, y: H_TOP, width: hBarW, height: H_BOT - H_TOP,
            fill: C_BLACK, stroke: '#000000', strokeWidth: 1,
        }));
        this._hGroup.add(new Konva.Rect({
            x: coreC + 18 - hBarW, y: H_TOP, width: hBarW, height: H_BOT - H_TOP,
            fill: C_BLACK, stroke: '#000000', strokeWidth: 1,
        }));
        // 红色连接片（倒工字右侧 → 杠杆下端，高度 3px；长度随杠杆下端位置动态调整）
        this._hConnector = new Konva.Rect({
            x: coreC + 18, y: midY - 1.5, width: (G.leverX - 5) - (coreC + 18), height: 3,
            fill: '#e53935', stroke: '#7f0000', strokeWidth: 1,
        });
        this._hGroup.add(this._hConnector);
        this._mechGroup.add(this._hGroup);
        dg.add(this._mechGroup);

        // 反馈管路（动态双线空心管）：放大器输出 → 反馈波纹管右侧接口；
        // 波纹管随量程滑块上下移动、随杠杆转动时，管路端点与折弯同步移动
        this._feedbackPipe = new Konva.Group({ listening: false });
        this._feedbackLineA = new Konva.Line({
            points: [], stroke: '#1f6fd0', strokeWidth: 1.6, lineJoin: 'miter', lineCap: 'butt', listening: false,
        });
        this._feedbackLineB = new Konva.Line({
            points: [], stroke: '#1f6fd0', strokeWidth: 1.6, lineJoin: 'miter', lineCap: 'butt', listening: false,
        });
        this._feedbackPipe.add(this._feedbackLineA, this._feedbackLineB);
        dg.add(this._feedbackPipe);

        // 绿色杠杆（整根动态绘制，绕红色弹性膜片支点转动）+ 杠杆上的附件（波纹管、调零弹簧、调零旋钮）
        this._leverGroup = new Konva.Group({ x: G.leverX, y: G.leverPivotY, rotation: 0 });
        this._leverGroup.add(new Konva.Rect({
            x: -G.leverW / 2, y: G.leverTop - G.leverPivotY,
            width: G.leverW, height: G.leverBottom - G.leverTop,
            fill: '#2ecc71', stroke: '#141414', strokeWidth: 2,
        }));
        // 杠杆顶端的挡板（高度减半、宽度减为 1/3，贴在杠杆右边缘；与喷嘴同高）
        this._leverGroup.add(new Konva.Rect({
            x: G.leverW / 2, y: -18 - G.leverPivotY, width: 4, height: 20,
            fill: '#111111', stroke: '#000000', strokeWidth: 1,
        }));

        // 调零弹簧（蓝色折线；4 圈，长度随调零量伸缩）——坐标换算为相对支点
        const sp = G.spring;
        this._springLine = new Konva.Line({
            points: this._buildSpringPoints(0),
            stroke: '#2c4bff', strokeWidth: 3, lineJoin: 'round', lineCap: 'round',
        });
        this._leverGroup.add(this._springLine);
        // 调零弹簧右端红色挡块
        this._zeroBlock = new Konva.Rect({
            x: sp.x2 - G.leverX, y: sp.y - 10 - G.leverPivotY, width: 8, height: 20,
            fill: '#e74c3c', stroke: '#8e1a1a', strokeWidth: 1,
        });
        this._leverGroup.add(this._zeroBlock);
        // 调零旋钮
        const zk = G.zeroKnob;
        this._zeroKnobCircle = new Konva.Circle({
            x: zk.x - G.leverX, y: zk.y - G.leverPivotY, radius: zk.r,
            fill: '#e74c3c', stroke: '#8e1a1a', strokeWidth: 1.5,
        });
        this._leverGroup.add(this._zeroKnobCircle);
        this._zeroKnobLine = new Konva.Line({
            points: [zk.x - G.leverX, zk.y - 7 - G.leverPivotY, zk.x - G.leverX, zk.y + 7 - G.leverPivotY],
            stroke: '#7a1111', strokeWidth: 2,
        });
        this._leverGroup.add(this._zeroKnobLine);
        this._zeroKnobText = new Konva.Text({
            x: zk.x - 31 - G.leverX, y: zk.y - 27 - G.leverPivotY,
            width: 62, text: '调零旋钮', fontSize: 10, align: 'center', fill: '#8e1a1a',
        });
        this._leverGroup.add(this._zeroKnobText);

        // 反馈波纹管加入杠杆组（随杠杆同步转动；y 用相对支点坐标）
        this._bellowsG.x(124 - G.leverX);
        this._bellowsG.y(this._knobY() - G.leverPivotY);
        this._leverGroup.add(this._bellowsG);

        // ── 尺寸标注（位于杠杆组内，随杠杆同步转动）──
        const lowerLen = G.leverBottom - G.leverPivotY;   // 支点下端杠杆长度 80px
        this._dimLowerArrow = new Konva.Arrow({
            points: [13, 0, 13, lowerLen],
            pointerLength: 5, pointerWidth: 4, pointerAtBeginning: true, pointerAtEnding: true,
            fill: '#2c3e50', stroke: '#2c3e50', strokeWidth: 1,
        });
        this._leverGroup.add(this._dimLowerArrow);
        this._dimLowerText = new Konva.Text({
            x: 17, y: lowerLen - 24, width: 34, text: `${lowerLen}px`,
            fontSize: 11, fontStyle: 'bold', fill: '#2c3e50',
        });
        this._leverGroup.add(this._dimLowerText);

        // 波纹管左侧移动支点中心 → 杠杆中心（支点）的长度标注（随量程滑块位置动态更新）
        const knobLocal = this._knobY() - G.leverPivotY;
        this._dimSliderArrow = new Konva.Arrow({
            points: [-25, 0, -25, knobLocal],
            pointerLength: 5, pointerWidth: 4, pointerAtBeginning: true, pointerAtEnding: true,
            fill: '#2c3e50', stroke: '#2c3e50', strokeWidth: 1,
        });
        this._leverGroup.add(this._dimSliderArrow);
        this._dimSliderText = new Konva.Text({
            x: -42, y: knobLocal / 2 - 7, width: 44, align: 'center',
            text: `${Math.abs(knobLocal).toFixed(0)}px`, fontSize: 10.5, fontStyle: 'bold', fill: '#2c3e50',
        });
        this._leverGroup.add(this._dimSliderText);
        this._updateSliderDimension();

        dg.add(this._leverGroup);

        // 支点圆点（固定位置，绘在杠杆之上）
        this._pivotDot = new Konva.Circle({
            x: G.leverX, y: G.leverPivotY, radius: 3.5,
            fill: '#ffffff', stroke: '#e53935', strokeWidth: 1.8,
        });
        dg.add(this._pivotDot);

        this._updateMechanismMotion();
    }

    _knobY() {
        return this.G.knobRailBot - this.knobPos * this.G.knobTravel;
    }

    /** 调零弹簧折线点（stretch 为右端伸出量，正值向右拉伸、负值压缩） */
    _buildSpringPoints(stretch = 0) {
        const G = this.G, sp = G.spring;
        const x2 = sp.x2 + stretch;
        const pts = [];
        const turns = 4;
        for (let i = 0; i <= turns * 2; i++) {
            const x = sp.x1 + (x2 - sp.x1) * i / (turns * 2);
            const y = sp.y + (i === 0 || i === turns * 2 ? 0 : (i % 2 ? -9 : 9));
            pts.push(x - G.leverX, y - G.leverPivotY);
        }
        return pts;
    }

    /** 调零机构视觉：弹簧伸缩、红色挡块/调零旋钮/热区随调零量左右移动 */
    _updateZeroVisual() {
        const G = this.G;
        const zk = G.zeroKnob;
        const norm = Math.max(-1, Math.min(1, (this.zeroAdj || 0) / 0.08));
        const stretch = norm * 16;                       // ±16px 最大伸缩量
        if (this._springLine) this._springLine.points(this._buildSpringPoints(stretch));
        if (this._zeroBlock) this._zeroBlock.x(G.spring.x2 + stretch - G.leverX);
        const knobLocalX = zk.x - G.leverX + stretch;
        if (this._zeroKnobCircle) this._zeroKnobCircle.x(knobLocalX);
        if (this._zeroKnobLine) {
            this._zeroKnobLine.points([
                knobLocalX, zk.y - 7 - G.leverPivotY,
                knobLocalX, zk.y + 7 - G.leverPivotY,
            ]);
        }
        if (this._zeroKnobText) this._zeroKnobText.x(zk.x - 31 - G.leverX + stretch);
        // 热区随旋钮移动（仍按右半区/左半区划分）
        if (this._zeroHitInc) this._zeroHitInc.x(zk.x - G.leverX + stretch);
        if (this._zeroHitDec) this._zeroHitDec.x(zk.x - 14 - G.leverX + stretch);
        if (this._parts) {
            const ox = this._drawOffsetX || 0;
            if (this._parts['zero']) this._parts['zero'].x = zk.x - 13 + stretch + ox;
            if (this._parts['zero-inc']) this._parts['zero-inc'].x = zk.x + stretch + ox;
            if (this._parts['zero-dec']) this._parts['zero-dec'].x = zk.x - 14 + stretch + ox;
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // 交互
    // ═══════════════════════════════════════════════════════════════════

    _bindInteraction() {
        const G = this.G;

        // ── 调零旋钮：右半区增大（弹簧右伸、挡板右移、开距减小、输出增加）；
        //    左半区减小（输出减少）；按住连续微调，热区置于杠杆组内随杠杆转动 ──
        const zk = G.zeroKnob;
        const zInc = this._addLeverHit('zero-inc', zk.x, zk.y - 14, 14, 28);
        const zDec = this._addLeverHit('zero-dec', zk.x - 14, zk.y - 14, 14, 28);
        this._zeroHitInc = zInc;
        this._zeroHitDec = zDec;
        [[zInc, 1], [zDec, -1]].forEach(([hit, dir]) => {
            hit.on('mousedown touchstart', (e) => {
                e.cancelBubble = true;
                this._startTrim('zero', dir);
            });
            hit.on('mouseup mouseleave touchend', () => this._stopTrim());
        });

        // ── 量程滑块手柄（可按住沿杠杆上下拖动）──
        const handle = new Konva.Group({ x: G.leverX, y: this._knobY() });
        // 白色夹块（包围杠杆）
        handle.add(new Konva.Rect({
            x: -16, y: -14, width: 32, height: 28,
            fill: '#ffffff', stroke: '#1c2833', strokeWidth: 2, cornerRadius: 4,
        }));
        handle.add(new Konva.Circle({
            x: -15, y: 0, radius: 7,
            fill: '#f1c40f', stroke: '#7d6608', strokeWidth: 1.5,
        }));
        handle.add(new Konva.Line({
            points: [-15, -5, -15, 5], stroke: '#7d6608', strokeWidth: 1.5,
        }));
        const handleHit = new Konva.Rect({
            x: -22, y: -18, width: 44, height: 36,
            fill: 'rgba(0,0,0,0)', listening: true, cursor: 'ns-resize',
        });
        handle.add(handleHit);
        this._interactGroup.add(handle);
        this.rangeHandle = handle;

        handleHit.on('mousedown touchstart', (e) => {
            e.cancelBubble = true;
            this._startDrag(e);
        });
        handleHit.on('click tap', (e) => { e.cancelBubble = true; });

        // ── 非交互部件几何登记（供工作流箭头/圈选定位）──
        this._parts['zero'] = { x: zk.x - 13, y: zk.y - 13, w: 26, h: 26 };
        this._parts['bellows'] = { x: 124, y: this._knobY() - 18, w: 74, h: 36 };
        this._parts['capsule'] = { x: G.capsule.x, y: G.capsule.y, w: G.capsule.w, h: G.capsule.h };
        this._parts['readout'] = { x: G.readout.x, y: G.readout.y, w: G.readout.w, h: G.readout.h };
        this._parts['lever'] = { x: 101, y: 150, w: 34, h: 230 };
        this._parts['pivot'] = { x: 42, y: 262, w: 196, h: 24 };
        this._parts['relay'] = { x: G.relay.x, y: G.relay.y, w: G.relay.w, h: G.relay.h };
        this._parts['spring'] = { x: G.spring.x1, y: G.spring.y - 12, w: G.zeroKnob.x - G.spring.x1, h: 24 };
        this._parts['range'] = { x: G.leverX - 20, y: this._knobY() - 16, w: 40, h: 32, node: handleHit };
        this._parts['l'] = { x: G.l.x - 10, y: G.l.y - 10, w: 20, h: 20 };
        this._parts['h'] = { x: G.h.x - 10, y: G.h.y - 10, w: 20, h: 20 };
        this._parts['s'] = { x: G.s.x - 10, y: G.s.y - 10, w: 20, h: 20 };
        this._parts['o'] = { x: G.o.x - 10, y: G.o.y - 10, w: 20, h: 20 };
        // 整体右移偏移：无命中节点的部件几何补上偏移量，保证演示箭头定位准确
        const DX = this._drawOffsetX || 0;
        Object.keys(this._parts).forEach(k => {
            const p = this._parts[k];
            if (p && !p.node) p.x += DX;
        });
    }

    /** 在杠杆组内登记随杠杆转动的热区（绝对坐标换算为相对支点坐标） */
    _addLeverHit(partId, absX, absY, w, h) {
        const G = this.G;
        const hit = new Konva.Rect({
            x: absX - G.leverX, y: absY - G.leverPivotY, width: w, height: h,
            fill: 'rgba(0,0,0,0)', listening: true, cursor: 'pointer',
        });
        this._leverGroup.add(hit);
        if (!this._parts) this._parts = {};
        this._parts[partId] = { x: absX, y: absY, w, h, node: hit };
        return hit;
    }

    _tapRange(dir) {
        // 程序化 click（无 mousedown hold）：走一小步
        this._applyTrim('range', dir, 2);
    }

    _startTrim(kind, dir) {
        this._stopTrim();
        this._applyTrim(kind, dir, 1);
        this._trimTimer = setInterval(() => this._applyTrim(kind, dir, 1), 50);
    }

    _stopTrim() {
        if (this._trimTimer) {
            clearInterval(this._trimTimer);
            this._trimTimer = null;
        }
    }

    _applyTrim(kind, dir, steps = 1) {
        for (let i = 0; i < steps; i++) {
            if (kind === 'zero') {
                this.setZero(this.zeroAdj + dir * this._zeroStep);
            } else {
                // dir = +1 表示向上（量程增大）；dir = -1 向下（量程减小）
                const newRange = this.rangeAdj + dir * this._rangeStep;
                const clamped = Math.max(this.rangeMin, Math.min(this.rangeMax, newRange));
                this.setRange(clamped);
            }
        }
        this._recalcLocalOutput();
        if (this.sys && typeof this.sys.requestRedraw === 'function') this.sys.requestRedraw();
    }

    _startDrag(e) {
        const stage = this.group.getStage();
        if (!stage) return;
        e.cancelBubble = true;
        this.group.draggable(false);
        this._drag = { stage };
        const onMove = (ev) => {
            const ptr = stage.getPointerPosition();
            if (!ptr) return;
            let local;
            try {
                local = this.group.getAbsoluteTransform().copy().invert().point(ptr);
            } catch (err) { return; }
            const y = Math.max(this.G.knobRailTop, Math.min(this.G.knobRailBot, local.y));
            const pos = (this.G.knobRailBot - y) / this.G.knobTravel;   // 0 下 … 1 上
            const newRange = this.rangeMin + pos * (this.rangeMax - this.rangeMin);
            this.setRange(newRange);
            this._recalcLocalOutput();
            if (this.sys && typeof this.sys.requestRedraw === 'function') this.sys.requestRedraw();
        };
        const onUp = () => {
            stage.off('mousemove touchmove', onMove);
            stage.off('mouseup touchend', onUp);
            this._drag = null;
            this.group.draggable(true);
        };
        stage.on('mousemove touchmove', onMove);
        stage.on('mouseup touchend', onUp);
    }

    /** 设置零点偏移（MPa） */
    setZero(v) {
        this.zeroAdj = Math.max(-0.08, Math.min(0.08, parseFloat(v) || 0));
        this._updateRangeVisual();
        this._recalcLocalOutput();
    }

    /** 设置量程倍数 rangeAdj */
    setRange(v) {
        const r = Math.max(this.rangeMin, Math.min(this.rangeMax, parseFloat(v) || this.rangeMin));
        this.rangeAdj = r;
        this.knobPos = (r - this.rangeMin) / (this.rangeMax - this.rangeMin);
        this._updateRangeVisual();
    }

    _updateRangeVisual() {
        const y = this._knobY();
        if (this._bellowsG) this._bellowsG.y(y - this.G.leverPivotY);
        if (this._parts['bellows']) this._parts['bellows'].y = y - 18;
        this._updateSliderDimension();
        this._positionRangeHandle();
    }

    /** 更新“波纹管左侧移动支点中心 → 杠杆中心（支点）”长度标注 */
    _updateSliderDimension() {
        if (!this._dimSliderArrow) return;
        const G = this.G;
        const knobLocal = this._knobY() - G.leverPivotY;   // 负值（在支点上方）
        this._dimSliderArrow.points([-25, 0, -25, knobLocal]);
        if (this._dimSliderText) {
            this._dimSliderText.text(`${Math.abs(knobLocal).toFixed(0)}px`);
            this._dimSliderText.y(knobLocal / 2 - 7);
        }
    }

    /** 量程滑块手柄随杠杆转动而同步移动（绕支点旋转后的位置） */
    _positionRangeHandle() {
        if (!this.rangeHandle) return;
        const G = this.G;
        const y = this._knobY();
        const deg = this._currentLeverDeg || 0;
        const rad = deg * Math.PI / 180;
        const dyRel = y - G.leverPivotY;
        const px = G.leverX - dyRel * Math.sin(rad);
        const py = G.leverPivotY + dyRel * Math.cos(rad);
        this.rangeHandle.x(px);
        this.rangeHandle.y(py);
        this.rangeHandle.rotation(deg);
        if (this._parts['range']) {
            this._parts['range'].x = px - 20;
            this._parts['range'].y = py - 16;
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // 公开 API / 模型
    // ═══════════════════════════════════════════════════════════════════

    /** 物理输出计算：pS 气源压力，pH 正压室，pL 负压室（MPa） */
    computeOutput(pS, pH, pL) {
        const supply = pS || 0;
        if (supply <= 1e-4) return 0;
        const dp = (pH || 0) - (pL || 0);
        const effMax = Math.max(1e-4, this.max * this.rangeAdj);
        const effMin = this.min;
        const ratio = (dp - effMin) / Math.max(1e-4, effMax - effMin);
        let out = this.outMin + (this.outMax - this.outMin) * ratio + this.zeroAdj;
        // 正常工作输出范围 0.02~0.10 MPa（欠压/饱和按气源限制）
        out = Math.max(this.outMin, Math.min(this.outMax, out));
        out = Math.max(0, Math.min(supply, out));
        return out;
    }

    /** 供 PneumaticSolver._syncDevices 调用，同步实际压力并刷新显示 */
    syncPressures(state) {
        const s = state || {};
        this.supply = s.pSupply || 0;
        this.hPress = s.pH || 0;
        this.lPress = s.pL || 0;
        this.dpSigned = this.hPress - this.lPress;
        this.press = this.dpSigned;
        this.outPressure = (s.pOut !== undefined)
            ? s.pOut
            : this.computeOutput(this.supply, this.hPress, this.lPress);
        this._renderDynamic();
    }

    /** 本地旋钮动作后，用已缓存压力快速刷新读数（PneumaticSolver 下一帧会再同步） */
    _recalcLocalOutput() {
        this.outPressure = this.computeOutput(this.supply, this.hPress, this.lPress);
        this._renderDynamic();
    }

    _renderDynamic() {
        if (this._readoutText) {
            const dp = this.hPress - this.lPress;
            const span = Math.max(1e-4, this.max * this.rangeAdj - this.min);
            const outSpan = Math.max(1e-4, this.outMax - this.outMin);
            // 零点随调零旋钮偏移，量程随波纹管滑块改变；测量范围 = (零点, 零点 + 量程)
            const zeroPoint = this.min - (this.zeroAdj || 0) * span / outSpan;
            this._readoutText.text(
                `Δp ${dp.toFixed(3)}\n` +
                `零点 ${zeroPoint.toFixed(3)}\n` +
                `量程 ${span.toFixed(3)}\n` +
                `输出 ${this.outPressure.toFixed(3)}`
            );
        }
        this._updateMechanismMotion();
        this._updatePressureDisplays();
        this._updatePipeFills();
        this.markDirty();
        this._refreshIfDirty();
    }

    /** 刷新 开距 / 背压室压力 / 输出压力 三处动态显示 */
    _updatePressureDisplays() {
        const G = this.G;
        const rad = (this._currentLeverDeg || 0) * Math.PI / 180;
        const pxB = G.leverW / 2 + 4;
        const pyB = G.baffleCenterY - G.leverPivotY;
        const bX = G.leverX + pxB * Math.cos(rad) - pyB * Math.sin(rad);
        const gapPx = Math.max(0, G.nozzle.tipX - bX);
        const geomGapUm = gapPx * G.gapUmPerPx;
        const supplyOn = this.supply > 0.01;
        // 稳态负反馈链路：输入差压 → 输出气压 → 背压室压力 → 开距
        // 超出量程时：输出钳位在 0.02/0.10MPa，但差压继续推动挡板，背压与开距沿同一特性继续变化
        const gain = Math.max(1e-6, this.ampGain || 1);
        const startP = Math.max(this.ampTurn || 0, this.ampStart || 0);
        const effMax = Math.max(1e-4, this.max * this.rangeAdj);
        const effMin = this.min;
        const ratioRaw = ((this.hPress || 0) - (this.lPress || 0) - effMin) / Math.max(1e-4, effMax - effMin);
        // 未限幅的放大器输入信号（输出超出 0.02~0.10 范围后仍继续变化，用于推动背压/挡板）
        const outRaw = this.outMin + (this.outMax - this.outMin) * ratioRaw + this.zeroAdj;
        const bp = supplyOn
            ? Math.max(0, Math.min(this.supply, startP + (outRaw - this.outMin) / gain))
            : 0;
        // 开距按同一 h—p 曲线反查，保证工作点始终落在特性曲线上
        const gapUm = supplyOn ? this._gapFromBp(bp) : geomGapUm;
        if (this._gapText) {
            this._gapText.text('开距 ' + gapUm.toFixed(1) + ' μm');
        }
        if (this._bpText) this._bpText.text('背压 ' + bp.toFixed(3) + ' MPa');
        if (this._outPressText) this._outPressText.text('输出 ' + this.outPressure.toFixed(3) + ' MPa');
        if (this._opDot) {
            const c = G.chart;
            const px = this._chartX(gapUm), py = this._chartY(bp);
            this._opDot.position({ x: px, y: py });
            this._opDot.visible(supplyOn);
            if (this._opGuideH) {
                this._opGuideH.points([c.ox, py, px, py]);
                this._opGuideH.visible(supplyOn);
            }
            if (this._opGuideV) {
                this._opGuideV.points([px, py, px, c.oy]);
                this._opGuideV.visible(supplyOn);
            }
        }
        // 图2：参数数值标注 + 随背压室压力移动的红色虚线
        const f2 = G.fig2;
        const fmtP = (v) => Number((v || 0).toFixed(3)).toString();
        if (this._fig2Val1Text) this._fig2Val1Text.text(fmtP(this.ampTurn));
        if (this._fig2Val2Text) this._fig2Val2Text.text(fmtP(this.ampStart));
        if (this._fig2RedLine) {
            const pMin = startP;
            const pMax = startP + (this.outMax - this.outMin) / gain;
            let rx;
            if (bp <= pMin) {
                // 低于起步压力（含欠量程）：在起步点左侧移动
                const r = pMin > 1e-6 ? Math.max(0, Math.min(1, bp / pMin)) : 0;
                rx = f2.ox + r * (f2.startX - f2.ox);
            } else if (bp <= pMax) {
                // 正常工作范围：在起步点与正常工作上限之间移动
                const r = pMax > pMin + 1e-6 ? Math.max(0, Math.min(1, (bp - pMin) / (pMax - pMin))) : 0;
                rx = f2.startX + r * (f2.endX - f2.startX);
            } else {
                // 超量程：继续向右侧移动
                const extra = Math.max(0.001, (this.supply || 0.14) - pMax);
                const r = Math.max(0, Math.min(1, (bp - pMax) / extra));
                const rightMax = Math.min(f2.x + f2.w - 8, f2.ox + f2.plotW + 9);
                rx = f2.endX + r * (rightMax - f2.endX);
            }
            this._fig2RedLine.points([rx, f2.redTop, rx, f2.oy]);
            this._fig2RedLine.visible(supplyOn);
        }
    }

    /** 管路有气时内部填充淡蓝色，无气时恢复透明 */
    _updatePipeFills() {
        if (!this._pipeFills) return;
        const c = (this.supply > 0.01) ? this.G.pipeFillColor : 'rgba(0,0,0,0)';
        for (const n of this._pipeFills) n.fill(c);
    }

    /**
     * 压差动态效果：
     *   · 正压 H > 负压 L 时（Δp > 0）倒工字结构向左移动，Δp < 0 时向右移动；
     *   · 位移量随 |Δp| 线性增大（|Δp| = 1 MPa 时达最大位移 5.25px，杠杆极限转角约为原来的一半）；
     *   · |Δp| ≥ 1 MPa 时倒工字竖线与倒 T 字竖线接触，位移钳位、停止移动；
     *   · 金属膜片与硅油腔随倒工字移动而变形：上端 T 字两侧固定，下端与倒工字相连处随其移动；
     *   · 绿色杠杆绕红色弹性膜片支点转动，波纹管、调零弹簧、调零旋钮等附件随杠杆同步转动。
     */
    _updateMechanismMotion() {
        if (!this._hGroup || !this._leverGroup) return;
        const G = this.G;
        const dp = this.dpSigned || 0;
        const frac = Math.max(-1, Math.min(1, dp / 1.0));
        const dx = -frac * (this._hShiftMax || 5.25);
        this._hGroup.x(dx);
        this._updateOilShape(dx);

        // 杠杆转动：压差贡献 + 调零机构贡献（调零增大 → 挡板右移、开距减小）
        const zeroNorm = Math.max(-1, Math.min(1, (this.zeroAdj || 0) / 0.08));
        let sinA = Math.max(-0.5, Math.min(0.5, -dx / 100 + zeroNorm * 0.02));
        // 限位：挡板右缘不得越过喷嘴口（始终保留 ≥0.5px 开距，避免挡板穿入喷嘴）
        const pxB = G.leverW / 2 + 4;                   // 挡板右缘（杠杆组内局部 x）
        const pyB = G.baffleCenterY - G.leverPivotY;
        const baffleX = (sn) => G.leverX + pxB * Math.sqrt(Math.max(0, 1 - sn * sn)) - pyB * sn;
        const maxBaffleX = G.nozzle.tipX - 0.5;
        if (sinA > 0 && baffleX(sinA) > maxBaffleX) {
            let lo = 0, hi = sinA;
            for (let i = 0; i < 24; i++) {
                const mid = (lo + hi) / 2;
                if (baffleX(mid) <= maxBaffleX) lo = mid; else hi = mid;
            }
            sinA = lo;
        }
        const deg = Math.asin(sinA) * 180 / Math.PI;
        this._currentLeverDeg = deg;
        this._leverGroup.rotation(deg);          // 杠杆及附件（挡板、波纹管、调零弹簧、调零旋钮）同步转动
        // 红色连接片长度随杠杆下端位置调整，保持与倒工字和杠杆相连
        if (this._hConnector) {
            const rad = deg * Math.PI / 180;
            const leverBottomLeftX = G.leverX + (-G.leverW / 2) * Math.cos(rad)
                - (G.leverBottom - G.leverPivotY) * Math.sin(rad);
            const base = G.coreCenterX + 18;
            this._hConnector.width(Math.max(4, leverBottomLeftX - dx - base));
        }
        this._updateZeroVisual();
        this._positionRangeHandle();
        this._updateFeedbackPipe();              // 反馈管路随波纹管位置动态移动
    }

    /** 反馈管路：放大器输出三通 → 反馈波纹管右侧接口（波纹管随量程滑块移动/随杠杆转动时管路同步跟随） */
    _updateFeedbackPipe() {
        if (!this._feedbackPipe) return;
        const G = this.G;
        const deg = (this._currentLeverDeg || 0) * Math.PI / 180;
        const bxLocal = (124 - G.leverX) + 72;          // 波纹管右侧接口（杠杆组内局部坐标 x）
        const byLocal = this._knobY() - G.leverPivotY;  // 波纹管中心（杠杆组内局部坐标 y）
        const bx = G.leverX + bxLocal * Math.cos(deg) - byLocal * Math.sin(deg);
        const by = G.leverPivotY + bxLocal * Math.sin(deg) + byLocal * Math.cos(deg);
        const fx = G.fbJunction.x, fy = G.fbJunction.y;
        const ex = G.feedbackElbowX;
        const centerPts = [fx, fy, ex, fy, ex, by, bx, by];
        const half = 3.5;
        this._feedbackLineA.points(this._offsetPolyline(centerPts, half));
        this._feedbackLineB.points(this._offsetPolyline(centerPts, -half));
        // 管路内部填充多边形（略内缩，起点延入立管内部，覆盖分支口）
        if (this._feedbackFill) {
            const fillCenter = [fx + 1.5, fy, ex, fy, ex, by, bx, by];
            const a = this._offsetPolyline(fillCenter, 2.5);
            const b = this._offsetPolyline(fillCenter, -2.5);
            const poly = [];
            for (let i = 0; i < a.length; i += 2) poly.push(a[i], a[i + 1]);
            for (let i = b.length - 2; i >= 0; i -= 2) poly.push(b[i], b[i + 1]);
            this._feedbackFill.points(poly);
        }
    }

    /** 硅油腔 + 4 个弹簧式金属膜片动态变形：顶部随 T 字固定，随 y 线性剪切到倒工字处的 dx */
    _updateOilShape(dx) {
        if (!this._oilShape || !this._oilGeom) return;
        const { center, yTop, yBot, H_TOP, H_BOT } = this._oilGeom;
        const shearAt = (y) => {
            if (y <= H_TOP) return dx * (y - yTop) / (H_TOP - yTop);
            if (y >= H_BOT) return dx * (yBot - y) / (yBot - H_BOT);
            return dx;
        };
        const XO = 18;
        const profile = (sign) => {
            const arr = [];
            arr.push([center + sign * XO + shearAt(yTop), yTop]);
            const zig = (ya, yb, n) => {
                for (let i = 1; i <= n; i++) {
                    const y = ya + (yb - ya) * i / n;
                    const off = (i < n && i % 2) ? 3 : 0;
                    arr.push([center + sign * (XO + off) + shearAt(y), y]);
                }
            };
            zig(yTop, H_TOP, 4);                    // 上金属膜片（T 横线端固定 → 倒工字上端随动）
            arr.push([center + sign * XO + dx, H_BOT]); // 倒工字左侧/右侧连接段随倒工字平移
            zig(H_BOT, yBot, 4);                    // 下金属膜片（倒工字下端随动 → 倒 T 横线端固定）
            return arr;
        };
        const lp = profile(-1), rp = profile(1);
        const pts = [];
        lp.forEach(p => pts.push(...p));
        for (let i = rp.length - 1; i >= 0; i--) pts.push(...rp[i]);
        this._oilShape.points(pts);
    }

    /** 零点/量程复位（默认 0 MPa / 0.5 MPa 量程） */
    resetTrim() {
        this.zeroAdj = 0;
        const def = Math.max(this.rangeMin, Math.min(this.rangeMax, 1.0));
        this.setRange(def);
        this._updateRangeVisual();
        this._recalcLocalOutput();
    }

    /** 逐格微调零点（供脚本兜底；dir=+1 增大输出） */
    adjustZero(dir = 1, steps = 1) {
        this.setZero(this.zeroAdj + (dir >= 0 ? 1 : -1) * this._zeroStep * steps);
        this._recalcLocalOutput();
        return this.zeroAdj;
    }

    /** 逐格微调量程（dir=+1 量程增大；-1 量程减小） */
    adjustRange(dir = 1, steps = 1) {
        const newRange = this.rangeAdj + (dir >= 0 ? 1 : -1) * this._rangeStep * steps;
        this.setRange(Math.max(this.rangeMin, Math.min(this.rangeMax, newRange)));
        this._recalcLocalOutput();
        return this.rangeAdj;
    }

    getValue() { return this.press; }

    getAbsPortPos(portId) { return super.getAbsPortPos(portId); }

    // ═══════════════════════════════════════════════════════════════════
    // 配置
    // ═══════════════════════════════════════════════════════════════════

    getConfigFields() {
        return [
            { label: '器件名称 (ID)', key: 'id', type: 'text' },
            { label: '差压量程下限 (MPa)', key: 'min', type: 'number' },
            { label: '差压量程上限 (MPa)', key: 'max', type: 'number' },
            { label: '输出下限 (MPa)', key: 'outMin', type: 'number' },
            { label: '输出上限 (MPa)', key: 'outMax', type: 'number' },
            { label: '放大器转折压力 (MPa)', key: 'ampTurn', type: 'number' },
            { label: '放大器起步压力 (MPa)', key: 'ampStart', type: 'number' },
            { label: '放大器放大倍数', key: 'ampGain', type: 'number' },
        ];
    }

    onConfigUpdate(newConfig) {
        if (newConfig.id) this.id = newConfig.id;
        if (newConfig.min !== undefined && !Number.isNaN(parseFloat(newConfig.min))) this.min = parseFloat(newConfig.min);
        if (newConfig.max !== undefined && !Number.isNaN(parseFloat(newConfig.max))) this.max = parseFloat(newConfig.max);
        if (newConfig.outMin !== undefined && !Number.isNaN(parseFloat(newConfig.outMin))) this.outMin = parseFloat(newConfig.outMin);
        if (newConfig.outMax !== undefined && !Number.isNaN(parseFloat(newConfig.outMax))) this.outMax = parseFloat(newConfig.outMax);
        if (newConfig.ampTurn !== undefined && !Number.isNaN(parseFloat(newConfig.ampTurn))) this.ampTurn = Math.max(0, parseFloat(newConfig.ampTurn));
        if (newConfig.ampStart !== undefined && !Number.isNaN(parseFloat(newConfig.ampStart))) this.ampStart = Math.max(0, parseFloat(newConfig.ampStart));
        if (newConfig.ampGain !== undefined && !Number.isNaN(parseFloat(newConfig.ampGain))) this.ampGain = Math.max(0.01, parseFloat(newConfig.ampGain));
        if (this.max > 0) {
            this.rangeMin = 0.2 / this.max;
            this.rangeMax = 0.5 / this.max;
            const cur = Math.max(this.rangeMin, Math.min(this.rangeMax, this.rangeAdj || 1.0));
            this.setRange(cur);
        }
        this.config = {
            ...this.config, id: this.id, min: this.min, max: this.max,
            outMin: this.outMin, outMax: this.outMax,
            ampTurn: this.ampTurn, ampStart: this.ampStart, ampGain: this.ampGain,
            unit: this.unit,
        };
        this._recalcLocalOutput();
    }

    destroy() {
        this._stopTrim();
        if (this._drag && this._drag.stage) {
            try {
                this._drag.stage.off('mousemove touchmove');
                this._drag.stage.off('mouseup touchend');
            } catch (e) { /* ignore */ }
        }
        super.destroy?.();
    }
}
