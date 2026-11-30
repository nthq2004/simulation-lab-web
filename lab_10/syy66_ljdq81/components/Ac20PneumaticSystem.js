import Konva from 'konva';
import { BaseComponent } from './BaseComponent.js';
import { ac600Of } from '../tools/AC600Solver.js';

/**
 * Ac20PneumaticSystem — AC 20（MC 主机）气动操纵系统（简化版）
 * ═══════════════════════════════════════════════════════════════
 *  参照 AC 600 的 `Ac600PneumaticSystem` 重画，只保留下列器件：
 *    · 起动空气 → 手动截止阀 → 调压阀 → 单向阀 → 控制空气总管（气源链）
 *    · 控制气源两位三通阀（b）、盘车机 + 联锁机械两位三通阀
 *    · 慢转电磁阀（C）、或门阀（双座止回阀）、起动控制阀（V5A）、慢转控制阀（V5B）
 *    · 主起动阀、慢转起动阀（并联在起动空气主管上）
 *    · 空气分配器（手动两位两通）、气缸起动阀
 *  其余器件（空气干燥器组、40 L 气瓶、安全阀组、排气阀、1 号起动电磁阀、
 *  起动电磁阀 A/B、PS 压力开关、2 号气缸等）与相应管路已全部删除。
 *
 *  气路（简化）：
 *    ① 起动空气 → 手动截止阀 → 调压阀 → 单向阀 → 控制空气总管（7 bar）
 *    ② 控制气源阀 b → 盘车机机械两位三通阀 → 慢转电磁阀 C / 起动指令
 *    ③ 慢转电磁阀 C → 慢转控制阀 V5B（先导）→ 慢转起动阀
 *    ④ 或门阀：上口＝起动指令、下口＝慢转电磁阀 C，出口 → 起动控制阀 V5A → 主起动阀
 *    ⑤ 主起动阀 / 慢转起动阀 → 顶部主管 → 空气分配器 → 气缸起动阀
 *
 *  部件 id（工作流 subTarget / op.part）：
 *    stop-valve check-valve reduce-valve ctrl-air-valve
 *    slow-solenoid or-valve start-ctrl-valve slow-ctrl-valve
 *    main-valve slow-valve air-distributor cyl-start-valve
 *    turning-gear bottle ctrl-air rpm-tag work-btn block-btn
 * ═══════════════════════════════════════════════════════════════
 */

const W = 1660, H = 860;   // 底部控制气源阀（竖置）完整可见

const _rect = (o) => new Konva.Rect(Object.assign({ listening: false }, o));
const _text = (o) => new Konva.Text(Object.assign({ listening: false, fontFamily: 'Arial, Microsoft YaHei' }, o));
const _line = (o) => new Konva.Line(Object.assign({ listening: false }, o));
const _circle = (o) => new Konva.Circle(Object.assign({ listening: false }, o));

// ── 阀门三角形统一尺寸（mimic-valve-symbols：TRI_A=13.5, TRI_B=9.5）──
const TRI_A = 13.5, TRI_B = 9.5;

/** 顶点在阀芯中心 (cx,cy)、基边距中心 a、基边半宽 b、指向角度 ang(度) */
function triPts(cx, cy, ang, a = TRI_A, b = TRI_B) {
    const r = ang * Math.PI / 180;
    const ux = Math.cos(r), uy = Math.sin(r);
    const px = -uy, py = ux;
    const bx = cx + ux * a, by = cy + uy * a;
    return [bx + px * b, by + py * b, bx - px * b, by - py * b, cx, cy];
}

const C_BG = '#fbfcfd';
const C_PIPE = '#1c56d6';       // 气动管路（起动空气）
const C_PIPE_LP = '#5aa0e0';    // 细管路（控制空气），线宽 3.5
const C_EDGE = '#1b2430';
const C_BOX = '#0b3fa0';
const C_VALBAR = '#3b4d9e';      // 数值框蓝条
const C_OPEN = '#2ecc40';        // 截止阀导通（两三角填充）
const C_AIR_ON = '#3fa3e8';      // 气动控制接口有先导气体（蓝色填充）
const START_VALVE_TRAVEL_S = 1;  // 活塞最左 ⇄ 最右行程时间（s）
// 三只选择阀：stateKey / 几何键 / 上位标注 / 下位标注
const SELECTORS = [
    { key: 'V5B', geo: 'v5b', up: '机旁', down: '遥控' },
    { key: 'V80', geo: 'v80', up: '集控', down: '驾控' },
    { key: 'V105', geo: 'v105', up: '倒车', down: '正车' },
];
// 三只竖立机械两位三通阀（101 原件 + 102 / 63 两个复制件）
const MECH_VALS = [
    { key: 'v101', geo: 'mechValveUp', dx: 0, dy: 0 },      // 101
    { key: 'v102', geo: 'v102', dx: 50, dy: -90, latch: true, pilot: true, noSpring: true, pilotKey: 'v102Pilot' },
    // 25：102 的复制件，放在 23 号阀上方；顶部手柄换成回位弹簧、底部先导口，默认上位
    { key: 'v25', geo: 'v25', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v23Out' },
    // 38：25 的复制件，放在 23 号阀右边
    { key: 'v38', geo: 'v38', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v38Pilot' },
    { key: 'v33', geo: 'v33', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v33Pilot', noVentTri: true },   // 38 的复制件（泄放改经单向节流阀）
    // 26 / 117：38 的复制件（气控两位三通）；26 逆时针旋转 90° 横放在 118 正下方，117 竖放在 26 下方
    { key: 'v117', geo: 'v117', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v117Pilot' },
    { key: 'v63', geo: 'v63', dx: 60, dy: 150 },            // 63 ：101 右 60 px、下 150 px
];
const ZOOM_MIN = 0.6;            // 滚轮缩放下限
const ZOOM_MAX = 3.0;            // 滚轮缩放上限
const ZOOM_STEP = 1.09;          // 每格滚轮缩放倍率

const C_PIPE_RED = '#ff2020';                          // 控制气管「有气」时的亮红色
const CHK_TH = (26.9 * Math.PI) / 180;                 // 止回阀斜线与水平夹角
const CHK_TIP = (cx, r, dir = 1) => cx + dir * (r / Math.sin(CHK_TH));   // 球与斜线相切时的尖端 x

// 版面坐标统一由 `_recalcGeometry()` 计算（见类内 this._geo）


export class Ac20PneumaticSystem extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = W;
        this.H = H;
        this.width = W;
        this.height = H;
        this.type = 'ac20_pneumatic';
        this.cache = 'fixed';

        this.model = ac600Of(sys);

        // 手动截止阀状态（true = 导通，两三角绿色）
        this._valves = { vin: true };
        this._mainAirValve = true;                     // 主空气瓶出口截止阀（true=开启）
        // 起动空气气源模块（右上角）：true = 有气（3 MPa，默认）/ false = 无气
        //   双击模块本体可切换；外部（压缩机控制系统组件）可调用 setAirSupply(on) 同步控制
        this._airSupply = true;
        this._t33 = 0;                                 // 33 号阀出口延时泄放计时（s）

        this._initGroups();
        this._init();

        this.config = { id: this.id };
    }

    getConfigFields() {
        return [
            { label: '器件名称 (ID)', key: 'id', type: 'text' },
            {
                label: '主空气瓶出口截止阀', key: 'mainAirValve', type: 'select',
                options: [
                    { value: 'on', label: '开启' },
                    { value: 'off', label: '关闭' },
                ],
                get: () => (this._mainAirValve !== false ? 'on' : 'off'),
            },
        ];
    }

    onConfigUpdate(cfg) {
        if (cfg.id) this.id = cfg.id;
        if (cfg.mainAirValve !== undefined) this._mainAirValve = cfg.mainAirValve !== 'off';
        this.config = { ...this.config, ...cfg };
        this._syncPipes();
        if (this.sys && this.sys.requestRedraw) this.sys.requestRedraw();
    }

    /** 本组件点击不弹浮动提示（反馈只靠阀位切换 / 指示灯 / 数值变化） */
    _tip() { /* 空实现：气动操纵系统图不显示浮动提示 */ }

    _redraw() {
        if (this.sys && this.sys.requestRedraw) this.sys.requestRedraw();
    }

    _init() {
        // ① 先算所有部件的定位（静态 / 动态 / 热区 / 管路共用同一套坐标）
        this._recalcGeometry();
        this._bgNode = new Konva.Rect({ x: 0, y: 0, width: W, height: H, fill: C_BG, listening: false });
        // 管路层：不缓存，便于按「有气 / 无气」动态改色（位于静态图形之下）
        this._pipeGroup = new Konva.Group({ listening: false });
        this.group.add(this._bgNode);
        this.group.add(this._pipeGroup);
        this._bgNode.zIndex(0);
        this._pipeGroup.zIndex(1);

        this._drawStatic();
        this._createDynamic();
        this._bindInteraction();
        this._addDragPlate();
        this._bindZoom();                      // 仅本组件：滚轮缩放
    }

    _addDragPlate() {
        const plate = new Konva.Rect({ x: 0, y: 0, width: W, height: H, fill: 'rgba(0,0,0,0.001)', listening: true });
        this._interactGroup.add(plate);
        plate.moveToBottom();
        this._dragPlate = plate;
    }

    // ═══════════════════════════════════════════════════════
    //  滚轮缩放（仅本组件，其它组件不受影响）
    //  · 以鼠标指针为锚点缩放：指针下的那一点始终留在指针处
    //  · 范围 0.6 ~ 3.0，每格 ×1.09（向下滚缩小、向上滚放大）
    //  · 放大时清掉静态位图缓存（矢量重绘，保证清晰）；缩回 1 倍及以下时重新建缓存
    //  · 双击空白处（拖动底板）复位为 100 %，且保持组件中心位置不变
    // ═══════════════════════════════════════════════════════
    _bindZoom() {
        this._zoom = 1;
        this._zoomNoCache = false;

        const apply = (target, ptr) => {
            const old = this._zoom || 1;
            const s = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, target));
            if (Math.abs(s - old) < 1e-4) return false;
            // 指针处的组件本地坐标（缩放前），缩放后让同一点仍落在指针下
            const rel = { x: (ptr.x - this.group.x()) / old, y: (ptr.y - this.group.y()) / old };
            this._zoom = s;
            this.group.scale({ x: s, y: s });
            this.group.position({ x: ptr.x - rel.x * s, y: ptr.y - rel.y * s });
            this._syncZoomCache(s);
            this._redraw();
            return true;
        };

        this.group.on('wheel', (e) => {
            if (e.evt && e.evt.preventDefault) e.evt.preventDefault();
            e.cancelBubble = true;
            const stage = this.group.getStage();
            const ptr = stage && stage.getPointerPosition();
            if (!ptr) return;
            const f = (e.evt && e.evt.deltaY > 0) ? 1 / ZOOM_STEP : ZOOM_STEP;
            apply((this._zoom || 1) * f, ptr);
        });

        if (this._dragPlate) {
            this._dragPlate.on('dblclick dbltap', (e) => {
                e.cancelBubble = true;
                this.resetZoom();
            });
        }
    }

    /** 放大时清缓存（矢量重绘不糊），回到 ≤1 倍时重建静态位图 */
    _syncZoomCache(s) {
        if (s > 1.001) {
            if (!this._zoomNoCache && this._staticGroup && this._staticGroup.clearCache) {
                this._staticGroup.clearCache();
                this._zoomNoCache = true;
            }
        } else if (this._zoomNoCache) {
            this._zoomNoCache = false;
            this._recacheStatic();
        }
    }

    _recacheStatic() {
        const t = this._staticGroup;
        if (!t || !t.cache) return;
        try {
            t.clearCache();
            const box = t.getClientRect({ relativeTo: t });
            if (box && box.width > 0 && box.height > 0) {
                t.cache({ x: box.x, y: box.y, width: Math.ceil(box.width), height: Math.ceil(box.height) });
                this._staticCachedOnce = true;
            }
        } catch (e) { /* ignore */ }
    }

    /** 复位缩放为 100 %（保持组件中心不动） */
    resetZoom() {
        const old = this._zoom || 1;
        const cx = this.group.x() + (W * old) / 2;
        const cy = this.group.y() + (H * old) / 2;
        this._zoom = 1;
        this.group.scale({ x: 1, y: 1 });
        this.group.position({ x: cx - W / 2, y: cy - H / 2 });
        this._syncZoomCache(1);
        this._redraw();
    }

    /** 程序化设置缩放（1 = 100 %），以组件中心为锚点 */
    setZoom(z) {
        const old = this._zoom || 1;
        const cx = this.group.x() + (W * old) / 2;
        const cy = this.group.y() + (H * old) / 2;
        const s = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z || 1));
        this._zoom = s;
        this.group.scale({ x: s, y: s });
        this.group.position({ x: cx - (W * s) / 2, y: cy - (H * s) / 2 });
        this._syncZoomCache(s);
        this._redraw();
        return s;
    }
    getZoom() { return this._zoom || 1; }

    /**
     * 统一计算内部所有部件的定位（管路 / 静态 / 动态 / 热区共用同一套坐标）
     *  · 改版面尺寸或挪动某个部件时只改这里，另外三处自动跟随
     *  · 坐标一律为组件本地坐标；尺寸取自 this.W / this.H
     */
    _recalcGeometry() {
        const g = {};

        // ── 顶部：起动空气主管 + 两只并联的起动阀 ──
        g.topY = 40;                                  // 起动空气顶部主管 y（整体上移 15）
        g.airSrc = { x: 1480, y: 20, w: 30, h: 40 };  // 起动空气气源模块（上移 15，与主管对齐）
        g.topX2 = g.airSrc.x;                         // 顶部主管右端 = 气源模块左接口
        g.airInX = 900;                                // 主管自左侧引入的起点（左移 60，避开气缸起动阀）
        // 阀件一律给外框 { x, y, w, h }：圆形阀的半径 = min(w, h)/2，圆心 = 外框中心
        g.msv = { x: 1280, y: 20, w: 40, h: 40 };     // 主起动阀（上移 15；圆心 1300, 40）
        g.stv = { x: 1197, y: 80, w: 35, h: 35 };     // 辅起动阀（上移 15；圆心 1214.5, 97.5）
        g.msvBranchX = 1180;                          // 慢转支路自主管的分流点 x（右移 20）
        g.stvOutX = 1395;                             // 慢转起动阀出口立管 x（随阀移动）
        g.cv1AirX = 1386;                             // 顶部总管 → 气缸起动阀的引管 x

        // ── 气源链（手动截止阀 / 单向阀 / 调压阀，仅画器件不接管）──
        g.chainY = 113;
        // 手动截止阀 / 单向阀 / 调压阀已删除

        // ── 控制气路 ──
        g.v5a = { x: 1291, y: 279, w: 70, h: 24 };   // 起动控制阀（累计右移 300）
        // 27 号阀左侧气动控制头：矩形宽 w*0.111+3、中心高 h*0.465（与 _fiveTwo 绘制一致）
        //   左缘 x 在右位时即 ctrl27.x；切到左位时阀体右移一格（inner.x = w/2）
        g.ctrl27 = { x: g.v5a.x - (g.v5a.w * 0.111 + 3), y: g.v5a.y + g.v5a.h * 0.465 };
        // ── 三只「选择阀」：阀体都是**两位五通**（竖置 90°）+ 机械手柄（无线圈、无弹簧）──
        //   100 号阀：上位＝机旁、下位＝遥控（默认遥控）  —— 左边缘中部（右移 35）
        //   80  号阀：上位＝集控、下位＝驾控（默认驾控）  —— 左下角右移 100 px
        //   105 号阀：上位＝倒车、下位＝正车（默认正车）  —— 100 号阀右边 200 px
        g.v5b = { x: 1060, y: 612, w: 90, h: 28, rot: 90, pivot: { x: 65, y: 447 } };
        g.v80 = { x: 1060, y: 612, w: 90, h: 28, rot: 90, pivot: { x: 120, y: 770 } };
        g.v105 = { x: 1060, y: 612, w: 90, h: 28, rot: 90, pivot: { x: 415, y: 440 } };
        g.sel = {};
        // 选择阀的外形 / 热区 / 上下位标注块 x（可重复调用：v105 的纵位在后面会按 103 重新对齐）
        const calcSel = () => {
            const L45 = 20 / Math.SQRT2;                   // 手柄 45° 斜线分量
            [['V5B', 'v5b'], ['V80', 'v80'], ['V105', 'v105']].forEach(([k, gk]) => {
                const v = g[gk], pv = v.pivot, w1 = v.w, h1 = v.h;
                const hw1 = w1 * 0.111 + 3;                // 左端手柄短杆长
                const L1 = -(w1 / 2) - hw1 - 3 - L45 - 6;  // 本地 x 最小（手柄斜线端 + 小圆）
                const topY = pv.y + L1;
                const botY = pv.y + w1 + 4;                // 上位状态（阀体下移一格）的底边
                g.sel[k] = {
                    box: { x: pv.x - L45 - 6, y: topY, w: 2 * (L45 + 6), h: botY - topY },
                    hit: { x: pv.x - L45 - 10, y: topY - 4, w: 2 * (L45 + 10), h: botY - topY + 8 },
                    // 档位标注：左右各向外 6 px（上＝左、下＝右）
                    chips: { up: pv.x - h1 / 2 - 42, down: pv.x + h1 / 2 + 8 },
                };
            });
            g.v5bBox = g.sel.V5B.box;                      // 兼容旧字段
            g.v5bHit = g.sel.V5B.hit;
        };
        calcSel();
        {
            // 100 号阀（下位·右下出口）→ 80 号阀（下位·左侧中部入口）的气压连线
            //   右 25 → 下 40 → 左 70 → 再向下 → 向右引入
            {
                const pv1 = g.v5b.pivot, pv2 = g.v80.pivot;
                const x0 = pv1.x + g.v5b.h / 2;              // 100 号阀右侧出口面
                const y0 = pv1.y + g.v5b.w * 0.375;          // 下位·右下出口（本地 0.875w）
                const y2 = pv2.y + g.v80.w * 0.25;           // 80 号阀下位左侧中部入口
                // 右 25 → **下 70**（绕过阀体下部，避免与阀体交叉）→ 左 70 → 再向下 → 向右引入
                g.pipe100to80 = [
                    x0, y0,
                    x0 + 25, y0,
                    x0 + 25, y0 + 70,
                    x0 - 45, y0 + 70,
                    x0 - 45, y2,
                    pv2.x - g.v80.h / 2, y2,
                ];
            }
            // 0.7 MPa 控制气源「0」（只给 100 号阀）：下位阀位左侧中部入口，再向左 30 px
            const pv = g.v5b.pivot, h1 = g.v5b.h, w1 = g.v5b.w;
            g.airSig100 = {
                inX: pv.x - h1 / 2, inY: pv.y + w1 * 0.25,
                cx: pv.x - h1 / 2 - 30, cy: pv.y + w1 * 0.25, r: 5, code: '0',
            };
        }
        g.sv = { x: 747, y: 690, w: 15, h: 35 };    // 85 号阀（或门阀 / 双座止回阀）；整体左移 100
        // 慢转电磁阀：位于主起动阀与 27 号阀之间的中部（阀体中心 ≈ (995, 182)）
        g.cval = { x: 1318, y: 200, w: 28, h: 24 };   // 慢转电磁阀（累计右移 300）
        // 控制气源两位三通阀已删除
        g.zc = 727;                                   // 慢转电磁阀左缘接气点 x
        g.botY = 840;                                 // 底部控制空气总管 y
        g.botX2 = g.v5b.x + g.v5b.w * 0.75;           // 底部总管右端（慢转控制阀引线处）

        // 慢转电磁阀进 / 出口（rot=0 横置：底边＝入口、顶边＝出口）
        // ⚠ rot=0 时阀体实际范围：x = cx−1.75W … cx+0.25W，y = cy−H/2 … cy+H/2
        g.cvalBox = {
            x: g.cval.x - g.cval.w * 1.75, y: g.cval.y - g.cval.h / 2,
            w: g.cval.w * 2, h: g.cval.h,
        };
        // 端口与阀内符号严格对齐（所有阀通用规则：管路接在「箭头端点 / T 型截止口的竖线」上）：
        //   28 号阀右格＝斜箭头（右下 0.86W → 左上 0.22W）：右下入口＝箭头起点、左上出口＝箭头尖端
        {
            const cw = g.cval.w, rightBase = g.cvalBox.x + cw;      // 右格左缘
            g.cvalPort = {
                inX: rightBase + cw * 0.86, inY: g.cvalBox.y + g.cvalBox.h,   // 右下入口（箭头起点）
                outX: rightBase + cw * 0.22, outY: g.cvalBox.y,               // 左上出口（箭头尖端）
            };
        }
        // 28 号阀（慢转电磁阀）的交互范围：阀体本身 + 左端线圈 + 右端弹簧，四周各留 3~4 px
        {
            const coil1 = (g.cval.h * 3) / 5;                 // 线圈边长 = H×3/5
            g.cvalHit = {
                x: g.cvalBox.x - coil1 - 3, y: g.cvalBox.y - 4,
                w: g.cvalBox.w + coil1 + 3 + 29,              // 阀体 + 线圈 + 弹簧（27 + 余量 2）
                h: g.cvalBox.h + 8,
            };
        }

        // 两只起动阀的圆心 / 半径（由 { x, y, w, h } 推出：r = min(w,h)/2）
        g.msvC = { x: g.msv.x + g.msv.w / 2, y: g.msv.y + g.msv.h / 2, r: Math.min(g.msv.w, g.msv.h) / 2 };
        g.stvC = { x: g.stv.x + g.stv.w / 2, y: g.stv.y + g.stv.h / 2, r: Math.min(g.stv.w, g.stv.h) / 2 };
        // 起动阀执行气缸的入口（与 _startValve() 内部算法一致）
        g.msvLeftInX = g.msvC.x + g.msvC.r * 2.03 - 10 + (g.msvC.r * 2.56 - 10) * 0.1;
        g.msvRightInX = g.msvC.x + g.msvC.r * 2.03 - 10 + (g.msvC.r * 2.56 - 10) * 0.9;
        g.msvBotY = g.msvC.y + g.msvC.r * 1.26 + (g.msvC.r * 1.13) / 2;
        g.stvCylL = g.stvC.x + g.stvC.r * 2.03 - 10 + (g.stvC.r * 2.56 - 10) * 0.1;
        g.stvCylR = g.stvC.x + g.stvC.r * 2.03 - 10 + (g.stvC.r * 2.56 - 10) * 0.9;
        g.stvBotY = g.stvC.y + g.stvC.r * 1.26 + (g.stvC.r * 1.13) / 2;
        // 辅起动阀的交互范围：圆阀（r）+ 下方齿条 + 右侧执行气缸，四周各留 4 px
        {
            const cylX1 = g.stvC.x + g.stvC.r * 2.03 - 10;
            const cylW1 = g.stvC.r * 2.56 - 10;
            const top1 = g.stvC.y - g.stvC.r - 4;
            g.stvHit = {
                x: g.stvC.x - g.stvC.r - 4, y: top1,
                w: (cylX1 + cylW1) - (g.stvC.x - g.stvC.r) + 8,
                h: (g.stvBotY + 4) - top1,
            };
        }

        // ── 盘车机 + 联锁机械两位三通阀（阀体坐标在 _mech3Way() 内按此推得）──
        // 两只机械控制的两位三通阀：都按「阀体两格外框 { x, y, w, h }」给参数（标准画法，无旋转参数）
        g.mechValve = { x: 841, y: 729, w: 70, h: 26 };     // 115 号阀（盘车机联锁，左移 100）
        // 101 号阀（竖立；按压式手柄，默认下位）
        // 纵向位置由「100 号阀下位·右上接口」反推，使两者的连线水平
        g.mechValveUp = { x: 180, y: 545, w: 26, h: 65 };
        {
            const y100 = g.v5b.pivot.y + g.v5b.w * 0.125;          // 100 号阀下位·右上接口（本地 0.625w）y
            // _v101() 里下位左下接口在 mid + 22
            g.mechValveUp.y = y100 - (g.mechValveUp.h * 5) / 6;   // 下格左下接口在「下格 2/3」处 ⇒ h/2 + h/3 = 5h/6
            g.pipe100to101 = [
                g.v5b.pivot.x + g.v5b.h / 2, y100,                // 100 号阀右侧接口面
                g.mechValveUp.x, y100,                            // 101 号阀左下入口
            ];
            // 102（101 右边 50 px）、63（101 下方 100 px）—— 尺寸与 101 相同
            g.v102 = { ...g.mechValveUp, x: g.mechValveUp.x + 50, y: g.mechValveUp.y - 90 };
            // 100→101 管的**中点**直接向上引出一路 → 102 号阀「下位·左下口」
            {
                const xm = (g.pipe100to101[0] + g.pipe100to101[2]) / 2;  // 管路中点
                const y102 = g.v102.y + (g.v102.h * 5) / 6;              // 102 下格 2/3 处（左下口）
                g.pipe101to102 = [xm, y100, xm, y102, g.v102.x, y102];
            }
            // 103 号阀（或门阀）：102 号阀右边，再下移 60
            g.sv103 = {
                x: g.v102.x + g.v102.w + 40,
                y: g.v102.y + (g.v102.h - 35) / 2 + 60,
                w: 15, h: 35,
            };
            // 105 号阀：上移（与 103 出口同高）+ 右移 30；103→105 之间插入单向节流阀 104
            {
                const svY = g.sv103.y + g.sv103.h / 2;              // 103 出口（右边缘中心）
                g.v105.pivot.x += 30;                               // 右移 30
                g.v105.pivot.y = svY - g.v105.w * 0.25;             // 105 下位左侧中部入口 y
                calcSel();                                          // 重算 105 的外形 / 热区 / 标注块
                const xA = g.sv103.x + g.sv103.w;                   // 103 出口 x
                const xB = g.v105.pivot.x - g.v105.h / 2;           // 105 左侧入口 x
                const bw = 40, bh = 24;
                g.throttle104 = { x: Math.round((xA + xB - bw) / 2) + 16, y: svY - bh, w: bw, h: bh };   // 累计右移 16
                g.pipe103to104 = [xA, svY, g.throttle104.x, svY];
                g.pipe104to105 = [g.throttle104.x + bw, svY, xB, svY];
            }
            // 23 / 31 号阀（或门阀）：23 在 105 号阀右上角，31 在其右 200 px
            {
                const x105 = g.v105.pivot.x + g.v105.h / 2;      // 105 阀体右边缘
                const y105 = g.v105.pivot.y - g.v105.w / 2;      // 105 阀体顶边
                g.sv23 = { x: x105 + 82, y: y105 - 65, w: 15, h: 35, rot: -90 };   // 再左移 50（23/25/38 同移）
                g.sv31 = { x: g.sv23.x + 180, y: g.sv23.y + 50, w: 15, h: 35, rot: -90 };  // 31/33 再左移 100（23 自己已左移 50）
                // 103→104 管的中点向上引出 → 右折接 23 号阀左边入口
                if (g.pipe103to104) {
                    const xm = (g.pipe103to104[0] + g.pipe103to104[2]) / 2;
                    const y23 = g.sv23.y + g.sv23.h / 2;                    // 23 横置后的左入口高度
                    const x23L = g.sv23.x + g.sv23.w / 2 - g.sv23.h / 2;    // 横置后的左边缘
                    g.pipe103to23 = [xm, g.pipe103to104[1], xm, y23, x23L, y23];
                }
                // 25 号阀：23 号阀上方；其底部气路控制口接 23 的上端输出
                {
                    const x23out = g.sv23.x + g.sv23.w / 2;                  // 23 横置后的上端（出口）x
                    const y23out = g.sv23.y + g.sv23.h / 2 - g.sv23.w / 2;   // 23 上端出口 y
                    const yPilot = y23out - 35;                              // 25 先导口下缘（上移 15）
                    g.v25 = { x: x23out - 13, y: yPilot - 13 - 65, w: 26, h: 65 };
                    g.v25Pilot = { x: x23out, y: yPilot };
                    g.pipe23to25 = [x23out, y23out, x23out, yPilot];
                }
                // 31 再下移：使其旋转后的「左侧入口」与 101 出口同高（连线水平）
                {
                    const y101out = g.mechValveUp.y + g.mechValveUp.h * 0.875;
                    g.sv31.y = y101out - g.sv31.h / 2;                    // 中心 y = 101 出口 y
                    g.pipe101to31 = [
                        g.mechValveUp.x + g.mechValveUp.w, y101out,       // 101 出口
                        g.sv31.x - 10, y101out,                            // 31 旋转后左边缘中心
                    ];
                }
            }
            // 38 号阀：25 的复制件，放在 23 号阀的右边（与 25 同高）
            g.v38 = {
                x: g.sv23.x + g.sv23.h / 2 + 34,
                y: g.v25.y,
                w: g.v25.w, h: g.v25.h,
            };
            // 38 下移：上阀位左上出口（x, y+10）与 23 号阀右边入口（横置后右边缘中心）同高 ⇒ 连线水平
            {
                const x23R = g.sv23.x + g.sv23.w / 2 + g.sv23.h / 2;   // 23 横置后的右边缘
                const y23R = g.sv23.y + g.sv23.h / 2;                   // 23 中心高度
                g.v38.y = y23R - 10;
                g.pipe38to23 = [g.v38.x, y23R, x23R, y23R];
            }
            // 33 号阀：38 的复制件 —— 放在 31 号阀**正上方**（再上移 10 px）
            //   （中心 x 与 31 横置后的中心对齐）
            {
                const c31x = g.sv31.x + g.sv31.w / 2;             // 31 中心 x
                const c31y = g.sv31.y + g.sv31.h / 2;             // 31 中心 y
                const b31Top = c31y - g.sv31.w / 2;               // 31 旋转 90° 后的外形顶边（高 = w）
                g.v33 = { x: c31x - 13, y: b31Top - 25 - 65 - 10 - 15, w: 26, h: 65 };   // 再上移 15
                // 33 底部气压控制口（矩形 13 高，紧贴阀体下边缘）的下缘中心 —— 基准位（上位）
                g.v33Pilot = { x: c31x, y: g.v33.y + g.v33.h + 13 };
                // 31 号阀旋转 90° 后的**上方出口** → 33 的下端气压控制口（基准位）
                g.pipe31to33 = [c31x, b31Top, c31x, g.v33Pilot.y];
                // 33 号阀右上泄放：右 20 → 上 20 → 右 40 接单向节流阀 → 右 30 接大气圈
                {
                    const xa = g.v33.x + g.v33.w, ya = g.v33.y + 10;   // 原三角位置（上阀位右上入口）
                    const xr = xa + 20, yV = ya - 20;                  // 右 20、上 20
                    const xT = xr + 40;                                // 右 40 → 节流阀左缘
                    g.v33Vent = {
                        pipe: [xa, ya, xr, ya, xr, yV, xT, yV],
                        throttle: { x: xT, y: yV - 24, w: 40, h: 24 },  // 主油路＝下边缘（y + h = yV）
                        air: { cx: xT + 40 + 30, cy: yV, r: 5 },        // 空心小圆＝大气
                        // 「32」编号：单向节流阀左侧偏上（避开竖直泄放管与水平段）
                        no: { cx: xT + 62, cy: yV - 19, r: 13, text: '32' },   // 再右移 40
                    };
                }
                // 33 号阀**上阀位左上出口** → 左 10 px → 向上 → 向右水平 → 27 号阀左侧气压控制口
                {
                    const x0 = g.v33.x, y0 = g.v33.y + 10;             // 上阀位左上出口
                    const xv = x0 - 10;                                 // 先向左 10 px
                    const y27 = g.ctrl27.y;                             // 27 左侧控制口中心高度
                    g.pipe33to27 = [x0, y0, xv, y0, xv, y27, g.ctrl27.x, y27];   // 终点＝控制头左缘
                }
            }
            // 0 号控制气源：38 号阀右 50、上 60；向左 20 px 后分两路
            //   上路：向上 → 向左，接 25 号阀**上阀位右下入口**
            //   下路：向下 → 向左，接 38 号阀**上阀位右下入口**
            {
                const cx = g.v38.x + 70, cy = g.v38.y - 60;   // 气源圆（再右移 20）
                const splitX = cx - 5 - 20;                                   // 圆左缘再向左 20
                const x25R = g.v25.x + g.v25.w, y25in = g.v25.y + g.v25.h / 2 - 10;
                const x38R = g.v38.x + g.v38.w, y38in = g.v38.y + g.v38.h / 2 - 10;
                g.airSig38 = { cx, cy, r: 5, code: '0' };
                g.pipe38src = [cx - 5, cy, splitX, cy];
                g.pipe38srcUp = [splitX, cy, splitX, y25in, x25R, y25in];
                g.pipe38srcDn = [splitX, cy, splitX, y38in, x38R, y38in];
            }
            // 102 底部气路控制口（矩形 13 高，顶边距阀体 4 px）的下缘中心 —— 供引管接入
            g.v102Pilot = { x: g.v102.x + g.v102.w / 2, y: g.v102.y + g.v102.h + 13 };
            // 102 右下角出口 → 103 上端入口
            {
                const yp2 = g.v102.y + g.v102.h * 0.875;           // 102 下格斜箭头起点（右边缘）
                const cx103 = g.sv103.x + g.sv103.w / 2;
                g.pipe102to103 = [g.v102.x + g.v102.w, yp2, cx103, yp2, cx103, g.sv103.y];
                // 101 出口 → 103 下端入口：先一直向右，再向上
                const yp1 = g.mechValveUp.y + g.mechValveUp.h * 0.875;
                const yb103 = g.sv103.y + g.sv103.h;
                g.pipe101to103 = [g.mechValveUp.x + g.mechValveUp.w, yp1, cx103, yp1, cx103, yb103];
                // 该管中间引出一路 → 102 底部气路控制口
                g.pipe102pilot = [g.v102Pilot.x, yp1, g.v102Pilot.x, g.v102Pilot.y];
            }
            g.v63 = { ...g.mechValveUp, x: g.mechValveUp.x + 60, y: g.mechValveUp.y + 150 };
        }
        // 盘车机：上移 300 px（原 725）
        g.tg = { x: 940, y: 365, w: 92, h: 42 };    // 宽再 −10、高再 −8
        // 盘车机左侧的联锁机械两位三通阀：随盘车机同步、与其垂直居中（y 由 tg 推出）
        g.mechValve.y = g.tg.y + (g.tg.h - g.mechValve.h) / 2;
        // 115 号阀「左阀位 · 右下接口」正下方 25 px 的 0 号控制气源（常供 0.7 MPa）
        {
            const KX = g.mechValve.w / 104;
            const cx = g.mechValve.x + 39 * KX;                  // 左阀位（左格）下边 3/4：本地 x = 0.75W = 39
            const inY = g.mechValve.y + g.mechValve.h;           // 下边缘
            g.v115In = { cx, cy: inY + 25, r: 5, code: '0', inX: cx, inY };
            g.pipe115src = [cx, inY + 20, cx, inY];
        }
        // 115 号阀「左阀位 · 右上输出接口」→ 33 号阀「上位 · 右下接口」
        //   115 横向绘制：基准 2W = 104，右格上边 3/4 处 = 本地 x 1.75W = 91
        {
            const KX = g.mechValve.w / 104;
            g.v115Out = { x: g.mechValve.x + 39 * KX, y: g.mechValve.y };   // 左阀位（左格）上边 3/4
            g.v33In = { x: g.v33.x + g.v33.w, y: g.v33.y + g.v33.h / 2 - 10 };
            g.pipe115to33 = [g.v115Out.x, g.v115Out.y, g.v115Out.x, g.v33In.y, g.v33In.x, g.v33In.y];
        }
        // 84 号阀：28 号阀（慢转电磁阀）的复制件，放在盘车机原位置的中心（855, 755）
        g.v84 = { x: 755, y: 755, w: 28, h: 24 };   // 整体左移 100

        // ── 右侧：气缸起动阀 + 空气分配器 ──
        // 1 号气缸起动阀（整块移到或门阀左侧）
        g.cv1 = { x: 850, y: 130, w: 110, h: 135 };   // 上移 30、左移 10
        // 118 号阀（空气分配器）：两格外框 { x, y, w, h }
        g.distributor = {
            x: 991, y: 59, w: 52, h: 22,    // 上移 15（位置固定，不随气缸起动阀移动）
        };
        // 118 号阀「左阀位 · 上边输入接口」：左半格中心（本地 −W/2），y = 阀体上边缘
        {
            const W1 = g.distributor.w / 2;
            const cx1 = g.distributor.x + g.distributor.w / 2;
            g.distIn = { x: cx1 + W1 / 2, y: g.distributor.y, dx: W1 };   // 右移 1 个阀位（对准当前阀位的左半格）
        }

        // ── 空气分配器（气缸起动阀与 117 号阀之间；118 只作其主控阀）──
        //   主体矩形 60 × 70，梯形顶高 18、顶宽 0.56w，顶部吊环 r = 6
        //   输出口（左）、输入口（右）、控制口（右中）、滚轮（凸轮轴位置，正车右 / 倒车左）
        {
            g.airdist = { x: 966.8, y: 190, w: 30, h: 35 };   // 宽高减半、上移 10
            const A = g.airdist, cxA = A.x + A.w / 2;
            g.adPorts = {
                out: { x: A.x, y: A.y - 4 },                  // 输出口 → 气缸起动阀右上控制接口
                inp: { x: A.x + A.w, y: A.y - 4 },            // 输入口 ← 26 号阀出口
                ctrl: { x: A.x + A.w, y: A.y + A.h * 0.55 },  // 控制口 ← 117 上阀位左上输出
            };
            g.adRoller = { dx: 14, dy: A.h + 25, w: 10, h: 17, cx: cxA };
        }

        // 26 号阀（气控两位三通，横放）放在 118 号阀正下方；117 号阀竖放在 26 下方 40 px
        {
            const cx118 = g.distributor.x + g.distributor.w / 2;        // 118 基准中心 x = 1037
            const y118 = g.distributor.y + g.distributor.h;             // 118 下边缘 = 96
            g.v26 = { x: 1020, y: y118 + 20, w: 65, h: 22 };   // 整体左移 50（左格左上接口对准 118 右阀位下边中间）
            // 118 号阀「左阀位 · 下边中间输出接口」→ 垂直向下 → 26 号阀左阀位左上输入接口
            {
                const W1 = g.distributor.w / 2;
                const x118 = (g.distributor.x + g.distributor.w / 2) + W1 / 2;   // **右阀位**下边中心（118 默认工作在右阀位）
                g.pipe118to26 = [x118, y118, x118, g.v26.y];
            }
            g.v117 = { x: 1074, y: g.v26.y + g.v26.h + 50, w: 26, h: 65 };   // 右移 20、下移 10
        }

        // 23 → 25 管路的**中点**向右引出 → 117 号阀下方 → 向上接其下端气路接口
        if (g.pipe23to25 && g.v117) {
            const yMid = (g.pipe23to25[1] + g.pipe23to25[3]) / 2;      // 竖管中点
            const x117 = g.v117.x + g.v117.w / 2;
            const yPilot = g.v117.y + g.v117.h + 13;                   // 先导口下缘中心
            g.pipe23to117 = [g.pipe23to25[0], yMid, x117, yMid, x117, yPilot];
        }

        // 26 号阀左阀位左下输出接口 → 下 20 → 右 7 → 下 → 越过 117 右缘 → 向左引入其**上阀位右下接口**
        if (g.v26 && g.v117) {
            const xOut = g.v26.x + (g.v26.w / 2) / 3;          // 左格下边 1/3（箭头起点）
            const yOut = g.v26.y + g.v26.h;
            const xr = g.v117.x + g.v117.w;                    // 117 右边缘
            const yIn = g.v117.y + g.v117.h / 2 - 10;          // 117 上阀位右下接口
            // 26 出口 → 向下接入空气分配器输入口（固定，不随阀位移动）
            g.pipe26toAD = [
                xOut, yOut,
                xOut, g.adPorts.inp.y,
                g.adPorts.inp.x, g.adPorts.inp.y,
            ];
            // 26 出口 → 下 10 → 向右 → 接入 117 上阀位右下接口（恢复）
            g.pipe26to117 = [
                xOut, yOut,
                xOut, yOut + 10,
                xr + 20, yOut + 10,
                xr + 20, yIn,
                xr, yIn,
            ];
        }

        // 84 的复制件：86 / 88 / 90（向右各 120 px）；85 的复制件：87 / 89 / 91
        [['v86', 120], ['v88', 240], ['v90', 360]].forEach(([k, dx]) => {
            g[k] = { x: g.v84.x + dx, y: g.v84.y, w: g.v84.w, h: g.v84.h };
        });
        [['v87', 120], ['v89', 240], ['v91', 360]].forEach(([k, dx]) => {
            g[k] = { x: g.sv.x + dx, y: g.sv.y, w: g.sv.w, h: g.sv.h };
        });

        // ── 主起动阀「工作 / 阻塞」按键与指示灯 ──
        g.workKey = { x: 1370, y: 15, w: 30, h: 18 };    // 工作（上移 7）
        g.blockKey = { x: 1424, y: 15, w: 30, h: 18 };   // 阻塞（上移 7）

        // ── 1 号气缸起动阀的两个接管点（只记录坐标，图上不画管；接管时接到这两点）──
        //   ctrl：控制空气入口（执行活塞上方矩形的**右壁**中部，管从右侧接入）
        //   air ：起动空气入口（拱形缸体**左下**，管从左侧接入）
        {
            // ⚠ 该阀在 _cylStartValve() 里按 K = 2/3 整体缩放绘制，下面的量都乘 K
            const K1 = 2 / 3;
            const cx1 = g.cv1.x + 118 * K1;                   // 缩放后的阀体中心 x
            const HW1 = (((76 * 2) / 3 - 6) / 2) * K1;        // 缩放后顶部矩形半宽
            const AR1 = ((44 * 2) / 3) * K1;                  // 缩放后拱形半径
            g.cv1Port = {
                ctrl: { x: cx1 + HW1, y: g.cv1.y + 84 * K1 },
                air: { x: cx1 - AR1, y: g.cv1.y + 155 * K1 },
            };
            // 交互（点击 / 指示箭头）范围：只罩住阀体本身（顶部矩形 + 拱形缸体 + 工字底条）
            g.cv1Hit = {
                x: cx1 - AR1 - 6, y: g.cv1.y + 70 * K1 - 6,
                w: AR1 * 2 + 12, h: 100 * K1 + 12,
            };
        }

        // ── 控制气源信号（蓝色小圆 + 方框编号）──
        //  27 号阀右格下边中部入口（0.75w）下方 30 px 处：0.7 MPa 控制气源信号「0」
        {
            const ix = g.v5a.x + g.v5a.w * 0.75;
            const iy = g.v5a.y + g.v5a.h;
            g.airSig27 = { inX: ix, inY: iy, cx: ix, cy: iy + 30, r: 5, code: '0' };
        }

        // ── 各器件名称标注（x / y / w，居中对齐）──
        g.label = {
            // 手动截止阀 / 单向阀 / 调压阀的标注已删除
            mainValve: { x: g.msvC.x - 70, y: 3, w: 140 },   // 上移 15
            slowValve: { x: g.stvC.x - 59, y: g.stvC.y - g.stvC.r - 17, w: 110 },   // 辅起动阀（标注在阀体上方）
            workKey: { x: g.workKey.x - 6, y: 2, w: 46 },
            blockKey: { x: g.blockKey.x - 6, y: 2, w: 46 },
            // 空气分配器 = 118 号阀：圆圈 + 编号（放在阀体左下方）
            distributorNo: { cx: g.distributor.x + g.distributor.w + 53, cy: g.distributor.y + g.distributor.h / 2, r: 13, text: '118' },   // 阀体右侧（再右移 15）
            v26No: { cx: g.v26.x + g.v26.w + 41, cy: g.v26.y + g.v26.h / 2 - 12, r: 13, text: '26' },   // 气控接口右侧（上移 12）
            v117No: { cx: g.v117.x + g.v117.w + 18, cy: g.v117.y + g.v117.h / 2 + 15, r: 13, text: '117' },   // 下移 15
            // 慢转电磁阀 = 28 号阀：左上角一个圆圈 + 粗体编号（与 27 号阀同款）
            slowSolenoidNo: { cx: g.cvalBox.x + g.cvalBox.w + 17, cy: g.cvalBox.y - 11, r: 13, text: '28' },
            orValve: { x: g.sv.x - 14, y: g.sv.y - 24, w: 60 },
            v85No: { cx: g.sv.x - 16, cy: g.sv.y + 10, r: 13, text: '85' },   // 阀体左侧
            // 起动控制阀：一个圆圈 + 粗体编号（代表 27 号阀）
            startCtrlNo: { cx: g.v5a.x + 7, cy: g.v5a.y - 27, r: 13, text: '27' },
            // 100 号阀（慢转控制阀）：圆圈 + 编号（放在阀体右上外方）
            slowCtrlNo: { cx: g.v5b.pivot.x + g.v5b.h / 2 + 22, cy: g.v5b.pivot.y - 34, r: 13, text: '100' },
            v80No: { cx: g.v80.pivot.x + g.v80.h / 2 + 22, cy: g.v80.pivot.y - 34, r: 13, text: '80' },
            v105No: { cx: g.v105.pivot.x + g.v105.h / 2 + 22, cy: g.v105.pivot.y - 34, r: 13, text: '105' },
            // 101 号阀（盘车机上方的机械两位三通阀）：圆圈 + 编号
            mechValveNo: { cx: g.mechValveUp.x - 18, cy: g.mechValveUp.y + 2, r: 13, text: '101' },   // 左侧（右边被 102 占位）
            v102No: { cx: g.v102.x - 18, cy: g.v102.y + 2, r: 13, text: '102' },   // 左上角
            v63No: { cx: g.v63.x + g.v63.w + 16, cy: g.v63.y + 10, r: 13, text: '63' },
            v103No: { cx: g.sv103.x - 18, cy: g.sv103.y + 10, r: 13, text: '103' },   // 左侧
            v104No: { cx: g.throttle104.x + 19, cy: g.throttle104.y - 22, r: 13, text: '104' },   // 阀体上方，再右移 15
            v25No: { cx: g.v25.x - 23, cy: g.v25.y + 32, r: 13, text: '25' },   // 左移 5、下移 30
            v38No: { cx: g.v38.x - 16, cy: g.v38.y + g.v38.h - 6, r: 13, text: '38' },   // 阀体左下角
            v33No: { cx: g.v33.x - 16, cy: g.v33.y + g.v33.h - 6, r: 13, text: '33' },   // 阀体左下角（同 38）
            v115No: { cx: g.mechValve.x - 16, cy: g.mechValve.y + g.mechValve.h + 18, r: 13, text: '115' },   // 阀体左下角外侧（下移 8）
            v84No: { cx: g.v84.x - 46, cy: g.v84.y - 28, r: 13, text: '84' },   // 再左移 20、上移 10
            v86No: { cx: g.v86.x - 46, cy: g.v86.y - 28, r: 13, text: '86' },
            v88No: { cx: g.v88.x - 46, cy: g.v88.y - 28, r: 13, text: '88' },
            v90No: { cx: g.v90.x - 46, cy: g.v90.y - 28, r: 13, text: '90' },
            v87No: { cx: g.v87.x - 16, cy: g.v87.y + 10, r: 13, text: '87' },
            v89No: { cx: g.v89.x - 16, cy: g.v89.y + 10, r: 13, text: '89' },
            v91No: { cx: g.v91.x - 16, cy: g.v91.y + 10, r: 13, text: '91' },
            v23No: { cx: g.sv23.x + g.sv23.w / 2 - g.sv23.h / 2 - 24, cy: g.sv23.y + g.sv23.h / 2 - g.sv23.w / 2 - 8, r: 13, text: '23' },   // 横置阀体的左上角、再左移 10
            v31No: { cx: g.sv31.x + g.sv31.w / 2, cy: g.sv31.y + g.sv31.h / 2 + 22, r: 13, text: '31' },   // 阀体下方
            // 控制气源阀的标注已删除
            turningGear: { x: g.tg.x, y: g.tg.y + 3, w: g.tg.w },   // 上移 3
        };

        this._geo = g;
        return g;
    }

    _pipe(s, pts, w = 6, color = C_PIPE, airKey = null) {
        const node = _line({ points: pts, stroke: color, strokeWidth: w, lineCap: 'round', lineJoin: 'round' });
        s.add(node);
        if (airKey) {
            this._pipes = this._pipes || [];
            this._pipes.push({ node, key: airKey, color });
        }
        return node;
    }

    /**
     * 各管段是否有气（用于「有气＝原色 / 无气＝灰」）
     *   airMain  起动空气（主空气瓶出口阀之后）
     *   ctrlUp / ctrlUp2  气源链（截止阀前 / 阀后）
     *   ctrl     控制空气总管（减压 + 单向 + 截止阀之后）
     *   ctrlB    控制气源阀 b 之后
     *   mech     盘车机机械两位三通阀之后
     *   startCmd 起动指令（模型：起动中 / 主起动阀开启）
     *   abC      慢转电磁阀 C 有输出
     *   airAfter 主起动阀 / 慢转起动阀任一只导通后的顶部主管
     *   slowOut  慢转起动阀自身出口
     *   mv2aOut  空气分配器出口
     *   v27In    27 号阀入口（常供 0.7 MPa 控制气源「0」）
     *   v27L     27 号阀**左上出口**有气（入口有气 且 工作于左位）
     *   v27R     27 号阀**右上出口**有气（入口有气 且 工作于右位）
     *   v28Out   28 号阀**左上出口**有气（27 号阀左上出口有气 且 28 号阀在直通位）
     */
    _airTest(key) {
        const M = this.model || {};
        const v = this._valves;
        const C = (this._mv3Parts || {}).abc2;
        // 起动空气（3 MPa）：只由右上角的「起动空气气源模块」决定，默认无气
        const startAir = this._airSupply === true;
        // 控制空气（0.7 MPa）：来自图外气源（「0」号标记），与起动空气相互独立、常通
        const ctrlIn = this._mainAirValve !== false && (v ? v.vin !== false : true);
        switch (key) {
            case 'airMain': return startAir;
            case 'ctrlUp': return startAir;
            case 'ctrlUp2': return startAir;
            case 'ctrl': return ctrlIn;
            case 'ctrlB':
                // 控制气源阀已删除 ⇒ 控制空气常通
                return ctrlIn;
            case 'mech': return this._airTest('ctrlB') && !this._mechShift;
            case 'abC': return this._airTest('mech') && !!(C && C.shift);
            case 'startCmd': return this._airTest('mech') && !!(M.starting || M.mainStartValveOpen);
            case 'airAfter': {
                const Pm = this._svParts && this._svParts.msv;
                const Ps = this._svParts && this._svParts.stv;
                const mOn = Pm ? Pm.pos > 0.98 : !!M.mainStartValveOpen;
                const sOn = Ps ? Ps.pos > 0.98 : false;
                // 活塞到右端 ⇒ 入口与出口相通：入口（起动空气主管）有气，出口就有气
                return this._airTest('airMain') && (mOn || sOn);
            }
            case 'slowOut': {
                const P = this._svParts && this._svParts.stv;
                return this._airTest('airMain') && !!P && P.pos > 0.98;
            }
            case 'mv2aOut':
                return this._airTest('airAfter')
                    && !(this._mv2Parts && this._mv2Parts.mv2a && this._mv2Parts.mv2a.shift);
            // ── 27 号阀（起动控制阀）工作逻辑 ──
            //   入口有气（「0」＝常供 0.7 MPa 控制气源）：
            //     · 右位（V5A = false）→ 右上出口通入口（右上出口有气）、左上出口泄气；
            //     · 左位（V5A = true） → 左上出口通入口（左上出口有气）、右上出口泄气。
            // 100 号阀：入口（0 号气源）有气时 —— 上位 → 右上出口有气；下位 → 右下出口有气
            case 'v100UpOut': return !!(this._v5State && this._v5State.V5B);
            case 'v100LowOut': return !(this._v5State && this._v5State.V5B);
            // 101 号阀：入口有气时 —— 上位 → 出口有气；下位 → 出口泄气
            case 'v101Out': return this._airTest('v100UpOut') && !!(this._mechSt && this._mechSt.v101.up);
            case 'v102Out': return this._airTest('v100UpOut') && !!(this._mechSt && this._mechSt.v102.up);
            // 102 底部气路控制口：由 101→103 管的中间分支供气
            case 'v102Pilot': return this._airTest('v101Out');
            // 23 号阀（或门阀）上端输出：**左边或右边**输入接口有气 ⇒ 输出有气
            case 'v23Out': return this._airTest('v103Out') || this._airTest('v38Out');
            // 38 号阀出口：在上位时左上出口通、有气
            // 38 号阀：右边输入接口有气 + 下端控制口有气（工作于下位）⇒ 输出有气；否则没气
            case 'v38In': return true;                        // 右边输入接口：接 0 号控制气源（常供）
            case 'v38Out': return this._airTest('v38In') && !(this._mechSt && this._mechSt.v38.up);
            // 38 下端先导口：与 25 同一套逻辑 —— **目前该接口尚未接管路 ⇒ 无气 ⇒ 弹簧保持上位**
            //   （若以后要把 0 号气源的支路接到 38 下端先导口，只要把下面的 false 改为对应支路的气路键即可）
            // 84 号阀右阀位右上输出（输入为 80 号阀来的控制气）
            // 80 号阀：输入管路有气 + 工作于下位（V80 = false）⇒ 连到 84 的管道有气；否则没气
            case 'v80Out': return this._airTest('v100LowOut') && !this._v5State.V80;
            case 'v84Out': return this._airTest('v80Out') && !!(this._mv3Parts && this._mv3Parts.v84 && this._mv3Parts.v84.shift);
            // 86 / 88 / 90：与 84 同一套逻辑（输入有气 + 右阀位）
            case 'v86Out': return this._airTest('v80Out') && !!(this._mv3Parts && this._mv3Parts.v86 && this._mv3Parts.v86.shift);
            case 'v88Out': return this._airTest('v80Out') && !!(this._mv3Parts && this._mv3Parts.v88 && this._mv3Parts.v88.shift);
            case 'v90Out': return this._airTest('v80Out') && !!(this._mv3Parts && this._mv3Parts.v90 && this._mv3Parts.v90.shift);
            // 87 / 89 / 91：与 85 同一套（双座止回阀 / 或门）
            case 'v87Out': return this._airTest('v86Out') || this._airTest('abC');
            case 'v89Out': return this._airTest('v88Out') || this._airTest('abC');
            case 'v91Out': return this._airTest('v90Out') || this._airTest('abC');
            // 38 号阀下端气动控制口：接 85 号阀输出（或门：84 输出 或 慢转电磁阀 C）
            case 'v38PilotIn': return this._airTest('v84Out') || this._airTest('abC');
            case 'v38Pilot': return this._airTest('v38PilotIn');
            // 33 号阀：右边（右下接口）＝输入，左上出口＝输出
            //   · 下位：输入有气 ⇒ 输出立即有气
            //   · 上位：输出经单向节流阀泄放，保持 3 s 后失气（_t33 计时）
            case 'v33In': return this._airTest('v115Out');
            case 'v33Out': {
                const s33 = this._mechSt && this._mechSt.v33;
                if (!s33) return false;
                if (!s33.up) return this._airTest('v33In');
                return (this._t33 || 0) > 0;
            }
            // 泄放管只在「上位且正在泄放」时有气
            case 'v33Vent': {
                const s33 = this._mechSt && this._mechSt.v33;
                return !!(s33 && s33.up) && (this._t33 || 0) > 0;
            }
            // 31 号阀（或门阀）上端输出：仅左入口接管 ⇒ 与 101 号阀出口同压
            case 'v31Out': return this._airTest('v101Out');
            // 115 号阀：左阀位（盘车机脱开＝直通位）时右上输出接口有气；合上盘车机即切断
            case 'v115In': return true;                       // 115 右下接口的 0 号控制气源（常供）
            case 'v115Out': return !this._mechShift;
            case 'v26PilotIn': return this._airTest('v33Out');   // 接 33 号阀输出（经单向节流阀延时泄放）
            // 26 号阀：左上输入（来自 118）、左下输出（去 117）
            case 'v26In': return this._airTest('mv2aOut');
            // 26 号阀：上边输入有气 + 右边控制口有气（工作在右位）⇒ 输出有气
            case 'v26Out': return this._airTest('v26In') && !(this._mechSt && this._mechSt.v26 && this._mechSt.v26.up);
            case 'v26Pilot': return this._airTest('v26PilotIn');
            case 'v117PilotIn': return this._airTest('v23Out');   // 接 23 → 25 管路（23 号阀输出）
            // 117 号阀上阀位左上输出接口（→ 空气分配器控制口）
            // 117 号阀：输入口有气 + 下端先导有气（工作于下位）⇒ 输出有气；其它情况没气
            case 'v117Out': return this._airTest('v26Out') && this._airTest('v117Pilot');
            // 空气分配器输出：控制口有气 + 输入口有气时，4 s 周期内 1 s 有气（脉冲分配）
            case 'adOut': return !!this._adOut;
            case 'v117Pilot': return this._airTest('v117PilotIn');
            case 'v33PilotIn': return this._airTest('v31Out');
            case 'v33Pilot': return this._airTest('v33PilotIn');
            // 103 号阀（或门阀）出口：101 / 102 任一路有气即有气
            case 'v103Out': return this._airTest('v101Out') || this._airTest('v102Out');
            // 104 号阀出口：入口有气 → 立刻有气；入口失气 → 保持 3 s 后失气
            case 'v104Out': return this._airTest('v103Out') || (this._t104 || 0) > 0;
            case 'v27In': return true;
            case 'v27L': return !!(this._v5State && this._v5State.V5A);
            case 'v27R': return !(this._v5State && this._v5State.V5A);
            // 28 号阀：右格＝直通（默认位），左格＝卸放（切换后）
            case 'v28Out': return this._airTest('v27L') && !(C && C.shift);
            default: return true;
        }
    }

    _syncPipes() {
        const GREY = '#c3ccd4';
        (this._pipes || []).forEach((it) => {
            const has = this._airTest(it.key);
            const c = has ? it.color : GREY;
            it.node.stroke(c);
            if (it.alsoFill) it.node.fill(c);
        });
    }
    _cap(s, x, y, w, t, size, color) {
        s.add(_text({ x, y, width: w, align: 'center', fontSize: size || 14, fill: color || '#10222b', text: t }));
    }
    /**
     * 控制气源信号标记（可复用）
     *  · 蓝色填充小圆（r = 5）—— 圆心即气源接点，出气向上
     *  · 圆右侧一个方框，框内为信号编号：「0」＝ 0.7 MPa 控制气源信号
     *  凡带此标注的蓝色小圆，一律代表「提供 0.7 MPa 的控制气源信号」。
     */
    _airSource(s, cx, cy, code = '0', r = 5, boxPos = 'right') {
        s.add(_circle({ x: cx, y: cy, radius: r, fill: C_AIR_ON, stroke: '#1d6fb8', strokeWidth: 1.3 }));
        const bw = 15, bh = 15;
        const bx = boxPos === 'top' ? cx - bw / 2 : cx + r + 5;
        const by = boxPos === 'top' ? cy - r - 5 - bh : cy - bh / 2;
        s.add(_rect({ x: bx, y: by, width: bw, height: bh, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.4 }));
        s.add(_text({
            x: bx, y: by + 2.5, width: bw, align: 'center',
            fontSize: 11.5, fontStyle: 'bold', fill: '#10222b', text: String(code),
        }));
        return { cx, cy, r, topX: cx, topY: cy - r };
    }
    /**
     * 阀号标注（统一格式，参考 27 / 28 号阀）
     *  · 白底圆圈（默认 r = 13、描边 1.6）+ 居中粗体数字
     *  · 两位数字用 15 px、三位及以上自动缩到 12 px（保证不出圈）
     */
    _valveNo(s, B) {
        const r = B.r || 13;
        const txt = String(B.text);
        const fs2 = txt.length > 2 ? 12 : 15;
        s.add(_circle({ x: B.cx, y: B.cy, radius: r, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.6 }));
        s.add(_text({
            x: B.cx - r, y: B.cy - fs2 * 0.63, width: r * 2, align: 'center',
            fontSize: fs2, fontStyle: 'bold', fill: '#10222b', text: txt,
        }));
    }
    _valBox(s, b, label, key) {
        s.add(_rect({ x: b.x, y: b.y, width: b.w, height: b.h, fill: '#dfe1e6', stroke: '#b9bcc6', strokeWidth: 1.6, cornerRadius: 8 }));
        // 标签区高度随框高自适应，避免小尺寸时数值条溢出
        const lh = Math.min(26, Math.max(17, b.h * 0.34));
        s.add(_text({
            x: b.x + 6, y: b.y + (lh - 16) / 2, width: b.w - 12,
            align: 'center', fontSize: 15, fill: '#39404f', text: label,
        }));
        const bh = b.h - lh - 6;
        s.add(_rect({ x: b.x + 8, y: b.y + lh, width: b.w - 16, height: bh, fill: C_VALBAR, stroke: '#2c3c7d', strokeWidth: 1.2, cornerRadius: 5 }));
        const fs = Math.min(18, Math.max(13, bh - 10));
        const t = _text({
            x: b.x + 10, y: b.y + lh + (bh - fs * 1.15) / 2, width: b.w - 20,
            align: 'center', fontSize: fs, fontStyle: 'bold', fill: '#ffffff', text: '—',
        });
        this._dynamicGroup.add(t);
        this._val = this._val || {};
        this._val[key] = t;
    }
    /**
     * 在 box { x, y, w, h } 内、以基准尺寸 bw × bh 等比缩放绘制（居中），返回可绘制的组。
     * 固定尺寸画法的阀件（如手动截止阀）用它支持 w/h 调整大小。
     */
    _valveGroup(g, box, bw, bh) {
        const K = Math.min(box.w / bw, box.h / bh);
        const grp = new Konva.Group({
            x: box.x + box.w / 2, y: box.y + box.h / 2,
            scaleX: K, scaleY: K, listening: false,
        });
        g.add(grp);
        return grp;
    }
    _valveMan(cx, cy, angAxis = 270, angHandle = angAxis + 90, id = null, host = null) {
        const d = host || this._dynamicGroup;       // 变色节点必须在动态层（静态层已烘焙）
        const mk = (ang) => {
            const n = _line({
                points: triPts(cx, cy, ang), closed: true,
                fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.9, lineJoin: 'round',
            });
            d.add(n);
            return n;
        };
        const a = mk(angAxis);
        const b = mk(angAxis + 180);
        // 阀杆
        const rad = angHandle * Math.PI / 180;
        const ux = Math.cos(rad), uy = Math.sin(rad);
        const ex = cx + ux * (TRI_B + 9), ey = cy + uy * (TRI_B + 9);
        d.add(_line({ points: [cx, cy, ex, ey], stroke: C_EDGE, strokeWidth: 1.9 }));
        // 手轮（垂直短棒）
        const px = -uy, py = ux;
        d.add(_line({
            points: [ex + px * 6, ey + py * 6, ex - px * 6, ey - py * 6],
            stroke: C_EDGE, strokeWidth: 2.4,
        }));
        if (id) { this._vv = this._vv || {}; this._vv[id] = { a, b }; }
    }
    _syncValves() {
        Object.keys(this._vv || {}).forEach((id) => {
            const open = this._valves[id] !== false;
            const col = open ? C_OPEN : '#ffffff';
            this._vv[id].a.fill(col);
            this._vv[id].b.fill(col);
        });
    }

    /** 手动切换截止阀（公开方法，工作流可直接调用） */
    toggleValve(id) {
        const NAMES = { vin: '手动截止阀（控制空气）' };
        if (!this._valves || !(id in this._valves)) return false;
        this._valves[id] = !this._valves[id];
        this._syncValves();
        this._syncPipes();
        this._tip(`${NAMES[id] || id}：${this._valves[id] ? '导通' : '关闭'}（点击切换）`);
        this._redraw();
        return this._valves[id];
    }

    _threeWayManual(cx, cy, W = 52, H = 42, rot = 0, key = 'a', opt = {}) {
        const { swap = false, coil = false, spring = false, initShift = false, fillOnLeft = false, flipCS = false, upShift = false, slowCells = false } = opt;
        const rad = (rot * Math.PI) / 180;
        const k = (3 * W) / 4;
        const outer = new Konva.Group({
            x: cx - k * Math.cos(rad),
            y: cy - k * Math.sin(rad),
            rotation: rot,
            listening: false,
        });
        this._dynamicGroup.add(outer);
        const g = new Konva.Group();
        outer.add(g);

        this._mv3Parts = this._mv3Parts || {};
        this._mv3Parts[key] = { outer, g, W, H, cx, cy, rot, shift: initShift, fillOnLeft, flipCS, upShift };

        const cellL = _rect({ x: -W, y: -H / 2, width: W, height: H, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 });
        const cellR = _rect({ x: 0, y: -H / 2, width: W, height: H, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 });
        g.add(cellL); g.add(cellR);
        this._mv3Parts[key].cells = { left: cellL, right: cellR };

        // 两格内容：默认「左＝卸放 / 右＝直通」；swap 时两块图形整体平移 W 互换
        // slowCells = true 时按「慢转电磁阀」专用画法：
        //   左格 = 左侧向下箭头 + 右下角 T 型截止符 + 左下出口外的三角形
        //   右格 = 左下 T 型截止阀 + 右下 → 左上 的斜箭头
        const reliefBase = swap ? 0 : -W;
        const throughBase = swap ? -W : 0;

        if (opt && opt.cells84) {
            // 84 号阀专用符号：
            //   左阀位：左下 → 右上 带箭头直线（无三角）+ 右下 T 型截止接口
            //   右阀位：左下 T 型接口 + 右上 → 右下 带箭头直线 + 右上外面三角
            const E = C_EDGE;
            const arr = (ax0, ay0, ax1, ay1) => {
                g.add(_line({ points: [ax0, ay0, ax1, ay1], stroke: E, strokeWidth: 1.8 }));
                const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
                const hl = 6, hw = 3.2;
                const hx = ax1 - hl * Math.cos(ang), hy = ay1 - hl * Math.sin(ang);
                const nx = -Math.sin(ang), ny = Math.cos(ang);
                g.add(_line({ points: [hx + nx * hw, hy + ny * hw, ax1, ay1, hx - nx * hw, hy - ny * hw], stroke: E, strokeWidth: 1.8, lineJoin: 'round' }));
            };
            const tee = (bx) => {                      // 封住下边接口的 T 型
                g.add(_line({ points: [bx - 6, H / 2 - 7, bx + 6, H / 2 - 7], stroke: E, strokeWidth: 1.9 }));
                g.add(_line({ points: [bx, H / 2 - 7, bx, H / 2], stroke: E, strokeWidth: 1.9 }));
            };
            // 左格（左阀位）：下边缘 1/3 → 上边缘 2/3
            arr(-W + W / 3, H / 2, -W + (W * 2) / 3, -H / 2);
            tee(-7);
            // 右格（右阀位）
            tee(7);
            arr(W - 4, -H / 2 + 1, W - 4, H / 2 - 1);
            // 右上外面三角（通大气）
            g.add(_line({
                points: [W, -9, W, -1, W + 7, -5],
                closed: true, fill: '#ffffff', stroke: E, strokeWidth: 1.8,
            }));
        } else if (slowCells) {
            // ── 左格：向下箭头（左） + 右下角 T 型截止符 + 左下出口外三角形 ──
            {
                const xa = -W + W * 0.28;                        // 左侧向下的竖直箭头
                g.add(_line({ points: [xa, -H / 2, xa, H / 2], stroke: C_EDGE, strokeWidth: 2 }));
                g.add(_line({
                    points: [xa - W * 0.11, H / 2 - H * 0.16, xa, H / 2, xa + W * 0.11, H / 2 - H * 0.16],
                    stroke: C_EDGE, strokeWidth: 2, lineJoin: 'round',
                }));
                const tx = -W + W * 0.80, tyBar = H / 2 - H * 0.30;   // 右下角 T 型截止符
                g.add(_line({ points: [tx - W * 0.16, tyBar, tx + W * 0.16, tyBar], stroke: C_EDGE, strokeWidth: 2 }));
                g.add(_line({ points: [tx, tyBar, tx, H / 2], stroke: C_EDGE, strokeWidth: 2 }));
                const vx = -W + W * 0.28, vb = W * 0.30;               // 左下出口外的等边三角形
                g.add(_line({
                    points: [vx - vb / 2, H / 2, vx + vb / 2, H / 2, vx, H / 2 + vb * (Math.sqrt(3) / 2)],
                    closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
                }));
            }
            // ── 右格：左下 T 型截止阀 + 右下 → 左上 斜箭头 ──
            {
                const tx = W * 0.22, tyBar = H / 2 - H * 0.30;
                g.add(_line({ points: [tx - W * 0.16, tyBar, tx + W * 0.16, tyBar], stroke: C_EDGE, strokeWidth: 2 }));
                g.add(_line({ points: [tx, tyBar, tx, H / 2], stroke: C_EDGE, strokeWidth: 2 }));
                const ax = W * 0.86, ay = H / 2, bx = W * 0.22, by = -H / 2;
                g.add(_line({ points: [ax, ay, bx, by], stroke: C_EDGE, strokeWidth: 1.8 }));
                {
                    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
                    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
                    const head = Math.min(11, len * 0.35), half = 5;
                    const hx = bx - ux * head, hy = by - uy * head;
                    g.add(_line({
                        points: [hx + nx * half, hy + ny * half, bx, by, hx - nx * half, hy - ny * half],
                        stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
                    }));
                }
            }
        } else {
            // 两格内容：默认「左＝卸放 / 右＝直通」；swap 时两块图形整体平移 W 互换
            const reliefBase = swap ? 0 : -W;
            const throughBase = swap ? -W : 0;

            // 卸放格：斜箭头（格内上边 3/4 → 下边 1/4）+ T 形阀座（3/4）+ ▽（1/4 下方）
            {
                const L2 = reliefBase + (W * 3) / 4;
                const L1 = reliefBase + W / 4;
                const ax = L2, ay = -H / 2, tx = L1, ty = H / 2;
                const vx = tx - ax, vy = ty - ay;
                const vlen = Math.hypot(vx, vy) || 1;
                const ux = vx / vlen, uy = vy / vlen;
                const head = 11, halfW = 5;
                const hx = tx - ux * head, hy = ty - uy * head;
                const nx = -uy, ny = ux;
                g.add(_line({ points: [ax, ay, tx, ty], stroke: C_EDGE, strokeWidth: 1.8 }));
                g.add(_line({
                    points: [hx + nx * halfW, hy + ny * halfW, tx, ty, hx - nx * halfW, hy - ny * halfW],
                    stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
                }));
                const tw = W * 0.11, ty2 = H * 0.04 + 7;
                g.add(_line({ points: [L2, ty2, L2, H / 2], stroke: C_EDGE, strokeWidth: 1.8 }));
                g.add(_line({ points: [L2 - tw, ty2, L2 + tw, ty2], stroke: C_EDGE, strokeWidth: 1.8 }));
                g.add(_line({
                    // 等边三角形：底边（贴阀体边缘）即边长，高 = 边长 × √3 / 2
                    points: [L1 - W * 0.15, H / 2, L1 + W * 0.15, H / 2, L1, H / 2 + W * 0.3 * (Math.sqrt(3) / 2)],
                    closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
                }));
            }

            // 直通格：3/4 处竖直箭头，上下顶到边缘
            {
                const R2 = throughBase + (W * 3) / 4;
                g.add(_line({ points: [R2, H / 2, R2, -H / 2], stroke: C_EDGE, strokeWidth: 2 }));
                g.add(_line({
                    points: [R2 - W * 0.11, -H / 2 + H * 0.18, R2, -H / 2, R2 + W * 0.11, -H / 2 + H * 0.18],
                    stroke: C_EDGE, strokeWidth: 2, lineJoin: 'round',
                }));
            }
        }

        // 左端：线圈（opt.coil）或手柄
        if (coil) {
            // 线圈直接与阀体接触（无短连线）；工作在上位（shift=true）时通电 → 红色填充
            // 线圈为正方形：边长 = 阀体对应边长（H）的 3/5
            const side = (H * 3) / 5;
            const cw = side, ch = side;
            const ox = flipCS ? W : -W - cw;            // flipCS：线圈放到另一端（旋转后在下方）
            const cr = _rect({
                x: ox, y: -ch / 2, width: cw, height: ch,
                fill: initShift ? '#e53935' : '#ffffff', stroke: C_EDGE, strokeWidth: 2,
            });
            g.add(cr);
            g.add(_line({ points: [ox, -ch / 2, ox + cw, ch / 2], stroke: C_EDGE, strokeWidth: 1.8 }));
            this._mv3Parts[key].coil = cr;
        } else {
            const hg = new Konva.Group({ listening: false });
            g.add(hg);
            this._mv3Parts[key].handle = hg;
            this._paintHandle(key);
        }

        // 右端：弹簧（opt.spring）——切换阀位时压缩
        if (spring) {
            const s0 = flipCS ? -W : W;                 // flipCS：弹簧放到另一端（旋转后在上方）
            const sl = initShift ? 14 : 27;
            const sp = _line({
                points: this._springPts(s0, flipCS ? -sl : sl),
                stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round',
            });
            g.add(sp);
            this._mv3Parts[key].spring = sp;
        }

        return outer;
    }
    _mech3Way() {
        const G = this._geo;
        const g = this._mvGroup;
        if (!g) return;
        g.destroyChildren();
        // ① 盘车机左侧：联锁机械两位三通阀（蓝色推杆顶住盘车机）
        this._mech3WaySymbol(g, G.mechValve, {
            shifted: !!this._mechShift, rod: true, rodTo: G.tg.x,
        });
        // 0 号气源 → 115 右下接口：115 换阀位时接口随阀体横向平移
        if (this._pipe115src && G.v115In) {
            // 接口按「左阀位」固定（阀位切换只改内部通路，接管位置不动）
            this._pipe115src.points([G.v115In.cx, G.v115In.inY + 20, G.v115In.cx, G.v115In.inY]);
        }

        // 26 号阀左移一格时：气控口下降管水平段伸长、输出管起点跟随
        if (G.v26 && G.v26Pipes) {
            const dx26 = (this._mechSt && this._mechSt.v26 && this._mechSt.v26.up) ? 0 : -(G.v26.w / 2);
            const P26 = G.v26Pipes;
            if (this._pipe26pilot) {
                this._pipe26pilot.points([P26.xr + dx26, P26.ya, P26.xd, P26.ya, P26.xd, P26.yEnd]);
            }
        }

        // 23 → 117 的下端先导管：117 在下位（shiftUp 的阀体上移一格）时管子同步伸长
        if (this._pipe23to117 && G.pipe23to117 && G.v117) {
            const up117 = !!(this._mechSt && this._mechSt.v117 && this._mechSt.v117.up);
            const dy117 = up117 ? 0 : -G.v117.h / 2;
            const pts = G.pipe23to117.slice();
            pts[pts.length - 1] = G.pipe23to117[G.pipe23to117.length - 1] + dy117;
            this._pipe23to117.points(pts);
        }

        // 85 → 38 的控制气管：38 在下位（阀体上移一格）时管子同步伸长
        if (this._pipe85to38 && G.pipe85to38 && G.v38) {
            const up38 = !!(this._mechSt && this._mechSt.v38 && this._mechSt.v38.up);
            const dy38 = up38 ? 0 : -G.v38.h / 2;
            const q = G.pipe85to38.slice();
            q[q.length - 1] = G.pipe85to38[G.pipe85to38.length - 1] + dy38;
            this._pipe85to38.points(q);
        }

        // 连到 84 的管路固定（不随阀位移动）

        // 26 号阀（专用横向符号）
        if (G.v26) {
            const s26 = (this._mechSt && this._mechSt.v26) || { up: true };
            this._v26(g, G.v26, s26.up, this._airTest('v26Pilot'));
        }

        // 115 → 33 的管路：115 换阀位（阀体平移一格）、33 换阀位（上移一格）时两端同步跟随
        // 31 → 33 的先导管：33 在下位（shiftUp 的阀体上移一格）时管子同步伸长、先导口跟随
        if (this._pipe31to33 && G.v33Pilot && G.pipe31to33) {
            const up33 = !!(this._mechSt && this._mechSt.v33 && this._mechSt.v33.up);
            const dy33 = up33 ? 0 : -G.v33.h / 2;
            this._pipe31to33.points([
                G.pipe31to33[0], G.pipe31to33[1],
                G.pipe31to33[0], G.v33Pilot.y + dy33,
            ]);
        }

        // 102 的下端先导管：102 在上位（阀体下移一格）时管子同步缩短、先导口跟随
        if (this._pipe102pilot && G.v102Pilot && G.pipe102pilot) {
            const up102 = !!(this._mechSt && this._mechSt.v102 && this._mechSt.v102.up);
            const dy2 = up102 ? G.v102.h / 2 : 0;
            this._pipe102pilot.points([
                G.v102Pilot.x, G.pipe102pilot[1],
                G.v102Pilot.x, G.v102Pilot.y + dy2,
            ]);
        }

        // 23 → 25 的先导管：25 上移一个阀位时管子同步伸长/缩短
        if (this._pipe23to25 && G.v25Pilot && G.pipe23to25) {
            const upNow = !!(this._mechSt && this._mechSt.v25 && this._mechSt.v25.up);
            const dy = upNow ? 0 : -G.v25.h / 2;
            this._pipe23to25.points([
                G.v25Pilot.x, G.pipe23to25[1],
                G.v25Pilot.x, G.v25Pilot.y + dy,
            ]);
        }

        // ② 三只竖立两位三通阀（101 / 102 / 63）：专用画法 + 按钮式手柄
        MECH_VALS.forEach((v) => {
            const st = (this._mechSt && this._mechSt[v.key]) || {};
            // 每只阀的先导口按各自的 pilotKey 判气（原先都取 102 的先导气，导致 38 悬空也显示有气）
            const pilotOn = v.pilot && v.pilotKey ? this._airTest(v.pilotKey) : false;
            this._mechVert(g, G[v.geo], st.up, st.pressed, { ...v, pilotOn });
        });
    }

    /**
     * 机械控制的两位三通阀（盘车机联锁阀同款符号，标准画法）
     * @param box 阀体（两格）外框 { x, y, w, h }：单格宽 = w/2；弹簧在左、机械碰触柄在右（都在框外）
     *            —— 只给外框尺寸，内部按基准 104 × 42 等比缩放，改 w/h 即可整体调大小
     * @param opt { shifted, rod, rodTo }
     *            shifted＝另一工位（阀体沿 x 平移一格、弹簧压缩）；rod＝是否画蓝色推杆（仅盘车机联锁那只）
     */
    /**
     * 26 号阀：气控两位三通（横向两格，弹簧在左、气控口在右）
     *  · 左格（左阀位）：左上 T 型截止接口 + 右上三角（通大气）+ 左下 → 右上 斜箭头
     *  · 右格（右阀位）：左上 → 左下 竖直箭头（输出接口）
     */
    _v26(g, b, up, pilotOn) {
        const { x, y, w, h } = b;
        const half = w / 2;
        // 气控口有气（下位）⇒ 阀体整体**左移一个阀位**，气控口同步移动
        const dx = up ? 0 : -half;
        const L = x + dx, M = L + half, R = L + w;
        const ON = '#c8e6c9';
        // 两格（工作位绿）
        g.add(_rect({ x: L, y, width: half, height: h, fill: up ? ON : '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));
        g.add(_rect({ x: M, y, width: half, height: h, fill: up ? '#ffffff' : ON, stroke: C_EDGE, strokeWidth: 2 }));

        // ── 左格（左阀位）──
        {
            const tx = L + 10;                                       // 左上 T 型截止接口
            g.add(_line({ points: [tx - 5, y + 7, tx + 5, y + 7], stroke: C_EDGE, strokeWidth: 1.9 }));   // 横线缩短到 3/4
            g.add(_line({ points: [tx, y, tx, y + 7], stroke: C_EDGE, strokeWidth: 1.9 }));
            // 右上三角（通大气）
            g.add(_line({
                points: [M - 16, y, M - 6, y, M - 11, y - 9],
                closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
            }));
            // 左下 → 右上 斜箭头
            const wl = M - L;                              // 左格宽
            const ax = L + wl / 3, ay = y + h;             // 起点：下边缘 1/3 处
            const bx2 = L + (wl * 2) / 3, by2 = y;         // 终点：上边缘 2/3 处
            g.add(_line({ points: [ax, ay, bx2, by2], stroke: C_EDGE, strokeWidth: 1.8 }));
            const ang = Math.atan2(by2 - ay, bx2 - ax);
            const hl = 7, hw = 3.4;
            const hx = bx2 - hl * Math.cos(ang), hy = by2 - hl * Math.sin(ang);
            const nx = -Math.sin(ang), ny = Math.cos(ang);
            g.add(_line({
                points: [hx + nx * hw, hy + ny * hw, bx2, by2, hx - nx * hw, hy - ny * hw],
                stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
            }));
        }

        // ── 右格（右阀位）：左上 → 左下 竖直箭头（输出接口）──
        {
            const ax = M + 11;
            g.add(_line({ points: [ax, y, ax, y + h], stroke: C_EDGE, strokeWidth: 2 }));
            g.add(_line({
                points: [ax - 4, y + h - 8, ax, y + h, ax + 4, y + h - 8],
                stroke: C_EDGE, strokeWidth: 2, lineJoin: 'round',
            }));
        }

        // 左端回位弹簧
        {
            const nSeg = 6, len = 18, s0 = L - len;
            const pts = [s0, y + h / 2];
            for (let i = 1; i <= nSeg; i++) pts.push(s0 + (len * i) / nSeg, y + h / 2 + (i % 2 ? -7 : 7));
            g.add(_line({ points: pts, stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round' }));
        }

        // 右端气动控制口（矩形 + 朝内三角）：紧贴阀体右缘，底部向下接 27 号阀左侧先导管
        {
            const pw = 13, ph = 13, px0 = R, py0 = y + (h - ph) / 2;
            g.add(_rect({
                x: px0, y: py0, width: pw, height: ph,
                fill: pilotOn ? C_AIR_ON : '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
            }));
            g.add(_line({
                points: [px0 + pw, py0 + ph - 1, px0 + pw, py0 + 1, px0 + 3, py0 + ph / 2],
                closed: true, fill: pilotOn ? C_AIR_ON : '#ffffff', stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round',
            }));
        }
    }

    _mech3WaySymbol(g, box, opt = {}) {
        const { x, y, w, h } = box;
        const { shifted = false, rod = false, rodTo = 0 } = opt;
        const W = 52, H = 42;                                  // 基准尺寸（横向：单格 52 × 42，弹簧在左）
        // ⚠ 外框「高 > 宽」⇒ 自动**竖立**绘制（弹簧在下方、碰触柄在上方）；
        //    竖立时把基准横向图逆时针转 90° 再装进 box：局部 +x → 画布向上，局部 +y → 画布向右。
        const vertical = h > w;
        const KX = w / (2 * W), KY = h / H;
        const mirror = !!opt.mirror;                           // true = 左右镜像（接口对调）
        const sy = vertical ? w / H : KY;
        // 镜像时把组的原点挪到外框的另一侧，保证阀体仍落在 box 内（只是内部符号左右互换）
        const mx = mirror && vertical ? x + w : x;
        const my = mirror && !vertical ? y + h : y;
        const grp = vertical
            ? new Konva.Group({
                x: mx, y: y + h, rotation: -90, scaleX: h / (2 * W),
                scaleY: mirror ? -sy : sy, listening: false,
            })
            : new Konva.Group({
                x, y: my, scaleX: KX, scaleY: mirror ? -KY : KY, listening: false,
            });
        g.add(grp);

        const off = shifted ? -W : 0;                          // 阀位：整只阀体沿 x 平移一格
        const L = off, R = off + 2 * W, T = 0, B = H, mid = off + W, cy = H / 2;

        // 阀体：当前工作位所在格绿色填充
        const ON = '#c8e6c9';
        grp.add(_rect({ x: L, y: T, width: W, height: H, fill: shifted ? 'rgba(0,0,0,0)' : ON, stroke: C_EDGE, strokeWidth: 2 }));
        grp.add(_rect({ x: mid, y: T, width: W, height: H, fill: shifted ? ON : 'rgba(0,0,0,0)', stroke: C_EDGE, strokeWidth: 2 }));

        // 左格：直通竖线 + 向上箭头
        const lx = L + (W * 3) / 4;
        grp.add(_line({ points: [lx, B, lx, T], stroke: C_EDGE, strokeWidth: 2 }));
        grp.add(_line({
            points: [lx - W * 0.11, T + H * 0.18, lx, T, lx + W * 0.11, T + H * 0.18],
            stroke: C_EDGE, strokeWidth: 2, lineJoin: 'round',
        }));

        // 右格：斜箭头（右上 3/4 → 左下 1/4）＋ T 形（横线下移 6px，只向下接）＋ ▽ 卸放
        const rx = mid + (W * 3) / 4;
        const rx2 = mid + W / 4;
        const ty = cy + 9;
        grp.add(_line({ points: [rx - 7, ty, rx + 7, ty], stroke: C_EDGE, strokeWidth: 2 }));
        grp.add(_line({ points: [rx, ty, rx, B], stroke: C_EDGE, strokeWidth: 2 }));
        {
            const ax = rx, ay = T, tx = rx2, ty2 = B;
            const vx = tx - ax, vy = ty2 - ay;
            const vlen = Math.hypot(vx, vy) || 1;
            const ux = vx / vlen, uy = vy / vlen;
            const head = 11, halfW = 5;
            const hx2 = tx - ux * head, hy = ty2 - uy * head;
            const nx = -uy, ny = ux;
            grp.add(_line({ points: [ax, ay, tx, ty2], stroke: C_EDGE, strokeWidth: 1.8 }));
            grp.add(_line({
                points: [hx2 + nx * halfW, hy + ny * halfW, tx, ty2, hx2 - nx * halfW, hy - ny * halfW],
                stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
            }));
        }
        grp.add(_line({
            points: [rx2 - 8, B, rx2 + 8, B, rx2, B + 12],
            closed: true, fill: 'rgba(0,0,0,0)', stroke: C_EDGE, strokeWidth: 1.8,
        }));

        // 左端弹簧（12 折，切换后压缩到 28 px）
        const sl = shifted ? 28 : 48, s0x = L - sl;
        const pts = [s0x, cy];
        for (let i = 1; i <= 12; i++) pts.push(s0x + (sl * i) / 12, cy + (i % 2 ? -8 : 8));
        grp.add(_line({ points: pts, stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round' }));

        // 右端手柄 / 机械碰触柄
        //   opt.btn === true → **按钮式手柄**：两线间距 = 阀体对应边长的 1/2（±H/4），端部一根横线（无小圆）；
        //   opt.pressed 为真（按住阀体）时引出线长度减半，像按钮被压下。
        const btn = !!opt.btn;
        const gapH = btn ? H / 4 : H / 16;
        const lead = btn ? (opt.pressed ? 16 : 32) : 16;   // 按钮式：引线长 32（压下减半为 16）
        const h1 = cy - gapH, h2 = cy + gapH, hx = R + lead;
        if (btn) {
            grp.add(_line({ points: [R, h1, hx, h1], stroke: C_EDGE, strokeWidth: 1.8, lineCap: 'round' }));
            grp.add(_line({ points: [R, h2, hx, h2], stroke: C_EDGE, strokeWidth: 1.8, lineCap: 'round' }));
            grp.add(_line({ points: [hx, h1 - 4, hx, h2 + 4], stroke: C_EDGE, strokeWidth: 3, lineCap: 'round' }));
        } else {
            grp.add(_line({ points: [R, h1, hx, h1, hx + 5, cy], stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round' }));
            grp.add(_line({ points: [R, h2, hx, h2, hx + 5, cy], stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round' }));
            grp.add(_circle({ x: hx + 9, y: cy, radius: 3.6, fill: 'rgba(0,0,0,0)', stroke: C_EDGE, strokeWidth: 1.6 }));
        }

        // 盘车机侧的蓝色推杆（仅盘车机联锁那只）：贴着右侧碰触柄，切换时增长顶动阀芯
        if (rod && !vertical) {
            const rodL = R + 25;
            grp.add(_rect({
                x: rodL, y: cy - 6, width: (rodTo - x) / KX - rodL, height: 12,
                fill: '#3fa3e8', stroke: '#2b7fbf', strokeWidth: 1.4,
            }));
        }
    }

    /**
     * 101 号阀阀体（竖立两位三通 + 顶部按钮式手柄 + 底部回位弹簧）
     *  · 上格（上位）**不画任何接口符号**
     *  · 下格（下位）：**左下 T 型截止接口** + **右下 → 左上 斜箭头** + **左上外面三角形**
     *  · 工作格绿色：默认下格（下位）；按住阀体（_mechShiftUp）→ 上格绿
     *  · 顶部手柄：两引线间距 = 阀体宽的一半，端部一根横线；按住时引线长度减半（按钮压下）
     */
    _mechVert(g, b, up, pressed, opt = {}) {
        if (!b) return;
        // opt.rot：整只阀绕外框中心旋转（-90 = 逆时针 90°）。
        //   外框 b 是**旋转后**的尺寸（横放时 w > h），内部按竖立尺寸（w = b.h、h = b.w）绘制后整体旋转。
        if (opt && opt.rot) {
            const host = new Konva.Group({
                x: b.x + b.w / 2, y: b.y + b.h / 2, rotation: opt.rot, listening: false,
            });
            g.add(host);
            this._mechVert(host, { x: -b.h / 2, y: -b.w / 2, w: b.h, h: b.w }, up, pressed, { ...opt, rot: 0 });
            return host;
        }
        const { x, w, h } = b;
        const on = !!up;                                   // true = 上位（按住时）
        // 阀体位移：shiftUp 的阀（25）在「先导有气」时**上移**一格；其余阀在上位时下移一格
        const dy = (opt && opt.shiftUp)
            ? (on ? 0 : -h / 2)
            : ((on && !(opt && opt.noShift)) ? h / 2 : 0);
        const yBase = b.y;                                       // 安装基准（先导口不动，保证接管对位）
        const y = b.y + dy;
        const mid = y + h / 2;
        const ON = '#c8e6c9';
        // 上格两个接口在「格高」的 1/3、2/3 处；下格接口在阀体高度的 3/4 处
        const cellH = h / 2;
        const p1 = y + cellH / 3;              // 上格 1/3：左上 T 型截止
        const pArrow = y + (cellH * 2) / 3;    // 上格 2/3：从左到右的箭头
        const p3 = mid + (cellH * 2) / 3;      // 下格 2/3：左下 T 型截止（100 号阀引管接此）
        const pTri = mid + cellH * 0.25;       // 外面三角形右边缘中心的高度（= 下格斜箭头尖端高度）

        // ① 阀体 + 两格（工作格绿色）+ 分界
        g.add(_rect({ x, y, width: w, height: h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));
        g.add(_rect({ x: x + 1.1, y: y + 1.1, width: w - 2.2, height: h / 2 - 1.6, fill: on ? ON : '#ffffff' }));
        g.add(_rect({ x: x + 1.1, y: mid + 0.5, width: w - 2.2, height: h / 2 - 1.6, fill: on ? '#ffffff' : ON }));
        g.add(_line({ points: [x, mid, x + w, mid], stroke: C_EDGE, strokeWidth: 2.6 }));

        // ②' 25 号阀专用格内符号：**右边是入口**
        //    上阀位：右下入口 T 型截止 + 左上出口→右上入口 箭头 + 右上入口外面三角形（通大气）
        //    下阀位：右上入口 T 型截止 + 右下入口→左上出口 箭头
        if (opt && opt.cells25) {
            const teeR = (py) => {                                  // 封住右边缘接口的 T 型
                const bx = x + w - 7;
                g.add(_line({ points: [bx, py - 5, bx, py + 5], stroke: C_EDGE, strokeWidth: 1.9 }));
                g.add(_line({ points: [bx, py, x + w, py], stroke: C_EDGE, strokeWidth: 1.9 }));
            };
            const arr = (ax0, ay0, ax1, ay1) => {
                g.add(_line({ points: [ax0, ay0, ax1, ay1], stroke: C_EDGE, strokeWidth: 1.8 }));
                const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
                const hl = 8, hw2 = 4;
                const hx = ax1 - hl * Math.cos(ang), hy = ay1 - hl * Math.sin(ang);
                const nx = -Math.sin(ang), ny = Math.cos(ang);
                g.add(_line({
                    points: [hx + nx * hw2, hy + ny * hw2, ax1, ay1, hx - nx * hw2, hy - ny * hw2],
                    stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
                }));
            };
            teeR(mid + 10);                                     // 下阀位：右上入口 T 型截止
            arr(x + w, y + h - 10, x + 2, mid + 10);            // 下阀位：右下入口 → 左上出口
            teeR(mid - 10);                                     // 上阀位：右下入口 T 型截止
            arr(x + 2, y + 10, x + w, y + 10);                  // 上阀位：左上出口 → 右上入口
            if (!(opt && opt.noVentTri)) {                      // 33 号阀的三角已删除（改为经单向节流阀泄放）
                g.add(_line({                                   // 上阀位：右上入口外面三角形（通大气）
                    points: [x + w, y + 5, x + w, y + 15, x + w + 9, y + 10],
                    closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
                }));
            }
        } else {

        // ② T 型截止接口（左边缘 1/4 与 3/4 处）
        const tee = (py) => {
            const bx = x + 7;
            g.add(_line({ points: [bx, py - 5, bx, py + 5], stroke: C_EDGE, strokeWidth: 1.9 }));
            g.add(_line({ points: [x, py, bx, py], stroke: C_EDGE, strokeWidth: 1.9 }));
        };
        tee(p1);                                            // 上格：左上 T 型截止
        tee(p3);                                            // 下格：左下 T 型截止

        // ③ 上格：2/3 处「从左到右」的箭头
        {
            const ay = pArrow;
            const ax1 = x + w;                       // 箭尖接到右边缘
            g.add(_line({ points: [x, ay, ax1, ay], stroke: C_EDGE, strokeWidth: 1.8 }));
            g.add(_line({
                points: [ax1 - 8, ay - 4, ax1, ay, ax1 - 8, ay + 4],
                stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
            }));
        }

        // ④ 下格：右下 → 左上 的斜箭头 + 左上外面三角形
        {
            const ax0 = x + w, ay0 = mid + (h / 2) * 0.75;   // 起点接右边缘
            const ax1 = x, ay1 = mid + (h / 2) * 0.25;       // 尖端接左边缘
            g.add(_line({ points: [ax0, ay0, ax1, ay1], stroke: C_EDGE, strokeWidth: 1.8 }));
            const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
            const hl = 8, hw2 = 4;
            const hx = ax1 - hl * Math.cos(ang), hy = ay1 - hl * Math.sin(ang);
            const nx = -Math.sin(ang), ny = Math.cos(ang);
            g.add(_line({
                points: [hx + nx * hw2, hy + ny * hw2, ax1, ay1, hx - nx * hw2, hy - ny * hw2],
                stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
            }));

            // 左上外面三角形（贴在左边缘，右边缘中心与斜箭头尖端同高）
            g.add(_line({
                points: [x, pTri - 4, x, pTri + 4, x - 9, pTri],
                closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
            }));
        }
        }   // end: 25 号阀以外的常规格内符号

        if (opt && opt.topSpring) {
            // ⑤' 顶部改成回位弹簧（竖立、向上）
            const cx0 = x + w / 2, nSeg = 6, len = 18;
            const pts = [cx0, y];
            for (let i = 1; i <= nSeg; i++) pts.push(cx0 + (i % 2 ? -5 : 5), y - (len * i) / nSeg);
            g.add(_line({ points: pts, stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round' }));
        } else {
            // ⑤ 顶部按钮式手柄（随阀体一起上下移动）：两引线间距 = w/2，端部一根横线；按住时引线减半
            const cx0 = x + w / 2, gap = w / 4;
            const lead = pressed ? 9 : 18;
            const ty = y - lead;
            g.add(_line({ points: [cx0 - gap, y, cx0 - gap, ty], stroke: C_EDGE, strokeWidth: 1.9, lineCap: 'round' }));
            g.add(_line({ points: [cx0 + gap, y, cx0 + gap, ty], stroke: C_EDGE, strokeWidth: 1.9, lineCap: 'round' }));
            g.add(_line({ points: [cx0 - gap - 4, ty, cx0 + gap + 4, ty], stroke: C_EDGE, strokeWidth: 3, lineCap: 'round' }));
        }

        // ⑥ 底部回位弹簧（沿阀轴）—— opt.noSpring 时不画（如 102）
        if (!(opt && opt.noSpring)) {
            const cx0 = x + w / 2, nSeg = 6, len = 18, sy0 = y + h;   // 紧贴阀体下边缘（原来留 4 px 空隙）
            const pts = [cx0, sy0];
            for (let i = 1; i <= nSeg; i++) pts.push(cx0 + (i % 2 ? -5 : 5), sy0 + (len * i) / nSeg);
            g.add(_line({ points: pts, stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round' }));
        }

        // ⑦ 底部气路控制口（矩形 + 三角，参照 27 号阀左端的先导口）
        if (opt && opt.pilot) {
            const cx0 = x + w / 2;
            const cw = w * 0.5, ch = 13;
            const ty0 = y + h + (opt.noSpring ? 0 : 20);   // 随阀体一起位移   // noSpring 时紧贴阀体下边缘
            g.add(_rect({
                x: cx0 - cw / 2, y: ty0, width: cw, height: ch,
                fill: opt.pilotOn ? C_AIR_ON : '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
            }));
            const bw = cw * 0.62, bh = ch * 0.55;
            g.add(_line({
                points: [cx0 - bw / 2, ty0 + ch, cx0 + bw / 2, ty0 + ch, cx0, ty0 + ch - bh],
                closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round',
            }));
        }
    }

    /**
     * 单向节流阀（104）：上方旁通支路上带止回阀（球 + 锥），下方主油路上带可调节流口（弧 + 斜箭头）
     * box 的下边缘即主油路
     */
    _oneWayThrottle(g, b, opt = {}) {
        const { x, y, w, h } = b;
        const yb = y + h;                                  // 主油路（下边缘）
        const cx0 = x + w / 2;
        // 阀体框
        g.add(_rect({ x, y, width: w, height: h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));

        // ① 上半部分：单向阀 —— 两根斜线卡着一个圆（直接复用组件的单向阀画法 _check，尖端朝右）
        this._check(g, x + w * 0.70 + (opt.oneWayDX || 0), y, 5, opt.flip ? 1 : -1);   // 默认尖端朝左（只许向左流）；flip 则朝右；oneWayDX 可平移单向阀

        // ② 下半部分：节流阀 —— 主油路上、下两段对称的弧（上弧在原来基础上再上移 3 px）
        const arcU = [
            cx0 - 10, yb - 11, cx0 - 5, yb - 5, cx0, yb - 3, cx0 + 5, yb - 5, cx0 + 10, yb - 11,
        ];
        const arcD = [
            cx0 - 10, yb + 11, cx0 - 5, yb + 5, cx0, yb + 3, cx0 + 5, yb + 5, cx0 + 10, yb + 11,
        ];
        [arcU, arcD].forEach((pts) => g.add(_line({
            points: pts, stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round', lineCap: 'round', tension: 0.4,
        })));

        // ③ 可调斜箭头（沿原方向整体平移 6 px，尖端在左下）
        let ax0 = x + w * 0.66, ay0 = y + 3, ax1 = x + w * 0.38, ay1 = yb + 9;
        {
            const dx = ax1 - ax0, dy = ay1 - ay0, len = Math.hypot(dx, dy) || 1;
            const ox = (dx / len) * 6, oy = (dy / len) * 6;
            ax0 += ox; ay0 += oy; ax1 += ox; ay1 += oy;
        }
        g.add(_line({ points: [ax0, ay0, ax1, ay1], stroke: C_EDGE, strokeWidth: 1.8 }));
        const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
        const hl = 8, hw2 = 4;
        const hx = ax1 - hl * Math.cos(ang), hy = ay1 - hl * Math.sin(ang);
        const nx = -Math.sin(ang), ny = Math.cos(ang);
        g.add(_line({
            points: [hx + nx * hw2, hy + ny * hw2, ax1, ay1, hx - nx * hw2, hy - ny * hw2],
            stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round',
        }));
    }

    _springPts(s0, sl, n = 8) {
        const pts = [s0, 0];
        const amp = 5.3;                       // 波高 ±8 → ±5.3（2/3）
        for (let i = 1; i <= n; i++) pts.push(s0 + (sl * i) / n, i % 2 ? -amp : amp);
        return pts;
    }
    _paintHandle(key = 'a') {
        const P = (this._mv3Parts || {})[key];
        if (!P || !P.handle) return;
        const h = P.handle;
        h.destroyChildren();
        const { W, H } = P;
        const y1 = -H / 2 + H / 8;
        const y2 = 0;
        const L = (pts, w = 1.8) => h.add(_line({ points: pts, stroke: C_EDGE, strokeWidth: w }));
        const dot = (x, y) => h.add(_circle({ x, y, radius: 3.6, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.6 }));

        L([-W, y1, -W - 20, y1]);
        if (!P.shift) {
            L([-W, y2, -W - 23, y2]);
            L([-W - 20, y1, -W - 27, H / 2]);
            dot(-W - 27, H / 2);
        } else {
            L([-W, y2, -W - 20, y2]);
            L([-W - 20, y1, -W - 20, H / 2]);
            dot(-W - 20, H / 2);
        }
    }
    _twoWayManual(cx, cy, W = 52, H = 42, key = 'mv2', rot = 0) {
        const g = this._dynamicGroup;
        const outer = new Konva.Group({ x: cx, y: cy, rotation: rot, listening: false });
        g.add(outer);
        this._mv2Parts = this._mv2Parts || {};
        const P = { outer, W, H, cx, cy, rot, shift: false };
        this._mv2Parts[key] = P;

        // 两格
        P.cellL = _rect({ x: -W, y: -H / 2, width: W, height: H, fill: '#c8e6c9', stroke: C_EDGE, strokeWidth: 2 });
        P.cellR = _rect({ x: 0, y: -H / 2, width: W, height: H, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 });
        outer.add(P.cellL); outer.add(P.cellR);

        // 直通格：竖直箭头。⚠ 本阀以 rot=180 绘制，故本地箭头**朝上**（端点画在本地 −H/2），
        //    旋转后画面上才是**朝下**（右阀位箭头朝下）。
        outer.add(_line({ points: [-W / 2, H / 2, -W / 2, -H / 2], stroke: C_EDGE, strokeWidth: 2 }));
        outer.add(_line({ points: [-W / 2 - 6, -H / 2 + 9, -W / 2, -H / 2, -W / 2 + 6, -H / 2 + 9], stroke: C_EDGE, strokeWidth: 2, lineJoin: 'round' }));

        // 右格：上下两个 T（切断）
        outer.add(_line({ points: [W / 2 - 11, -H / 2 + 9, W / 2 + 11, -H / 2 + 9], stroke: C_EDGE, strokeWidth: 2 }));
        outer.add(_line({ points: [W / 2, -H / 2, W / 2, -H / 2 + 9], stroke: C_EDGE, strokeWidth: 2 }));
        outer.add(_line({ points: [W / 2 - 11, H / 2 - 9, W / 2 + 11, H / 2 - 9], stroke: C_EDGE, strokeWidth: 2 }));
        outer.add(_line({ points: [W / 2, H / 2 - 9, W / 2, H / 2], stroke: C_EDGE, strokeWidth: 2 }));

        // 手柄
        P.handle = new Konva.Group({ listening: false });
        outer.add(P.handle);
        this._paintTwoWayHandle(key);
    }
    _paintTwoWayHandle(key) {
        const P = (this._mv2Parts || {})[key];
        if (!P || !P.handle) return;
        const { W, H } = P;
        const h = P.handle;
        h.destroyChildren();
        const y1 = -H / 2 + H / 8;
        const y2 = 0;
        const L = (pts, w = 1.8) => h.add(_line({ points: pts, stroke: C_EDGE, strokeWidth: w }));
        const dot = (x, y) => h.add(_circle({ x, y, radius: 3.6, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.6 }));

        L([W, y1, W + 20, y1]);
        if (!P.shift) {
            L([W, y2, W + 23, y2]);
            L([W + 20, y1, W + 27, H / 2]);
            dot(W + 27, H / 2);
        } else {
            L([W, y2, W + 20, y2]);
            L([W + 20, y1, W + 20, H / 2]);
            dot(W + 20, H / 2);
        }
    }
    toggleTwoWay(key = 'mv2') {
        const P = (this._mv2Parts || {})[key];
        if (!P) return false;
        this.setTwoWay(key, !P.shift);
        return P.shift;
    }
    setTwoWay(key = 'mv2', shift = false) {
        const P = (this._mv2Parts || {})[key];
        if (!P) return false;
        const want = !!shift;
        if (P.shift === want) return false;
        P.shift = want;
        P.outer.x(P.cx + (P.rot ? 1 : -1) * (P.shift ? P.W : 0));
        P.cellL.fill(P.shift ? '#ffffff' : '#c8e6c9');
        P.cellR.fill(P.shift ? '#c8e6c9' : '#ffffff');
        this._paintTwoWayHandle(key);
        this._redraw();
        return true;
    }
    toggleThreeWay(key = 'a') {
        const P = (this._mv3Parts || {})[key];
        if (!P) return false;
        return this.setThreeWay(key, !P.shift, false);
    }
    setThreeWay(key = 'a', shift = false, silent = true) {
        const P = (this._mv3Parts || {})[key];
        if (!P) return false;
        const want = !!shift;
        if (P.shift === want) return want;
        P.shift = want;
        this._placeThreeWay(key);
        this._syncThreeWay(key);
        if (P.handle) this._paintHandle(key);
        if (P.spring) {
            const s0 = P.flipCS ? -P.W : P.W;
            const sl = P.shift ? 14 : 27;
            P.spring.points(this._springPts(s0, P.flipCS ? -sl : sl));
        }
        if (P.coil) P.coil.fill(P.shift ? '#e53935' : '#ffffff');   // 上位＝通电
        if (!silent) {
            this._tip(P.shift
                ? '两位三通阀：切断（气体从卸放口排出）'
                : '两位三通阀：管路相通');
        }
        this._updateShuttle();                 // A / B 的输出变化 → 梭阀钢球与三角、起动控制阀
        this._redraw();
        return P.shift;
    }
    _syncThreeWay(key = 'a') {
        const P = (this._mv3Parts || {})[key];
        if (!P || !P.cells) return;
        const ON = '#c8e6c9', OFF = '#ffffff';
        // fillOnLeft：该阀的工作位映射到左格（A/B/C 旋转后即“下格”，靠近弹簧）
        const leftOn = P.fillOnLeft ? !P.shift : P.shift;
        P.cells.left.fill(leftOn ? ON : OFF);
        P.cells.right.fill(leftOn ? OFF : ON);
    }
    _placeThreeWay(key = 'a') {
        const P = (this._mv3Parts || {})[key];
        if (!P) return;
        const rad = (P.rot * Math.PI) / 180;
        const k = (3 * P.W) / 4;
        const off = P.shift ? (P.upShift ? -P.W : P.W) : 0;
        P.outer.position({
            x: P.cx - k * Math.cos(rad) + off * Math.cos(rad),
            y: P.cy - k * Math.sin(rad) + off * Math.sin(rad),
        });
    }
    _check(s, cx, cy, r, dir = 1) {
        // 两条斜线相交于尖端（与下游管路相连），并在**与球相切的切点处再延伸 10px**
        const tipX = CHK_TIP(cx, r, dir);
        const tanLen = r / Math.tan(CHK_TH);        // 尖端 → 切点
        const ext = 10;                              // 切点处继续延伸
        const cosT = Math.cos(CHK_TH), sinT = Math.sin(CHK_TH);

        // 球先画（斜线的延伸段要压在其上，才能看出「切点再延伸」）
        s.add(_circle({ x: cx, y: cy, radius: r, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));

        [1, -1].forEach((sy) => {
            s.add(_line({
                points: [
                    tipX, cy,                                                    // 尖端（与管路相接）
                    tipX - dir * cosT * (tanLen + ext), cy - sy * sinT * (tanLen + ext),
                ],
                stroke: C_EDGE, strokeWidth: 2, lineCap: 'round',
            }));
        });
        return tipX;
    }
    _reduceValve(s, cx, cy, w = 42, h = 42, dir = 1, fb = 67) {
        const L = cx - w / 2, T = cy - h / 2, R = cx + w / 2, B = cy + h / 2;
        // 阀体（方框）
        s.add(_rect({ x: L, y: T, width: w, height: h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));

        // 阀座竖线 + 主流箭头（dir>0 朝右，dir<0 朝左）
        const sx = dir > 0 ? cx - 9 : cx + 9;
        const tipX = dir > 0 ? R : L;
        const tailX = tipX - dir * 6;
        s.add(_line({ points: [sx, cy - 8, sx, cy + 8], stroke: C_EDGE, strokeWidth: 1.8 }));
        s.add(_line({ points: [sx, cy, tipX, cy], stroke: C_EDGE, strokeWidth: 1.8 }));
        s.add(_line({
            points: [tailX, cy - 4, tipX, cy, tailX, cy + 4],
            closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 0.8,
        }));
        s.add(_line({
            points: [sx + dir * 6, cy - 4, sx, cy, sx + dir * 6, cy + 4],
            closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 0.8,
        }));

        // 出口侧上角的先导口小三角（尖朝出口方向）
        if (dir > 0) {
            s.add(_line({ points: [R, T + 3, R + 9, T + 9, R, T + 15], closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.6 }));
            s.add(_line({ points: [R + 22, cy - 4.5, R + 15, cy, R + 22, cy + 4.5], closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 0.8 }));
        } else {
            s.add(_line({ points: [L, T + 3, L - 9, T + 9, L, T + 15], closed: true, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.6 }));
        }

        // 阀杆 + 斜置调节弹簧
        s.add(_line({ points: [cx, T, cx, T - 4], stroke: C_EDGE, strokeWidth: 1.8 }));
        this._coilSpring(s, cx, T - 4, 21);

        // 下方虚线取压反馈
        s.add(_line({
            points: [cx, B, cx, B + 14, cx - dir * fb, B + 14, cx - dir * fb, cy],
            stroke: C_EDGE, strokeWidth: 1.5, dash: [4, 4],
        }));
    }
    _coilSpring(s, x, y, hgt = 16) {
        // 竖直锯齿：左右交替，整体不偏
        const pts = [x, y];
        const n = 6;
        for (let i = 1; i <= n; i++) pts.push(x + (i % 2 ? 6 : -6), y - (hgt / n) * i);
        pts.push(x, y - hgt);
        s.add(_line({ points: pts, stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round' }));

        // 调节箭头：自右下穿到左上，整体逆时针偏转 15°；箭头头为实心三角
        const c0x = x, c0y = y - hgt / 2 - 2;
        const th = 25 * Math.PI / 180;
        const bx0 = -0.647, by0 = -0.765;               // 基准方向（指向左上）
        const ux = bx0 * Math.cos(th) + by0 * Math.sin(th);
        const uy = -bx0 * Math.sin(th) + by0 * Math.cos(th);
        const L = 29, k = 7, w = 4.2;
        const sx = c0x - ux * L / 2, sy = c0y - uy * L / 2;
        const ex = c0x + ux * L / 2, ey = c0y + uy * L / 2;
        // 箭杆（止于三角底边）
        const tx = ex - ux * k, ty = ey - uy * k;
        s.add(_line({ points: [sx, sy, tx, ty], stroke: C_EDGE, strokeWidth: 1.7 }));
        // 实心三角箭头头
        const px = -uy, py = ux;
        s.add(_line({
            points: [ex, ey, tx + px * w, ty + py * w, tx - px * w, ty - py * w],
            closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 0.8, lineJoin: 'round',
        }));
    }
    _spring(s, cx, cy, len) {
        s.add(_line({
            points: [
                cx - len / 2, cy + 6, cx - len / 4, cy, cx, cy + 6,
                cx + len / 4, cy, cx + len / 2, cy + 6,
            ],
            stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round',
        }));
    }
    // ═══════════════════════════════════════════════════════
    //  三只选择阀（阀体都是**两位五通**，竖置 90°）
    //    · 100 号阀：上位＝机旁、下位＝遥控（默认遥控）
    //    · 80  号阀：上位＝集控、下位＝驾控（默认驾控）
    //    · 105 号阀：上位＝倒车、下位＝正车（默认正车）
    //  阀体/格内符号/阀位平移沿用 _fiveTwo()，左端机械手柄、右端无弹簧、无线圈
    //  上位 / 下位标注块：左上＝上位、右上＝下位，当前位绿色填充
    //  状态存 _v5State[键]：false＝下位（默认）、true＝上位
    // ═══════════════════════════════════════════════════════
    _syncSelector(key) {
        const G = this._geo;
        const S = G.sel && G.sel[key];
        const g = this._selGrp && this._selGrp[key];
        if (!S || !g) return;
        g.destroyChildren();

        const on = !!(this._v5State && this._v5State[key]);        // true = 上位
        const y0 = S.box.y;               // 档位标注再下移 10 px（累计下移 30）
        const chip = (cx0, text, act) => {
            g.add(_rect({
                x: cx0, y: y0, width: 34, height: 16, cornerRadius: 3,
                fill: act ? '#c8e6c9' : '#ffffff', stroke: C_EDGE, strokeWidth: 1.4,
            }));
            g.add(_text({ x: cx0, y: y0 + 2.5, width: 34, align: 'center', fontSize: 11, fill: '#10222b', text }));
        };
        const def = SELECTORS.find((s) => s.key === key) || { up: '', down: '' };
        chip(S.chips.up, def.up, on);       // 左上＝上位
        chip(S.chips.down, def.down, !on);  // 右上＝下位

        this._redraw();
    }

    /** 切换选择阀：下位（默认）⇄ 上位 */
    /** 与机旁面板（Ac20LocalPanel）同步 100 / 101 / 102 / 105 四个部件（模型 localMan 为准） */
    _syncFromLocalModel() {
        const M = this.model;
        const L = M && M.localMan;
        if (!L || !this._v5State || !this._mechSt) return;
        let dirty = false;
        // 100 号阀：机旁应急（上位）⇄ 遥控（下位）
        const wantLocal = L.mode === 'EMERGENCY';
        if (!!this._v5State.V5B !== wantLocal) {
            this._applyFiveWay('V5B', wantLocal);
            dirty = true;
        }
        // 105 号阀：倒车（上位）⇄ 正车（下位）；机旁 STOP 档在两位阀上按正车显示
        const wantAstern = L.dir === 'ASTERN';
        if (!!this._v5State.V105 !== wantAstern) {
            this._applyFiveWay('V105', wantAstern);
            dirty = true;
        }
        // 102 号阀：停车阀自锁
        const wantStop = !!L.stop;
        if (this._mechSt.v102 && !!this._mechSt.v102.up !== wantStop) {
            this._mechSt.v102 = { up: wantStop, pressed: wantStop };
            dirty = true;
        }
        // 101 号阀：按住中
        const wantHeld = !!L.startHeld;
        if (this._mechSt.v101 && !!this._mechSt.v101.up !== wantHeld) {
            this._mechSt.v101 = { up: wantHeld, pressed: wantHeld };
            dirty = true;
        }
        if (dirty) { this._mech3Way(); this._redraw(); }
    }

    toggleSelector(key) {
        const on = !(this._v5State && this._v5State[key]);
        this._applyFiveWay(key, on);        // 阀体平移一格 + 工作格变绿（两位五通原有逻辑）
        this._syncSelector(key);            // 标注块跟随
        this._redraw();
        return on;
    }

    /** 100 号阀（兼容旧接口） */
    toggle100() { return this.toggleSelector('V5B'); }

    /** 100 号阀当前是否在「机旁」位 */
    isLocal100() { return !!(this._v5State && this._v5State.V5B); }



    /**
     * 气动控制的两位五通换向阀
     * @param b.rot   整只阀的旋转角（度，正＝顺时针）；非 0 时绕 b.pivot 旋转绘制，
     *                内部改用「阀体中心为原点」的局部坐标（阀位切换的平移仍是局部量）
     * @param b.pivot 旋转中心（旋转后的阀体中心，画布坐标）
     */
    _fiveTwo(g, b, label, key, opt = {}) {
        const { coil: drawCoil = true, spring: drawSpring = true, handle: drawHandle = false } = opt;
        const { w, h } = b;
        let x = b.x, y = b.y;
        const rot = b.rot || 0;
        if (rot) {
            const pv = b.pivot || { x: b.x + w / 2, y: b.y + h / 2 };
            const wrap = new Konva.Group({ x: pv.x, y: pv.y, rotation: rot, listening: false });
            g.add(wrap);
            g = wrap;
            x = -w / 2;
            y = -h / 2;
        }
        const X = (r) => x + w * r;
        const Y = (r) => y + h * r;
        const iy = 1.5;                                  // 箭头终点与上下边框的留白
        const on = key ? !!(this._v5State && this._v5State[key]) : false;

        // ⓐ 阀体组（可整体平移）
        const inner = new Konva.Group({ listening: false, x: on ? w / 2 : 0 });
        g.add(inner);

        // ① 阀体（白底 + 描边）
        inner.add(_rect({ x, y, width: w, height: h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2.2 }));

        // ② 两个工位的底色（工作位绿色）
        const cellL = _rect({ x: x + 1.1, y: y + 1.1, width: w / 2 - 1.6, height: h - 2.2, fill: on ? '#c8e6c9' : '#ffffff' });
        const cellR = _rect({ x: X(0.5) + 0.5, y: y + 1.1, width: w / 2 - 1.6, height: h - 2.2, fill: on ? '#ffffff' : '#c8e6c9' });
        inner.add(cellL); inner.add(cellR);

        // ③ 工位分界：居中竖直实线（3 px，贯通阀体高度）
        inner.add(_line({ points: [X(0.5), Y(0), X(0.5), Y(1)], stroke: C_EDGE, strokeWidth: 3 }));

        // 带箭头的直线（对称双翼，指向终点）
        const arrow = (px0, py0, px1, py1) => {
            inner.add(_line({ points: [px0, py0, px1, py1], stroke: C_EDGE, strokeWidth: 1.8, lineCap: 'round' }));
            const ang = Math.atan2(py1 - py0, px1 - px0);
            const hl = 8, hw2 = 3.8;
            const bx = px1 - hl * Math.cos(ang), by = py1 - hl * Math.sin(ang);
            const nx = -Math.sin(ang), ny = Math.cos(ang);
            inner.add(_line({
                points: [bx + nx * hw2, by + ny * hw2, px1, py1, bx - nx * hw2, by - ny * hw2],
                stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round', lineCap: 'round',
            }));
        };

        // T 形封闭符号：竖杆自底边向上 + 顶部横线
        const tee = (xc, half) => {
            const ty = y + h * 0.76;
            inner.add(_line({ points: [xc - half, ty, xc + half, ty], stroke: C_EDGE, strokeWidth: 1.8 }));
            inner.add(_line({ points: [xc, ty, xc, y + h], stroke: C_EDGE, strokeWidth: 1.8 }));
        };

        // ④ 左格 / ⑤ 右格（镜像）
        tee(X(0.125), w * 0.055);
        arrow(X(0.250), Y(1) - iy, X(0.125), Y(0) + iy);
        arrow(X(0.375), Y(0) + iy, X(0.375), Y(1) - iy);
        tee(X(0.875), w * 0.055);
        arrow(X(0.750), Y(1) - iy, X(0.875), Y(0) + iy);
        arrow(X(0.625), Y(0) + iy, X(0.625), Y(1) - iy);

        // ⑥ 左端：气动先导控制接口（矩形 + 三角）或**机械手柄**
        const cw = w * 0.111 + 3, ch = h * 0.34 + 5, cy0 = y + h * 0.465;
        const airOn = on ? C_AIR_ON : '#ffffff';
        let coil = null, coilTri = null, handleLine = null, handleDot = null, handleHX = 0, handleCY = 0;
        if (drawCoil) {
            coil = _rect({
                x: x - cw, y: cy0 - ch / 2, width: cw, height: ch,
                fill: airOn, stroke: C_EDGE, strokeWidth: 2,
            });
            inner.add(coil);
            const th = (h * 0.34) * 0.56 + 5;            // 三角高
            const tw2 = (w * 0.111) * 0.52 + 2;          // 三角宽
            const tx0 = x - cw;                          // 三角左边缘 = 矩形左边缘
            coilTri = _line({
                points: [tx0, cy0 - th / 2, tx0, cy0 + th / 2, tx0 + tw2, cy0],
                closed: true, fill: airOn, stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round',
            });
            inner.add(coilTri);
        } else if (drawHandle) {
            // 机械手柄：短杆伸出阀体端面 → 端头再斜 45° 引出 20 px → 端部一个小圆
            //   ⚠ 本阀以 rot=90 绘制，本地 ±y 经旋转后对应画布的「右上 / 左上」：
            //     遥控（on＝false）→ 本地 −y → 画布向右上；机旁（on＝true）→ 本地 +y → 画布向左上
            const hx0 = x - cw - 3;
            const L45 = 20 / Math.SQRT2;                  // 20 px 的 45° 分量
            const sgn = on ? 1 : -1;
            inner.add(_line({ points: [x, cy0, hx0, cy0], stroke: C_EDGE, strokeWidth: 2.6 }));
            handleLine = _line({
                points: [hx0, cy0, hx0 - L45, cy0 + sgn * L45],
                stroke: C_EDGE, strokeWidth: 3, lineCap: 'round',
            });
            inner.add(handleLine);
            handleDot = _circle({
                x: hx0 - L45, y: cy0 + sgn * L45, radius: 3.2,
                fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
            });
            inner.add(handleDot);
            handleHX = hx0; handleCY = cy0;
        }

        // ⑦ 右端复位弹簧（8 折、波高 ±5.3；左位工作时压缩 27 → 14）—— opt.spring=false 时不画
        let spring = null;
        if (drawSpring) {
            const sl = on ? 14 : 27;
            const sp = this._springPts(w, sl);
            const pts = [];
            for (let i = 0; i < sp.length; i += 2) pts.push(x + sp[i], y + h / 2 + sp[i + 1]);
            spring = _line({ points: pts, stroke: C_EDGE, strokeWidth: 1.6, lineJoin: 'round', lineCap: 'round' });
            inner.add(spring);
        }

        if (key) {
            this._v5Parts = this._v5Parts || {};
            this._v5Parts[key] = {
                W: w, x, y, h, inner, cellL, cellR, coil, coilTri, spring,
                handleLine, handleDot, handleHX, handleCY,
            };
        }
        if (label) this._cap(inner, x, y - 20, w, label, 12, '#3a4756');
    }
    _applyFiveWay(key, on) {
        const G = this._geo;
        const P = (this._v5Parts || {})[key];
        if (!P) return;
        this._v5State = this._v5State || {};
        this._v5State[key] = !!on;
        // 阀位：整体向右平移一格
        P.inner.x(on ? P.W / 2 : 0);
        // 慢转控制阀：左侧来气管随气动接口一起移动
        if (key === 'V5B' && this._cPipe) {
            this._cPipe.points([769, G.cval.y, G.v5b.x - 18 + P.inner.x(), G.cval.y]);
        }
        // 起动控制阀：33 号阀来气管的终点随气动接口一起移动
        if (key === 'V5A' && this._pipe33to27 && G.pipe33to27 && G.ctrl27) {
            const q = G.pipe33to27.slice();
            q[6] = G.ctrl27.x + P.inner.x();      // 阀体右移一格 ⇒ 管子伸长一格
            q[7] = G.ctrl27.y;
            this._pipe33to27.points(q);
        }
        // 起动控制阀：梭阀来气管随气动接口一起移动
        if (key === 'V5A' && this._aPipe) {
            this._aPipe.points([G.sv.x + G.sv.w, G.sv.y + G.sv.h / 2,
                G.v5a.x - 18 + P.inner.x(), G.v5a.y + G.v5a.h * 0.465]);
        }
        // 工作格
        P.cellL.fill(on ? '#c8e6c9' : '#ffffff');
        P.cellR.fill(on ? '#ffffff' : '#c8e6c9');
        // 弹簧（无弹簧的阀跳过）：左位＝压缩到 14
        if (P.spring) {
            const sp = this._springPts(P.W, on ? 14 : 27);
            const pts = [];
            for (let i = 0; i < sp.length; i += 2) pts.push(P.x + sp[i], P.y + P.h / 2 + sp[i + 1]);
            P.spring.points(pts);
        }
        // 控制接口（无接口的阀跳过）：左位＝有先导气体 → 蓝色填充
        const c = on ? C_AIR_ON : '#ffffff';
        if (P.coil) P.coil.fill(c);
        if (P.coilTri) P.coilTri.fill(c);
        // 机械手柄：斜线随阀位翻转（本地 ±y ⇒ 画布「右上 / 左上」）
        if (P.handleLine && P.handleDot) {
            const L45 = 20 / Math.SQRT2;
            const sgn = on ? 1 : -1;
            const ex = P.handleHX - L45, ey = P.handleCY + sgn * L45;
            P.handleLine.points([P.handleHX, P.handleCY, ex, ey]);
            P.handleDot.position({ x: ex, y: ey });
        }
    }
    setBlock(on) {
        const M = this.model || {};
        if (on) {
            if (M.mainStartValveOpen) return false;      // 已开启：阻塞无效
            this._blocked = true;
        } else {
            this._blocked = false;
        }
        this._syncStartBlock();
        return true;
    }
    _syncStartBlock() {
        const M = this.model || {};
        const mv2Off = !!(this._mv2Parts && this._mv2Parts.mv2a && this._mv2Parts.mv2a.shift);
        const ctrlAirOff = !!(this._mv3Parts && this._mv3Parts.b && this._mv3Parts.b.shift);
        M.airDistributorOk = !mv2Off;                  // 空气分配器右位 → 不在工作位
        M.controlAirVented = ctrlAirOff;               // 控制气源被切断

        // 只有「主起动阀阻塞」按钮本身才把主起动阀锁死在断开/非工作位；
        // 盘车机、空气分配器、控制气源等其它原因不改主起动阀状态（Engine State 灯要区分）
        if (this._blocked) { M.mainStartValveOpen = false; M.mainStartValveOk = false; }
        else M.mainStartValveOk = true;

        // ⚠ `startBlocked` / `engineReady` 统一由 AC600Solver._syncReadiness() 计算：
        //   Start Blocked = Engine Tripped（辅机缺失 / 安保停车 / 超速）+ Engine Blocked（本页四件器具）
        //                 + 起动空气压力低；Ready for Start 还要求辅助鼓风机运行、HPS 建压、副车钟 Standby。
        //   本组件只负责上面这些**硬件状态**与报警栏两条信息的增删。

        // ⚠ **主机运行中阻塞不产生报警**（只显示 Engine State 指示 + Eng. Not Ready）
        const running = !!M.running || !!M.starting;
        const wantAlarm = !!M.startBlocked && !running;
        if (wantAlarm !== this._blkAlarm) {
            const rest = (M.messages || []).filter((t) => !String(t).startsWith('START FAIL/BLOCK'));
            if (wantAlarm) {
                M.acked = false;                       // 新故障：未确认（红）
                M.messages = ['START FAIL/BLOCK, ACTIVE', ...rest];
                M.alarm = true;
            } else {
                if (!M.acked) M.messages = ['START FAIL/BLOCK, NORMAL', ...rest];   // 未应答：红色记忆
                else M.messages = rest;                                              // 已应答：直接清除
                if (!(M.messages || []).length) M.alarm = false;
            }
            this._blkAlarm = wantAlarm;
        }

        if (this._workLamp) this._workLamp.fill(this._blocked ? '#c9ccce' : '#16c60c');
        if (this._blockLamp) this._blockLamp.fill(this._blocked ? '#e53935' : '#d8dcdd');
        this._redraw();
    }
    /** 起动空气气源是否投入（有气 3 MPa） */
    getAirSupply() { return this._airSupply === true; }
    /** 程序化设置起动空气气源（供压缩机控制系统等外部组件同步控制） */
    setAirSupply(on) {
        this._airSupply = !!on;
        this._syncAirSource();
        this._syncPipes();
        this._updateShuttle();
        return this._airSupply;
    }
    toggleAirSupply() { return this.setAirSupply(!this._airSupply); }
    /** 按状态刷新气源模块外观：有气＝淡蓝 + 3.0，无气＝浅灰 + 0 */
    /** 空气分配器：主体 + 梯形顶 + 吊环 + 三接口短线 + 凸轮轴滚轮（虚线指向） */
    _drawAirDist() {
        const G = this._geo, g = this._adGroup;
        if (!g || !G.airdist) return;
        g.destroyChildren();
        const A = G.airdist, P = G.adPorts, R = G.adRoller;
        const on = this._airTest('v117Out');                 // 控制口有气 ⇒ 整体淡蓝
        const astern = !!(this.model && this.model.localMan && this.model.localMan.dir === 'ASTERN');
        const FILL = on ? '#cfe8fb' : '#ffffff';
        const E = '#1b2430';
        const { x, y, w, h } = A;
        const cx = x + w / 2;
        const th = 9, tw = w * 0.56;

        // ① 主体
        g.add(_rect({ x, y, width: w, height: h, fill: FILL, stroke: E, strokeWidth: 2.4 }));
        // ② 梯形顶
        g.add(_line({
            points: [x, y, x + (w - tw) / 2, y - th, x + (w + tw) / 2, y - th, x + w, y],
            closed: true, fill: FILL, stroke: E, strokeWidth: 2.4, lineJoin: 'round',
        }));
        // ③ 顶部吊环
        g.add(_circle({ x: cx, y: y - th - 4, radius: 3, fill: 'rgba(0,0,0,0)', stroke: E, strokeWidth: 2.2 }));

        // ④ 三个接口自身的管路已删除（只用外部管路，接口位置见 G.adPorts）

        // ⑤ 凸轮轴滚轮：正车在右、倒车对称到左；虚线由主体底部指向滚轮
        const rcx = cx + (astern ? -R.dx : R.dx), rcy = y + h + R.dy - h;
        const rx = rcx - R.w / 2, ry = rcy - R.h / 2;
        g.add(_rect({ x: rx, y: ry, width: R.w, height: R.h, fill: '#ffffff', stroke: E, strokeWidth: 2.2, cornerRadius: 2 }));
        for (let i = 1; i <= 3; i++) {
            const yy = ry + (R.h * i) / 4;
            g.add(_line({ points: [rx, yy, rx + R.w, yy], stroke: E, strokeWidth: 2 }));
        }
        // 滚轮右侧标注：正车 / 倒车（随换向变化）
        g.add(_text({
            x: rcx + R.w / 2 + 5, y: rcy - 7, width: 30,
            fontSize: 11, fontStyle: 'bold', fill: '#10222b',
            text: astern ? '倒车' : '正车',
        }));

        // 虚线 + 箭头
        const sx = cx, sy = y + h;          // 主体底部中间
        const ex = rcx, ey = ry;            // 滚轮上边中间
        g.add(_line({
            points: [sx, sy, ex, ey], stroke: E, strokeWidth: 2, dash: [6, 5], lineCap: 'round',
        }));
        {
            const ang = Math.atan2(ey - sy, ex - sx);
            const hl = 7, hw = 4;
            const hx = ex - hl * Math.cos(ang), hy = ey - hl * Math.sin(ang);
            const nx = -Math.sin(ang), ny = Math.cos(ang);
            g.add(_line({
                points: [hx + nx * hw, hy + ny * hw, ex, ey, hx - nx * hw, hy - ny * hw],
                stroke: E, strokeWidth: 2, lineJoin: 'round',
            }));
        }
    }

    _syncAirSource() {
        const on = this._airSupply === true;
        if (this._srcRect) this._srcRect.fill(on ? '#cfe8fb' : '#d8dcdd');
        if (this._srcVal) {
            this._srcVal.text(on ? '3.0' : '0');
            this._srcVal.fill(on ? '#155a8a' : '#7a848c');
        }
        if (this._srcUnit) this._srcUnit.fill(on ? '#155a8a' : '#9aa4ac');
    }

    toggleFiveWay(key) {
        if (!(this._v5State || {})[key] && !this._v5Parts[key]) return false;
        const on = !this._v5State[key];
        this._applyFiveWay(key, on);
        this._redraw();
        return on;
    }
    _startValve(g, cx, cy, r, v5, key, noPipes = false, skipLeft = false) {
        const CE = '#1b2430';

        // ① 阀体圆
        g.add(_circle({ x: cx, y: cy, radius: r, fill: '#ffffff', stroke: CE, strokeWidth: 2.4 }));

        // ② 起动空气通道（粗黑条，初始竖直）
        const chan = new Konva.Group({ x: cx, y: cy, rotation: 0, listening: false });
        chan.add(_rect({
            x: -r * 0.15, y: -r * 0.96, width: r * 0.30, height: r * 1.92,
            fill: CE, cornerRadius: 2,
        }));
        g.add(chan);

        // ③ 齿条高度（先定，用于把气缸对中到活塞中央）
        const rackY = cy + r * 1.26;

        // ③ 执行气缸：下移，使其**活塞中央**正好在齿条高度上
        const cylH = r * 1.13;
        const cylX = cx + r * 2.03 - 10, cylY = rackY - cylH / 2, cylW = r * 2.56 - 10;
        g.add(_rect({ x: cylX, y: cylY, width: cylW, height: cylH, fill: '#ffffff', stroke: CE, strokeWidth: 2 }));

        // ③b 气缸左右两半的进气着色（哪边入口有气，哪半边蓝）
        const p0 = cylX + cylW * 0.2;                       // 初始活塞位置（2/10）
        const fillL = _rect({
            x: cylX + 2, y: cylY + 2, width: Math.max(0, p0 - (cylX + 2)), height: cylH - 4,
            fill: C_AIR_ON, listening: false, visible: false,
        });
        const fillR = _rect({
            x: p0, y: cylY + 2, width: Math.max(0, (cylX + cylW - 2) - p0), height: cylH - 4,
            fill: C_AIR_ON, listening: false, visible: false,
        });
        g.add(fillL); g.add(fillR);

        // ④ 齿条 + 横杆 + 活塞（整体随活塞平移）
        const rackG = new Konva.Group({ listening: false });
        const rackX0 = cx - r * 1.4, rackX1 = cx + r * 1.72 - 20;
        const pistonX = cylX + cylW * 0.2;
        rackG.add(_line({ points: [rackX1, rackY, pistonX, rackY], stroke: CE, strokeWidth: 2 }));   // 横杆
        rackG.add(_line({ points: [rackX0, rackY, rackX1, rackY], stroke: CE, strokeWidth: 2 }));   // 齿条底线
        const nTeeth = 11;
        for (let i = 0; i < nTeeth; i++) {
            const tx = rackX0 + ((rackX1 - rackX0) * (i + 0.5)) / nTeeth;
            rackG.add(_line({
                points: [tx - r * 0.10, rackY, tx, rackY - r * 0.20, tx + r * 0.10, rackY],
                closed: true, fill: '#ffffff', stroke: CE, strokeWidth: 1.4, lineJoin: 'round',
            }));
        }
        rackG.add(_line({ points: [pistonX, cylY + 2, pistonX, cylY + cylH - 2], stroke: CE, strokeWidth: 4 }));
        rackG.x(0);                    // 默认活塞在 2/10（左，右入口进气），通道竖直＝不导通
        g.add(rackG);

        // ⑤ 气缸下边缘 1/10、9/10 两根入口 → 五通阀顶部两个出口
        const bot = cylY + cylH;
        // viaMid = true：自五通阀**右侧出口**向上 15 px → 向右转折 → 再向上接执行气缸右入口
        const mkPipe = (sx, tx, viaMid) => {
            const pts = viaMid
                ? [tx, v5.y, tx, v5.y - 15, sx, v5.y - 15, sx, bot]
                : (Math.abs(sx - tx) < 0.6
                    ? [sx, bot, sx, v5.y]
                    : [sx, bot, sx, bot + 14, tx, bot + 14, tx, v5.y]);
            const ln = _line({ points: pts, stroke: C_PIPE_LP, strokeWidth: 3.5, lineJoin: 'round', lineCap: 'round' });
            g.add(ln);
            return ln;
        };
        // noPipes = true 时不画执行气缸的两根进气管（本机型慢转起动阀的出入口管已删除）
        const pipeL = (noPipes || skipLeft) ? null : mkPipe(cylX + cylW * 0.1, v5.x + v5.w * 0.625, false);
        const pipeR = noPipes ? null : mkPipe(cylX + cylW * 0.9, v5.x + v5.w * 0.875, true);

        this._svParts = this._svParts || {};
        this._svParts[key] = {
            chan, rackG, travel: cylW * 0.6, pos: 0, target: null, pipeL, pipeR, fillL, fillR,
            cylX, cylW, pistonX,   // 用于按活塞位置动态裁剪填充
        };
    }
    _syncStartValve(key, open) {
        const P = (this._svParts || {})[key];
        const isMsv = key === 'msv';
        // 五通阀工作位决定哪一侧出口与入口相通：
        //   左位（气动接口有气）→ 左出口通入口、右出口通大气；
        //   右位（气动接口无气）→ 右出口通入口、左出口通大气。
        // ⚠ 27 号阀入口是常供的 0.7 MPa 控制气源，两路出口必有一路有气。
        // ⚠ 执行气缸两腔的压力与其所接的**分支管路**压力相同：
        //   右腔：两只阀都接 27 号阀右上出口管路的分支（v27R）；
        //   左腔：主起动阀经 28 号阀（v28Out）、辅起动阀直接接 27 号阀左上出口管路的分支（v27L）。
        const lAir = isMsv ? this._airTest('v28Out') : this._airTest('v27L');
        const rAir = this._airTest('v27R');
        // 活塞位置**只由执行气缸两腔压力**决定（主起动阀 / 辅起动阀完全同一套）：
        //   · 左下入口有气、右下接口没气 ⇒ 活塞**向右**（pos → 1，通道转水平＝入口与出口相通）
        //   · 相反（右下有气 / 左下没气）⇒ 活塞**向左**（pos → 0，通道竖直＝不导通）
        // 「阻塞」按钮只做电气联锁（备车/报警），不干预活塞与气路。
        // 行程时间见 START_VALVE_TRAVEL_S = 1 s
        const tgt = (lAir && !rAir) ? 1 : 0;
        if (!P || (P.target === tgt && P.lAir === lAir && P.rAir === rAir)) return;
        // 阻塞状态：主起动阀 / 辅起动阀的活塞**锁定**，不随气压转动（只更新气腔着色）
        P.target = this._blocked ? (P.target === null ? 0 : P.target) : tgt;
        P.lAir = lAir;
        P.rAir = rAir;
        if (P.fillL) P.fillL.visible(lAir);           // 左入口进气 → 气缸左半蓝
        if (P.fillR) P.fillR.visible(rAir);           // 右入口进气 → 气缸右半蓝
        if (P.pipeL) P.pipeL.stroke(lAir ? C_PIPE_LP : '#c3ccd4');
        if (P.pipeR) P.pipeR.stroke(rAir ? C_PIPE_LP : '#c3ccd4');
    }
    _stepStartValve(key, dt) {
        const P = (this._svParts || {})[key];
        if (!P) return;
        const tgt = (P.target === 1 || P.target === true) ? 1 : 0;   // 1 = 右端（导通）/ 0 = 左端（断开）
        if (Math.abs(P.pos - tgt) < 1e-4) return;
        const step = (dt || 0.05) / START_VALVE_TRAVEL_S;
        P.pos += Math.sign(tgt - P.pos) * step;
        P.pos = Math.max(0, Math.min(1, P.pos));
        P.rackG.x(P.travel * P.pos);           // pos=0 → 活塞在 2/10（左）；pos=1 → 右移到 8/10（导通）
        P.chan.rotation(-90 * P.pos);          // 逆时针 90°：竖直 → 水平
        // 填充始终贴到活塞边缘
        if (P.fillL && P.fillR) {
            const px = P.pistonX + P.rackG.x();
            const leftEdge = P.cylX + 2;
            const rightEdge = P.cylX + P.cylW - 2;
            P.fillL.width(Math.max(0, px - leftEdge));
            P.fillR.x(px).width(Math.max(0, rightEdge - px));
        }
    }
    _shuttle(g, b) {
        let { x, y, w, h } = b;
        if (b.rot) {                                        // 绕中心旋转（如 −90 = 逆时针 90°）
            const wrap = new Konva.Group({
                x: x + w / 2, y: y + h / 2, rotation: b.rot, listening: false,
            });
            g.add(wrap);
            g = wrap;
            x = -w / 2;
            y = -h / 2;
        }
        const cx = x + w / 2;
        g.add(_rect({ x, y, width: w, height: h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2.2 }));

        // 上阀座 ∧：顶点直接落在**顶边**。填充层闭合但**不描边**（底边无线），斜边单独描黑
        const triTop = _line({
            points: [cx, y, x + w * 0.06, y + h * 0.28, x + w * 0.94, y + h * 0.28],
            closed: true, fill: '#ffffff', strokeEnabled: false,
        });
        g.add(triTop);
        g.add(_line({ points: [cx, y, x + w * 0.06, y + h * 0.28], stroke: C_EDGE, strokeWidth: 2, lineCap: 'round' }));
        g.add(_line({ points: [cx, y, x + w * 0.94, y + h * 0.28], stroke: C_EDGE, strokeWidth: 2, lineCap: 'round' }));

        // 下阀座 ∨：顶点直接落在**底边**（同上：填充不描边，只描两条斜边）
        const triBot = _line({
            points: [cx, y + h, x + w * 0.06, y + h * 0.72, x + w * 0.94, y + h * 0.72],
            closed: true, fill: '#ffffff', strokeEnabled: false,
        });
        g.add(triBot);
        g.add(_line({ points: [cx, y + h, x + w * 0.06, y + h * 0.72], stroke: C_EDGE, strokeWidth: 2, lineCap: 'round' }));
        g.add(_line({ points: [cx, y + h, x + w * 0.94, y + h * 0.72], stroke: C_EDGE, strokeWidth: 2, lineCap: 'round' }));

        // 中间球（随哪一路有气而上下移动）
        const ball = _circle({ x: cx, y: y + h / 2, radius: w * 0.30, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 });
        g.add(ball);

        return { ball, triTop, triBot };
    }

    /** 或门阀：上口＝起动指令、下口＝慢转电磁阀 C，出口 → 起动控制阀 V5A */
    _updateShuttle() {
        const G = this._geo;
        if (!this._svBall) return;
        const topOn = this._airTest('startCmd');          // 起动指令有气
        const botOn = this._airTest('abC');               // 慢转电磁阀 C 有输出

        const r = G.sv.w * 0.30;
        const halfW = G.sv.w * 0.44, rise = G.sv.h * 0.28;
        const d = r / Math.sin(Math.atan2(halfW, rise));   // 球心到阀座顶点的距离（相切）
        const midX = G.sv.x + G.sv.w / 2;

        let cy;
        if (topOn && botOn) cy = G.sv.y + G.sv.h / 2;
        else if (topOn) cy = G.sv.y + G.sv.h - d;
        else if (botOn) cy = G.sv.y + d;
        else cy = G.sv.y + G.sv.h / 2;

        this._svBall.position({ x: midX, y: cy });
        this._svTriTop.fill(topOn ? '#2ecc40' : '#ffffff');
        this._svTriBot.fill(botOn ? '#2ecc40' : '#ffffff');

        // 27 号阀左位：或门阀有气 **或** 33 号阀来气管路有气（33 下位出口有气）
        const out = topOn || botOn || this._airTest('v33Out');
        if (this._v5State && this._v5State.V5A !== out) this._applyFiveWay('V5A', out);
        if (this._aPipe) this._aPipe.stroke(out ? C_PIPE_LP : '#c3ccd4');   // 或门阀出口 → 起动控制阀
        if (this._cPipe) this._cPipe.stroke(botOn ? C_PIPE_LP : '#c3ccd4'); // C → 慢转控制阀
        // 100 号阀（V5B）已改为人工选择阀（机旁 / 遥控），不再由或门阀自动驱动
        this._redraw();
    }

    _cylStartValve(g, b) {
        // ── 整只阀按 K 缩放（宽、高都减为 2/3）：在 (b.x, b.y) 处建一个缩放组，
        //    内部仍按原来的尺寸绘制，图形随组一起等比缩小 ──
        const K = 2 / 3;
        const grp = new Konva.Group({ x: b.x, y: b.y, scaleX: K, scaleY: K, listening: false });
        g.add(grp);
        const x = 0, y = 0;                        // 内部一律用相对缩放组原点的局部坐标
        const CE = '#5b6b7c';
        const DARK = '#1b2430';
        const cx = x + 118;
        const BW = (76 * 2) / 3 - 6;        // 顶部矩形宽
        const HW = BW / 2;
        const AR = (44 * 2) / 3;            // 拱形半径
        const topY = y + 70;
        const ACY = y + 138;

        // ① 外框已按要求去掉（只保留阀体，不再画虚线框）

        // ② 两个入口（控制空气在右、起动空气在左下）**不画管道**：
        //    接点坐标记录在 this._geo.cv1Port（{ ctrl, air }），接管时接到该点即可。
        this._cv1Inlet = null;

        // ③ 缸体（拱形，固定）：半圆 + 两侧竖边 + 底部粗横条
        const arc = [];
        for (let i = 0; i <= 24; i++) {
            const a = Math.PI * (i / 24);
            arc.push(cx - AR * Math.cos(a), ACY - AR * Math.sin(a));
        }
        grp.add(_line({ points: arc, stroke: CE, strokeWidth: 2 }));
        // 两侧竖边延长到工字下横线两端（初始 pist.y = 5，故到 y+169）
        grp.add(_line({ points: [cx - AR, ACY, cx - AR, y + 169], stroke: CE, strokeWidth: 2 }));
        grp.add(_line({ points: [cx + AR, ACY, cx + AR, y + 169], stroke: CE, strokeWidth: 2 }));

        // ④ 顶部矩形轮廓（**固定**）：三条边，左右边延长止于拱弧
        const yJoin = ACY - Math.sqrt(Math.max(0, AR * AR - HW * HW));
        grp.add(_line({ points: [cx - HW, topY, cx + HW, topY], stroke: CE, strokeWidth: 2 }));
        grp.add(_line({ points: [cx - HW, topY, cx - HW, yJoin], stroke: CE, strokeWidth: 2 }));
        grp.add(_line({ points: [cx + HW, topY, cx + HW, yJoin], stroke: CE, strokeWidth: 2 }));

        // ④b 有气时：工字上横**上方**的矩形内区域绿色填充（表示上方受压）
        this._cv1Charge = _rect({
            x: cx - HW + 2, y: topY + 2, width: BW - 4, height: 19,
            fill: '#c8e6c9', listening: false, visible: false,
        });
        grp.add(this._cv1Charge);
        this._cv1ChargeTop = topY + 2;        // 填充顶端（固定）
        this._cv1PistTop = y + 86;            // 活塞上横基准 y（不含 pist.y 偏移）

        // ⑤ **黑色工字结构**（活塞粗条 + 活塞杆）—— 动作时只有它下移，其余不动
        const pist = new Konva.Group({ listening: false, y: 5 });     // 初始再下移 5
        pist.add(_rect({ x: cx - HW, y: y + 86, width: BW, height: 7, fill: DARK }));   // 上横（活塞）
        pist.add(_line({ points: [cx, y + 93, cx, y + 164], stroke: DARK, strokeWidth: 5 }));  // 竖杆
        pist.add(_rect({ x: cx - AR, y: y + 164, width: AR * 2, height: 6, fill: DARK }));     // 下横（底条）
        grp.add(pist);
        this._cv1Piston = pist;
        this._cv1Stroke = Math.max(2, (ACY - AR) - (y + 93) - 5);      // 活塞粗条下缘 → 拱弧上端（已扣初始 5）

        // ⑥ 工字下移后，缸体左右两侧开口处的进气流动效果（默认隐藏）
        // 开口 = 拱形两侧竖边下端（y+169）与下移后的工字下横之间的缝隙，气流由此斜向外下流出
        this._cv1Flows = [
            _line({
                points: [cx - AR + 2, y + 172, cx - AR - 22, y + 192],
                stroke: C_PIPE_LP, strokeWidth: 6, dash: [10, 8], lineCap: 'round', visible: false,
            }),
            _line({
                points: [cx + AR - 2, y + 172, cx + AR + 22, y + 192],
                stroke: C_PIPE_LP, strokeWidth: 6, dash: [10, 8], lineCap: 'round', visible: false,
            }),
        ];
        this._cv1Flows.forEach((f) => grp.add(f));
        this._cv1FlowPhase = 0;

        // 名称标注画在缩放组之外（字号不受缩放影响），居中于缩放后的阀体下方
        this._cap(g, b.x + 118 * K - b.w / 2 - 20, b.y + 194 * K - 12, b.w, '1号气缸起动阀', 13.5, '#10222b');   // 上移 12、左移 20
    }
    _syncCylPiston(hasAir) {
        if (this._cv1Piston) this._cv1Piston.y(hasAir ? 5 + this._cv1Stroke : 5);
        if (this._cv1Inlet) this._cv1Inlet.stroke(hasAir ? C_PIPE_LP : '#c3ccd4');
        if (this._cv1Charge && this._cv1Piston) {
            const h = (this._cv1PistTop + this._cv1Piston.y()) - this._cv1ChargeTop;
            this._cv1Charge.height(Math.max(4, h));   // 填充始终贴到活塞上横的上缘
            this._cv1Charge.visible(!!hasAir);
        }
        (this._cv1Flows || []).forEach((f) => f.visible(!!hasAir));
    }

    // ═══════════════════════════════════════════════════════
    //  管路（只保留主起动阀 / 慢转起动阀相关的起动空气主管 + 必要的控制气管）
    // ═══════════════════════════════════════════════════════

    _drawPipes(s) {
        const G = this._geo;
        const msvL = G.msvC.x - G.msvC.r, msvR = G.msvC.x + G.msvC.r;
        const stvL = G.stvC.x - G.stvC.r, stvR = G.stvC.x + G.stvC.r;

        // ① 底部控制空气总管、盘车机机械阀管路、去往 28 号阀入口的引线：均已按要求删除

        // ⑤ 或门阀的进 / 出气管已按要求删除

        // ⑤a 顶部主管**左端**向下 → 向右 → 1 号气缸起动阀的左下接口（起动空气入口）
        if (G.cv1Port && G.cv1Port.air) {
            const A = G.cv1Port.air;
            this._pipe(s, [G.airInX, G.topY, G.airInX, A.y, A.x, A.y], 6, C_PIPE, 'airAfter');
        }

        // ⑤j 84 号阀右阀位右上输出 → 85 号阀下端输入
        if (G.v84 && G.sv) {
            const ox84 = G.v84.x - (3 * G.v84.w) / 4;          // 84 实际绘制基准
            const x84 = ox84 + (G.v84.w * 2) / 3;              // 84 右格上边缘 2/3
            const y84 = G.v84.y - G.v84.h / 2;                 // 上沿
            const xs = G.sv.x + G.sv.w / 2, ys = G.sv.y + G.sv.h;   // 85 下端入口
            this._pipe84to85 = this._pipe(s, [x84, y84, x84, ys, xs, ys], 3.5, C_PIPE_RED, 'v84Out');
        }
        // ⑤k 85 号阀右端输出 → 右 20 → 向上 → 向左 → 向上 → 38 号阀下端气动控制接口
        if (G.sv && G.v38) {
            const xo = G.sv.x + G.sv.w, yo = G.sv.y + G.sv.h / 2;   // 85 右端输出
            const xr = xo + 20;                                      // 右 20
            const yMid = 480;                                        // 中间转折高度
            const x38 = G.v38.x + G.v38.w / 2, y38 = G.v38.y + G.v38.h + 13;   // 38 下端气动口
            G.pipe85to38 = [xo, yo, xr, yo, xr, yMid, x38, yMid, x38, y38];
            this._pipe85to38 = this._pipe(s, G.pipe85to38, 3.5, C_PIPE_RED, 'v38Pilot');
        }

        // ⑤l 80 → 86 / 88 / 90，再向上到 87 / 89 / 91（与 84 / 85 对称）
        [['v86', 'v87'], ['v88', 'v89'], ['v90', 'v91']].forEach(([kv, ks]) => {
            const A = G[kv], S = G[ks];
            if (!A || !S) return;
            const ox = A.x - (3 * A.w) / 4;
            const xIn = ox + A.w / 3, yIn = A.y + A.h / 2;
            const xOut = ox + (A.w * 2) / 3, yOut = A.y - A.h / 2;
            const xsS = S.x + S.w / 2, ysS = S.y + S.h;
            this._pipe(s, [132.5, 803.75, xIn, 803.75, xIn, yIn], 3.5, C_PIPE_LP, 'v80Out');
            this._pipe(s, [xOut, yOut, xOut, ysS, xsS, ysS], 3.5, C_PIPE_RED, kv + 'Out');
        });

        // ⑤i 80 号阀（上阀位右下接口）→ 向右、向上引入 84 号阀右阀位左下输入接口
        if (G.v84) {
            const y0 = 803.75;                                 // 80 号阀上阀位右下接口（与下方向左箭头终点对齐）
            const ox84 = G.v84.x - (3 * G.v84.w) / 4;         // 84 实际绘制基准（_placeThreeWay 偏移 3W/4）
            const x1 = ox84 + G.v84.w / 3;                    // 84 右格下边缘 1/3
            const y1 = G.v84.y + G.v84.h / 2;                  // 84 下沿
            this._pipe80to84 = this._pipe(s, [132.5, y0, x1, y0, x1, y1], 3.5, C_PIPE_LP, 'v80Out');
        }

        // ⑤g 空气分配器：输出口 → 1 号气缸起动阀右上控制接口
        if (G.adPorts && G.cv1Port) {
            const O = G.adPorts.out, C = G.cv1Port.ctrl;
            this._pipe(s, [O.x, O.y, C.x, O.y, C.x, C.y], 3.5, C_PIPE_LP, 'adOut');
        }
        // ⑤h 117 号阀上阀位左上输出接口 → 空气分配器控制口
        if (G.adPorts && G.v117) {
            const C = G.adPorts.ctrl;
            const y117 = G.v117.y + 10;
            const xL = G.v117.x - 15;                        // 向左 15 px
            this._pipe(s, [G.v117.x, y117, xL, y117, xL, C.y, C.x, C.y], 3.5, C_PIPE_LP, 'v117Out');
        }

        // ⑤f1 26 号阀左下输出 → 空气分配器输入口
        if (G.pipe26toAD) this._pipe(s, G.pipe26toAD, 3.5, C_PIPE_LP, 'v26Out');
        // ⑤f2 26 号阀左下输出 → 117 号阀上阀位右下接口
        if (G.pipe26to117) this._pipe26to117 = this._pipe(s, G.pipe26to117, 3.5, C_PIPE_LP, 'v26Out');
        // ⑤f3 26 号阀左下输出 → 空气分配器输入口（旧）
        if (G.pipe26to117) this._pipe26to117 = this._pipe(s, G.pipe26to117, 3.5, C_PIPE_LP, 'v26Out');

        // ⑤e 23 → 25 管路中点 → 117 号阀下端气路接口
        if (G.pipe23to117) this._pipe23to117 = this._pipe(s, G.pipe23to117, 3.5, C_PIPE_RED, 'v23Out');   // 随 117 阀位伸缩

        // ⑤d 26 号阀气控口（右端外 18 px）→ 向下接 27 号阀左侧先导管（33 → 27 那条）
        if (G.v26) {
            const xr = G.v26.x + G.v26.w + 13;                   // 气控口右缘（基准位）
            const ya = G.v26.y + G.v26.h / 2;                    // 阀体（气控口）中线
            const xd = xr + 65;                                  // 右缘再往右 65 px（转折点固定）
            G.v26Pipes = { xr, ya, xd, yEnd: G.ctrl27.y };
            this._pipe26pilot = this._pipe(s, [xr, ya, xd, ya, xd, G.ctrl27.y], 3.5, C_PIPE_LP, 'v26Pilot');
        }

        // ⑤c 118 号阀（左阀位下边中间）→ 26 号阀（左阀位左上输入接口）
        if (G.pipe118to26) this._pipe(s, G.pipe118to26, 3.5, C_PIPE_LP, 'mv2aOut');

        // ⑤b 顶部主管（下游段）向下引管 → 118 号阀左阀位上边输入接口
        if (G.distIn) this._pipeDistIn = this._pipe(s, [G.distIn.x, G.topY, G.distIn.x, G.distIn.y], 3.5, C_PIPE, 'airAfter');   // 细管（不随阀位移动）

        // ⑥ 起动空气主管：气源模块（右上角）→ 主起动阀右侧 → 主起动阀 → 左侧下游总管
        this._pipe(s, [msvR, G.topY, G.topX2, G.topY], 7, C_PIPE, 'airMain');    // 气源侧
        this._pipe(s, [G.airInX, G.topY, msvL, G.topY], 7, C_PIPE, 'airAfter');  // 主起动阀下游
        // ⑥b 气源模块左接口 → 顶部主管（短管，挂气源键）
        this._pipe(s, [G.airSrc.x - 18, G.topY, G.airSrc.x, G.topY], 7, C_PIPE, 'airMain');

        // ⑦ 慢转起动阀：与主起动阀并联（左端接上游、右端接下游总管）
        this._pipe(s, [G.msvBranchX, G.topY, G.msvBranchX, G.stvC.y, stvL, G.stvC.y], 6, C_PIPE, 'airAfter');
        this._pipe(s, [stvR, G.stvC.y, G.stvOutX, G.stvC.y, G.stvOutX, G.topY], 6, C_PIPE, 'airMain');   // 气源出口支路（随气源着色）

        // ⑧ 气缸起动阀入口管、⑨ 空气分配器进 / 出气管：均已按要求删除

        // ⑭ 0.7 MPa 控制气源信号（蓝色小圆「0」）→ 27 号阀右格下边中部入口
        {
            const A = G.airSig27;
            this._pipe(s, [A.cx, A.cy - A.r, A.cx, A.inY], 3.5, C_PIPE_LP, 'v27In');
        }

        // ⑰ 100 号阀（下位·右上出口）→ 101 号阀（下位·左下入口），两者同高 ⇒ 水平直管
        if (G.pipe100to101) this._pipe(s, G.pipe100to101, 3.5, C_PIPE_LP, 'v100UpOut');
        // ⑱ 上述管的中点分支 → 102 号阀（下位·左下口）
        if (G.pipe101to102) this._pipe(s, G.pipe101to102, 3.5, C_PIPE_LP, 'v100UpOut');
        // ⑲ 102 右下角出口 → 103 上端入口；⑳ 101 出口 → 103 下端入口
        if (G.pipe102to103) this._pipe(s, G.pipe102to103, 3.5, C_PIPE_RED, 'v102Out');
        if (G.pipe101to103) this._pipe(s, G.pipe101to103, 3.5, C_PIPE_LP, 'v101Out');
        // ㉑ 101→103 管中间分支 → 102 底部气路控制口
        if (G.pipe102pilot) this._pipe102pilot = this._pipe(s, G.pipe102pilot, 3.5, C_PIPE_LP, 'v101Out');
        // ㉗ 0 号控制气源 → 左 20 → 分两路（上接 25 上阀位右下入口、下接 38 上阀位右下入口）
        if (G.pipe38src) this._pipe(s, G.pipe38src, 3.5, C_PIPE_LP);
        if (G.pipe38srcUp) this._pipe(s, G.pipe38srcUp, 3.5, C_PIPE_LP);
        if (G.pipe38srcDn) this._pipe(s, G.pipe38srcDn, 3.5, C_PIPE_LP);

        // ㉖ 38 号阀上阀位左上出口 → 23 号阀右边入口（水平直管）
        if (G.pipe38to23) this._pipe(s, G.pipe38to23, 3.5, C_PIPE_RED, 'v38Out');
        // 33 号阀上阀位左上出口 → 27 号阀左侧气压控制口（终点随 27 阀位平移）
        if (G.pipe33to27) this._pipe33to27 = this._pipe(s, G.pipe33to27, 3.5, C_PIPE_LP, 'v33Out');
        // 0 号控制气源 → 115 号阀左阀位·右下接口（入口）
        if (G.pipe115src) this._pipe115src = this._pipe(s, G.pipe115src, 3.5, C_PIPE_LP, 'v115In');

        // 115 号阀左阀位·右上输出接口 → 33 号阀上位·右下接口
        if (G.pipe115to33) this._pipe115to33 = this._pipe(s, G.pipe115to33, 3.5, C_PIPE_LP, 'v115Out');

        // 31 号阀上端出口 → 33 号阀下端气压控制口（33 阀体位移时伸缩）
        if (G.pipe31to33) this._pipe31to33 = this._pipe(s, G.pipe31to33, 3.5, C_PIPE_LP, 'v31Out');

        // ㉕ 23 号阀上端输出 → 25 号阀底部气路控制口
        if (G.pipe23to25) this._pipe23to25 = this._pipe(s, G.pipe23to25, 3.5, C_PIPE_RED, 'v23Out');

        // ㉔ 103→104 管中点 → 向上 → 右接 23 号阀左边入口
        if (G.pipe103to23) this._pipe(s, G.pipe103to23, 3.5, C_PIPE_RED, 'v103Out');

        // ㉓ 101 出口 → 31 号阀左侧入口（水平直管）
        if (G.pipe101to31) this._pipe(s, G.pipe101to31, 3.5, C_PIPE_LP, 'v101Out');

        // ㉒ 103 出口 →（单向节流阀 104）→ 105 下位左侧中部入口
        if (G.pipe103to104) this._pipe(s, G.pipe103to104, 3.5, C_PIPE_RED, 'v103Out');   // 通往 23 的支路段
        if (G.pipe104to105) this._pipe(s, G.pipe104to105, 3.5, C_PIPE_LP, 'v104Out');   // 104 → 105 段（保持蓝色）
        if (G.throttle104) this._oneWayThrottle(s, G.throttle104);
        // 33 号阀上阀位泄放：管路 → 单向节流阀 → 大气圈
        if (G.v33Vent) {
            const V = G.v33Vent;
            this._pipe(s, V.pipe, 3.5, C_PIPE_LP, 'v33Vent');
            this._oneWayThrottle(s, V.throttle, { flip: true, oneWayDX: -10 });   // 32 号阀：方向反过来、单向阀左移 10
            this._valveNo(s, V.no);                               // 「32」编号（放在阀体左侧）
            this._pipe(s, [V.throttle.x + V.throttle.w, V.air.cy, V.air.cx - V.air.r, V.air.cy], 3.5, C_PIPE_LP, 'v33Vent');
            s.add(_circle({
                x: V.air.cx, y: V.air.cy, radius: V.air.r,
                fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8,
            }));
        }

        // ⑯ 100 号阀（下位·右下出口）→ 80 号阀（下位·左侧中部入口）
        if (G.pipe100to80) this._pipe(s, G.pipe100to80, 3.5, C_PIPE_LP, 'v100LowOut');

        // ⑮ 100 号阀：0.7 MPa 控制气源「0」→ 下位左侧入口（同一模式：蓝色小圆 + 方框编号）
        {
            const A = G.airSig100;
            this._pipe(s, [A.cx + A.r, A.cy, A.inX, A.inY], 3.5, C_PIPE_LP);
        }

        // ⑩ 27 号阀（起动控制阀）左上出口 → 28 号阀（慢转电磁阀）右下入口
        {
            const ax = G.v5a.x + G.v5a.w * 0.625;      // 27 号阀左出口
            const yMid = G.v5a.y - 15;
            this._pipe(s, [ax, G.v5a.y, ax, yMid, G.cvalPort.inX, yMid, G.cvalPort.inX, G.cvalPort.inY],
                3.5, C_PIPE_LP, 'v27L');
        }
        // ⑫ 28 号阀右下入口管：距入口 15 px 处向左、向上引入辅起动阀执行气缸左入口
        //    该管是 27 号阀**左上出口**管路（⑩）的分支 —— 压力相同，故同样挂 'v27L'
        {
            const yb = G.cvalPort.inY + 15;
            this._pipe(s, [G.cvalPort.inX, yb, G.stvCylL, yb, G.stvCylL, G.stvBotY], 3.5, C_PIPE_LP, 'v27L');
        }
        // ⑬ 主起动阀右下入口管：距入口 70 px 处向左、向上引出到辅起动阀执行气缸右入口
        //    该管是 27 号阀**右上出口**管路（主起动阀右腔进气管 pipeR）的分支 —— 压力相同，故同样挂 'v27R'
        {
            const yb = G.msvBotY + 70;
            this._pipe(s, [G.msvRightInX, yb, G.stvCylR, yb, G.stvCylR, G.stvBotY], 3.5, C_PIPE_LP, 'v27R');
        }

        // ⑪ 慢转电磁阀左上出口 → 主起动阀左侧入口（就近上折、右折、再上折）
        {
            const yB = G.msvBotY + 48;                  // 从顶部总管下方绕入执行气缸
            this._pipe(s, [
                G.cvalPort.outX, G.cvalPort.outY, G.cvalPort.outX, yB,
                G.msvLeftInX, yB, G.msvLeftInX, G.msvBotY,
            ], 3.5, C_PIPE_LP, 'v28Out');
        }
    }

    // ═══════════════════════════════════════════════════════
    //  静态图
    // ═══════════════════════════════════════════════════════

    _drawStatic() {
        const G = this._geo;
        const s = this._staticGroup;
        this._drawPipes(this._pipeGroup);

        // ── ① 气源链：手动截止阀 → 调压阀 → 单向阀 ──
        // 手动截止阀 / 单向阀 / 调压阀：已按要求删除（不画器件、不画标注、不设热区）

        // ② 起动空气数值框 / 气源标注与箭头已按要求删除

        // ── ③ 主起动阀（工作 / 阻塞 两个按键 + 指示灯底框）──
        this._cap(s, G.label.mainValve.x, G.label.mainValve.y, G.label.mainValve.w, '主起动阀', 12.5);
        this._cap(s, G.label.workKey.x, G.label.workKey.y, G.label.workKey.w, '工作', 13);
        this._cap(s, G.label.blockKey.x, G.label.blockKey.y, G.label.blockKey.w, '阻塞', 13);
        // 空气分配器名称标注（上方）
        if (G.airdist) {
            this._cap(s, G.airdist.x + G.airdist.w / 2 - 45, G.airdist.y - 32, 90, '空气分配器', 11.5, '#3a4756');
        }
        s.add(_rect({ x: G.workKey.x, y: G.workKey.y, width: G.workKey.w, height: G.workKey.h, fill: '#d8dcdd', stroke: '#8b939a', strokeWidth: 1.2 }));
        s.add(_rect({ x: G.blockKey.x, y: G.blockKey.y, width: G.blockKey.w, height: G.blockKey.h, fill: '#d8dcdd', stroke: '#8b939a', strokeWidth: 1.2 }));

        // ── ④ 慢转起动阀 ──
        this._cap(s, G.label.slowValve.x, G.label.slowValve.y, G.label.slowValve.w, '辅起动阀', 12);

        // ── ⑤ 空气分配器（气缸起动阀上游的手动两位两通阀）──
        // 118 号阀的编号圆圈随 28 号阀一行一起绘制

        // ── ⑥ 慢转电磁阀 / 或门阀 / 两只控制阀 ──
        // 慢转电磁阀 = 28 号阀：白底圆圈 + 粗体编号
        this._valveNo(s, G.label.slowSolenoidNo);
        // 空气分配器 = 118 号阀（同样的圆圈 + 编号）
        this._valveNo(s, G.label.distributorNo);
        this._valveNo(s, G.label.v26No);        // 26 号阀
        this._valveNo(s, G.label.v117No);       // 117 号阀
        // 0.7 MPa 控制气源信号：蓝色小圆 + 方框编号「0」
        {
            const A = G.airSig27;
            this._airSource(s, A.cx, A.cy, A.code, A.r);
        }
        {
            const A = G.airSig100;
            this._airSource(s, A.cx, A.cy, A.code, A.r, 'top');   // 编号方框放在圆上方（出管朝右）
        }
        {
            const A = G.airSig38;
            this._airSource(s, A.cx, A.cy, A.code, A.r);          // 38 上方的 0 号控制气源（出管朝左）
        }
        {
            const A = G.v115In;
            this._airSource(s, A.cx, A.cy, A.code, A.r);          // 115 下方的 0 号控制气源（出管朝上）
        }
        // 「或门阀」文字标注已按要求删除
        // 起动控制阀 = 27 号阀：白底圆圈 + 粗体编号
        this._valveNo(s, G.label.startCtrlNo);
        this._valveNo(s, G.label.slowCtrlNo);   // 100 号阀（机旁 / 遥控）
        this._valveNo(s, G.label.v80No);        // 80 号阀（驾控 / 集控）
        this._valveNo(s, G.label.v105No);       // 105 号阀（机旁 正车 / 倒车）
        this._valveNo(s, G.label.mechValveNo);  // 101 号阀
        this._valveNo(s, G.label.v102No);       // 102 号阀
        this._valveNo(s, G.label.v63No);        // 63 号阀
        this._valveNo(s, G.label.v103No);       // 103 号阀（或门阀）
        this._valveNo(s, G.label.v104No);       // 104 号阀（单向节流阀）
        this._valveNo(s, G.label.v85No);        // 85 号阀（或门阀）
        this._valveNo(s, G.label.v25No);        // 25 号阀
        this._valveNo(s, G.label.v38No);        // 38 号阀
        this._valveNo(s, G.label.v33No);        // 33 号阀（38 的复制件）
        this._valveNo(s, G.label.v115No);       // 115 号阀（盘车机联锁）
        this._valveNo(s, G.label.v84No);        // 84 号阀
        this._valveNo(s, G.label.v86No);        // 86 号阀
        this._valveNo(s, G.label.v88No);        // 88 号阀
        this._valveNo(s, G.label.v90No);        // 90 号阀
        this._valveNo(s, G.label.v87No);        // 87 号阀
        this._valveNo(s, G.label.v89No);        // 89 号阀
        this._valveNo(s, G.label.v91No);        // 91 号阀
        this._valveNo(s, G.label.v23No);        // 23 号阀（或门阀）
        this._valveNo(s, G.label.v31No);        // 31 号阀（或门阀）

        // ── ⑦ 气缸起动阀（框体在动态层绘制）──
        // ── ⑧ 盘车机 ──
        s.add(_rect({ x: G.tg.x, y: G.tg.y, width: G.tg.w, height: G.tg.h, fill: '#ffffff', stroke: '#6f7c8a', strokeWidth: 1.8, cornerRadius: 6 }));
        this._cap(s, G.label.turningGear.x, G.label.turningGear.y, G.label.turningGear.w, '盘车机', 14.5);
        // 状态标签底框：随状态文字一起上移（框高 50，上下留白均匀）
        s.add(_rect({ x: G.tg.x + 8, y: G.tg.y + 20, width: G.tg.w - 16, height: 18, fill: C_BOX, stroke: '#08307c', strokeWidth: 1.2, cornerRadius: 4 }));

        // ── ⑨ 控制气源两位三通阀（名称标注在阀体右边）──
        // 控制气源阀：已删除

        // ⑩ 控制空气 / 主机转速 数值框已按要求删除
    }

    // ═══════════════════════════════════════════════════════
    //  动态
    // ═══════════════════════════════════════════════════════

    _createDynamic() {
        const G = this._geo;
        const d = this._dynamicGroup;

        // 手动截止阀：已删除

        // ── 84 号阀：28 号阀的复制件（横置两位三通，线圈 + 弹簧 + 慢转专用格内符号）──
        this._threeWayManual(G.v84.x, G.v84.y, G.v84.w, G.v84.h, 0, 'v84', {
            swap: true, coil: true, spring: true, initShift: false, fillOnLeft: false, cells84: true,  // 默认未通电（左阀位、线圈不亮）
        });
        this._placeThreeWay('v84');
        this._syncThreeWay('v84');
        // 86 / 88 / 90：84 的复制件
        ['v86', 'v88', 'v90'].forEach((k) => {
            const A = G[k];
            this._threeWayManual(A.x, A.y, A.w, A.h, 0, k, {
                swap: true, coil: true, spring: true, initShift: false, fillOnLeft: false, cells84: true,
            });
            this._placeThreeWay(k);
            this._syncThreeWay(k);
        });
        // 87 / 89 / 91：85 的复制件
        ['v87', 'v89', 'v91'].forEach((k) => {
            const A = G[k];
            this._shuttle(this._dynamicGroup, { x: A.x, y: A.y, w: A.w, h: A.h });
        });

        // ── 慢转电磁阀 C（竖置：上格卸放 / 下格直通，上方线圈、下方弹簧）──
        // 慢转电磁阀：阀体横置（原竖置再逆时针转 90°）
        this._threeWayManual(G.cval.x, G.cval.y, G.cval.w, G.cval.h, 0, 'abc2', {
            swap: true, coil: true, spring: true, initShift: false, fillOnLeft: false, slowCells: true,
        });
        this._placeThreeWay('abc2');
        this._syncThreeWay('abc2');

        // ── 两只气动控制的两位五通换向阀 + 或门阀 ──
        this._v5Group = new Konva.Group({ listening: false });
        this._dynamicGroup.add(this._v5Group);
        // 选择阀默认位置：100 = 机旁(上位)、80 = 集控(上位)、105 = 正车(下位)；true = 上位
        this._v5State = { V5A: false, V5B: true, V80: true, V105: false };   // 100 号阀默认**机旁**（与机旁面板一致）
        this._v5Parts = {};
        this._fiveTwo(this._v5Group, G.v5a, null, 'V5A');
        // 三只选择阀：两位五通阀体（竖置 90°），左端机械手柄、右端不画弹簧
        this._selGrp = {};
        SELECTORS.forEach((s) => {
            this._fiveTwo(this._v5Group, G[s.geo], null, s.key,
                { coil: false, spring: false, handle: true });
            const grp = new Konva.Group({ listening: false });
            this._dynamicGroup.add(grp);
            this._selGrp[s.key] = grp;
        });
        SELECTORS.forEach((s) => this._syncSelector(s.key));
        {
            const sh = this._shuttle(this._v5Group, G.sv);
            this._svBall = sh.ball;
            this._svTriTop = sh.triTop;
            this._svTriBot = sh.triBot;
        }
        // 103 号阀：102 号阀右边的或门阀（静态显示）
        if (G.sv103) this._shuttle(this._dynamicGroup, G.sv103);
        // 23 / 31 号阀（或门阀，静态显示）
        if (G.sv23) this._shuttle(this._dynamicGroup, G.sv23);
        if (G.sv31) this._shuttle(this._dynamicGroup, G.sv31);

        // ── 气缸起动阀 ──
        this._cv1Group = new Konva.Group({ listening: false });
        this._dynamicGroup.add(this._cv1Group);
        this._cylStartValve(this._cv1Group, G.cv1);

        // ── 空气分配器（手动两位两通，默认右位＝切断）──
        this._twoWayManual(G.distributor.x + G.distributor.w / 2, G.distributor.y + G.distributor.h / 2,
            G.distributor.w / 2, G.distributor.h, 'mv2a', 180);   // 旋转 180°
        this.setTwoWay('mv2a', false);   // 118 号阀默认工作在**右位**

        // ── 主起动阀 / 慢转起动阀（阀芯通道 + 齿条 + 执行气缸）──
        this._svGroup = new Konva.Group({ listening: false });
        this._dynamicGroup.add(this._svGroup);
        this._svParts = {};
        this._startValve(this._svGroup, G.msvC.x, G.msvC.y, G.msvC.r, G.v5a, 'msv', false, true);   // 左侧进气管改由慢转电磁阀串联
        this._startValve(this._svGroup, G.stvC.x, G.stvC.y, G.stvC.r, G.v5b, 'stv', true);

        // 慢转控制阀的进 / 出气管已按要求删除

        // 或门阀出口管已按要求删除

        this._updateShuttle();                 // 管路就绪后初始化

        // ── 盘车机联锁的机械二位三通阀（初始左位＝通）──
        this._mechShift = false;
        this._mechShiftUp = false;
        this._v101Hold = false;                    // 101 号阀双击锁定「按住」
        // 三只竖立机械阀的按压状态：{ up: 上位, pressed: 按下 }
        this._mechSt = {
            v101: { up: false, pressed: false }, v102: { up: false, pressed: false },
            v63: { up: false, pressed: false }, v25: { up: true, pressed: false },
            v38: { up: true, pressed: false }, v33: { up: true, pressed: false },
            v26: { up: true, pressed: false }, v117: { up: true, pressed: false },
        };
        this._mvGroup = new Konva.Group({ listening: false });
        this._dynamicGroup.add(this._mvGroup);
        this._mech3Way();

        // 控制气源阀：已删除（控制空气视为常通）
        this._syncValves();

        // 主起动阀「工作 / 阻塞」指示灯
        this._blocked = false;                 // 默认**工作**位（非阻塞）
        this._blkAlarm = true;
        this._workLamp = _rect({ x: G.workKey.x, y: G.workKey.y, width: G.workKey.w, height: G.workKey.h, fill: '#c9ccce', stroke: '#8b939a', strokeWidth: 1.2 });
        d.add(this._workLamp);
        this._blockLamp = _rect({ x: G.blockKey.x, y: G.blockKey.y, width: G.blockKey.w, height: G.blockKey.h, fill: '#e53935', stroke: '#8b939a', strokeWidth: 1.2 });
        d.add(this._blockLamp);

        // 盘车机状态文字
        this._tgTxt = _text({
            x: G.tg.x + 4, y: G.tg.y + 22, width: G.tg.w - 8,   // 上移 10；宽度随框内缩，字号略减以保持单行
            align: 'center', fontSize: 12.5, fontStyle: 'bold', fill: '#ffffff', text: 'Disengaged',
        });
        d.add(this._tgTxt);

        // ── 起动空气气源模块（右上角小长方形）：有气 3 MPa 淡蓝、无气浅灰 ──
        this._srcRect = _rect({
            x: G.airSrc.x, y: G.airSrc.y, width: G.airSrc.w, height: G.airSrc.h,
            fill: '#d8dcdd', stroke: '#1b2430', strokeWidth: 2, cornerRadius: 3,
        });
        d.add(this._srcRect);
        this._srcVal = _text({
            x: G.airSrc.x, y: G.airSrc.y + 6, width: G.airSrc.w,
            align: 'center', fontSize: 10.5, fontStyle: 'bold', fill: '#7a848c', text: '0',
        });
        this._srcUnit = _text({
            x: G.airSrc.x, y: G.airSrc.y + 22, width: G.airSrc.w,
            align: 'center', fontSize: 7.5, fill: '#9aa4ac', text: 'MPa',
        });
        d.add(this._srcVal); d.add(this._srcUnit);
        this._syncAirSource();

        // ── 空气分配器（动态：控制口有气整体淡蓝、滚轮随倒车镜像）──
        this._adGroup = new Konva.Group({ listening: false });
        d.add(this._adGroup);
        this._drawAirDist();

        // 起动时顶部主管加压色带
        this._busGlow = _line({
            points: [G.msvC.x + G.msvC.r, G.topY, G.topX2, G.topY],
            stroke: '#3fbf4a', strokeWidth: 7, lineCap: 'round', opacity: 0,
        });
        d.add(this._busGlow);
    }

    // ═══════════════════════════════════════════════════════
    //  交互
    // ═══════════════════════════════════════════════════════

    _bindInteraction() {
        const G = this._geo;
        const M = this.model;
        const mk = (id, x, y, w, h, onClick) => {
            const hit = this.addClickablePart(id, x, y, w, h);
            if (onClick) hit.on('click tap', (e) => { e.cancelBubble = true; onClick(); this._redraw(); });
            return hit;
        };

        mk('slow-solenoid', G.cvalHit.x, G.cvalHit.y, G.cvalHit.w, G.cvalHit.h,
            () => this.toggleThreeWay('abc2'));

        // 起动空气气源模块：双击切换有气 / 无气（单击只高亮，无提示）
        {
            const hit = this.addClickablePart('air-supply',
                G.airSrc.x - 8, G.airSrc.y - 8, G.airSrc.w + 16, G.airSrc.h + 16);
            hit.on('dblclick', (e) => {
                if (e) e.cancelBubble = true;
                this.toggleAirSupply();
                this._redraw();
            });
        }
        mk('work-btn', G.workKey.x, G.workKey.y, G.workKey.w, G.workKey.h, () => this.setBlock(false));
        mk('block-btn', G.blockKey.x, G.blockKey.y, G.blockKey.w, G.blockKey.h, () => this.setBlock(true));

        mk('main-valve', G.msv.x - 6, G.msv.y - 10, G.msv.w + 12, G.msv.h + 46, () => {
            this._tip(M.mainStartValveOpen
                ? '主起动阀：工作中（起动空气送向气缸起动阀）'
                : '主起动阀：阻塞（切断起动空气）');
        });
        mk('slow-valve', G.stvHit.x, G.stvHit.y, G.stvHit.w, G.stvHit.h,
            () => this._tip('慢转起动阀：慢转时小流量供气，检查各缸起动阀动作'));

        mk('air-distributor', G.distributor.x - 8, G.distributor.y - 30, G.distributor.w + 78, G.distributor.h + 56, () => this.toggleTwoWay('mv2a'));
        mk('cyl-start-valve', G.cv1Hit.x, G.cv1Hit.y, G.cv1Hit.w, G.cv1Hit.h, () => this._tip('气缸起动阀（由起动空气推动）'));

        // 两只控制阀的阀位只由左侧气动接口的气压决定，热区仅作部件标识
        mk('start-ctrl-valve', G.v5a.x - 6, G.v5a.y - 12, G.v5a.w + 40, G.v5a.h + 24, null);
        mk('slow-ctrl-valve', G.sel.V5B.hit.x, G.sel.V5B.hit.y, G.sel.V5B.hit.w, G.sel.V5B.hit.h, () => {
            this.toggleSelector('V5B');
            // 同步机旁面板：100 号阀 机旁（上位）/ 遥控（下位）
            if (M && M.setLocalChangeover) M.setLocalChangeover(this.isLocal100() ? 'EMERGENCY' : 'NORMAL');
        });
        mk('v80', G.sel.V80.hit.x, G.sel.V80.hit.y, G.sel.V80.hit.w, G.sel.V80.hit.h,
            () => this.toggleSelector('V80'));
        mk('v105', G.sel.V105.hit.x, G.sel.V105.hit.y, G.sel.V105.hit.w, G.sel.V105.hit.h, () => {
            this.toggleSelector('V105');
            // 同步机旁面板：105 号阀 倒车（上位）/ 正车（下位）
            if (M && M.setReversing105) M.setReversing105(this._v5State.V105 ? 'ASTERN' : 'AHEAD');
        });
        mk('or-valve', G.sv.x - 14, G.sv.y - 20, G.sv.w + 28, G.sv.h + 40, () => this._tip('或门阀：起动指令与慢转指令相“或”'));

        // 84 / 86 / 88 / 90：点击切换阀位（同一套交互）
        ['v84', 'v86', 'v88', 'v90'].forEach((k) => {
            const b = G[k];
            mk(k, b.x - 60, b.y - 22, b.w + 90, b.h + 44, () => this.toggleThreeWay(k));
        });

        // 三只竖立机械阀：按住阀体＝压下（上位 + 手柄引线减半），松开复原（下位 + 引线还原）
        MECH_VALS.forEach((v) => {
            if (v.noHit) return;
            const b = G[v.geo];
            const hit = this.addClickablePart(v.key, b.x - 6, b.y - 30, b.w + 12, b.h + 36);
            const press = (e) => {
                if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
                // 自锁型（102）：按下即到上位并**永久保持**（引出线保持缩短），再按不复位；
                // 只有下端气压口有气时才会被复位（见 tick）。其余阀为按住式。
                this._mechSt[v.key] = { up: true, pressed: true };
                this._mech3Way();
                // 同步机旁面板：102 停车阀（自锁）/ 101 起动阀（按住）
                if (v.key === 'v102') { if (M && M.pressStopValve102) M.pressStopValve102(); }
                else if (v.key === 'v101') { if (M && M.pressStartValve101) M.pressStartValve101(); }
            };
            const release = () => {
                if (v.latch) return;                       // 自锁型：松开不复位、引线保持缩短
                if (v.key === 'v101' && this._v101Hold) return;   // 双击锁定按住：松开也不复位
                const st = this._mechSt[v.key];
                if (!st || !st.pressed) return;
                this._mechSt[v.key] = { up: false, pressed: false };
                this._mech3Way();
                if (v.key === 'v101' && M && M.releaseStartValve101) M.releaseStartValve101();
            };
            hit.on('mousedown touchstart', press);
            hit.on('mouseup touchend mouseleave', release);
            if (v.key === 'v101') {
                hit.on('dblclick', (e) => {
                    if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
                    this._v101Hold = !this._v101Hold;
                    if (this._v101Hold) {
                        this._mechSt.v101 = { up: true, pressed: true };
                        if (M && M.pressStartValve101) M.pressStartValve101();
                    } else {
                        this._mechSt.v101 = { up: false, pressed: false };
                        if (M && M.releaseStartValve101) M.releaseStartValve101();
                    }
                    this._mech3Way();
                    this._redraw();
                });
            }
            this._releaseFns = this._releaseFns || [];
            this._releaseFns.push(release);
        });
        {
            const st = this.group.getStage();
            if (st && !this._v101Bound) {
                this._v101Bound = true;
                st.on('mouseup touchend', () => {
                    let any = false;
                    (this._releaseFns || []).forEach((f) => {
                        const before = Object.values(this._mechSt).some((s) => s.pressed);
                        f();
                        if (before) any = true;
                    });
                    if (any) this._mech3Way();
                });
            }
        }

        mk('turning-gear', G.tg.x, G.tg.y, G.tg.w, G.tg.h, () => {
            if (M.running || M.starting) return;          // 运行中：盘车机不切换、不反应
            M.toggleTurningGear();
            this._tip(M.turningGearOut ? '盘车机脱开（允许起动）' : '盘车机合上（禁止起动）');
        });

    }

    // ═══════════════════════════════════════════════════════
    //  每帧刷新
    // ═══════════════════════════════════════════════════════

    tick() {
        const G = this._geo;
        const M = this.model;
        if (!M) return;
        const dt = 1 / 20;

        // 与机旁面板的 100 / 101 / 102 / 105 双向同步（模型为准）
        this._syncFromLocalModel();

        // 数值框已删除：无框时不刷新
        this._syncStartBlock();
        this._syncPipes();

        // 控制气源 / 起动指令变化时重算或门阀与两只控制阀
        const sup = this._airTest('mech');
        const cmd = this._airTest('startCmd');
        if (sup !== this._lastSupply || cmd !== this._lastCmd) {
            this._lastSupply = sup;
            this._lastCmd = cmd;
            this._updateShuttle();
        }

        // 空气分配器：控制口气压 / 正倒车变化时重绘
        {
            const sig = `${this._airTest('v117Out')}|${!!(M.localMan && M.localMan.dir === 'ASTERN')}`;
            if (sig !== this._adSig) { this._adSig = sig; this._drawAirDist(); }
        }

        // 气缸起动阀进气流动效果
        if (this._cv1Flows && this._cv1Flows[0] && this._cv1Flows[0].visible()) {
            this._cv1FlowPhase = (this._cv1FlowPhase + 1.5) % 11;
            this._cv1Flows.forEach((f) => f.dashOffset(-this._cv1FlowPhase));
        }
        // 空气分配器输出脉冲：4 s 周期内 1 s 有气
        {
            const ctrlAd = this._airTest('v117Out');
            const inAd = this._airTest('v26Out');
            if (ctrlAd && inAd) {
                this._adT = ((this._adT || 0) + dt) % 4;
                this._adOut = this._adT < 1;
            } else {
                this._adT = 0;
                this._adOut = false;
            }
        }
        this._syncCylPiston(this._airTest('adOut'));

        // 104 号阀：入口失气后出口保持 3 s（延时失气）
        {
            const dt4 = 1 / 20;
            if (this._airTest('v103Out')) this._t104 = 3;
            else if ((this._t104 || 0) > 0) this._t104 = Math.max(0, this._t104 - dt4);
        }

        // 38 号阀：与 25 号阀同一套逻辑（弹簧常保上位；下端先导口有气 ⇒ 压到下位并上移一格）
        {
            const pilot38 = this._airTest('v38Pilot');
            const wantUp38 = !pilot38;
            if (this._mechSt.v38 && this._mechSt.v38.up !== wantUp38) {
                this._mechSt.v38 = { up: wantUp38, pressed: false };
                this._mech3Way();
            }
        }

        // 33 号阀：与 38 号阀同一套逻辑（弹簧常保上位；下端先导口有气 ⇒ 压到下位并上移一格）
        {
            const pilot33 = this._airTest('v33Pilot');
            const wantUp33 = !pilot33;
            if (this._mechSt.v33 && this._mechSt.v33.up !== wantUp33) {
                this._mechSt.v33 = { up: wantUp33, pressed: false };
                this._mech3Way();
                this._updateShuttle();     // 33 出口有气 → 27 号阀切到左位（管路随之伸长）
            }
        }

        // 33 号阀出口：下位且输入有气 ⇒ 立即有气并重置计时；否则按 3 s 匀速泄放
        {
            const s33 = this._mechSt.v33;
            if (s33 && !s33.up && this._airTest('v33In')) this._t33 = 3;
            else if ((this._t33 || 0) > 0) this._t33 = Math.max(0, this._t33 - dt);
            const o33 = this._airTest('v33Out');
            if (o33 !== this._lastV33Out) { this._lastV33Out = o33; this._updateShuttle(); }
        }

        // 26 / 117 号阀：与 38 同一套逻辑（气控，弹簧常保上位）
        ['v26', 'v117'].forEach((k) => {
            const want = !this._airTest(k + 'Pilot');
            if (this._mechSt[k] && this._mechSt[k].up !== want) {
                this._mechSt[k] = { up: want, pressed: false };
                this._mech3Way();
            }
        });

        // 25 号阀：弹簧常保住上位；23 上端输出（接其先导口）有气 ⇒ 压到下位
        {
            const pilot25 = this._airTest('v23Out');
            const wantUp = !pilot25;
            if (this._mechSt.v25 && this._mechSt.v25.up !== wantUp) {
                this._mechSt.v25 = { up: wantUp, pressed: false };
                this._mech3Way();
            }
        }

        // 102 号阀：下端气压口有气 ⇒ 复位到下位（出口泄气），并同步机旁面板
        if (this._airTest('v102Pilot') && this._mechSt.v102 && this._mechSt.v102.up && M.localMan && M.localMan.stop) {
            M.localMan.stop = false;
        }
        {
            const pilot = this._airTest('v102Pilot');
            const need = (pilot && this._mechSt.v102 && this._mechSt.v102.up) || pilot !== this._lastPilot102;
            if (need) {
                this._lastPilot102 = pilot;
                if (pilot && this._mechSt.v102.up) this._mechSt.v102 = { up: false, pressed: false };
                this._mech3Way();
            }
        }

        this._syncStartValve('msv', !!(this._v5State || {}).V5A && !this._blocked);
        this._syncStartValve('stv', this._airTest('abC'));
        this._stepStartValve('msv', dt);
        this._stepStartValve('stv', dt);

        if (this._workLamp) this._workLamp.fill(this._blocked ? '#c9ccce' : '#16c60c');
        if (this._blockLamp) this._blockLamp.fill(this._blocked ? '#e53935' : '#d8dcdd');

        if (this._busGlow) {
            const on = this._airSupply === true && (!!M.mainStartValveOpen || !!M.starting);
            const cur = this._busGlow.opacity();
            const next = on ? Math.min(1, cur + 0.08) : Math.max(0, cur - 0.08);
            if (Math.abs(next - cur) > 0.001) this._busGlow.opacity(next);
        }

        if (this._tgTxt) this._tgTxt.text(M.turningGearOut ? 'Disengaged' : 'Engaged');

        // 盘车机合上 → 机械阀切到右位（断开并卸放）
        const mech = !M.turningGearOut;
        if (mech !== this._mechShift) {
            this._mechShift = mech;
            this._mech3Way();
            this._updateShuttle();
        }

        this.markDirty();
        this._refreshIfDirty();
        this._redraw();
    }
}
