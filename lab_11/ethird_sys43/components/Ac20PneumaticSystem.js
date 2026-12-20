import Konva from 'konva';
import { BaseComponent } from './BaseComponent.js';
import { ac600Of, TELEGRAPH, posToRpm } from '../tools/AC600Solver.js';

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

const W = 2000, H = 880;   // 右侧新增一列：驾驶台车钟 + 电子调速器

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
const C_PIPE_START = '#00d24a';  // 起动气路（有气亮绿）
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
    { key: 'v37', geo: 'v37', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v37Pilot', noVentTri: true },   // 33 的复制件（31 号阀右侧 240 px）
    { key: 'v11', geo: 'v11', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v11Pilot', noVentTri: true, rot: 90 },   // 37 的复制件（30 号阀右侧 40 px，再转 180°）
    { key: 'v10', geo: 'v10', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v10Pilot', noVentTri: true, rot: 90 },   // 11 的复制件（29 号阀右侧 150 px）
    { key: 'v14', geo: 'v14', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v14Pilot', noVentTri: true, rot: 180 },   // 10 的复制件（再转 180°）
    { key: 'v15', geo: 'v15', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v15Pilot', noVentTri: true, rot: 180 },   // 10 的复制件（再转 180°）
    // 26 / 117：38 的复制件（气控两位三通）；26 逆时针旋转 90° 横放在 118 正下方，117 竖放在 26 下方
    { key: 'v117', geo: 'v117', noSpring: true, pilot: true, topSpring: true, shiftUp: true, noHit: true, cells25: true, pilotKey: 'v117Pilot' },
    { key: 'v63', geo: 'v63', dx: 60, dy: 150, mechEnd: true },   // 63：机械端（两近竖线 + 小圆）
    { key: 'v64', geo: 'v64', dx: 60, dy: 150, mechEnd: true },   // 64：63 的复制件（右 70 px）
    { key: 'v55', geo: 'v55', dx: 60, dy: 150, mechEnd: true, rot: 90, plainCells: true },   // 55：64 的复制件，再顺时针 90°（横放；格内符号自绘）
    { key: 'v56', geo: 'v56', dx: 60, dy: 150, mechEnd: true, rot: -90, plainCells: true },  // 56：55 的镜像（机械端在左、弹簧在右）
];
const ZOOM_MIN = 0.6;            // 滚轮缩放下限
const ZOOM_MAX = 3.0;            // 滚轮缩放上限
const ZOOM_STEP = 1.09;          // 每格滚轮缩放倍率

const C_PIPE_RED = '#ff2020';                          // 控制气管「有气」时的亮红色
const C_PIPE_AHEAD = '#b14cf0';                        // 正车信号管路（有气亮紫色）
const C_PIPE_ASTERN = '#ffa62b';                       // 倒车信号管路（有气亮橙色）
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

    /**
     * 集控台调速手柄 → 集控台转速指令：
     *   · 调速区起点（aMin = −40°）对应最低稳定转速 21 rpm，最末端（a1 = 45°）对应 68 rpm；
     *   · 停车 / 起动区（角 < aMin）一律 0 rpm。
     */
    _applyEcrFromHandle(ang) {
        const M = this.model;
        this._ectelAngle = ang;
        if (!M) return 0;
        const V = this._geo && this._geo.ectel;
        if (!V) return 0;
        // 手柄在「起动」区（停车点右侧到调速区起点之间）⇒ 告诉模型显示「起动」阶段
        M.startLever = (ang > V.aStop && ang <= V.aMin);
        let rpm = 0;
        if (ang > V.aMin) {
            const minR = (M.limits && M.limits.steadyMin) || 21;
            rpm = minR + ((ang - V.aMin) / (V.a1 - V.aMin)) * (68 - minR);
        }
        rpm = Math.round(rpm * 10) / 10;
        // 换向车钟在倒车且指令确实生效 ⇒ 车令取负（倒车）
        const dir = this._ecrReverseDir();
        if (M.setLeverContinuous) M.setLeverContinuous(Math.round(rpm * dir * 10) / 10, 'ECR');
        return rpm;
    }

    /**
     * 集控室换向车钟的**实际生效方向**：
     *   · 车钟入口（69 号阀后）**没有气**（操纵手柄在调速区 ⇒ 64 下位）时换向指令不起作用 ⇒ 保持正车（+1）；
     *   · 有气且车钟在「倒车」⇒ −1。
     * 只有真正生效时，调速手柄给出的转速才带负号（倒车），车钟故障/不生效时不影响车令。
     */
    _ecrReverseDir() {
        if (!this._airTest('ecRevIn')) return 1;
        return (this._ecRevPos === 'ASTERN') ? -1 : 1;
    }

    /** 换向联锁：只有转速 < 10 rpm 才允许换向（空气分配器 / 燃油泵凸轮执行气缸不进气） */
    _revLockOk() {
        const M = this.model;
        const rpm = Math.abs(Number(M && M.rpm) || 0);
        return rpm < 10;
    }

    /** 取消 addClickablePart 自带的 3% 绿底（大热区会显得整块发绿） */
    _killPartBg(hit) {
        try {
            const g = hit && hit.getParent && hit.getParent();
            const bg = g && g.getChildren && g.getChildren()[0];
            if (bg) { if (bg.fill) bg.fill('rgba(0,0,0,0)'); bg.visible(false); }   // hover 也不会再变绿
        } catch (e) { /* ignore */ }
    }

    /** 识别用定位：118 号阀（空气分配器）热区含阀位标注，箭头指向阀体中心 */
    getClickablePartCenter(partId) {
        if (partId === 'air-distributor' && this._geo && this._geo.distributor) {
            const d = this._geo.distributor;
            const pt = this.group.getAbsoluteTransform().point({ x: d.x + d.w / 2, y: d.y + d.h / 2 });
            return { x: pt.x, y: pt.y };
        }
        return super.getClickablePartCenter(partId);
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
        g.airInX = 880;                                // 主管自左侧引入的起点（再左移 20）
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
        g.sv = { x: 607, y: 690, w: 15, h: 35 };    // 85 号阀（或门阀 / 双座止回阀）；整体左移 100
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
        g.mechValve = { x: 821, y: 729, w: 70, h: 26 };     // 115 号阀（盘车机联锁，再右移 30）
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
                // 37 号阀：33 号阀的复制件，放在 31 号阀右侧 320 px；
                // 纵向位置使「上阀位 · 左边缘 1/3 处」正好与 31 号阀出口同高（水平接管）
                //   _mechVert 里上格接口在 y + (h/2)/3 = y + h/6
                g.v37 = { ...g.v33, x: c31x + 300 - g.v33.w / 2, y: c31y - g.v33.h / 6 };
                g.v37Pilot = { x: c31x + 300, y: g.v37.y + g.v37.h + 13 };
                // 31 号阀右端输出 → 水平 → 37 号阀上阀位左上接口（左边缘 1/3）
                g.pipe31to37 = [g.sv31.x + g.sv31.w / 2 + g.sv31.h / 2, c31y, g.v37.x, c31y];   // 起点＝31 旋转后右边缘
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
            g.v63 = { ...g.mechValveUp, x: 227, y: 621 };   // 再下移 5
            g.v64 = { ...g.mechValveUp, x: 318, y: 556 };   // 扇形末端小矩形下方
        }
        // 盘车机：上移 300 px（原 725）
        g.tg = { x: 920, y: 365, w: 92, h: 42 };    // 右移 30、宽度恢复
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
        g.v84 = { x: 615, y: 755, w: 28, h: 24 };   // 整体左移 100
        // 40 号电磁阀：**84 的复制件，顺时针旋转 90°**，放在图左上角
        g.v40 = { x: 156, y: 127, w: 28, h: 24 };   // 上移 20 + 15
        // VIT 伺服装置：三位五通阀 + 执行气缸（活塞拉杆连到高压油泵左上喷油定时调节拉杆）
        g.vit = {
            vx: 206, vy: 21, vw: 100, vh: 29,               // 三位五通阀体（高度 −5、再上移 5）
            cyl: { x: 206, y: 66.5, w: 96, h: 22 },         // 执行气缸（上移，使活塞杆与定时杆同高）
            travel: 58,                                       // 活塞行程
            rodX2: 356.5,                                     // 拉杆接到「喷油定时调节杆」左端
            rodY: 77.5,                                       // 上面那根定时调节杆的高度（= 泵 y 25 + 70×0.75）
            pilot: { x: 194, y: 29.5, w: 12, h: 12 },       // 左端气压控制接口（右缘与阀体左缘贴合）
        };   // 再右移 60、下移 100
        // 59 号减压阀：40 号阀左上角；53 号机械控制调压阀：40 号阀左下角（两者宽高均为原来的 2/3）
        g.v59 = { cx: 76, cy: 45, w: 100 / 3, h: 80 / 3 };   // 再左移 20、再上移 15        // 减压阀（复用 _reduceValve）；宽高缩为 2/3
        // 53 号阀输出特性图（横坐标 喷油量 0~100 %，纵坐标 输出气压 0~0.6 MPa）
        g.chart53 = { x: 26, y: 322, w: 138, h: 88, maxP: 0.6 };   // 再左移 20、上移 20
        g.v53 = { x: 60, y: 171, w: 116 / 3, h: 80 / 3, armL: 80 / 3, armR: 68 / 3, drop: 100 / 3 };   // 机械控制调压阀；宽高缩为 2/3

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
        // 91 号阀右端出口 → 向右 → 向上 → 37 号阀下端的气压控制口
        if (g.v91 && g.v37Pilot) {
            const xo = g.v91.x + g.v91.w, yo = g.v91.y + g.v91.h / 2;
            g.pipe91to37 = [xo, yo, g.v37Pilot.x, yo, g.v37Pilot.x, g.v37Pilot.y];
        }

        // 128 号阀：25 号阀右边 70、上方 60（复制 31 号或门阀）
        g.sv128 = { x: g.v25.x + g.v25.w + 120, y: g.v25.y - 60, w: 15, h: 35, rot: -90 };   // 再右移 50
        // 127 号阀：31 号阀右侧（复制 84 号阀，逆时针旋转 90°）
        {
            const x128R = g.sv128.x + g.sv128.w / 2 + g.sv128.h / 2;   // 128 旋转后的右缘
            const y128C = g.sv128.y + g.sv128.h / 2;                   // 128 中心高度
            g.v127 = { x: x128R + 40 + 12, y: y128C - 2.33, w: 28, h: 24 };   // 上移，使输出管与 128 右入口水平
            // 127 上阀位右下角接口 → 右侧 30 px 的 0 号控制气源
            {
                const inX = g.v127.x + g.v127.h / 2;        // 旋转 90° 后的右缘（接口所在边）
                const inY = g.v127.y + 21 - 7;              // 上阀位（画布上方那格）的 T 型接口
                g.airSig127 = { cx: inX + 30, cy: inY, r: 5, code: '0', inX, inY };
                g.pipe127src = [inX + 25, inY, inX, inY];
            }
        }

        // 80 下阀位右上接口 → 右 40 → 向上 → 向右 → 63 / 64 下阀位左下接口
        if (g.v63 && g.v64) {
            const y0 = 781.25, x0 = 132.5, x40 = x0 + 40;   // 下阀位右上（右边缘 1/4）
            const p63 = { x: g.v63.x, y: g.v63.y + g.v63.h / 2 + (g.v63.h / 2) * 2 / 3 };
            const p64 = { x: g.v64.x, y: g.v64.y + g.v64.h / 2 + (g.v64.h / 2) * 2 / 3 };
            g.pipe80to63 = [x0, y0, x40, y0, x40, p63.y, p63.x, p63.y];
            g.pipe80to64 = [x0, y0, x40, y0, x40, p64.y, p64.x, p64.y];
        }

        // 63 / 64 下阀位右下输出接口（右边缘 2/3 处）→ 向右 → 91 / 85 上部输入端口
        if (g.v63 && g.v64) {
            const yOut = (V) => V.y + V.h / 2 + (V.h / 2) * 2 / 3;   // 右边缘 2/3
            if (g.v91) {
                const x63 = g.v63.x + g.v63.w, y63 = yOut(g.v63);
                const x91 = g.v91.x + g.v91.w / 2, y91 = g.v91.y;
                g.pipe63to91 = [x63, y63, x91, y63, x91, y91];
            }
            if (g.sv) {
                const x64 = g.v64.x + g.v64.w, y64 = yOut(g.v64);
                const x85 = g.sv.x + g.sv.w / 2, y85 = g.sv.y;
                g.pipe64to85 = [x64, y64, x85, y64, x85, y85];
            }
        }

        // ── 集控台主机操纵手柄（63 号阀左侧，扇形 −60°…+75°）──
        g.ectel = { cx: 280, cy: 570, r: 72, ri: 44, a0: -60, a1: 45, aStop: -55, aStart: -45, aMin: -40 };   // 右端角改为 45°   // 再上移 50、右移 30

        // ── 换向车钟（集控台操纵手柄右侧）：3 档手柄 + 3 个气路接口 ──
        //   档位：−40° 倒车 / 0° 停车 / +40° 正车（默认正车）；只画当前档的手柄实线，
        //   另两档的虚线不画；左输入、右两路输出的短横线也不画，只在 E.ports 里记坐标
        {
            const k = 2 / 3, top = 515;                     // k = 整体缩放系数（宽度 / 高度都减为 2/3）；top 再上移 6
            const r = 44 * k;
            const E = {
                cx: 500, top, r, k,
                collarH: 14 * k,                            // 颈圈（圆顶下的横条）高度
                bodyW: 54 * k, bodyH: 60 * k,               // 阀体（竖置矩形）
                leverL: 56 * k - 8,                         // 手柄长度（再减 8）
                aStep: 40,                                  // 三档角度（−40 / 0 / +40）
            };
            E.domeY = top + r;                              // 上半圆的圆心（= 圆顶底边）
            E.collarY = E.domeY;
            E.bodyY = E.collarY + E.collarH;
            E.bodyX = E.cx - E.bodyW / 2;
            // 气路接口（只记坐标，图上不画横线）：左＝输入，右上＝倒车输出，右下＝正车输出
            E.ports = {
                inX: E.bodyX, inY: E.bodyY + E.bodyH * 0.55,
                ast: { x: E.bodyX + E.bodyW, y: E.bodyY + E.bodyH * 0.28 },
                ahd: { x: E.bodyX + E.bodyW, y: E.bodyY + E.bodyH * 0.74 },
            };
            // 三个档位名（随图形一起收近）
            E.lab = {
                stop: { x: E.cx - 26, y: E.top - 47, w: 52 },      // 停车：下移 10
                ast: { x: E.cx - 63, y: E.top - 8, w: 52 },        // 倒车：左移 5、上移 5
                ahd: { x: E.cx + 19, y: E.top - 8, w: 52 },        // 正车：左移 5、上移 5
            };
            // 右上（倒车信号）→ 89 号阀上端输入；右下（正车信号）→ 87 号阀上端输入
            if (g.v87 && g.v89) {
                const pA = E.ports.ast, pD = E.ports.ahd;
                const x89 = g.v89.x + g.v89.w / 2, y89 = g.v89.y;
                const x87 = g.v87.x + g.v87.w / 2, y87 = g.v87.y;
                g.pipeEcRevTo89 = [pA.x, pA.y, x89, pA.y, x89, y89];
                g.pipeEcRevTo87 = [pD.x, pD.y, x87, pD.y, x87, y87];
            }
            // 64 号阀出口（右下 2/3）→ 右 30 → 向上 → 向右 →（单向延时阀 69）→ 换向车钟左输入接口
            if (g.v64) {
                const V = g.v64;
                const x0 = V.x + V.w, y0 = V.y + V.h / 2 + (V.h / 2) * 2 / 3;
                const x1 = x0 + 30;
                const inY = E.ports.inY, inX = E.ports.inX;
                // 69 号阀：车钟入口水平段的中间（复制 104 号阀的画法与尺寸）
                const bw = 40, bh = 24;
                const tx = Math.round(x1 + (inX - x1) / 2 - bw / 2);
                g.throttle69 = { x: tx, y: inY - bh, w: bw, h: bh };   // 阀体**下边缘**落在管路上（与 104 一致）
                g.pipe64to69 = [x0, y0, x1, y0, x1, inY, tx, inY];
                g.pipe69toEcRev = [tx + bw, inY, inX, inY];
            }
            g.ecRev = E;
        }

        // ── 29 / 30 号阀（或门阀）：30 在距右边缘 200、距下边缘 200 处；29 在 30 正上方 ──
        {
            const bw = 15, bh = 35;
            // 30：再上移 30、左移 20
            // ⚠ 用固定坐标（原来按 this.W / this.H 推算，改动组件尺寸会把两只阀推到别处）
            g.sv30 = { x: 1432.5, y: 612.5, w: bw, h: bh };
            // 29：再上移 50（相对 30 的间距变成 70）
            g.sv29 = { ...g.sv30, y: g.sv30.y - 70 };
        }

        // 89 → 30、87 → 29：右 20 → 向上 → 向右 → 向上，接两阀下面的输入端口
        if (g.sv30 && g.sv29) {
            const p30 = { x: g.sv30.x + g.sv30.w / 2, y: g.sv30.y + g.sv30.h };
            const p29 = { x: g.sv29.x + g.sv29.w / 2, y: g.sv29.y + g.sv29.h };
            if (g.v89) {
                const xo = g.v89.x + g.v89.w, yo = g.v89.y + g.v89.h / 2, xr = xo + 20;
                const yh = p30.y + 10;                                // 30 下方竖直段仅 10 px
                g.pipe89to30 = [xo, yo, xr, yo, xr, yh, p30.x, yh, p30.x, p30.y];
            }
            if (g.v87) {
                const xo = g.v87.x + g.v87.w, yo = g.v87.y + g.v87.h / 2, xr = xo + 20;
                const yh = p29.y + 10;                                // 29 下方竖直段仅 10 px
                g.pipe87to29 = [xo, yo, xr, yo, xr, yh, p29.x, yh, p29.x, p29.y];
            }
        }

        // 30 号上方引出 10 px 后向左：A 经 91 正上方、85 正上方接 105 下阀位右上接口（右边缘 1/3）；
        //                          B 一路向左到 85 正上方左边 15 px，再向上接 105 下阀位右下接口（右边缘 2/3）
        if (g.sv30 && g.v105) {
            const top = { x: g.sv30.x + g.sv30.w / 2, y: g.sv30.y };
            const y0 = top.y - 10;                                 // 上引出 10 px
            const x91 = g.v91.x + g.v91.w / 2;                     // 91 正上方
            const x85 = g.sv.x + g.sv.w / 2;                       // 85 正上方
            const xA = x85, xB = x85 - 15;                         // A：85 正上方；B：再左 15
            const pv = g.v105.pivot, half = g.v105.h / 2;          // 旋转后：宽 = h，长 = w
            const xR = pv.x + half;                                // 右边缘
            const cellTop = pv.y;                                  // 下阀位（下半格）上边
            const pA = { x: xR, y: cellTop + (g.v105.w / 2) / 3 };      // 右边缘 1/3
            const pB = { x: xR, y: cellTop + ((g.v105.w / 2) * 2) / 3 }; // 右边缘 2/3
            // A 路（30 ↔ 105 下阀位右上接口）：105 出口向右 → 向下 → 一直向右到 91 正上方 → 向下 → 接 30 顶部
            const xA2 = x85 + 15;                                  // 105 出口右侧折点（85 正上方再右 15）
            const yA2 = (y0 - 45) - 45;                             // 向下 45 后的水平段
            g.pipe30to105A = [top.x, top.y, top.x, y0,
                x91, y0, x91, yA2,
                xA2, yA2, xA2, pA.y,
                pA.x, pA.y];
            // B 路从 29 号上方引出（同样上 10 px）
            const top29 = { x: g.sv29.x + g.sv29.w / 2, y: g.sv29.y };
            const y29 = top29.y - 10;
            g.pipe29to105B = [top29.x, top29.y, top29.x, y29, xB, y29, xB, pB.y, pB.x, pB.y];
        }

        // ── 11 号阀（37 的复制件，逆时针旋转 90°）：30 号阀右侧 40 px，与 30 垂直居中 ──
        if (g.sv30) {
            const bw = g.v37 ? g.v37.h : 65, bh = g.v37 ? g.v37.w : 26;   // 旋转后：长 × 宽
            g.v11 = { x: g.sv30.x + g.sv30.w + 30, y: g.sv30.y + g.sv30.h / 2 - bh / 2, w: bw, h: bh };   // 再左移 10
            g.v11Pilot = { x: g.v11.x - 13, y: g.v11.y + g.v11.h / 2 };   // 再转 180° 后先导口在左端
        }

        // ── 10 号阀（11 的复制件）：29 号阀右侧 150 px，与 29 垂直居中 ──
        if (g.sv29 && g.v11) {
            g.v10 = { x: g.sv29.x + 125, y: g.sv29.y + g.sv29.h / 2 - g.v11.h / 2, w: g.v11.w, h: g.v11.h };   // 再左移 25
            g.v10Pilot = { x: g.v10.x - 13, y: g.v10.y + g.v10.h / 2 };   // 先导口在左端（同 11）
        }

        // ── 29 → 10、30 → 11 的先导管 + 11 左下入口的 0 号控制气源 ──
        if (g.sv29 && g.sv30 && g.v10 && g.v11) {
            const out29 = { x: g.sv29.x + g.sv29.w, y: g.sv29.y + g.sv29.h / 2 };
            const out30 = { x: g.sv30.x + g.sv30.w, y: g.sv30.y + g.sv30.h / 2 };
            // 29 右边出口 → 10 左边气压控制口
            g.pipe29to10 = [out29.x, out29.y, g.v10Pilot.x, g.v10Pilot.y];
            // 30 右边出口 → 11 左边气压控制口
            g.pipe30to11 = [out30.x, out30.y, g.v11Pilot.x, g.v11Pilot.y];
            // 11 / 10 右阀位左下入口（下边缘 1/3 处）
            const p11 = { x: g.v11.x + g.v11.w / 2 + (g.v11.w / 2) / 3, y: g.v11.y + g.v11.h };
            const p10 = { x: g.v10.x + g.v10.w / 2 + (g.v10.w / 2) / 3, y: g.v10.y + g.v10.h };
            // 0 号控制气源：放在 **10 号阀下方** 50 px，向上引入 10 左下入口，
            // 再由气源下方向左绕到 11 号阀下方、向上引入 11 左下入口
            g.airSig11 = { inX: p10.x, inY: p10.y, cx: p10.x, cy: p10.y + 50, r: 5, code: '0' };
            g.pipe11src = [p10.x, p10.y + 45, p10.x, p10.y];
            g.pipe11to10 = [p10.x, p10.y + 55, p10.x, p10.y + 90, p11.x, p10.y + 90, p11.x, p11.y];
        }

        // ── 燃油泵换向凸轮 + 执行气缸（10 / 11 号阀上方约 300 px）──
        {
            const brW = 55, brH = 73.3;                      // 宽度减半、高度 2/3
            const cylW = 65, cylH = 29.3;
            g.fp = { brX: 1455, brY: 110, brW, brH, cylX: 1538, cylY: 0, cylW, cylH };   // 整体上移 80
            g.fp.rodY = g.fp.brY + brH / 2;                   // 活塞杆 / 横杆高度（架子中线）
            g.fp.cylY = g.fp.rodY - cylH / 2;
            g.fp.pistW = 7;                                   // 活塞厚
            g.fp.pistX0 = g.fp.cylX + 5;                      // 活塞最左（正车）
            g.fp.travel = cylW - 10 - g.fp.pistW;             // 行程
            // 凸轮随动杆的特征点：以架子中线左右**对称**，保证正车 / 倒车两种状态一致
            g.fp.pivot0 = { x: g.fp.brX + brW * 0.30, y: g.fp.rodY };   // 活塞最左时的销轴（正车）
            g.fp.pivot1 = { x: g.fp.brX + brW * 0.70, y: g.fp.rodY };   // 活塞最右时的销轴（倒车）
            g.fp.elbow = { x: g.fp.brX + brW * 0.50, y: g.fp.rodY + brH * 0.42 };
            g.fp.roll0 = { x: g.fp.brX + brW * 0.95, y: g.fp.rodY + brH * 0.86 };   // 正车（右）
            g.fp.roll1 = { x: g.fp.brX + brW * 0.05, y: g.fp.rodY + brH * 0.86 };   // 倒车（左）
            g.fpLabel = { x: g.fp.brX + brW / 2 - 40, y: g.fp.brY - 38, w: 80 };
        }

        // ── 10 / 11 → 换向凸轮执行气缸：右阀位右上接口（上边缘 2/3）──
        if (g.v10 && g.v11 && g.fp) {
            const F = g.fp;
            const botY = F.cylY + F.cylH;                       // 气缸下边缘
            const inL = { x: F.cylX + F.cylW * 0.1, y: botY };  // 左下接口
            const inR = { x: F.cylX + F.cylW * 0.9, y: botY };  // 右下接口
            const port10 = { x: g.v10.x + g.v10.w / 2 + (g.v10.w / 2) * 2 / 3, y: g.v10.y };
            const port11 = { x: g.v11.x + g.v11.w / 2 + (g.v11.w / 2) * 2 / 3, y: g.v11.y };
            const jogY = F.brY + F.brH + 7;                     // 转折高度（架子下沿再下 7）
            g.pipe10toFp = [port10.x, port10.y, port10.x, jogY, inR.x, jogY, inR.x, inR.y];
            g.pipe11toFp = [port11.x, port11.y, port11.x, jogY, inL.x, jogY, inL.x, inL.y];
            g.fpInL = inL;
            g.fpInR = inR;
            g.fpPort10 = port10;
            g.fpPort11 = port11;
        }

        // ── 空气分配器换向凸轮（27 号阀左下方）：执行气缸 + 连杆 + 分配器滑块 ──
        {
            const cylW = 65, cylH = 25;                     // 宽度再 +10（左端位置不变）
            const rodY = 375;                                  // 再上移 30
            g.adCam = {
                cylX: 1320, cylY: rodY - cylH / 2, cylW, cylH,   // 执行气缸再右移 15（整体宽度 +15）
                rodY,
                pistW: 8,
                pistX0: 1320 + 6,
                travel: cylW - 12 - 8,
                pivot0: { x: 1167, y: rodY },     // 销轴左移 10（活塞杆延长 10）
                pivot1: { x: 1230, y: rodY },     // 同步左移 10
                blockW: 17, blockH: 26,           // 左侧矩形结构：宽高均减半，且固定不动
                block0: { x: 1190, y: 462 },      // 再左移 10
                block1: { x: 1190, y: 462 },
            };
        }

        // ── 14 / 15 号阀（10 的复制件，竖立）：空气分配器换向凸轮右侧 ──
        if (g.adCam) {
            g.v14 = { x: 1465, y: 349, w: 26, h: 65 };   // 再上移 8
            g.v15 = { x: 1404, y: 427, w: 26, h: 65 };   // 再右移 8
            g.v14Pilot = { x: g.v14.x + 13, y: g.v14.y - 13 };   // 翻转后先导口在上端
            g.v15Pilot = { x: g.v15.x + 13, y: g.v15.y - 13 };   // 翻转后先导口在上端
        }

        // ── 55 号阀（64 的复制件）在换向凸轮转动杆左侧；其上方再加一只或门阀（128 的复制件）──
        if (g.adCam) {
            g.v55 = { x: 1112.5, y: 395, w: 65, h: 26 };   // 横放；再左移 10
            g.v56 = { x: 1219.5, y: 395, w: 65, h: 26 };   // 与 55 关于滑块中线（x 1198.5）对称
            // 55 左阀位「下边缘 1/3」接口 → 向下接 87 → 29 的管道；56 右阀位「下边缘 2/3」接口 → 向下接 89 → 30 的管道
            if (g.pipe87to29 && g.pipe89to30) {
                const cw55 = g.v55.w / 2, cw56 = g.v56.w / 2;
                g.port55 = { x: g.v55.x + cw55 / 3, y: g.v55.y + g.v55.h };
                g.port56 = { x: g.v56.x + cw56 + (cw56 * 2) / 3, y: g.v56.y + g.v56.h };
                g.pipe55to87 = [g.port55.x, g.port55.y, g.port55.x, g.pipe87to29[5]];   // 接到 87→29 的水平段
                g.pipe56to89 = [g.port56.x, g.port56.y, g.port56.x, g.pipe89to30[5]];   // 接到 89→30 的水平段
            }
            g.svAd = { x: 1225, y: 331, w: 15, h: 35, rot: -90 };   // 50 号或门阀（再下移 25）
        }

        // ── 14 / 15 号阀接管：右下入口 ← 10 / 11 上方出口管；左下出口 → 换向凸轮执行气缸两腔 ──
        if (g.v14 && g.v15 && g.adCam && g.fp) {
            const inX14 = g.v14.x + g.v14.w, inY14 = g.v14.y + g.v14.h / 2 + (g.v14.h / 2) * 2 / 3;
            const inX15 = g.v15.x + g.v15.w, inY15 = g.v15.y + g.v15.h / 2 + (g.v15.h / 2) * 2 / 3;
            const outY14 = inY14, outY15 = inY15;
            const camBot = g.adCam.cylY + g.adCam.cylH;                 // 执行气缸下边缘
            const inL = g.adCam.cylX + g.adCam.cylW * 0.1;              // 左下入口
            const inR = g.adCam.cylX + g.adCam.cylW * 0.9;              // 右下入口
            // 入口：接 10 / 11 上方出口管的竖直段
            g.pipe10to14 = [g.fpPort10.x, inY14, inX14, inY14];      // 起点＝10 上方出口管的竖直段
            g.pipe11to15 = [g.fpPort11.x, inY15, inX15, inY15];      // 起点＝11 上方出口管的竖直段
            // 出口：向左 → 向上 → 执行气缸右 / 左下入口
            g.pipe14toCam = [g.v14.x, outY14, inR, outY14, inR, camBot];
            g.pipe15toCam = [g.v15.x, outY15, inL, outY15, inL, camBot];
        }

        // ── 26/27 管路交点 → 15 / 14 号阀的气动控制口 ──
        if (g.v14 && g.v15 && g.v26 && g.ctrl27) {
            const jx = g.v26.x + g.v26.w + 13 + 65;            // 26 先导管竖段（与 _drawPipes 同算法）
            const jy = g.ctrl27.y;                             // 交点（26 先导管与 27 控制管的交点）
            const yb = jy + 25;                                // 向下 25 px 后向右
            const x15 = g.v15Pilot.x, x14 = g.v14Pilot.x;
            g.pipeJto15 = [jx, jy, jx, yb, x15, yb, x15, g.v15Pilot.y];
            g.pipeJto14 = [jx, yb, x14, yb, x14, g.v14Pilot.y];
        }

        // ── 55 / 56 → 50 号阀；50 → 37 号阀上阀位右下 ──
        if (g.v55 && g.v56 && g.svAd && g.v37) {
            const S = g.svAd;                       // 50 号阀（横置：左/右为入口、上方为出口）
            const cx50 = S.x + S.w / 2, cy50 = S.y + S.h / 2;
            const halfW = S.h / 2;                  // 旋转后视觉半宽 = h/2
            const halfH = S.w / 2;                  // 旋转后视觉半高 = w/2
            const inL = { x: cx50 - halfW, y: cy50 };
            const inR = { x: cx50 + halfW, y: cy50 };
            const outT = { x: cx50, y: cy50 - halfH };
            // 55 左阀位「上边缘 1/3」→ 50 左入口
            const o55 = { x: g.v55.x + (g.v55.w / 2) / 3, y: g.v55.y };
            g.pipe55to50 = [o55.x, o55.y, o55.x, inL.y, inL.x, inL.y];
            // 56 右阀位「上边缘 2/3」→ 50 右入口
            const o56 = { x: g.v56.x + g.v56.w / 2 + (g.v56.w / 2) * 2 / 3, y: g.v56.y };
            g.pipe56to50 = [o56.x, o56.y, o56.x, inR.y, inR.x, inR.y];
            // 50 上出口 → 上 10 → 左到 37 右边 10 px → 下 → 左接入 37 上阀位右下（右边缘 2/3）
            const V37 = g.v37;
            const p37 = { x: V37.x + V37.w, y: V37.y + (V37.h / 2) * 2 / 3 };
            const xr37 = V37.x + V37.w + 10;
            g.pipe50to37 = [outT.x, outT.y, outT.x, outT.y - 10, xr37, outT.y - 10, xr37, p37.y, p37.x, p37.y];
        }

        // ── 84 号阀左侧：慢转选择转换开关（标准旋钮；左 45° 正常 / 右 45° 慢转）──
        g.knobSlow = { cx: 330, cy: 745, R: 33 };

        // ── 驾驶台车钟（第 1 页驾控台车钟的 2/3 复制件，与 M.leverRpm.BRIDGE 完全同步）──
        // 尺寸：宽 = 196.7、高 = 164.7（横纵各自缩放）；位置：90 号阀右侧、再右移 15 / 上移 30
        const BT_W = 340 * (2 / 3) - 30, BT_H = 344 / 3 + 50;
        g.btel = {
            x: 1050, y: 669,
            w: BT_W, h: BT_H,
            kx: BT_W / 340, ky: BT_H / 344,
        };
        // ── 电子调速器（4 端：左＝给定/实际转速、上＝时序输入、右＝油门开度指令）──
        g.gov = { x: 1297, y: 698, w: 260, h: 126 };   // 在车钟右边（宽 260）；高 106 → 126；再右移 15
        // ── 调速器右侧：控制地点 + 辅车钟 两列圆形指示灯（两列紧靠）──
        g.lamp = {
            panel: { x: 1585, y: 680, w: 112, h: 176 },
            r: 22,
            pos: [
                { key: 'BRIDGE', label: 'Bridge', cx: 1611, cy: 706, color: '#ffffff' },
                { key: 'ECR', label: 'ECR', cx: 1611, cy: 758, color: '#e8d84a' },
                { key: 'LOCAL', label: 'Local', cx: 1611, cy: 810, color: '#e8873a' },
            ],
            mode: [
                { key: 'SEA', label: 'At Sea', cx: 1667, cy: 706, color: '#ffffff' },
                { key: 'STANDBY', label: 'Standby', cx: 1667, cy: 758, color: '#e8d84a' },
                { key: 'FWE', label: 'FWE', cx: 1667, cy: 810, color: '#e8873a' },
            ],
        };

        // ── 高压油泵（25 号阀左侧）──
        g.pump = { x: 370, y: 25, w: 60, h: 120 };   // 整体左移 30、上移 15
        g.pumpLabel = { x: g.pump.x + g.pump.w - 12, y: g.pump.y + 10, w: 90 };
        // 油泵右侧：柴油机气缸（活塞往复 + 燃烧火焰）
        g.cyl = {
            x: 585, y: 12, w: 60, h: 65,        // 缸筒（再右移 15）
            pistonH: 10, stroke: 24,            // 活塞高、行程（下行距离加倍）
            crankY: 85, crankR: 22,             // 连杆再缩短 15
        };
        // 泵下方 5 个组件：杠杆 / 电动执行器 / 调油手轮 / 遥控按钮 / 机旁按钮
        g.pumpExt = {
            // 杠杆：上端圆点与油泵「调油量调节拉杆」左端重合；长度缩短 20
            lever: { x: 356.5, x1: 276.5, y0: 107.5, y1: 192.5, r0: 4, r1: 6 },   // 接口（上端）再上移 15
            act: { x: 348, y: 149, w: 58, h: 34 },
            remote: { x: 426, y: 153, w: 42, h: 24 },
            wheel: { cx: 374, cy: 235, r: 30 },
            local: { x: 426, y: 223, w: 42, h: 24 },
        };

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
            v30No: { cx: g.sv30.x - 16, cy: g.sv30.y + 18, r: 13, text: '30' },   // 下移 8
            v29No: { cx: g.sv29.x - 16, cy: g.sv29.y + 18, r: 13, text: '29' },   // 下移 8
            v11No: g.v11 ? { cx: g.v11.x + g.v11.w / 2, cy: g.v11.y - 20, r: 13, text: '11' } : null,   // 阀体上方居中
            v14No: g.v14 ? { cx: g.v14.x + g.v14.w + 19, cy: g.v14.y + g.v14.h - 41, r: 13, text: '14' } : null,   // 再上移 15、右移 3
            v15No: g.v15 ? { cx: g.v15.x + g.v15.w + 19, cy: g.v15.y + g.v15.h - 41, r: 13, text: '15' } : null,   // 再上移 15、右移 3
            v10No: g.v10 ? { cx: g.v10.x + g.v10.w / 2, cy: g.v10.y - 20, r: 13, text: '10' } : null,
            // 起动控制阀：一个圆圈 + 粗体编号（代表 27 号阀）
            startCtrlNo: { cx: g.v5a.x + 7, cy: g.v5a.y - 27, r: 13, text: '27' },
            // 100 号阀（慢转控制阀）：圆圈 + 编号（放在阀体右上外方）
            slowCtrlNo: { cx: g.v5b.pivot.x + g.v5b.h / 2 + 22, cy: g.v5b.pivot.y - 34, r: 13, text: '100' },
            v80No: { cx: g.v80.pivot.x - g.v80.h / 2 - 22, cy: g.v80.pivot.y - 34, r: 13, text: '80' },   // 移到阀体左侧
            v105No: { cx: g.v105.pivot.x + g.v105.h / 2 + 22, cy: g.v105.pivot.y - 34, r: 13, text: '105' },
            // 101 号阀（盘车机上方的机械两位三通阀）：圆圈 + 编号
            mechValveNo: { cx: g.mechValveUp.x - 18, cy: g.mechValveUp.y + 2, r: 13, text: '101' },   // 左侧（右边被 102 占位）
            v102No: { cx: g.v102.x + g.v102.w + 18, cy: g.v102.y - 12, r: 13, text: '102' },   // 右上角
            v63No: { cx: g.v63.x + g.v63.w + 16, cy: g.v63.y + 18, r: 13, text: '63' },
            v55No: g.v55 ? { cx: g.v55.x - 16, cy: g.v55.y + g.v55.h + 22, r: 13, text: '55' } : null,   // 再下移 16
            v56No: g.v56 ? { cx: g.v56.x + 24, cy: g.v56.y + g.v56.h + 24, r: 13, text: '56' } : null,   // 再右移 40、下移 18
            v50No: g.svAd ? { cx: g.svAd.x + 37, cy: g.svAd.y + 1, r: 13, text: '50' } : null,   // 右上角
            v64No: { cx: g.v64.x + g.v64.w + 16, cy: g.v64.y + 10, r: 13, text: '64' },
            v103No: { cx: g.sv103.x - 18, cy: g.sv103.y + 10, r: 13, text: '103' },   // 左侧
            v104No: { cx: g.throttle104.x + 19, cy: g.throttle104.y - 22, r: 13, text: '104' },   // 阀体上方，再右移 15
            v69No: g.throttle69 ? { cx: g.throttle69.x + 19, cy: g.throttle69.y - 22, r: 13, text: '69' } : null,   // 69 号阀（车钟入口）
            v25No: { cx: g.v25.x - 23, cy: g.v25.y + 32, r: 13, text: '25' },   // 左移 5、下移 30
            v38No: { cx: g.v38.x - 16, cy: g.v38.y + g.v38.h - 6, r: 13, text: '38' },   // 阀体左下角
            v33No: { cx: g.v33.x - 16, cy: g.v33.y + g.v33.h - 6, r: 13, text: '33' },   // 阀体左下角（同 38）
            v37No: { cx: g.v37.x - 16, cy: g.v37.y + g.v37.h - 6, r: 13, text: '37' },   // 阀体左下角（与 33 同一版式）
            v115No: { cx: g.mechValve.x - 16, cy: g.mechValve.y + g.mechValve.h + 18, r: 13, text: '115' },   // 阀体左下角外侧（下移 8）
            v84No: { cx: g.v84.x - 46, cy: g.v84.y - 28, r: 13, text: '84' },   // 再左移 20、上移 10
            v40No: { cx: g.v40.x, cy: g.v40.y + 51, r: 13, text: '40' },   // 标在弹簧正下方
            v59No: { cx: g.v59.cx - 46, cy: g.v59.cy + 22, r: 13, text: '59' },   // 移到气源左侧下方，避让「0」方框
            v53No: { cx: g.v53.x + g.v53.w / 2, cy: g.v53.y + g.v53.h + 22, r: 13, text: '53' },   // 标在阀体下面
            v86No: { cx: g.v86.x - 46, cy: g.v86.y - 28, r: 13, text: '86' },
            v88No: { cx: g.v88.x - 46, cy: g.v88.y - 28, r: 13, text: '88' },
            v90No: { cx: g.v90.x - 46, cy: g.v90.y - 28, r: 13, text: '90' },
            v87No: { cx: g.v87.x - 16, cy: g.v87.y + 10, r: 13, text: '87' },
            v89No: { cx: g.v89.x - 16, cy: g.v89.y + 10, r: 13, text: '89' },
            v91No: { cx: g.v91.x - 16, cy: g.v91.y + 10, r: 13, text: '91' },
            v128No: { cx: g.sv128.x + g.sv128.w / 2 - 10, cy: g.sv128.y + g.sv128.h + 13, r: 13, text: '128' },   // 阀体下方（左移10、下移5）
            v127No: { cx: g.v127.x + 38, cy: g.v127.y + 53, r: 13, text: '127' },   // 阀体右下角（右移10、下移10）
            v23No: { cx: g.sv23.x + g.sv23.w / 2 - g.sv23.h / 2 - 24, cy: g.sv23.y + g.sv23.h / 2 - g.sv23.w / 2 - 8, r: 13, text: '23' },   // 横置阀体的左上角、再左移 10
            v31No: { cx: g.sv31.x + g.sv31.w / 2 - 29, cy: g.sv31.y + g.sv31.h / 2 - 27, r: 13, text: '31' },   // 阀体左上角（右 5、上 5）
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
            // 80 号阀：输入有气时 —— 上位 → 右上（右边缘 1/4）出口有气；下位 → 右下（右边缘 3/4）出口有气
            case 'v80UpOut': return this._airTest('v100LowOut') && !!(this._v5State && this._v5State.V80);
            case 'v80LowOut': return this._airTest('v100LowOut') && !(this._v5State && this._v5State.V80);
            case 'v80Out': return this._airTest('v80LowOut');          // 兼容旧引用（= 下位输出）
            // 换向车钟：输入有气时，手柄正车 → 右下（正车信号）有气；倒车 → 右上（倒车信号）有气；
            //   停车 → 两路都没气；输入没气 → 两路都没气
            // 69 号阀（单向延时阀）：入口有气 → 立即有气；入口失气 → 保持 3 s 后失气
            case 'v69Out': return this._airTest('v64Out') || (this._t69 || 0) > 0;
            case 'ecRevIn': return this._airTest('v69Out');           // 车钟输入 = 经 69 号阀后的控制气
            case 'ecRevAsternOut': return this._airTest('ecRevIn') && this._ecRevPos === 'ASTERN';
            case 'ecRevAheadOut': return this._airTest('ecRevIn') && this._ecRevPos === 'AHEAD';
            // 63 / 64 号阀：输入（80 号阀右上出口）有气 + 工作于**上位** ⇒ 输出有气；否则没气
            case 'v63Out': return this._airTest('v80UpOut') && !!(this._mechSt && this._mechSt.v63 && this._mechSt.v63.up);
            case 'v64Out': return this._airTest('v80UpOut') && !!(this._mechSt && this._mechSt.v64 && this._mechSt.v64.up);
            case 'v84Out': return this._airTest('v80LowOut') && !!(this._mv3Parts && this._mv3Parts.v84 && this._mv3Parts.v84.shift);
            // 53 号机械控制调压阀：入口为 0 号控制气源，出口气压随喷油量（齿条刻度）变化
            case 'v53Out': return (Number(this._pumpRackVal) || 0) > 0.5;
            // 86 / 88 / 90：与 84 同一套逻辑（输入有气 + 右阀位）
            case 'v86Out': return this._airTest('v80LowOut') && !!(this._mv3Parts && this._mv3Parts.v86 && this._mv3Parts.v86.shift);
            case 'v88Out': return this._airTest('v80LowOut') && !!(this._mv3Parts && this._mv3Parts.v88 && this._mv3Parts.v88.shift);
            case 'v90Out': return this._airTest('v80LowOut') && !!(this._mv3Parts && this._mv3Parts.v90 && this._mv3Parts.v90.shift);
            // 87 / 89 / 91：与 85 同一套（双座止回阀 / 或门）
            case 'v128Out': return this._airTest('v23Out') || this._airTest('v127Out');   // 128 或门输出
            case 'pumpAir': return this._airTest('v128Out');   // 油泵气动卸油阀控制口 ← 128 输出
            case 'v127In': return true;                    // 127 的 0 号控制气源（常供）
            // 127 号阀：输入有气 + 有电（工作于下位）⇒ 输出有气，否则没气
            case 'v127Out': return this._airTest('v127In') && !!(this._mv3Parts && this._mv3Parts.v127 && this._mv3Parts.v127.shift);
            // 85 / 87 / 89 / 91 或门阀：上端有气 或 下端有气 ⇒ 右端输出有气
            //   85：上端 ← 64 号阀输出（集控室停车信号）；下端 ← 84 号阀输出
            //   91：上端 ← 63 号阀输出；             下端 ← 90 号阀输出
            //   87：上端未接管；                     下端 ← 86 号阀输出
            //   89：上端未接管；                     下端 ← 88 号阀输出
            case 'v85Out': return this._airTest('v64Out') || this._airTest('v84Out');
            case 'v87Out': return this._airTest('ecRevAheadOut') || this._airTest('v86Out');    // 上端 ← 换向车钟正车信号
            case 'v89Out': return this._airTest('ecRevAsternOut') || this._airTest('v88Out');   // 上端 ← 换向车钟倒车信号
            case 'v91Out': return this._airTest('v63Out') || this._airTest('v90Out');
            // 105 号阀（正车/倒车选择阀）：**左边入口有气**才有输出；手柄倒车(上位)→右上(1/3)、正车(下位)→右下(2/3)
            case 'v105OutA': return this._airTest('v104Out') && !!(this._v5State && this._v5State.V105);
            case 'v105OutB': return this._airTest('v104Out') && !(this._v5State && this._v5State.V105);
            // 29 / 30 或门阀：**上端或下端任一入口有气 ⇒ 右端输出有气**，否则没气
            // 29 / 30 的**上端入口**接 105 换向选择阀下阀位右边缘 1/3、2/3（机旁正/倒车选择）
            case 'v29TopIn': return this._airTest('v105OutB');   // 29 上端 ← 105（正车选择位）
            case 'v29Out': return this._airTest('v29TopIn') || this._airTest('v87Out');
            // 55：输入（87 侧）有气 且 工作在**右位** ⇒ 输出有气；56：输入（89 侧）有气 且 工作在**左位** ⇒ 输出有气
            case 'v55Out': return this._airTest('v87Out') && !!(this._mechSt && this._mechSt.v55 && this._mechSt.v55.up);
            case 'v56Out': return this._airTest('v89Out') && !!(this._mechSt && this._mechSt.v56 && this._mechSt.v56.up);
            // 50 号或门阀：左 / 右任一入口有气 ⇒ 上出口有气
            case 'v50Out': return this._airTest('v55Out') || this._airTest('v56Out');
            case 'v30TopIn': return this._airTest('v105OutA');   // 30 上端 ← 105（倒车选择位）
            case 'v30Out': return this._airTest('v30TopIn') || this._airTest('v89Out');
            // 38 号阀下端气动控制口：接 85 号阀输出（或门：84 输出 或 慢转电磁阀 C）
            case 'v38PilotIn': return this._airTest('v85Out');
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
            // 31 号阀（或门）：左 / 右任一入口有气 ⇒ 上端输出有气
            case 'v31InR': return this._airTest('v37Out');     // 右侧入口 ← 37 号阀左侧输出
            case 'v31Out': return this._airTest('v101Out') || this._airTest('v31InR');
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
            // 37 号阀下端控制口：接 91 号阀右端输出
            case 'v37PilotIn': return this._airTest('v91Out');
            // 11 号阀下端控制口（尚未接管路 ⇒ 无气，弹簧保持上位）
            case 'v11PilotIn': return this._airTest('v30Out');   // 30 号阀右边出口
            case 'v11Pilot': return this._airTest('v11PilotIn');
            // 燃油泵换向凸轮执行气缸两腔进气（默认无，程序化用 setFpAir）
            case 'v10Out': return this._airTest('v29Out');                    // 29 供气经 10 号阀到执行气缸右腔
            case 'v11Out': return this._airTest('v30Out');                    // 30 供气经 11 号阀到执行气缸左腔
            case 'fpL': return this._revLockOk() && (!!this._fpAirL || this._airTest('v11Out'));
            // 空气分配器换向凸轮的执行气缸两腔（右腔 ⇒ 正车；左腔 ⇒ 倒车）
            // 14 / 15：右端输入有气 **且** 上端（先导）输入没气 ⇒ 左端输出才有气；否则输出没气
            case 'v14Out': return this._airTest('v10Out') && !this._airTest('v14Pilot');   // 14 号阀（正车）
            case 'v15Out': return this._airTest('v11Out') && !this._airTest('v15Pilot');   // 15 号阀（倒车）
            // ⚠ 换向联锁：**转速 ≥ 10 rpm 时不允许换向**（凸轮执行气缸两腔都不进气）
            case 'adCamR': return this._revLockOk() && this._airTest('v14Out');    // 执行气缸右腔 ← 14 号阀出口
            case 'adCamL': return this._revLockOk() && this._airTest('v15Out');    // 执行气缸左腔 ← 15 号阀出口
            case 'fpR': return this._revLockOk() && (!!this._fpAirR || this._airTest('v10Out'));
            // 10 号阀下端控制口（尚未接管路 ⇒ 无气，弹簧保持上位）
            case 'v10PilotIn': return this._airTest('v29Out');   // 29 号阀右边出口
            case 'v10Pilot': return this._airTest('v10PilotIn');
            // 14 / 15 号阀下端控制口（尚未接管路 ⇒ 无气，弹簧保持上位）
            case 'v14PilotIn': return this._airTest('v26Pilot');
            case 'v14Pilot': return this._airTest('v14PilotIn');
            case 'v15PilotIn': return this._airTest('v26Pilot');
            case 'v15Pilot': return this._airTest('v15PilotIn');
            case 'v37Pilot': return this._airTest('v37PilotIn');
            // 37 号阀：右侧输入口有气 **且** 下端控制口有气 ⇒ 左侧输出口有气，否则没气
            case 'v37In': return this._airTest('v50Out');        // 右侧输入口 ← 50 号阀上出口
            case 'v37Out': return this._airTest('v37In') && this._airTest('v37Pilot');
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
    _cap(s, x, y, w, t, size, color, bold) {
        s.add(_text({ x, y, width: w, align: 'center', fontSize: size || 14, fill: color || '#10222b', text: t, fontStyle: bold ? 'bold' : 'normal' }));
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
    /** 管路号标注：浅绿圆角矩形 + 居中数字（宽度 26 / 高 17） */
    _pipeNo(s, cx, cy, text) {
        const bw = 26, bh = 17;
        s.add(_rect({
            x: cx - bw / 2, y: cy - bh / 2, width: bw, height: bh,
            fill: '#7ddc7d', stroke: '#10222b', strokeWidth: 1.6,
        }));
        this._cap(s, cx - bw / 2, cy - bh / 2 + 1.5, bw, text, 12, '#10222b', true);
    }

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
            const tee = (bx) => {                      // 封住下边接口的 T 型（横线缩短到 2/3）
                g.add(_line({ points: [bx - 4, H / 2 - 7, bx + 4, H / 2 - 7], stroke: E, strokeWidth: 1.9 }));
                g.add(_line({ points: [bx, H / 2 - 7, bx, H / 2], stroke: E, strokeWidth: 1.9 }));
            };
            // 左格（左阀位）：下边缘 1/3 → 上边缘 2/3
            arr(-W + W / 3, H / 2, -W + (W * 2) / 3, -H / 2);
            tee(-7);
            // 右格（右阀位）
            tee(7);
            arr((W * 2) / 3, -H / 2, (W * 2) / 3, H / 2);   // 上边缘 2/3 → 下边缘 2/3
            // 右上外面三角（通大气）—— opt.noTri 时不画（127 号阀）
            if (!(opt && opt.noTri)) {
                g.add(_line({
                    points: [W, -9, W, -1, W + 7, -5],
                    closed: true, fill: '#ffffff', stroke: E, strokeWidth: 1.8,
                }));
            }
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
                g.add(_line({ points: [tx - W * 0.107, tyBar, tx + W * 0.107, tyBar], stroke: C_EDGE, strokeWidth: 2 }));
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
                g.add(_line({ points: [tx - W * 0.107, tyBar, tx + W * 0.107, tyBar], stroke: C_EDGE, strokeWidth: 2 }));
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

        // 26/27 交点 → 14 / 15 的气动控制口：阀体换位时管端动态伸缩
        [['pipeJto14', 'v14', 'v14Pilot'], ['pipeJto15', 'v15', 'v15Pilot']].forEach(([pk, vk, gk]) => {
            const node = this['_' + pk], base = G[pk], anchor = G[gk], box = G[vk];
            if (!node || !base || !anchor || !box) return;
            const up = !!(this._mechSt && this._mechSt[vk] && this._mechSt[vk].up);
            const dy = up ? 0 : box.h / 2;          // 压到下位 ⇒ 控制口下移 32.5（内框高度 = 外框 h）
            const q = base.slice();
            q[q.length - 1] = anchor.y + dy;
            node.points(q);
        });

        // 29 → 10、30 → 11 的先导管：阀体换阀位时管端跟随（这两只阀旋转 90°，位移体现在 x 方向）
        [['pipe29to10', 'v10', 'v10Pilot'], ['pipe30to11', 'v11', 'v11Pilot']].forEach(([pk, vk, gk]) => {
            const node = this['_' + pk], base = G[pk], anchor = G[gk], box = G[vk];
            if (!node || !base || !anchor || !box) return;
            const up = !!(this._mechSt && this._mechSt[vk] && this._mechSt[vk].up);
            const dx = up ? 0 : box.w / 2;              // 压到下位 ⇒ 控制口沿 x 右移一格（内框高度 = 外框宽度）
            const q = base.slice();
            q[q.length - 2] = anchor.x + dx;
            node.points(q);
        });

        // 91 → 37 的下端先导管：37 换阀位（shiftUp 的阀体上移一格）时管端跟随、动态伸缩
        if (this._pipe91to37 && G.v37Pilot && G.pipe91to37) {
            const up37 = !!(this._mechSt && this._mechSt.v37 && this._mechSt.v37.up);
            const dy37 = up37 ? 0 : -G.v37.h / 2;
            const q = G.pipe91to37.slice();
            q[q.length - 1] = G.v37Pilot.y + dy37;
            this._pipe91to37.points(q);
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
            if (v.key === 'v55') {
                // 55 号阀：由转动杆连续压动（0 = 松开原位，1 = 压到底平移一格）
                const fr = (typeof this._v55Frac === 'number') ? this._v55Frac : 0;
                this._mechVert(g, G[v.geo], fr > 0.5, st.pressed, { ...v, pilotOn, shiftFrac: fr });
            } else if (v.key === 'v56') {
                // 56 号阀：镜像 —— 压入时向**右**平移（shiftFrac 取负号）
                const fr = (typeof this._v56Frac === 'number') ? this._v56Frac : 0;
                this._mechVert(g, G[v.geo], fr > 0.5, st.pressed, { ...v, pilotOn, shiftFrac: fr });
            } else {
                this._mechVert(g, G[v.geo], st.up, st.pressed, { ...v, pilotOn });
            }
        });

        // ①b 55 / 56 号阀的自定义格内符号（屏幕坐标，随阀体一起平移）
        if (G.v55) {
            const V = G.v55, fr = (typeof this._v55Frac === 'number') ? this._v55Frac : 0;
            const x0 = V.x - 32.5 * fr, y0 = V.y, W = V.w, H = V.h, cw = W / 2;
            const E = '#1b2430';
            const arrow = (ax0, ay0, ax1, ay1) => {
                g.add(_line({ points: [ax0, ay0, ax1, ay1], stroke: E, strokeWidth: 1.8 }));
                const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
                const hl = 8, hw2 = 4;
                const hx = ax1 - hl * Math.cos(ang), hy = ay1 - hl * Math.sin(ang);
                const nx = -Math.sin(ang), ny = Math.cos(ang);
                g.add(_line({
                    points: [hx + nx * hw2, hy + ny * hw2, ax1, ay1, hx - nx * hw2, hy - ny * hw2],
                    stroke: E, strokeWidth: 1.8, lineJoin: 'round',
                }));
            };
            const teeTop = (px, yy = y0) => {   // 上边缘接口的 T 型截止
                g.add(_line({ points: [px - 5, yy + 7, px + 5, yy + 7], stroke: E, strokeWidth: 1.9 }));
                g.add(_line({ points: [px, yy, px, yy + 7], stroke: E, strokeWidth: 1.9 }));
            };
            const teeBot = (px, yy = y0) => {   // 下边缘接口的 T 型截止
                g.add(_line({ points: [px - 5, yy + H - 7, px + 5, yy + H - 7], stroke: E, strokeWidth: 1.9 }));
                g.add(_line({ points: [px, yy + H - 7, px, yy + H], stroke: E, strokeWidth: 1.9 }));
            };
            // 左阀位（左格）：上边缘 1/3 → 下边缘 2/3 的箭头；上边缘 2/3 处 T 型截止
            arrow(x0 + cw / 3, y0 + 1, x0 + (cw * 2) / 3, y0 + H - 1);
            teeBot(x0 + cw / 3);                                  // 左下（下边缘 1/3）T 型截止
            // 右阀位（右格）：下边缘 2/3 处 T 型截止；下边缘 1/3 → 上边缘 1/3 的箭头
            teeBot(x0 + cw + (cw * 2) / 3);
            arrow(x0 + cw + cw / 3, y0 + H - 1, x0 + cw + cw / 3, y0 + 1);

            // 56 号阀：与 55 完全镜像（左右格互换、T 与箭头位置镜像）
            if (G.v56) {
                const V6 = G.v56, b6 = V6.x + 32.5 * (typeof this._v56Frac === 'number' ? this._v56Frac : 0), c6 = V6.y;
                // 左格（镜像自 55 右格）：下边缘 1/3 处 T；下边缘 2/3 → 上边缘 2/3 箭头
                teeBot(b6 + cw / 3, c6);
                arrow(b6 + (cw * 2) / 3, c6 + H - 1, b6 + (cw * 2) / 3, c6 + 1);
                // 右格（镜像自 55 左格）：上边缘 1/3 处 T；上边缘 2/3 → 下边缘 1/3 箭头
                teeBot(b6 + cw + (cw * 2) / 3, c6);               // 右下（下边缘 2/3）T 型截止
                arrow(b6 + cw + (cw * 2) / 3, c6 + 1, b6 + cw + cw / 3, c6 + H - 1);
            }
        }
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
            const a90 = Math.abs(opt.rot) % 180 === 90;
            const inner = a90
                ? { x: -b.h / 2, y: -b.w / 2, w: b.h, h: b.w }
                : { x: -b.w / 2, y: -b.h / 2, w: b.w, h: b.h };   // 180°：尺寸不变，整体翻转
            this._mechVert(host, inner, up, pressed, { ...opt, rot: 0 });
            return host;
        }
        const { x, w, h } = b;
        const on = !!up;                                   // true = 上位（按住时）
        // 阀体位移：shiftUp 的阀（25）在「先导有气」时**上移**一格；其余阀在上位时下移一格
        const frac = (opt && typeof opt.shiftFrac === 'number') ? opt.shiftFrac : null;
        const dy = (frac !== null)
            ? (h / 2) * frac                                     // 连续位移（0 = 原位，1 = 平移一格）
            : ((opt && opt.shiftUp)
                ? (on ? 0 : -h / 2)
                : ((on && !(opt && opt.noShift)) ? h / 2 : 0));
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
        if (opt && opt.plainCells) {
            // 格内符号由调用方自绘（屏幕坐标），这里只画阀体与工作格底色
        } else if (opt && opt.cells25) {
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

        if (opt && opt.mechEnd) {
            // 机械控制端：两根距离很近的竖线汇聚到尾部小圆（参照 115 号阀机械端）
            const cx0 = x + w / 2, gap = w / 16, lead = 16;
            const ty = y - lead;
            g.add(_line({ points: [cx0 - gap, y, cx0 - gap, ty, cx0, ty - 5], stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round' }));
            g.add(_line({ points: [cx0 + gap, y, cx0 + gap, ty, cx0, ty - 5], stroke: C_EDGE, strokeWidth: 1.8, lineJoin: 'round' }));
            g.add(_circle({ x: cx0, y: ty - 9, radius: 3.6, fill: 'rgba(0,0,0,0)', stroke: C_EDGE, strokeWidth: 1.6 }));
        } else if (opt && opt.topSpring) {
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
    _reduceValve(s, cx, cy, w = 42, h = 42, dir = 1, fb = 67, flow = dir) {
        const L = cx - w / 2, T = cy - h / 2, R = cx + w / 2, B = cy + h / 2;
        // 阀体（方框）
        s.add(_rect({ x: L, y: T, width: w, height: h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));

        // 阀座竖线 + 主流箭头（dir>0 朝右，dir<0 朝左）
        const sx = dir > 0 ? cx - 9 : cx + 9;          // 阀座位置（dir<0 ⇒ 镜像）
        const tipX = flow > 0 ? R : L;                  // 主流方向（flow 可独立指定）
        const ahTip = sx + flow * 6;                    // 箭头尖端：底边贴住阀座竖线
        s.add(_line({ points: [sx, cy - 8, sx, cy + 8], stroke: C_EDGE, strokeWidth: 1.8 }));
        s.add(_line({ points: [sx, cy, tipX, cy], stroke: C_EDGE, strokeWidth: 1.8 }));
        s.add(_line({
            points: [sx, cy - 4, ahTip, cy, sx, cy + 4],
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

    /** 直接设定选择阀阀位（on = 上位）：供「起动系统」等程序化设定 */
    setSelector(key, on) {
        const want = !!on;
        if (this._v5State && this._v5State[key] === want) return want;
        this._applyFiveWay(key, want);
        this._syncSelector(key);
        this._redraw();
        return want;
    }

    /** 100 号阀（兼容旧接口） */
    toggle100() { return this.toggleSelector('V5B'); }

    /** 100 号阀当前是否在「机旁」位 */
    isLocal100() { return !!(this._v5State && this._v5State.V5B); }

    // ── 换向车钟（集控台操纵手柄右侧）：三档 倒车 / 停车 / 正车 ──────────────
    /** 直接设定档位：'ASTERN' | 'STOP' | 'AHEAD' */
    setEcRev(pos) {
        const ORDER = ['ASTERN', 'STOP', 'AHEAD'];
        const i = Math.max(0, ORDER.indexOf(pos));
        this._ecRevPos = ORDER[i];
        const E = this._geo && this._geo.ecRev;
        if (E && this._ecRevG) this._ecRevG.rotation((i - 1) * E.aStep);   // −40 / 0 / +40
        this._redraw();
        return this._ecRevPos;
    }

    /** 换向车钟步进一档（dir > 0 往正车，dir < 0 往倒车），到端点不循环 */
    stepEcRev(dir = 1) {
        const ORDER = ['ASTERN', 'STOP', 'AHEAD'];
        const i = Math.max(0, ORDER.indexOf(this._ecRevPos || 'STOP'));
        const nx = Math.max(0, Math.min(ORDER.length - 1, i + (dir > 0 ? 1 : -1)));
        return this.setEcRev(ORDER[nx]);
    }

    /** 燃油泵换向凸轮执行气缸两腔进气：右腔有气 ⇒ 活塞向左（正车）；左腔有气 ⇒ 活塞向右（倒车） */
    setFpAir(left, right) {
        this._fpAirL = !!left;
        this._fpAirR = !!right;
        return { left: this._fpAirL, right: this._fpAirR };
    }

    /** 换向车钟当前档位 */
    getEcRev() { return this._ecRevPos || 'STOP'; }

    /**
     * 程序化设定**集控台主机操纵手柄**角度（deg）：按区吸附并执行动作（与拖动松手同一套逻辑）。
     *   deg ≤ −50 ⇒ 停车位；−50…−40 ⇒ 起动位（`startLever` 置位、必要时起动主机）；> −40 ⇒ 调速区
     */
    setEctel(deg) {
        const T = this._geo && this._geo.ectel;
        if (!T) return null;
        const a = Math.max(T.a0, Math.min(T.a1, Number(deg) || 0));
        let target = a;
        if (a <= -50) target = T.aStop;
        else if (a <= -40) target = T.aStart;
        this._ectelAngle = target;
        if (this._ectelG) this._ectelG.rotation(target);
        this._applyEcrFromHandle(target);
        const M = this.model;
        if (target === T.aStart && M && M.startEngine && !M.running && !M.starting) M.startEngine(false);
        this._redraw();
        return target;
    }

    /** 集控台手柄当前所在区：'STOP' | 'START' | 'RUN' */
    getEctelZone() {
        const T = this._geo && this._geo.ectel;
        if (!T) return null;
        const a = Number(this._ectelAngle);
        if (a <= -50) return 'STOP';
        if (a <= -40) return 'START';
        return 'RUN';
    }

    /** 慢转选择转换开关（84 号阀左侧）：'NORMAL' 正常 / 'SLOW' 慢转
     *  打到慢转 ⇒ 28 号慢转电磁阀得电（阀位切换 + 线圈变红） */
    setSlowKnob(pos) {
        this._knobSlow = (pos === 'SLOW') ? 'SLOW' : 'NORMAL';
        if (this._knobSlowG) this._knobSlowG.rotation(this._knobSlow === 'SLOW' ? 45 : -45);
        this._slowT = 0;                 // 重新计时（线圈由 tick 按 27 号阀阀位驱动）
        this._slowDone = false;
        this._redraw();
        return this._knobSlow;
    }
    toggleSlowKnob() { return this.setSlowKnob(this._knobSlow === 'SLOW' ? 'NORMAL' : 'SLOW'); }
    getSlowKnob() { return this._knobSlow || 'NORMAL'; }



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
        tee(X(0.125), w * 0.037);
        arrow(X(0.250), Y(1) - iy, X(0.125), Y(0) + iy);
        arrow(X(0.375), Y(0) + iy, X(0.375), Y(1) - iy);
        tee(X(0.875), w * 0.037);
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
    /** 空气分配器滚轮：位置随换向凸轮活塞连续移动（不突变） */
    _updateAdRoller() {
        const G = this._geo;
        if (!this._adRollerNode || !G.airdist || !G.adRoller) return;
        const A = G.airdist, R = G.adRoller;
        const cx = A.x + A.w / 2;
        const pos = (typeof this._adcPos === 'number') ? this._adcPos : 0;
        const rcx = cx + R.dx * (1 - 2 * pos);
        const rcy = A.y + R.dy;
        const rx = rcx - R.w / 2, ry = rcy - R.h / 2;
        this._adRollerNode.position({ x: rx, y: ry });
        if (this._adRollerLines) {
            this._adRollerLines.forEach((ln, i) => {
                const yy = ry + (R.h * (i + 1)) / 4;
                ln.points([rx, yy, rx + R.w, yy]);
            });
        }
        if (this._adRollerLabel) {
            this._adRollerLabel.position({ x: rcx + R.w / 2 + 5, y: rcy - 7 });
            const tt = (pos > 0.5) ? '倒车' : '正车';
            if (this._adRollerLabel.text() !== tt) this._adRollerLabel.text(tt);
        }
        const sx = cx, sy = A.y + A.h;
        if (this._adDash) this._adDash.points([sx, sy, rcx, ry]);
        if (this._adArrow) {
            const ang = Math.atan2(ry - sy, rcx - sx);
            const hl = 7, hw = 4;
            const hx = rcx - hl * Math.cos(ang), hy = ry - hl * Math.sin(ang);
            const nx = -Math.sin(ang), ny = Math.cos(ang);
            this._adArrow.points([hx + nx * hw, hy + ny * hw, rcx, ry, hx - nx * hw, hy - ny * hw]);
        }
    }

    _drawAirDist() {
        const G = this._geo, g = this._adGroup;
        if (!g || !G.airdist) return;
        g.destroyChildren();
        const A = G.airdist, P = G.adPorts, R = G.adRoller;
        const on = this._airTest('v117Out');                 // 控制口有气 ⇒ 整体淡蓝
        const astern = (G.adCam && typeof this._adcPos === 'number')
            ? (this._adcPos > 0.5)
            : !!(this.model && this.model.localMan && this.model.localMan.dir === 'ASTERN');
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

        // ⑤ 凸轮轴滚轮：位置与换向凸轮的活塞连续同步（正车在右、倒车在左）
        const pos0 = (typeof this._adcPos === 'number') ? this._adcPos : (astern ? 1 : 0);
        const rcx = cx + R.dx * (1 - 2 * pos0), rcy = y + R.dy;
        const rx = rcx - R.w / 2, ry = rcy - R.h / 2;
        this._adRollerNode = _rect({ x: rx, y: ry, width: R.w, height: R.h, fill: '#ffffff', stroke: E, strokeWidth: 2.2, cornerRadius: 2 });
        g.add(this._adRollerNode);
        this._adRollerLines = [];
        for (let i = 1; i <= 3; i++) {
            const yy = ry + (R.h * i) / 4;
            const ln = _line({ points: [rx, yy, rx + R.w, yy], stroke: E, strokeWidth: 2 });
            this._adRollerLines.push(ln);
            g.add(ln);
        }
        // 滚轮右侧标注：正车 / 倒车（随换向变化）
        this._adRollerLabel = _text({
            x: rcx + R.w / 2 + 5, y: rcy - 7, width: 30,
            fontSize: 11, fontStyle: 'bold', fill: '#10222b',
            text: (pos0 > 0.5) ? '倒车' : '正车',
        });
        g.add(this._adRollerLabel);

        // 虚线 + 箭头
        const sx = cx, sy = y + h;          // 主体底部中间
        const ex = rcx, ey = ry;            // 滚轮上边中间
        this._adDash = _line({
            points: [sx, sy, ex, ey], stroke: E, strokeWidth: 2, dash: [6, 5], lineCap: 'round',
        });
        g.add(this._adDash);
        {
            const ang = Math.atan2(ey - sy, ex - sx);
            const hl = 7, hw = 4;
            const hx = ex - hl * Math.cos(ang), hy = ey - hl * Math.sin(ang);
            const nx = -Math.sin(ang), ny = Math.cos(ang);
            this._adArrow = _line({
                points: [hx + nx * hw, hy + ny * hw, ex, ey, hx - nx * hw, hy - ny * hw],
                stroke: E, strokeWidth: 2, lineJoin: 'round',
            });
            g.add(this._adArrow);
        }
    }

    /** 高压油泵：静态外形 */
    _drawPumpStatic(s) {
        const G = this._geo;
        const P = G.pump, { x, y, w } = P;
        const k = w / 80;                                  // 以 80 宽为基准等比缩放
        const X = (v) => x + v * k, Y = (v) => y + v * k;
        const D = '#111111';
        // 主体
        s.add(_rect({ x: X(5), y: Y(41), width: 70 * k, height: 100 * k, fill: '#ffffff', stroke: D, strokeWidth: 2.4 }));
        // 细颈
        s.add(_line({ points: [X(25), Y(25), X(25), Y(41)], stroke: D, strokeWidth: 2.4 }));
        s.add(_line({ points: [X(55), Y(25), X(55), Y(41)], stroke: D, strokeWidth: 2.4 }));
        // 顶部卸油阀控制口：小矩形，其内部上边附着一个倒三角（▽）
        s.add(_rect({ x: X(28), y: Y(0), width: 24 * k, height: 16 * k, fill: '#ffffff', stroke: D, strokeWidth: 2.4 }));
        s.add(_line({
            points: [X(34), Y(2), X(46), Y(2), X(40), Y(10)],
            closed: true, fill: '#ffffff', stroke: D, strokeWidth: 2.2, lineJoin: 'round',
        }));
        // 头部
        s.add(_rect({ x: X(18), y: Y(16), width: 44 * k, height: 9 * k, fill: '#ffffff', stroke: D, strokeWidth: 2.4 }));
        // 左侧两条拉杆
        s.add(_line({ points: [X(-18), Y(70), X(5), Y(70)], stroke: D, strokeWidth: 2.4 }));
        // 齿条定位条
        s.add(_rect({ x: X(10), y: Y(118), width: 60 * k, height: 10 * k, fill: '#ffffff', stroke: D, strokeWidth: 2 }));
        // 集控台主机操纵手柄：扇形底色 + 三区色带 + 区名
        if (G.ectel) {
            const T = G.ectel, D4 = '#111111';
            // 深灰底盘（整扇）
            s.add(new Konva.Wedge({
                x: T.cx, y: T.cy, radius: T.r, angle: T.a1 - T.a0, rotation: T.a0 - 90,
                fill: '#6e6e6e', stroke: D4, strokeWidth: 2.4,
            }));
            // 三区色带（环形）
            [[T.a0, -50, '#f08020'], [-50, -40, '#2eb872'], [-40, T.a1, '#ffc000']].forEach(([a, b2, col]) => {
                s.add(new Konva.Wedge({
                    x: T.cx, y: T.cy, radius: T.r, innerRadius: T.ri, angle: b2 - a, rotation: a - 90,
                    fill: col, stroke: D4, strokeWidth: 2,
                }));
            });
            // 区名
            this._cap(s, T.cx - 110, T.cy - 47, 50, '停车', 11, '#10222b', true);
            this._cap(s, T.cx - 87, T.cy - 78, 50, '起动', 11, '#10222b', true);
            this._cap(s, T.cx - 32, T.cy - 98, 70, '调速区', 11, '#10222b', true);
        }
        // 慢转选择转换开关（84 号阀左侧）：白色外框 + 黑色圆面 + 档位名
        if (G.knobSlow) {
            const K = G.knobSlow;
            s.add(_circle({ x: K.cx, y: K.cy, radius: K.R, fill: '#ffffff', stroke: '#9aa0a0', strokeWidth: 1.2 }));
            s.add(_circle({ x: K.cx, y: K.cy, radius: K.R - 7, fill: '#141414', stroke: '#000000', strokeWidth: 1 }));
            this._cap(s, K.cx - 66, K.cy - 44, 54, '正常', 12, '#10222b', true);   // 左上（左 45°）
            this._cap(s, K.cx + 12, K.cy - 44, 54, '慢转', 12, '#10222b', true);   // 右上（右 45°）
        }

        // 换向车钟：圆顶（上半圆）+ 颈圈 + 阀体 + 三个档位名（档位虚线、接口横线不画）
        if (G.ecRev) {
            const E = G.ecRev, D5 = '#111111';
            s.add(new Konva.Wedge({
                x: E.cx, y: E.domeY, radius: E.r, angle: 180, rotation: 180,
                fill: '#ffffff', stroke: D5, strokeWidth: 3,
            }));
            s.add(_rect({
                x: E.cx - E.r, y: E.collarY, width: E.r * 2, height: E.collarH,
                fill: '#ffffff', stroke: D5, strokeWidth: 3,
            }));
            s.add(_rect({
                x: E.bodyX, y: E.bodyY, width: E.bodyW, height: E.bodyH,
                fill: '#ffffff', stroke: D5, strokeWidth: 3,
            }));
            const L = E.lab || {};
            if (L.stop) this._cap(s, L.stop.x, L.stop.y, L.stop.w, '停车', 12, '#10222b', true);
            if (L.ast) this._cap(s, L.ast.x, L.ast.y, L.ast.w, '倒车', 12, '#10222b', true);
            if (L.ahd) this._cap(s, L.ahd.x, L.ahd.y, L.ahd.w, '正车', 12, '#10222b', true);
        }
        // 柴油机气缸（静态：缸筒三边 + 曲轴中心线）
        if (G.cyl) {
            const C = G.cyl, D3 = '#111111';
            s.add(_line({ points: [C.x, C.y + C.h, C.x, C.y, C.x + C.w, C.y, C.x + C.w, C.y + C.h], stroke: D3, strokeWidth: 3, lineJoin: 'round' }));
        }
        // 泵右侧标注
        this._cap(s, G.pumpLabel.x, G.pumpLabel.y, G.pumpLabel.w, '高压油泵', 15, '#10222b', true);
        // ── 泵下方 5 个组件 ──
        {
            const E = G.pumpExt;
            const D2 = '#111111';
            // 杠杆下端小圆（上端圆点与杆身、调油量拉杆为动态，随油门开度伸缩）
            s.add(_circle({ x: E.lever.x1, y: E.lever.y1, radius: E.lever.r1, fill: '#ffffff', stroke: D2, strokeWidth: 2.2 }));
            // 电动执行器
            s.add(_rect({ x: E.act.x, y: E.act.y, width: E.act.w, height: E.act.h, fill: '#ffffff', stroke: D2, strokeWidth: 2.4 }));
            this._cap(s, E.act.x - 6, E.act.y + E.act.h + 3, E.act.w + 12, '电动执行器', 11.5, '#10222b');
            // 遥控 / 机旁按钮
            s.add(_rect({ x: E.remote.x, y: E.remote.y, width: E.remote.w, height: E.remote.h, fill: '#ffffff', stroke: D2, strokeWidth: 2.4 }));
            s.add(_rect({ x: E.local.x, y: E.local.y, width: E.local.w, height: E.local.h, fill: '#ffffff', stroke: D2, strokeWidth: 2.4 }));
            this._cap(s, E.remote.x, E.remote.y + E.remote.h + 3, E.remote.w, '遥控', 11.5, '#10222b');
            this._cap(s, E.local.x, E.local.y + E.local.h + 3, E.local.w, '机旁', 11.5, '#10222b');
            // 调油手轮（圆）
            s.add(_circle({ x: E.wheel.cx, y: E.wheel.cy, radius: E.wheel.r, fill: '#ffffff', stroke: D2, strokeWidth: 2.6 }));
            this._cap(s, E.wheel.cx - 40, E.wheel.cy + E.wheel.r + 4, 80, '调油手轮', 11.5, '#10222b');
        }
        // 右侧喷油量柱
        s.add(_rect({ x: X(82), y: Y(41), width: 12 * k, height: 100 * k, fill: '#ffffff', stroke: '#cc2222', strokeWidth: 2 }));
    }

    /** 高压油泵动态元素 */
    _createPumpDynamic(d) {
        const P = this._geo.pump;
        if (!P) return;
        const { x, y } = P;
        const k = P.w / 80;
        this._pumpRackVal = 0;                     // 齿条刻度初始 0
        this._pumpAirFill = _rect({
            x: x + 28 * k, y: y + 0 * k, width: 24 * k, height: 16 * k,
            fill: 'rgba(0,0,0,0)', strokeEnabled: false,
        });
        this._pumpRack = _rect({ x: x + 12 * k, y: y + 118 * k, width: 8 * k, height: 10 * k, fill: '#ee1111', strokeEnabled: false });
        this._pumpFill = _rect({ x: x + 84 * k, y: y + 141 * k, width: 8 * k, height: 0, fill: '#ee1111', strokeEnabled: false });
        this._pumpPct = _text({ x: x + 2 * k, y: y + 104 * k, width: 76 * k, align: 'center', fontSize: 11, fontStyle: 'bold', fill: '#ee1111', text: '0%' });
        d.add(this._pumpRack); d.add(this._pumpFill); d.add(this._pumpPct); d.add(this._pumpAirFill);
        this._syncPump();
    }

    /** 刷新：卸油阀有气 ⇒ **实际喷油量**归 0（不燃烧），但**刻度仍按当前油量给定显示** */
    _syncPump() {
        const P = this._geo.pump;
        if (!P || !this._pumpRack) return;
        const rack = Math.max(0, Math.min(100, this._pumpRackVal == null ? 0 : this._pumpRackVal));
        const air = this._airTest('pumpAir');
        // **泵顶泄油阀（泄压口）只要有气 ⇒ 实际喷油量一律为 0**（与油门刻度大小无关、与是否已发火无关）
        // **停车电磁阀 84 得电（有气）⇒ 同样一律断油**
        const stop84 = this._airTest('v84Out');
        this._pumpOut = (stop84 || air) ? 0 : rack;   // 实际喷入气缸的油量（停油时 0，用于燃烧判定）
        const out = this._pumpOut;
        const { x, y, w } = P;
        const k = w / 80;
        this._pumpRack.x(x + (12 + ((60 - 8) * rack) / 100) * k);
        // 刻度文字：始终显示齿条给定的油量（停油时也是该值）
        this._pumpPct.text(rack.toFixed(0) + '%');
        // 右侧填充柱：显示**实际喷油量** —— 卸油阀有气（停油）时为 0
        this._pumpFill.y(y + (141 - out) * k);
        this._pumpFill.height(out * k);
        if (this._pumpAirFill) this._pumpAirFill.fill(air ? '#3fa3e8' : 'rgba(0,0,0,0)');
    }

    /** P 压紧手轮平滑转动（rodPos 由模型自动跟随），到位后回调 */
    _animateImpact(target, done) {
        const M = this.model;
        if (!M || !M.setImpactAngle) return;
        const from = Number(M.localMan.pAngle) || 135;
        const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        const dur = 900;
        const step = () => {
            const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
            const k = Math.min(1, (now - t0) / dur);
            M.setImpactAngle(from + (target - from) * k);
            if (k < 1) {
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
            } else {
                M.setImpactAngle(target);
                if (typeof done === 'function') done();
            }
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
        else { M.setImpactAngle(target); if (typeof done === 'function') done(); }
    }

    /** 调油量齿条路径：从 x0 到 x1、以 y 为中线的方波齿 */
    _rackPoints(x0, x1, y, amp = 2.5, step = 5) {
        const pts = [];
        if (x1 - x0 < 4) return [x0, y, x1, y];
        let up = true;
        for (let x = x0; x < x1 - 0.5; x += step) {
            const xe = Math.min(x + step, x1);
            const yy = y + (up ? -amp : amp);
            pts.push(x, yy, xe, yy);
            up = !up;
        }
        return pts;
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

    /** 或门阀（85 号阀）：上口＝64 号阀输出（集控室停车信号）、下口＝84 号阀输出 */
    _updateShuttle() {
        const G = this._geo;
        if (!this._svBall) return;
        const topOn = this._airTest('v64Out');            // 上端：64 号阀输出
        const botOn = this._airTest('v84Out');            // 下端：84 号阀输出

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

        // 27 号阀**只由左端气压控制口的压力**驱动。接在该控制口上的管路有两根：
        //   · 33 号阀输出（v33Out）
        //   · 26 号阀气控口来气（v26Pilot，与 33 输出同一路）
        // 两根都没气 ⇒ 27 工作在**右位**（弹簧侧）；慢转电磁阀（28）得电只切换 28 自己的阀位，不影响 27
        const out = this._airTest('v33Out') || this._airTest('v26Pilot');
        if (this._v5State && this._v5State.V5A !== out) this._applyFiveWay('V5A', out);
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
        // ⑤k 85 号阀右端输出 → 右 60 → 一直向上 → （38 号阀下端以下 25 px）→ 向左 → 向上 → 38 下端气动控制口
        if (G.sv && G.v38) {
            const xo = G.sv.x + G.sv.w, yo = G.sv.y + G.sv.h / 2;   // 85 右端输出
            const xr = xo + 60;                                      // 右 60
            const x38 = G.v38.x + G.v38.w / 2;
            const y38 = G.v38.y + G.v38.h + 13;                      // 38 下端气动口
            const yLow = G.v38.y + G.v38.h + 25;                     // 38 号阀下端以下 25 px
            G.pipe85to38 = [xo, yo, xr, yo, xr, yLow, x38, yLow, x38, y38];
            this._pipe85to38 = this._pipe(s, G.pipe85to38, 3.5, C_PIPE_RED, 'v38Pilot');
        }

        // 0 号控制气源 → 127 号阀输入口（上阀位右下角接口）
        if (G.pipe127src) this._pipe(s, G.pipe127src, 3.5, C_PIPE_LP, 'v127In');

        // ⑤n 高压油泵上端 → 上 20 → 向右 → 向下接 128 号阀上端输出口
        if (G.pump && G.sv128) {
            const px = G.pump.x + (G.pump.w / 80) * 40;          // 泵顶中心
            const py = G.pump.y;
            const cx128 = G.sv128.x + G.sv128.w / 2, cy128 = G.sv128.y + G.sv128.h / 2;
            const x128Top = cx128, y128Top = cy128 - G.sv128.w / 2;   // 旋转后上端输出口
            G.pipePump128 = [px, py, px, py - 20, x128Top, py - 20, x128Top, y128Top];
            this._pipe(s, G.pipePump128, 3.5, C_PIPE_RED, 'v128Out');   // 停车气路
        }

        // ⑤m 25 号阀上位左上输出 → 左 25 → 向上 → 向右接 128 号阀左入口
        if (G.v25 && G.sv128) {
            const y25 = G.v25.y + 10;                                   // 25 上位左上出口
            const xL = G.v25.x - 25;
            const cx128 = G.sv128.x + G.sv128.w / 2, cy128 = G.sv128.y + G.sv128.h / 2;
            const x128L = cx128 - G.sv128.h / 2;                        // 旋转后左口
            const x128R = cx128 + G.sv128.h / 2;                        // 旋转后右口
            G.pipe25to128 = [G.v25.x, y25, xL, y25, xL, cy128, x128L, cy128];
            this._pipe(s, G.pipe25to128, 3.5, C_PIPE_RED, 'v23Out');   // 停车气路
            // 127 上位左上输出 → 向左水平接入 128 右入口
            const x127L = G.v127.x - G.v127.h / 2;                      // 旋转 90° 后的左缘
            const y127In = G.v127.y + 21 - G.v127.w + G.v127.w / 3;         // 上阀位左边缘 1/3 处
            G.pipe127to128 = [x127L, y127In, x128R, y127In, x128R, cy128];
            this._pipe(s, G.pipe127to128, 3.5, C_PIPE_RED, 'v127Out');   // 停车气路
        }

        // ⑤l 80 → 86 / 88 / 90，再向上到 87 / 89 / 91（与 84 / 85 对称）
        [['v86', 'v87'], ['v88', 'v89'], ['v90', 'v91']].forEach(([kv, ks]) => {
            const A = G[kv], S = G[ks];
            if (!A || !S) return;
            const ox = A.x - (3 * A.w) / 4;
            const xIn = ox + A.w / 3, yIn = A.y + A.h / 2;
            const xOut = ox + (A.w * 2) / 3, yOut = A.y - A.h / 2;
            const xsS = S.x + S.w / 2, ysS = S.y + S.h;
            this._pipe(s, [132.5, 803.75, xIn, 803.75, xIn, yIn], 3.5, C_PIPE_LP, 'v80LowOut');
            // 86→87 正车信号（紫）／88→89 倒车信号（橙）／90→91 起动信号（绿）
            const col = kv === 'v90' ? C_PIPE_START : (kv === 'v86' ? C_PIPE_AHEAD : C_PIPE_ASTERN);
            this._pipe(s, [xOut, yOut, xOut, ysS, xsS, ysS], 3.5, col, kv + 'Out');
        });

        // ⑤p' 64 →（69 号单向延时阀）→ 换向车钟输入（右 30 → 向上 → 向右）
        if (G.pipe64to69) this._pipe(s, G.pipe64to69, 3.5, C_PIPE_LP, 'v64Out');
        if (G.throttle69) this._oneWayThrottle(s, G.throttle69);          // 69：复制 104 号阀的画法
        if (G.pipe69toEcRev) this._pipe(s, G.pipe69toEcRev, 3.5, C_PIPE_LP, 'v69Out');
        // ⑤q 换向车钟右上（倒车）→ 89 号阀上端；右下（正车）→ 87 号阀上端
        if (G.pipeEcRevTo89) this._pipe(s, G.pipeEcRevTo89, 3.5, C_PIPE_ASTERN, 'ecRevAsternOut');   // 倒车信号管路
        if (G.pipeEcRevTo87) this._pipe(s, G.pipeEcRevTo87, 3.5, C_PIPE_AHEAD, 'ecRevAheadOut');   // 正车信号管路

        // ⑤p 63 → 91、64 → 85（下阀位右下 2/3 引出）
        if (G.pipe63to91) this._pipe(s, G.pipe63to91, 3.5, C_PIPE_START, 'v63Out');   // 起动信号管路
        if (G.pipe64to85) this._pipe(s, G.pipe64to85, 3.5, C_PIPE_RED, 'v64Out');   // 集控室停车信号（红）

        // ⑤o 80 下阀位右上接口 → 63 / 64 下阀位左下接口
        if (G.pipe80to63) this._pipe(s, G.pipe80to63, 3.5, C_PIPE_LP, 'v80UpOut');
        if (G.pipe80to64) this._pipe(s, G.pipe80to64, 3.5, C_PIPE_LP, 'v80UpOut');

        // ⑤i 80 号阀（上阀位右下接口）→ 向右、向上引入 84 号阀右阀位左下输入接口
        if (G.v84) {
            const y0 = 803.75;                                 // 80 号阀下阀位右下（右边缘 3/4）
            const ox84 = G.v84.x - (3 * G.v84.w) / 4;         // 84 实际绘制基准（_placeThreeWay 偏移 3W/4）
            const x1 = ox84 + G.v84.w / 3;                    // 84 右格下边缘 1/3
            const y1 = G.v84.y + G.v84.h / 2;                  // 84 下沿
            this._pipe80to84 = this._pipe(s, [132.5, y0, x1, y0, x1, y1], 3.5, C_PIPE_LP, 'v80LowOut');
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
            this._pipe26pilot = this._pipe(s, [xr, ya, xd, ya, xd, G.ctrl27.y], 3.5, C_PIPE_START, 'v26Pilot');   // 33 → 26（起动气路）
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
        if (G.pipe33to27) this._pipe33to27 = this._pipe(s, G.pipe33to27, 3.5, C_PIPE_START, 'v33Out');   // 33 → 27（起动气路）
        // 0 号控制气源 → 115 号阀左阀位·右下接口（入口）
        if (G.pipe115src) this._pipe115src = this._pipe(s, G.pipe115src, 3.5, C_PIPE_LP, 'v115In');

        // 115 号阀左阀位·右上输出接口 → 33 号阀上位·右下接口
        if (G.pipe115to33) this._pipe115to33 = this._pipe(s, G.pipe115to33, 3.5, C_PIPE_LP, 'v115Out');

        // 31 号阀上端出口 → 33 号阀下端气压控制口（33 阀体位移时伸缩）
        if (G.pipe31to33) this._pipe31to33 = this._pipe(s, G.pipe31to33, 3.5, C_PIPE_START, 'v31Out');   // 31 → 33（起动气路）

        // ㉕ 23 号阀上端输出 → 25 号阀底部气路控制口
        if (G.pipe23to25) this._pipe23to25 = this._pipe(s, G.pipe23to25, 3.5, C_PIPE_RED, 'v23Out');

        // ㉔ 103→104 管中点 → 向上 → 右接 23 号阀左边入口
        if (G.pipe103to23) this._pipe(s, G.pipe103to23, 3.5, C_PIPE_RED, 'v103Out');

        // ㉗ 10 → 执行气缸右下接口、11 → 左下接口（阀工作于右阀位时才有气）
        if (G.pipe10toFp) this._pipe(s, G.pipe10toFp, 3.5, C_PIPE_AHEAD, 'v10Out');   // 正车气路（10 → 执行气缸）
        if (G.pipe11toFp) this._pipe(s, G.pipe11toFp, 3.5, C_PIPE_ASTERN, 'v11Out');   // 倒车气路（11 → 执行气缸）

        // ㉛ 55 / 56 → 50 号阀；50 → 37 号阀
        if (G.pipe55to50) this._pipe(s, G.pipe55to50, 3.5, C_PIPE_LP, 'v55Out');
        if (G.pipe56to50) this._pipe(s, G.pipe56to50, 3.5, C_PIPE_LP, 'v56Out');
        if (G.pipe50to37) this._pipe(s, G.pipe50to37, 3.5, C_PIPE_LP, 'v50Out');

        // ㉚ 55 / 56 的下边缘接口 → 87→29 / 89→30 管道
        if (G.pipe55to87) this._pipe(s, G.pipe55to87, 3.5, C_PIPE_AHEAD, 'v87Out');   // 正车信号管路
        if (G.pipe56to89) this._pipe(s, G.pipe56to89, 3.5, C_PIPE_ASTERN, 'v89Out');   // 倒车信号管路

        // ㉙ 26/27 管路交点 → 15 / 14 的气动控制口
        if (G.pipeJto15) this._pipeJto15 = this._pipe(s, G.pipeJto15, 3.5, C_PIPE_START, 'v26Pilot');   // 33 → 15（起动气路）
        if (G.pipeJto14) this._pipeJto14 = this._pipe(s, G.pipeJto14, 3.5, C_PIPE_START, 'v26Pilot');   // 33 → 14（起动气路）
        // 26 / 27 / 14 / 15 管路的交叉点（竖管与「33 → 27」横管交叉处）：实心小圆
        if (G.pipeJto15) {
            s.add(_circle({ x: G.pipeJto15[0], y: G.pipeJto15[1], radius: 3.6, fill: '#1b2430', listening: false }));
        }

        // ㉘ 14 / 15 的进出口管路
        if (G.pipe10to14) this._pipe(s, G.pipe10to14, 3.5, C_PIPE_AHEAD, 'v10Out');   // 正车气路（10 → 14）
        if (G.pipe11to15) this._pipe(s, G.pipe11to15, 3.5, C_PIPE_ASTERN, 'v11Out');   // 倒车气路（11 → 15）
        if (G.pipe14toCam) this._pipe(s, G.pipe14toCam, 3.5, C_PIPE_AHEAD, 'v14Out');   // 正车气路（14 → 执行气缸）
        if (G.pipe15toCam) this._pipe(s, G.pipe15toCam, 3.5, C_PIPE_ASTERN, 'v15Out');   // 倒车气路（15 → 执行气缸）

        // ㉖ 29 → 10、30 → 11 的先导管；11 左下入口的 0 号气源及其去 10 的支管
        if (G.pipe29to10) this._pipe29to10 = this._pipe(s, G.pipe29to10, 3.5, C_PIPE_AHEAD, 'v29Out');   // 正车信号管路
        if (G.pipe30to11) this._pipe30to11 = this._pipe(s, G.pipe30to11, 3.5, C_PIPE_ASTERN, 'v30Out');   // 倒车信号管路
        if (G.pipe11src) this._pipe(s, G.pipe11src, 3.5, C_PIPE_LP);        // 0 号控制气源（常供）
        if (G.airSig11) this._airSource(s, G.airSig11.cx, G.airSig11.cy, G.airSig11.code, G.airSig11.r);
        if (G.pipe11to10) this._pipe(s, G.pipe11to10, 3.5, C_PIPE_LP);      // 0 号气源 → 10 左下入口

        // ㉕ 30 上方引出 → 105 下阀位的右上 / 右下接口
        if (G.pipe30to105A) this._pipe(s, G.pipe30to105A, 3.5, C_PIPE_ASTERN, 'v105OutA');   // 105→30 倒车信号管路
        if (G.pipe29to105B) this._pipe(s, G.pipe29to105B, 3.5, C_PIPE_AHEAD, 'v105OutB');   // 105→29 正车信号管路

        // ㉔ 89 → 30、87 → 29（右 20 → 向上 → 向右 → 向上，接下面端口）
        if (G.pipe89to30) this._pipe(s, G.pipe89to30, 3.5, C_PIPE_ASTERN, 'v89Out');   // 倒车信号管路
        if (G.pipe87to29) this._pipe(s, G.pipe87to29, 3.5, C_PIPE_AHEAD, 'v87Out');   // 正车信号管路

        // ㉓'' 91 号阀右端输出 → 向右 → 向上 → 37 号阀下端气压控制口
        if (G.pipe91to37) this._pipe91to37 = this._pipe(s, G.pipe91to37, 3.5, C_PIPE_START, 'v91Out');   // 起动信号管路

        // ㉓' 31 号阀右端输出 → 37 号阀上阀位左上接口（水平直管）
        if (G.pipe31to37) this._pipe(s, G.pipe31to37, 3.5, C_PIPE_START, 'v37Out');   // 37 → 31：起动信号管路

        // ㉓ 101 出口 → 31 号阀左侧入口（水平直管）
        if (G.pipe101to31) this._pipe(s, G.pipe101to31, 3.5, C_PIPE_START, 'v101Out');   // 101 → 31（起动气路）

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
        // ── 高压油泵外形 ──
        if (G.pump) this._drawPumpStatic(s);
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
        {
            const A = G.airSig127;
            this._airSource(s, A.cx, A.cy, A.code, A.r);          // 127 右侧的 0 号控制气源（出管朝左）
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
        if (G.label && G.label.v55No) this._valveNo(s, G.label.v55No);   // 55 号阀（64 的复制件）
        if (G.label && G.label.v56No) this._valveNo(s, G.label.v56No);   // 56 号阀（55 的镜像）
        if (G.label && G.label.v50No) this._valveNo(s, G.label.v50No);   // 50 号阀（或门阀，128 的复制件）
        this._valveNo(s, G.label.v64No);        // 64 号阀
        this._valveNo(s, G.label.v103No);       // 103 号阀（或门阀）
        this._valveNo(s, G.label.v104No);       // 104 号阀（单向节流阀）
        if (G.label && G.label.v69No) this._valveNo(s, G.label.v69No);   // 69 号阀（车钟入口单向延时阀）
        this._valveNo(s, G.label.v85No);        // 85 号阀（或门阀）
        if (G.label && G.label.v30No) this._valveNo(s, G.label.v30No);   // 30 号阀（或门阀）
        if (G.label && G.label.v29No) this._valveNo(s, G.label.v29No);   // 29 号阀（或门阀）
        if (G.label && G.label.v11No) this._valveNo(s, G.label.v11No);   // 11 号阀（37 的复制件）
        if (G.label && G.label.v10No) this._valveNo(s, G.label.v10No);   // 10 号阀（11 的复制件）
        if (G.label && G.label.v14No) this._valveNo(s, G.label.v14No);   // 14 号阀
        if (G.label && G.label.v15No) this._valveNo(s, G.label.v15No);   // 15 号阀
        this._valveNo(s, G.label.v25No);        // 25 号阀
        this._valveNo(s, G.label.v38No);        // 38 号阀
        this._valveNo(s, G.label.v33No);        // 33 号阀（38 的复制件）
        // 空气分配器换向凸轮：执行气缸外框
        if (G.adCam) {
            const A = G.adCam, CE = '#1b2430';
            s.add(_rect({ x: A.cylX, y: A.cylY, width: A.cylW, height: A.cylH, fill: '#ffffff', stroke: CE, strokeWidth: 2.4 }));
        }

        // 燃油泵换向凸轮：双线 ∏ 形凸轮架 + 执行气缸 + 标注
        if (G.fp) {
            const F = G.fp, CE = '#1b2430';
            s.add(_line({ points: [F.brX, F.brY + F.brH, F.brX, F.brY, F.brX + F.brW, F.brY, F.brX + F.brW, F.brY + F.brH], stroke: CE, strokeWidth: 3, lineJoin: 'round' }));
            const in1 = 9;
            s.add(_line({
                points: [F.brX + in1, F.brY + F.brH - 8, F.brX + in1, F.brY + in1,
                    F.brX + F.brW - in1, F.brY + in1, F.brX + F.brW - in1, F.brY + F.brH - 8],
                stroke: CE, strokeWidth: 3, lineJoin: 'round',
            }));
            s.add(_rect({ x: F.cylX, y: F.cylY, width: F.cylW, height: F.cylH, fill: '#ffffff', stroke: CE, strokeWidth: 2.6 }));
            this._cap(s, G.fpLabel.x, G.fpLabel.y, G.fpLabel.w, '燃油泵', 12, '#10222b', true);
            this._cap(s, G.fpLabel.x, G.fpLabel.y + 15, G.fpLabel.w, '换向凸轮', 12, '#10222b', true);
            this._cap(s, F.roll0.x - 14, F.roll0.y + 14, 40, '正车', 12, '#10222b', true);   // 左移 30、下移 10
            this._cap(s, F.roll1.x - 26, F.roll1.y + 18, 40, '倒车', 12, '#10222b', true);   // 再右 20、下 20
        }

        // 管路号标注（统一用同一个 x = 33 号入口右侧 39 px）
        {
            const cx = G.v33In ? (G.v33In.x + 39) : 780;
            const x86 = (G.ecRev && G.ecRev.ports) ? (G.ecRev.ports.ast.x + 40) : (cx - 223);
            // 38 → 117
            if (G.pipe23to117) this._pipeNo(s, cx, G.pipe23to117[1] - 12, '13');
            // 115 → 33
            if (G.v33In) this._pipeNo(s, cx, G.v33In.y - 12, '19');
            // 105 → 30（取 y = 512.5 的水平段）
            if (G.pipe30to105A) this._pipeNo(s, cx, 512.5 - 12, '4');
            // 105 → 29（取 y = 532.5 的水平段）
            if (G.pipe29to105B) this._pipeNo(s, cx, 532.5 - 12, '7');
            // 33 → 27（取 y = 290.2 的水平段）
            if (G.pipe33to27) this._pipeNo(s, cx, G.pipe33to27[5] - 12, '22');
            // 换向车钟：右上出口（→89）40 px 处标「8」；右下出口（→87）对应位置标「6」
            if (G.ecRev && G.ecRev.ports) {
                const pa = G.ecRev.ports.ast, pd = G.ecRev.ports.ahd;
                this._pipeNo(s, pa.x + 40, pa.y - 12, '8');
                this._pipeNo(s, pd.x + 40, pd.y - 12, '6');
            }
            // 2 / 5 与 8 / 6 用同一个 x（车钟出口 40 px 处）
            // 64 出口管路（64 → 85）：与「8 / 6」相同的 x
            if (G.pipe64to85) this._pipeNo(s, x86, G.pipe64to85[1] - 12, '2');
            // 63 出口管路（63 → 91）：同样对齐到「8 / 6」的 x
            if (G.pipe63to91) this._pipeNo(s, x86, G.pipe63to91[1] - 12, '5');
        }
        if (G.label && G.label.v37No) this._valveNo(s, G.label.v37No);   // 37 号阀（33 的复制件）
        this._valveNo(s, G.label.v115No);       // 115 号阀（盘车机联锁）
        this._valveNo(s, G.label.v40No);        // 40 号阀（84 的复制件，顺时针 90°）
        this._drawV59(s);                       // 59 号减压阀（40 左上）
        this._drawV53(s);                       // 53 号机械控制调压阀（40 左下）
        this._drawVIT(s);                       // VIT 伺服装置（高压油泵左上）
        // 59 / 53 的输出接入 40 号阀**下阀位**左边缘（1/3、2/3）
        if (G.v59 && G.v53 && G.v40) {
            const A = G.v59, B = G.v53, V = G.v40;
            const oA = { x: A.cx + A.w / 2, y: A.cy };              // 59 右边输出
            const oB = { x: B.x + B.w, y: B.y + B.h / 2 };          // 53 右边输出
            const xin = V.x - 13;                                   // 40 阀体左边缘
            const yc0 = V.y - 22, yc1 = V.y + 8;                    // 下阀位左边缘的上下端
            const yP1 = yc0 + (yc1 - yc0) / 3;                      // 左边缘 1/3（上）
            const yP2 = yc0 + ((yc1 - yc0) * 2) / 3;                // 左边缘 2/3（下）
            s.add(_line({
                points: [oA.x, oA.y, oA.x + 25, oA.y, oA.x + 25, yP1, xin, yP1],
                stroke: C_PIPE_LP, strokeWidth: 3.2, lineJoin: 'round',
            }));
            s.add(_line({
                points: [oB.x, oB.y, oB.x + 25, oB.y, oB.x + 25, yP2, xin, yP2],
                stroke: C_PIPE_LP, strokeWidth: 3.2, lineJoin: 'round',
            }));
        }
        this._valveNo(s, G.label.v84No);        // 84 号阀
        this._valveNo(s, G.label.v86No);        // 86 号阀
        this._valveNo(s, G.label.v88No);        // 88 号阀
        this._valveNo(s, G.label.v90No);        // 90 号阀
        this._valveNo(s, G.label.v87No);        // 87 号阀
        this._valveNo(s, G.label.v89No);        // 89 号阀
        this._valveNo(s, G.label.v91No);        // 91 号阀
        this._valveNo(s, G.label.v128No);       // 128 号阀
        this._valveNo(s, G.label.v127No);       // 127 号阀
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

        // ⑪ 驾驶台车钟（2/3 复制件）+ 电子调速器 + 控制地点/辅车钟指示灯
        this._drawBridgeTelegraph(s);
        this._drawGovernor(s);
        this._drawLamps(s);
    }

    /** 驾驶台车钟（第 1 页驾控台车钟的 2/3 复制件）—— 静态部分 */
    _drawBridgeTelegraph(s) {
        const B = this._geo.btel;
        if (!B) return;
        const TH = 344, PX0 = 16, PX1 = 324, INX = 42, INW = 256, ROWTOP = 70, ROWGAP = 24;
        const grp = new Konva.Group({ x: B.x, y: B.y, scaleX: B.kx, scaleY: B.ky, listening: false });
        grp.add(_rect({ x: PX0 - 16, y: -8, width: (PX1 - PX0) + 32, height: TH + 18, fill: '#808184', stroke: '#4a4a4d', strokeWidth: 2.5, cornerRadius: 8 }));
        grp.add(_rect({ x: PX0, y: 0, width: PX1 - PX0, height: TH, fill: '#2a2c30', stroke: '#101214', strokeWidth: 2, cornerRadius: 8 }));
        grp.add(_rect({ x: INX, y: 8, width: INW, height: TH - 16, fill: '#3b3f45', stroke: '#1a1c1f', strokeWidth: 1 }));
        grp.add(_rect({ x: INX, y: 8, width: INW, height: (TH - 16) * 0.45, fill: '#4a4f56', opacity: 0.55 }));
        grp.add(_rect({ x: PX0 + 4, y: 6, width: 22, height: TH - 12, fill: '#8b9096', stroke: '#5a6066', strokeWidth: 1.2, cornerRadius: 3 }));
        grp.add(_rect({ x: PX1 - 26, y: 6, width: 22, height: TH - 12, fill: '#8b9096', stroke: '#5a6066', strokeWidth: 1.2, cornerRadius: 3 }));
        grp.add(_rect({ x: PX0 - 4, y: -6, width: (PX1 - PX0) + 8, height: 22, fill: '#9aa0a6', stroke: '#5a6066', strokeWidth: 1.5, cornerRadius: 4 }));
        grp.add(_rect({ x: PX0 - 4, y: 4, width: (PX1 - PX0) + 8, height: 12, fill: '#c3c8cc', opacity: 0.6, cornerRadius: 3 }));
        for (let i = 0; i <= 10; i++) {
            const y = ROWTOP + i * ROWGAP;
            grp.add(_line({ points: [INX + 14, y, INX + 46, y], stroke: '#9aa1a8', strokeWidth: 2 }));
            grp.add(_line({ points: [INX + INW - 46, y, INX + INW - 14, y], stroke: '#9aa1a8', strokeWidth: 2 }));
        }
        s.add(grp);
        s.add(_text({ x: B.x - 10, y: B.y + B.h + 6, width: B.w + 20, align: 'center', fontSize: 13, fontStyle: 'bold', fill: '#10222b', text: '驾驶台车钟' }));
    }

    /** 电子调速器面板 —— 静态部分 */
    _drawGovernor(s) {
        const P = this._geo.gov;
        if (!P) return;
        const D = '#1b2430';
        s.add(_rect({ x: P.x, y: P.y, width: P.w, height: P.h, fill: '#eef2f5', stroke: D, strokeWidth: 2.2, cornerRadius: 5 }));
        s.add(_rect({ x: P.x + 2, y: P.y + 2, width: P.w - 4, height: 20, fill: D, cornerRadius: 4 }));
        this._cap(s, P.x + 8, P.y + 4, 100, '电子调速器', 13.5, '#ffffff', true);
        this._cap(s, P.x + 104, P.y + 6, P.w - 112, 'GOVERNOR', 10.5, '#9fb3c4');

        // ── 上端：时序输入（时序控制器 → 调速器）──
        const cx = P.x + 200;
        s.add(_rect({ x: cx - 6, y: P.y - 30, width: 12, height: 12, fill: '#ffffff', stroke: C_PIPE_LP, strokeWidth: 2 }));
        s.add(_line({ points: [cx, P.y - 18, cx, P.y - 2], stroke: C_PIPE_LP, strokeWidth: 3.5 }));
        s.add(_line({ points: [cx - 6, P.y - 11, cx, P.y - 1, cx + 6, P.y - 11], closed: true, fill: C_PIPE_LP, stroke: C_PIPE_LP, strokeWidth: 1 }));
        s.add(_text({ x: cx - 82, y: P.y - 29, width: 74, align: 'right', fontSize: 11.5, fill: '#10222b', text: '时序输入' }));

        // ── 左端：给定转速 / 实际转速 ──
        [[P.y + 40, '给定转速'], [P.y + 62, '实际转速']].forEach(([yy, name]) => {
            s.add(_rect({ x: P.x - 34, y: yy - 6, width: 12, height: 12, fill: '#ffffff', stroke: C_PIPE_LP, strokeWidth: 2 }));
            s.add(_line({ points: [P.x - 22, yy, P.x - 3, yy], stroke: C_PIPE_LP, strokeWidth: 3.2 }));
            s.add(_line({ points: [P.x - 12, yy - 4.5, P.x - 2, yy, P.x - 12, yy + 4.5], closed: true, fill: C_PIPE_LP, stroke: C_PIPE_LP, strokeWidth: 1 }));
            s.add(_text({ x: P.x + 8, y: yy - 9, width: 56, fontSize: 11.5, fontStyle: 'bold', fill: '#3a4a58', text: name }));
        });

        // ── 右端：油门开度指令 → 电动执行器 ──
        const y4 = P.y + 84;
        s.add(_text({ x: P.x + 8, y: y4 - 10, width: 84, fontSize: 11.5, fontStyle: 'bold', fill: '#3a4a58', text: '油门开度指令' }));
        s.add(_rect({ x: P.x + 156, y: y4 - 7, width: 96, height: 14, fill: '#ffffff', stroke: D, strokeWidth: 1.3 }));
        s.add(_line({ points: [P.x + P.w, y4, P.x + P.w + 12, y4], stroke: C_PIPE_LP, strokeWidth: 3.2 }));
        s.add(_line({ points: [P.x + P.w + 4, y4 - 4.5, P.x + P.w + 12, y4, P.x + P.w + 4, y4 + 4.5], closed: true, fill: C_PIPE_LP, stroke: C_PIPE_LP, strokeWidth: 1 }));
        s.add(_rect({ x: P.x + P.w + 12, y: y4 - 6, width: 12, height: 12, fill: '#ffffff', stroke: C_PIPE_LP, strokeWidth: 2 }));
        s.add(_text({ x: P.x + 110, y: y4 + 17, width: 124, align: 'right', fontSize: 10.5, fill: '#6b7785', text: '→ 电动执行器' }));
    }

    /** 59 号减压阀（复用通用减压阀画法，dir>0 左进右出） */
    _drawV59(s) {
        const V = this._geo.v59;
        if (!V) return;
        // **对称反着画**（dir = −1：阀座、先导口、取压反馈全部镜像），但主流仍是**左进右出**（flow = +1）
        this._reduceValve(s, V.cx, V.cy, V.w, V.h, -1, 30, 1);
        // 左端「0」号控制气源：再左移 20 px，并由圆右侧向右接入输入端口
        const s59x = V.cx - V.w / 2 - 29;
        this._airSource(s, s59x, V.cy, '0', 5, 'top');
        s.add(_line({ points: [s59x + 5, V.cy, V.cx - V.w / 2, V.cy], stroke: C_PIPE_LP, strokeWidth: 3.2 }));
        this._valveNo(s, this._geo.label.v59No);
    }

    /**
     * 53 号机械控制调压阀（喷油量 → 输出气压）：
     *   阀体方框 + 内部右向箭头；顶面两根竖线作杠杆支点；左侧弹簧；
     *   杠杆右端带圆头手柄，**喷油量 0 % 时与水平成 45°、100 % 时水平**。
     */
    _drawV53(s) {
        const V = this._geo.v53;
        if (!V) return;
        const { x: L, y: T, w: W, h: H } = V;
        const R = L + W;
        // 阀体 + 内部右向箭头
        s.add(_rect({ x: L, y: T, width: W, height: H, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));
        s.add(_line({ points: [L + 10, T + H / 2, R - 12, T + H / 2], stroke: C_EDGE, strokeWidth: 2 }));
        s.add(_line({
            points: [R - 22, T + H / 2 - 6, R - 12, T + H / 2, R - 22, T + H / 2 + 6],
            closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 1,
        }));
        // 顶面两根竖线（杠杆支点）改到动态层 —— 高度随杠杆转动、始终与杠杆相连
        // ── 输出特性图（喷油量 → 输出气压）──
        const CH = this._geo.chart53;
        if (CH) {
            const X = (f) => CH.x + (CH.w * f) / 100;
            const Y = (pp) => CH.y - (CH.h * pp) / CH.maxP;
            // 坐标轴（带箭头）
            s.add(_line({ points: [CH.x, CH.y, CH.x, CH.y - CH.h - 14], stroke: C_EDGE, strokeWidth: 2.2 }));
            s.add(_line({ points: [CH.x - 5, CH.y - CH.h - 6, CH.x, CH.y - CH.h - 15, CH.x + 5, CH.y - CH.h - 6], closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 1 }));
            s.add(_line({ points: [CH.x, CH.y, CH.x + CH.w + 14, CH.y], stroke: C_EDGE, strokeWidth: 2.2 }));
            s.add(_line({ points: [CH.x + CH.w + 6, CH.y - 5, CH.x + CH.w + 15, CH.y, CH.x + CH.w + 6, CH.y + 5], closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 1 }));
            // 特性折线：≤50 % ⇒ 0.3；50→80 ⇒ 0.3→0.5；**80→85 保持 0.5**；85→100 ⇒ 0.5→0.4
            s.add(_line({
                points: [X(0), Y(0.3), X(50), Y(0.3), X(80), Y(0.5), X(85), Y(0.5), X(100), Y(0.4)],
                stroke: C_EDGE, strokeWidth: 2.6, lineJoin: 'round',
            }));
            // 横轴刻度（红点 + 红色数字）：50 / 80 / 100 在轴下，**85 标在轴上方**（与 80 太近）
            [[50, '50', false], [80, '80', false], [85, '85', true], [100, '100', false]].forEach(([f, txt, up]) => {
                s.add(_circle({ x: X(f), y: CH.y, radius: 2.4, fill: '#d02020' }));
                this._cap(s, X(f) - 15, CH.y + (up ? -18 : 7), 30, txt, 11, '#d02020', true);
            });
            s.add(_text({ x: CH.x - 32, y: CH.y - CH.h - 36, width: 86, fontSize: 11, fill: '#10222b', text: '输出气压' }));
            s.add(_text({ x: CH.x + CH.w + 20, y: CH.y - 20, width: 52, fontSize: 11, fill: '#10222b', text: '喷油量' }));
        }

        // 左端「0」号控制气源：再左移 20 px，并由圆右侧向右接入输入端口
        const s53x = L - 29;
        this._airSource(s, s53x, T + H / 2, '0', 5, 'top');
        s.add(_line({ points: [s53x + 5, T + H / 2, L, T + H / 2], stroke: C_PIPE_LP, strokeWidth: 3.2 }));
        this._valveNo(s, this._geo.label.v53No);
    }

    /**
     * VIT 伺服装置：**三位五通阀 + 执行气缸**
     *   · 左端气压控制接口 ← 40 号阀下阀位右下（右边缘 2/3）
     *   · 上方接「0」号控制气源
     *   · 活塞拉杆水平连到高压油泵左上的喷油定时调节拉杆
     */
    _drawVIT(s) {
        const V = this._geo.vit;
        if (!V) return;
        const { vx, vy, vw, vh } = V;
        const B = vy + vh;                                  // 阀体下边缘
        const CW = vw / 3;                                  // 每个阀位宽
        const PX = (c, f) => vx + CW * c + CW * f;          // 第 c 个阀位内 f 处的接口横坐标
        const STUB = 5;                                     // 接口引出短桩
        const HT = 6.5;                                     // T 形 / 箭头离边缘的内缩
        // 阀体：**三个矩形（三个阀位）**
        s.add(_rect({ x: vx, y: vy, width: vw, height: vh, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));
        for (let i = 1; i < 3; i++) s.add(_line({ points: [vx + CW * i, vy, vx + CW * i, B], stroke: C_EDGE, strokeWidth: 2 }));

        // **五个接口**（每个阀位：上边 1/4、2/4、3/4；下边 1/4、3/4）
        //   ⚠ 接口短桩（矩形外的引线）已按要求全部删除，端口只用格内的符号表示
        const topF = [0.25, 0.5, 0.75], botF = [0.25, 0.75];

        // 符号：上边 / 下边 T 形截止、带箭头的通路
        const tTop = (x) => {
            s.add(_line({ points: [x, vy, x, vy + HT], stroke: C_EDGE, strokeWidth: 1.7 }));
            s.add(_line({ points: [x - 4, vy + HT, x + 4, vy + HT], stroke: C_EDGE, strokeWidth: 1.7 }));
        };
        const tBot = (x) => {
            s.add(_line({ points: [x, B, x, B - HT], stroke: C_EDGE, strokeWidth: 1.7 }));
            s.add(_line({ points: [x - 4, B - HT, x + 4, B - HT], stroke: C_EDGE, strokeWidth: 1.7 }));
        };
        const arr = (x1, y1, x2, y2) => {
            s.add(_line({ points: [x1, y1, x2, y2], stroke: C_EDGE, strokeWidth: 1.7 }));
            const a = Math.atan2(y2 - y1, x2 - x1), L = 4.8, W = 2.9;
            s.add(_line({
                points: [
                    x2 - L * Math.cos(a) + W * Math.sin(a), y2 - L * Math.sin(a) - W * Math.cos(a),
                    x2, y2,
                    x2 - L * Math.cos(a) - W * Math.sin(a), y2 - L * Math.sin(a) + W * Math.cos(a),
                ],
                closed: true, fill: C_EDGE, stroke: C_EDGE, strokeWidth: 0.7, lineJoin: 'round',
            }));
        };

        // ── 左阀位：下左 → 上左（箭头）、上中 → 下右（箭头）、上右 T ──
        arr(PX(0, 0.25), B, PX(0, 0.25), vy);
        arr(PX(0, 0.5), vy, PX(0, 0.75), B);
        tTop(PX(0, 0.75));
        // ── 中阀位：上边 3 个 T、下左 / 下右 2 个 T ──
        topF.forEach((f) => tTop(PX(1, f)));
        botF.forEach((f) => tBot(PX(1, f)));
        // ── 右阀位：下右 → 上右（箭头）、上中 → 下左（箭头）、上左 T ──
        arr(PX(2, 0.75), B, PX(2, 0.75), vy);
        arr(PX(2, 0.5), vy, PX(2, 0.25), B);
        tTop(PX(2, 0.25));

        // 上方「0」号控制气源 → 中阀位·上中接口
        const sx = PX(1, 0.5);
        s.add(_line({ points: [sx, vy, sx, vy - 24], stroke: C_PIPE_LP, strokeWidth: 3.2 }));
        this._airSource(s, sx, vy - 24, '0', 5, 'right');
        // 标注（阀体右上方）
        this._cap(s, vx + vw - 8, vy - 17, 86, 'VIT伺服装置', 12, '#10222b', true);

        // 左端气压控制接口（方框 + ▷，右缘与阀体左缘贴合）
        const P = V.pilot;
        s.add(_rect({ x: P.x, y: P.y, width: P.w, height: P.h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 1.8 }));
        s.add(_line({ points: [P.x + 3, P.y + 3, P.x + P.w - 3, P.y + P.h / 2, P.x + 3, P.y + P.h - 3], closed: true, fill: 'rgba(0,0,0,0)', stroke: C_EDGE, strokeWidth: 1.4 }));
        // 从 40 号阀下阀位右下（右边缘 2/3）接到该控制接口
        const o40 = { x: 169, y: 125 };
        s.add(_line({
            points: [o40.x, o40.y, P.x - 12, o40.y, P.x - 12, P.y + P.h / 2, P.x, P.y + P.h / 2],
            stroke: C_PIPE_LP, strokeWidth: 3.2, lineJoin: 'round',
        }));

        // 执行气缸
        const C = V.cyl;
        s.add(_rect({ x: C.x, y: C.y, width: C.w, height: C.h, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2 }));
        // 中阀位下边两个接口 → 气缸 1/10、9/10 处（分别向左、向右引）
        const yJ = B + 6;
        const lx = C.x + C.w * 0.1, rx = C.x + C.w * 0.9;
        s.add(_line({ points: [PX(1, 0.25), B, PX(1, 0.25), yJ, lx, yJ, lx, C.y], stroke: C_PIPE_LP, strokeWidth: 3.2, lineJoin: 'round' }));
        s.add(_line({ points: [PX(1, 0.75), B, PX(1, 0.75), yJ, rx, yJ, rx, C.y], stroke: C_PIPE_LP, strokeWidth: 3.2, lineJoin: 'round' }));
    }

    /** 控制地点（Bridge / ECR / Local）+ 辅车钟（At Sea / Standby / FWE）指示灯 —— 底板与圆环 */
    _drawLamps(s) {
        const L = this._geo.lamp;
        if (!L) return;
        s.add(_rect({
            x: L.panel.x, y: L.panel.y, width: L.panel.w, height: L.panel.h,
            fill: '#2a2c30', stroke: '#101214', strokeWidth: 2, cornerRadius: 6,
        }));
        [...L.pos, ...L.mode].forEach((o) => {
            s.add(_circle({ x: o.cx, y: o.cy, radius: L.r + 2, fill: 'rgba(0,0,0,0)', stroke: '#e8ebec', strokeWidth: 2.4 }));
        });
        s.add(_text({ x: L.pos[0].cx - 32, y: 838, width: 64, align: 'center', fontSize: 8.5, fill: '#9fb3c4', text: '控制地点' }));
        s.add(_text({ x: L.mode[0].cx - 32, y: 838, width: 64, align: 'center', fontSize: 8.5, fill: '#9fb3c4', text: '辅车钟' }));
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
        // 40 号电磁阀：84 的复制件，顺时针旋转 90°（左上角）
        this._threeWayManual(G.v40.x, G.v40.y, G.v40.w, G.v40.h, 90, 'v40', {
            swap: true, coil: true, spring: true, initShift: false, fillOnLeft: false, cells84: true,
        });
        this._placeThreeWay('v40');
        this._syncThreeWay('v40');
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
        // 128 号阀：31 号或门阀的复制件
        if (G.sv128) this._shuttle(this._dynamicGroup, { x: G.sv128.x, y: G.sv128.y, w: G.sv128.w, h: G.sv128.h, rot: G.sv128.rot });
        // 127 号阀：84 号阀的复制件（逆时针旋转 90°）
        if (G.v127) {
            this._threeWayManual(G.v127.x, G.v127.y, G.v127.w, G.v127.h, -90, 'v127', {
                swap: true, coil: true, spring: true, initShift: false, fillOnLeft: false, cells84: true, noTri: true,
            });
            this._placeThreeWay('v127');
            this._syncThreeWay('v127');
        }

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
        this._v5State = { V5A: false, V5B: false, V80: true, V105: false };  // 100 号阀默认**遥控**（下位）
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
        if (G.svAd) this._shuttle(this._dynamicGroup, G.svAd);   // 换向凸轮上方的或门阀（128 的复制件）
        // 29 / 30 号阀（或门阀，右下角）
        if (G.sv30) this._shuttle(this._dynamicGroup, G.sv30);
        if (G.sv29) this._shuttle(this._dynamicGroup, G.sv29);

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
            v63: { up: false, pressed: false }, v64: { up: false, pressed: false }, v25: { up: true, pressed: false },
            v38: { up: true, pressed: false }, v33: { up: true, pressed: false },
            v26: { up: true, pressed: false }, v117: { up: true, pressed: false }, v37: { up: true, pressed: false }, v11: { up: true, pressed: false }, v10: { up: true, pressed: false }, v14: { up: true, pressed: false }, v15: { up: true, pressed: false }, v55: { up: false, pressed: false }, v56: { up: false, pressed: false },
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
            align: 'center', fontSize: 11.5, fill: '#9aa4ac', text: 'MPa',
        });
        d.add(this._srcVal); d.add(this._srcUnit);
        this._syncAirSource();

        // ── 泵下方组件动态元素 ──
        {
            const E = G.pumpExt;
            this._fuelNeedle = _line({ points: [E.wheel.cx, E.wheel.cy, E.wheel.cx, E.wheel.cy - E.wheel.r + 4], stroke: '#1b2430', strokeWidth: 3, lineCap: 'round' });
            // 扇形末端的小矩形（推杆，无连线）
            if (G.v64 && G.ectel) {
                const T1 = G.ectel;
                const rad = (T1.a1 * Math.PI) / 180;
                const ax = T1.cx + T1.r * Math.sin(rad), ay = T1.cy - T1.r * Math.cos(rad);
                this._v64Rod = _rect({ x: ax - 6, y: ay, width: 12, height: 8, fill: '#ffffff', stroke: '#111111', strokeWidth: 2 });
                d.add(this._v64Rod);
            }

            // 操纵手柄 → 63 号阀机械端的连线与末端小矩形（推杆）
            if (G.ectel && G.v63) {
                const T0 = G.ectel, V0 = G.v63;
                const rx = V0.x + V0.w / 2, ry = V0.y - 33;   // 小矩形压在机械端小圆上
                this._v63Link = _line({ points: [T0.cx, T0.cy, rx, ry], stroke: '#111111', strokeWidth: 2 });
                this._v63Rod = _rect({ x: rx - 6, y: ry - 4, width: 12, height: 8, fill: '#ffffff', stroke: '#111111', strokeWidth: 2 });
                d.add(this._v63Link); d.add(this._v63Rod);
            }

            // 集控台主机操纵手柄（蓝色手柄，绕圆心旋转）
            if (G.ectel) {
                const T = G.ectel;
                this._ectelG = new Konva.Group({ listening: false, x: T.cx, y: T.cy, rotation: 0 });
                this._ectelG.add(_line({ points: [0, 0, 0, -(T.r + 10)], stroke: '#1e90ff', strokeWidth: 4.5, lineCap: 'round' }));
                d.add(this._ectelG);
            }
            // 慢转选择转换开关的指示条（默认正常位：−45°）
            if (G.knobSlow) {
                const K = G.knobSlow;
                this._knobSlow = 'NORMAL';
                this._knobSlowG = new Konva.Group({ x: K.cx, y: K.cy, rotation: -45, listening: false });
                this._knobSlowG.add(_rect({
                    x: -4, y: -(K.R - 6), width: 8, height: (K.R - 6) * 2,
                    cornerRadius: 4, fill: 'rgba(0,0,0,0)', stroke: '#ffffff', strokeWidth: 2,
                }));
                this._knobSlowG.add(_rect({ x: -2, y: -(K.R - 12), width: 4, height: 11, cornerRadius: 1, fill: '#ffffff' }));
                d.add(this._knobSlowG);
            }

            // 空气分配器换向凸轮：活塞 / 活塞杆 / 连杆 / 滑块
            if (G.adCam) {
                const A = G.adCam, CE = '#1b2430';
                const bw = 14, bh = 14;
                this._adcPos = 0;
                this._adcStart = 0;        // 本次行程的起点（无气时退回此处，活塞不停在中间）
                this._adcDrive = null;
                this._adcFillL = _rect({ x: A.cylX + 2, y: A.cylY + 2, width: 0, height: A.cylH - 4, fill: C_AIR_ON, listening: false, visible: false });
                this._adcFillR = _rect({ x: A.cylX + 2, y: A.cylY + 2, width: 0, height: A.cylH - 4, fill: C_AIR_ON, listening: false, visible: false });
                this._adcPiston = _rect({ x: A.pistX0, y: A.cylY + 2, width: A.pistW, height: A.cylH - 4, fill: CE, listening: false });
                this._adcRod = _line({ points: [A.pistX0, A.rodY, A.pivot0.x, A.rodY], stroke: CE, strokeWidth: 2.4, listening: false });
                this._adcLever = _line({ points: [A.pivot0.x, A.rodY, A.block0.x + A.blockW / 2, A.block0.y], stroke: CE, strokeWidth: 5, lineCap: 'round', listening: false });
                this._adcPivotDot = _circle({ x: A.pivot0.x, y: A.rodY, radius: 5, fill: '#ffffff', stroke: CE, strokeWidth: 2.4, listening: false });
                this._adcBlock = _rect({ x: A.block0.x, y: A.block0.y, width: A.blockW, height: A.blockH, fill: '#ffffff', stroke: CE, strokeWidth: 2.6, listening: false });
                this._adcPinL = _rect({ x: A.block0.x - bw, y: A.block0.y + (A.blockH - bh) / 2, width: bw, height: bh, fill: '#ffffff', stroke: CE, strokeWidth: 2.2, listening: false });
                this._adcPinR = _rect({ x: A.block0.x + A.blockW, y: A.block0.y + (A.blockH - bh) / 2, width: bw, height: bh, fill: '#ffffff', stroke: CE, strokeWidth: 2.2, listening: false });
                d.add(this._adcFillL); d.add(this._adcFillR);
                d.add(this._adcRod); d.add(this._adcLever);
                d.add(this._adcBlock); d.add(this._adcPinL); d.add(this._adcPinR);
                d.add(this._adcPivotDot); d.add(this._adcPiston);
            }

            // 燃油泵换向凸轮：活塞 / 活塞杆 / 随动杆 / 滚轮
            if (G.fp) {
                const F = G.fp, CE = '#1b2430';
                this._fpPos = 0;
                this._fpFillL = _rect({ x: F.cylX + 2, y: F.cylY + 2, width: 0, height: F.cylH - 4, fill: C_AIR_ON, listening: false, visible: false });
                this._fpFillR = _rect({ x: F.cylX + 2, y: F.cylY + 2, width: 0, height: F.cylH - 4, fill: C_AIR_ON, listening: false, visible: false });
                this._fpPiston = _rect({ x: F.pistX0, y: F.cylY + 2, width: F.pistW, height: F.cylH - 4, fill: CE, listening: false });
                this._fpRod = _line({ points: [F.pistX0, F.rodY, F.pivot0.x, F.rodY], stroke: CE, strokeWidth: 2.6, listening: false });
                this._fpArm1 = _line({ points: [F.pivot0.x, F.rodY, F.elbow.x, F.elbow.y], stroke: CE, strokeWidth: 6, lineCap: 'round', listening: false });
                this._fpArm2 = _line({ points: [F.elbow.x, F.elbow.y, F.roll0.x, F.roll0.y], stroke: CE, strokeWidth: 6, lineCap: 'round', listening: false });
                this._fpJoint = _circle({ x: F.elbow.x, y: F.elbow.y, radius: 4, fill: '#ffffff', stroke: CE, strokeWidth: 2, listening: false });
                this._fpPivotDot = _circle({ x: F.pivot0.x, y: F.rodY, radius: 3.4, fill: CE, listening: false });
                this._fpRoller = _circle({ x: F.roll0.x, y: F.roll0.y, radius: 9, fill: '#ffffff', stroke: CE, strokeWidth: 2.6, listening: false });
                d.add(this._fpFillL); d.add(this._fpFillR);
                d.add(this._fpRod); d.add(this._fpArm1); d.add(this._fpArm2);
                d.add(this._fpJoint); d.add(this._fpPivotDot);
                d.add(this._fpPiston); d.add(this._fpRoller);
            }

            // 换向车钟手柄（集控室，**默认在停车位：0°**）
            if (G.ecRev) {
                const E = G.ecRev;
                this._ecRevPos = 'STOP';
                this._ecRevG = new Konva.Group({ listening: false, x: E.cx, y: E.top, rotation: 0 });
                // 手柄：宽度 6.75（原 13.5 的一半），圆头线帽 ⇒ 顶端为半圆
                this._ecRevG.add(_line({
                    points: [0, 5, 0, -E.leverL], stroke: '#111111', strokeWidth: 6.75,
                    lineCap: 'round', lineJoin: 'round',
                }));
                this._ecRevG.add(_circle({ x: 0, y: 0, radius: 3.2, fill: '#111111' }));
                d.add(this._ecRevG);
            }

            // 柴油机气缸动态：活塞 / 连杆 / 火焰 / 曲柄
            if (G.cyl) {
                const C = G.cyl;
                this._cylFlame = new Konva.Group({ listening: false });
                this._cylFire1 = _circle({ x: 0, y: -6, radius: 12, fill: '#ff3300', strokeEnabled: false });
                this._cylFire2 = _circle({ x: 0, y: -9, radius: 6, fill: '#ffcc00', strokeEnabled: false });
                this._cylFlame.add(this._cylFire1); this._cylFlame.add(this._cylFire2);
                this._cylPiston = _rect({ x: C.x + 1, y: C.y + 30, width: C.w - 2, height: C.pistonH, fill: '#a04fc0', stroke: '#111111', strokeWidth: 1.6 });
                this._cylRod = _line({ points: [C.x + C.w / 2, C.y + 30, C.x + C.w / 2, C.crankY], stroke: '#111111', strokeWidth: 2.6 });
                this._cylCrank = _line({ points: [C.x + C.w / 2, C.crankY, C.x + C.w / 2, C.crankY], stroke: '#111111', strokeWidth: 2.6 });
                this._cylPin = _circle({ x: C.x + C.w / 2, y: C.crankY, radius: 3.5, fill: '#111111' });
                this._cylRpmTxt = _text({
                    x: C.x - 62, y: C.y + 22, width: 56, align: 'right',
                    fontSize: 18, fontStyle: 'bold', fill: '#10222b', text: '0',
                });
                d.add(this._cylRpmTxt);
                d.add(this._cylPiston); d.add(this._cylFlame); d.add(this._cylRod); d.add(this._cylCrank); d.add(this._cylPin);
            }

            // 杠杆上端圆点 + 杆身 + 调油量拉杆（随油门开度伸缩）
            this._leverTopDot = _circle({ x: E.lever.x, y: E.lever.y0, radius: E.lever.r0, fill: '#ffffff', stroke: '#111111', strokeWidth: 2.2 });
            this._leverRod = _line({ points: [E.lever.x, E.lever.y0, E.lever.x1, E.lever.y1], stroke: '#111111', strokeWidth: 2.4 });
            this._fuelRod = _line({ points: this._rackPoints(E.lever.x, G.pump.x + (G.pump.w / 80) * 5, E.lever.y0), stroke: '#111111', strokeWidth: 2.4, lineJoin: 'round' });
            d.add(this._fuelRod); d.add(this._leverRod); d.add(this._leverTopDot);

            // 杠杆下端 → 执行器 / 手轮 的虚线（随控制方式切换）
            this._leverDash = _line({
                points: [E.lever.x1, E.lever.y1, E.act.x, E.act.y + E.act.h / 2],
                stroke: '#111111', strokeWidth: 1.8, dash: [6, 5],
            });
            d.add(this._leverDash);
            this._fuelNeedleG = new Konva.Group({ listening: false, x: E.wheel.cx, y: E.wheel.cy });
            d.add(this._fuelNeedleG);
            this._fuelNeedleG.add(_line({ points: [0, 0, 0, -(E.wheel.r - 4)], stroke: '#1b2430', strokeWidth: 6, lineCap: 'round' }));
            this._fuelNeedleG.add(_circle({ x: 0, y: 0, radius: 6, fill: '#1b2430' }));
            this._actLamp = _circle({ x: E.act.x + E.act.w - 10, y: E.act.y + 10, radius: 5, fill: '#c8cccc', stroke: '#1b2430', strokeWidth: 1.4 });
            this._remoteLamp = _circle({ x: E.remote.x + 10, y: E.remote.y + E.remote.h / 2, radius: 5, fill: '#c8cccc', stroke: '#1b2430', strokeWidth: 1.4 });
            this._localLamp = _circle({ x: E.local.x + 10, y: E.local.y + E.local.h / 2, radius: 5, fill: '#c8cccc', stroke: '#1b2430', strokeWidth: 1.4 });
            d.add(this._actLamp); d.add(this._remoteLamp); d.add(this._localLamp);
        }

        // ── 高压油泵动态元素 ──
        this._createPumpDynamic(d);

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

        this._createV53Dynamic(d);
        this._createVITDynamic(d);
        this._createBridgeTelegraph(d);
        this._createGovernorNodes(d);
        this._createLampArcs(d);
    }

    /** 控制地点 / 辅车钟指示灯 —— 动态：底部弓形绿色填充 + 文字（文字在填充之上） */
    _createLampArcs(d) {
        const L = this._geo.lamp;
        if (!L) return;
        const mkArc = (cx, cy) => new Konva.Shape({
            x: cx, y: cy, listening: false, fill: 'rgba(0,0,0,0)',
            sceneFunc(ctx, shape) {
                const R = L.r, h = (2 * R) / 3, yTop = R - h;     // 弓形高度 = 直径的 1/3、顶面水平
                const dx = Math.sqrt(Math.max(0, R * R - yTop * yTop));
                ctx.beginPath();
                ctx.moveTo(-dx, yTop);
                ctx.lineTo(dx, yTop);
                ctx.arc(0, 0, R, Math.atan2(yTop, dx), Math.atan2(yTop, -dx), false);
                ctx.closePath();
                ctx.fillStrokeShape(shape);
            },
        });
        this._lampArc = { pos: {}, mode: {} };
        [...L.pos, ...L.mode].forEach((o) => {
            const arc = mkArc(o.cx, o.cy);
            d.add(arc);
            (o.key === 'SEA' || o.key === 'STANDBY' || o.key === 'FWE' ? this._lampArc.mode : this._lampArc.pos)[o.key] = arc;
            d.add(_text({
                x: o.cx - 22, y: o.cy - 5, width: 44, align: 'center',
                fontSize: 9.5, fontStyle: 'bold', fill: o.color, text: o.label,
            }));
        });
    }

    /** VIT 执行气缸 —— 动态：活塞 + 拉杆（连到高压油泵左上的喷油定时调节拉杆） */
    _createVITDynamic(d) {
        const V = this._geo.vit;
        if (!V) return;
        const C = V.cyl;
        this._vitRod = _line({ points: [0, 0, 0, 0], stroke: C_EDGE, strokeWidth: 4, lineCap: 'round' });
        this._vitPiston = _rect({ x: 0, y: C.y + 2, width: 7, height: C.h - 4, fill: C_EDGE });
        d.add(this._vitRod); d.add(this._vitPiston);
        this._syncVIT();
    }

    /**
     * VIT 活塞位置：40 号阀工作在**下位**时，活塞默认在**中间**（对应喷油量 0~50 %）；
     *   随喷油量（经 53 号阀的出口气压）增大活塞**左移**，位移与气压增量成正比 ——
     *   80 % 喷油量（0.5 MPa）时最多移到 **90 %** 位置（从右往左算）。
     * 40 号阀在**上位**（燃油凸轮倒车 ⇒ 得电）时，VIT 由 59 号减压阀定压（与 53 无关），活塞回到 **50 %**。
     */
    _syncVIT() {
        const V = this._geo && this._geo.vit;
        if (!V || !this._vitPiston) return;
        const C = V.cyl;
        const fuel = Math.max(0, Math.min(100, Number(this._pumpRackVal) || 0));
        const pOut = (fuel <= 50) ? 0.3
            : (fuel <= 80
                ? 0.3 + ((fuel - 50) / 30) * 0.2
                : (fuel <= 85 ? 0.5 : 0.5 - ((fuel - 85) / 15) * 0.1));
        // 40 号阀在上位（非「下位」）⇒ 活塞回中位
        const v40Down = !(this._mv3Parts && this._mv3Parts.v40 && this._mv3Parts.v40.shift);
        const q = v40Down ? (0.5 + ((pOut - 0.3) / 0.2) * 0.4) : 0.5;   // 0 = 最右，1 = 最左
        const px = (C.x + C.w - 8 - 7) - V.travel * Math.max(0, Math.min(1, q));
        this._vitPiston.x(px);
        // 拉杆：与「喷油定时调节杆」同高 ⇒ 整体水平直线
        const yr = C.y + C.h / 2;
        this._vitRod.points([px + 7, yr, V.rodX2, yr]);
    }

    /** 53 号调压阀 —— 动态：杠杆（45° ⇄ 水平）/ 弹簧 / 手柄 / 出口气压 */
    _createV53Dynamic(d) {
        const V = this._geo.v53;
        if (!V) return;
        this._v53Spring = _line({ points: [0, 0, 0, 0], stroke: C_EDGE, strokeWidth: 2.2, lineJoin: 'round' });
        // 两根竖线（杠杆支点）：高度随杠杆动态调整（左线 −2 px、右线 +2 px）
        this._v53PostL = _line({ points: [0, 0, 0, 0], stroke: C_EDGE, strokeWidth: 2.2 });
        this._v53PostR = _line({ points: [0, 0, 0, 0], stroke: C_EDGE, strokeWidth: 2.2 });
        this._v53Lever = _line({ points: [0, 0, 0, 0], stroke: C_EDGE, strokeWidth: 4.5, lineCap: 'round' });
        this._v53Knob = _circle({ x: 0, y: 0, radius: 6.5, fill: '#ffffff', stroke: C_EDGE, strokeWidth: 2.4 });
        // 特性图上的红色竖线（随喷油量移动）
        this._v53ChartBar = _line({ points: [0, 0, 0, 0], stroke: '#ff2020', strokeWidth: 3.2, lineCap: 'round' });
        d.add(this._v53Spring); d.add(this._v53PostL); d.add(this._v53PostR);
        d.add(this._v53Lever); d.add(this._v53Knob); d.add(this._v53ChartBar);
        this._syncV53();
    }

    /** 53 号调压阀：喷油量 0 % ⇒ 杠杆 45°；100 % ⇒ 水平；弹簧随杠杆伸缩 */
    _syncV53() {
        const V = this._geo && this._geo.v53;
        if (!V || !this._v53Lever) return;
        const fuel = Math.max(0, Math.min(100, Number(this._pumpRackVal) || 0));
        const a = (45 * (1 - fuel / 100)) * Math.PI / 180;
        const px = V.x + V.w / 2, py = V.y - V.drop;                  // 支点（两根竖线顶端）
        const lx = px - V.armL * Math.cos(a), ly = py + V.armL * Math.sin(a);   // 左端（挂弹簧）
        const rx = px + V.armR * Math.cos(a), ry = py - V.armR * Math.sin(a);   // 右端（手柄）
        this._v53Lever.points([lx, ly, rx, ry]);
        this._v53Knob.position({ x: rx, y: ry });
        // 两根竖线：顶端始终贴在杠杆上（左线短 2 px、右线长 2 px），随杠杆转动动态变化
        if (this._v53PostL && this._v53PostR) {
            const k = (ry - ly) / ((rx - lx) || 1);
            const yAt = (x) => ly + (x - lx) * k;
            const xl = px - 6, xr = px + 6;
            this._v53PostL.points([xl, V.y + 1, xl, yAt(xl) + 2]);
            this._v53PostR.points([xr, V.y + 1, xr, yAt(xr) - 2]);
        }
        // 弹簧：左端 ↔ 阀体上边（竖直伸缩）
        const y0 = ly, y1 = V.y, seg = 7, amp = 4;
        const pts = [lx, y0];
        for (let i = 1; i < seg * 2; i++) {
            const tt = i / (seg * 2);
            pts.push(lx + (i % 2 ? amp : -amp), y0 + (y1 - y0) * tt);
        }
        pts.push(lx, y1);
        this._v53Spring.points(pts);
        // 特性图红色竖线：x = 当前喷油量，高度到折线上的输出气压
        const CH = this._geo && this._geo.chart53;
        if (CH && this._v53ChartBar) {
            // ≤50 % ⇒ 0.3；50→80 ⇒ 0.3→0.5；**80→85 保持 0.5**；85→100 ⇒ 0.5→0.4
            const pOut = (fuel <= 50)
                ? 0.3
                : (fuel <= 80
                    ? 0.3 + ((fuel - 50) / 30) * 0.2
                    : (fuel <= 85 ? 0.5 : 0.5 - ((fuel - 85) / 15) * 0.1));
            const bx = CH.x + (CH.w * fuel) / 100;
            const by = CH.y - (CH.h * pOut) / CH.maxP;
            this._v53ChartBar.points([bx, CH.y, bx, by]);
        }
    }

    /** 驾驶台车钟（2/3）—— 动态：11 档文字 + 滑条手柄 */
    _createBridgeTelegraph(d) {
        const B = this._geo.btel;
        if (!B) return;
        const INX = 42, INW = 256, ROWTOP = 70, ROWGAP = 24;
        const grp = new Konva.Group({ x: B.x, y: B.y, scaleX: B.kx, scaleY: B.ky, listening: false });
        this._btelText = TELEGRAPH.map((t, i) => {
            const y = ROWTOP + i * ROWGAP;
            const node = _text({ x: INX, y: y - 9, width: INW, align: 'center', fontSize: 13.5, fill: '#b9c0c6', text: t.label2 });
            grp.add(node);
            return node;
        });
        this._btelSlider = new Konva.Group({ x: 0, y: ROWTOP, listening: false });
        this._btelSlider.add(_rect({ x: 6, y: -15, width: 328, height: 30, fill: 'rgba(120,130,140,0.35)', stroke: '#c8ced4', strokeWidth: 1.5, cornerRadius: 3 }));
        this._btelSlider.add(_line({ points: [48, 0, 96, 0], stroke: '#e8f000', strokeWidth: 3 }));
        this._btelSlider.add(_line({ points: [244, 0, 292, 0], stroke: '#e8f000', strokeWidth: 3 }));
        [31, 293].forEach((hx) => {
            this._btelSlider.add(_rect({ x: hx - 11, y: -18, width: 22, height: 36, fill: '#b9a6c8', stroke: '#6d5b7d', strokeWidth: 1.6, cornerRadius: 3 }));
            this._btelSlider.add(_rect({ x: hx - 6, y: -12, width: 12, height: 24, fill: '#cdbcdd', stroke: '#8a789b', strokeWidth: 1 }));
        });
        grp.add(this._btelSlider);
        d.add(grp);
    }

    /** 电子调速器 —— 动态：阶段指示 / 给定 / 实际 / 开度 / 开度条 */
    _createGovernorNodes(d) {
        const P = this._geo.gov;
        if (!P) return;
        const D = '#1b2430';
        this._govChip = _rect({ x: P.x + 150, y: P.y + 28, width: 100, height: 20, fill: '#6b7785', stroke: D, strokeWidth: 1.4, cornerRadius: 4 });
        this._govChipTxt = _text({ x: P.x + 150, y: P.y + 30, width: 100, align: 'center', fontSize: 12.5, fontStyle: 'bold', fill: '#ffffff', text: '停车' });
        this._govSp = _text({ x: P.x + 62, y: P.y + 28, width: 90, fontSize: 14, fontStyle: 'bold', fill: '#0d2a3a', text: '0.0 rpm' });
        this._govAct = _text({ x: P.x + 62, y: P.y + 50, width: 90, fontSize: 14, fontStyle: 'bold', fill: '#0d2a3a', text: '0.0 rpm' });
        this._govOut = _text({ x: P.x + 92, y: P.y + 70, width: 62, fontSize: 16, fontStyle: 'bold', fill: '#b3341a', text: '0.0 %' });
        this._govBar = _rect({ x: P.x + 158, y: P.y + 79, width: 0, height: 10, fill: '#e2601b' });
        this._govSrc = _text({ x: P.x + 8, y: P.y + 107, width: P.w - 16, fontSize: 10.5, fill: '#6b7785', text: '信号来源：驾控台（80 号阀）' });
        d.add(this._govChip); d.add(this._govChipTxt);
        d.add(this._govSp); d.add(this._govAct); d.add(this._govOut); d.add(this._govBar); d.add(this._govSrc);
    }

    /** 驾驶台车钟：按模型（M.leverRpm.BRIDGE）刷新滑条与档位高亮 */
    _syncBridgeTelegraph() {
        const M = this.model;
        if (!M || !this._btelSlider) return;
        const pos = (typeof M.leverPosAt === 'function') ? M.leverPosAt('BRIDGE') : 0;
        this._btelSlider.y(70 + pos * 24);
        const idx = Math.round(pos);
        const near = Math.abs(pos - idx) < 0.08;
        (this._btelText || []).forEach((node, i) => {
            node.fill((i === idx && near) ? '#46ff7d' : '#b9c0c6');
        });
    }

    /**
     * 驾驶台遥控时序 → 气动页电磁阀：
     *   84 停车 / 86 正车换向 / 88 倒车换向 / 90 起动（线圈得电、阀位与下游气路由气路自行决定）
     * 仅当操纵地点在**驾驶台**时由模型自动驱动；集控室 / 机旁仍按原手动 / 气路逻辑。
     */
    _syncRemoteSolenoids() {
        const M = this.model;
        if (!M || !M.remote || M.controlPos !== 'BRIDGE') return;
        const r = M.remote;
        [['v84', r.stop84], ['v86', r.ahead86], ['v88', r.astern88], ['v90', r.start90]].forEach(([k, on]) => {
            const P = this._mv3Parts && this._mv3Parts[k];
            if (P && P.shift !== !!on) this.setThreeWay(k, !!on);
        });
    }

    /**
     * 控制地点 / 辅车钟指示灯：
     *  · **控制地点完全由 100 号阀（机旁 / 遥控）与 80 号阀（集控 / 驾控）决定**，
     *    每帧写回模型（`controlFromValve = true` ⇒ 各面板的 GIVE / TAKE 一律不受理）；
     *  · **辅车钟只做显示**，跟随模型 `engineMode`（第 1~3 页仍按原方式两步回令切换）。
     */
    _syncLamps() {
        const M = this.model;
        const L = this._geo.lamp;
        if (!M || !L || !this._lampArc) return;
        // ① 控制地点：100 号阀在机旁 ⇒ Local；遥控时 80 号阀集控 ⇒ ECR、驾控 ⇒ Bridge
        M.controlFromValve = true;
        const V = this._v5State || {};
        const want = V.V5B ? 'LOCAL' : (V.V80 ? 'ECR' : 'BRIDGE');
        if (M.controlPos !== want && M.setControlFromValve) M.setControlFromValve(want);
        // ② 灯：底部弓形亮绿 = 当前
        L.pos.forEach((o) => {
            const on = (M.controlPos === o.key);
            const arc = this._lampArc.pos[o.key];
            const col = on ? '#0aaa20' : 'rgba(0,0,0,0)';
            if (arc && arc._on !== on) { arc._on = on; arc.fill(col); }
        });
        L.mode.forEach((o) => {
            const on = (M.engineMode === o.key);
            const arc = this._lampArc.mode[o.key];
            const col = on ? '#0aaa20' : 'rgba(0,0,0,0)';
            if (arc && arc._on !== on) { arc._on = on; arc.fill(col); }
        });
    }

    /** 电子调速器：按模型刷新阶段 / 给定 / 实际 / 油门开度指令 */
    _syncGovernor() {
        const M = this.model;
        const P = this._geo.gov;
        if (!M || !P || !this._govOut) return;
        // 80 号阀位置 → 信号来源（集控位 ⇒ ECR、驾控位 ⇒ BRIDGE）
        const src = (this._v5State && this._v5State.V80) ? 'ECR' : 'BRIDGE';
        if (M.setGovSource) M.setGovSource(src);
        const gv = M.governor || {};
        const sp = (typeof gv.sp === 'number') ? gv.sp : 0;
        const act = (typeof gv.act === 'number') ? gv.act : Math.abs(Number(M.rpm) || 0);
        const out = Number(gv.out) || 0;
        const PH = {
            STOP: ['停车', '#6b7785'],
            STARTING: ['起动', '#d99a00'],
            FIRING: ['发火', '#e2601b'],
            STABLE: ['稳定', '#1faa3c'],
        };
        const ph = PH[gv.phase] ? gv.phase : 'STOP';
        this._govChip.fill(PH[ph][1]);
        this._govChipTxt.text(ph === 'FIRING'
            ? '发火 ' + Math.max(0, 6 - (gv.fireT || 0)).toFixed(1) + 's'
            : PH[ph][0]);
        this._govSp.text(sp.toFixed(1) + ' rpm');
        // 实际转速按**带符号**显示（倒车为负值），不能只显示绝对值
        this._govAct.text(((Number(M.rpm) || 0)).toFixed(1) + ' rpm');
        this._govOut.text(out.toFixed(1) + ' %');
        this._govBar.width(Math.max(0, Math.min(1, out / 110)) * 92);
        this._govSrc.text('信号来源：' + (src === 'ECR' ? '集控台' : '驾控台') + '（80 号阀）');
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

        // 泵下方：调油手轮拖动（完全照搬机旁操纵台 lc-b 的实现）
        {
            const E = G.pumpExt;
            const hit = this.addClickablePart('fuel-wheel',
                E.wheel.cx - E.wheel.r - 6, E.wheel.cy - E.wheel.r - 6,
                (E.wheel.r + 6) * 2, (E.wheel.r + 6) * 2);
            this._fwAngle = -135;
            this._fwDrag = false;
            this._applyFuelWheel = () => {
                const st = this.sys && this.sys.stage;
                const ptr = st && st.getPointerPosition ? st.getPointerPosition() : null;
                if (!ptr) return;
                if (!M.localMan.lockA) return;                       // A 未松开：手轮被锁住
                const lo = this.group.getAbsoluteTransform().copy().invert().point(ptr);
                const dx = lo.x - E.wheel.cx, dy = lo.y - E.wheel.cy;
                const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;    // 0 = 正上
                if (Math.abs(deg) > 135) return;                      // 下方死角：挡住
                if (Math.abs(deg - this._fwAngle) > 90) return;       // 禁止跨死角跳变
                this._fwAngle = deg;
                M.setFuelWheelAngle(deg);
                this._redraw();
            };
            hit.on('mousedown touchstart', (e) => {
                if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
                if (!M.localMan.lockA) return;
                this._fwDrag = true;
                if (this.group.draggable) this.group.draggable(false);
                this._applyFuelWheel();
            });
            hit.on('click tap', (e) => {
                if (e && e.evt) return;                               // 真实点击由拖动处理
                if (!M.localMan.lockA) return;
                M.setFuelHandwheel(Math.min(100, (M.localMan.fuel || 0) + 10));
                this._redraw();
            });
            const stg = this.sys && this.sys.stage;
            if (stg) {
                stg.on('mousemove touchmove', () => { if (this._fwDrag) this._applyFuelWheel(); });
                stg.on('mouseup touchend', () => {
                    if (!this._fwDrag) return;
                    this._fwDrag = false;
                    if (this.group.draggable) this.group.draggable(true);
                });
            }
        }

        // 泵下方：遥控 / 机旁按钮
        {
            const E = G.pumpExt;
            mk('fuel-remote', E.remote.x - 4, E.remote.y - 4, E.remote.w + 8, E.remote.h + 8, () => {
                if (!M) return;
                // 压紧手轮顺时针转到右下 135°，拉杆随之后移与执行器接触，到位后切回遥控
                this._animateImpact(135, () => {
                    M.setBlockingArm('REMOTE');
                    M.setLockHandleA(false);
                });
            });
            mk('fuel-local', E.local.x - 4, E.local.y - 4, E.local.w + 8, E.local.h + 8, () => {
                if (!M) return;
                // 压紧手轮逆时针转到左下 135°（拉杆随之前移），**到位后**才切锁定臂与锁紧手柄
                this._animateImpact(-135, () => {
                    M.setBlockingArm('EMERGENCY');
                    M.setLockHandleA(true);
                });
            });
        }

        // 集控台主机操纵手柄：−60°…+75° 连续拖动，松手按区吸附
        if (G.ectel) {
            const T = G.ectel;
            const hit = this.addClickablePart('ectel', T.cx - T.r, T.cy - T.r, T.r * 2, T.r);   // 只保留上半部分
            this._ectelAngle = T.aStop;                  // 默认停在停车区（向左 55°）
            if (this._ectelG) this._ectelG.rotation(this._ectelAngle);
            this._ectelDrag = false;
            const apply = () => {
                const st = this.sys && this.sys.stage;
                const ptr = st && st.getPointerPosition ? st.getPointerPosition() : null;
                if (!ptr) return;
                const lo = this.group.getAbsoluteTransform().copy().invert().point(ptr);
                const deg = (Math.atan2(lo.x - T.cx, -(lo.y - T.cy)) * 180) / Math.PI;
                this._ectelAngle = Math.max(T.a0, Math.min(T.a1, deg));
                this._applyEcrFromHandle(this._ectelAngle);      // 手柄一动，集控台转速指令随即跟随
                if (this._ectelG) this._ectelG.rotation(this._ectelAngle);
                this._redraw();
            };
            const settle = () => {
                const a = this._ectelAngle;
                let target;
                if (a <= -50) target = T.aStop;              // 停车区 → 左 55°
                else if (a <= -40) target = T.aStart;        // 起动区 → 左 45°
                else target = a;                             // 调速区 → 保持
                this._ectelAngle = target;
                if (this._ectelG) this._ectelG.rotation(target);
                // 执行动作
                if (target === T.aStop) {
                    this._applyEcrFromHandle(target);          // 停车位：给定 0、startLever 清除
                } else if (target === T.aStart) {
                    this._applyEcrFromHandle(target);          // 起动位：startLever = true（调速器显示「起动」）
                    if (M && M.startEngine && !M.running && !M.starting) M.startEngine(false);
                } else {
                    this._applyEcrFromHandle(target);
                }
                this._redraw();
            };
            hit.on('mousedown touchstart', (e) => {
                if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
                this._ectelDrag = true;
                this._ectelMoved = false;                 // 仅点击不动时不改变位置
                if (this.group.draggable) this.group.draggable(false);
            });
            const stg2 = this.sys && this.sys.stage;
            if (stg2) {
                stg2.on('mousemove touchmove', () => { if (this._ectelDrag) { this._ectelMoved = true; apply(); } });
                stg2.on('mouseup touchend', () => {
                    if (!this._ectelDrag) return;
                    this._ectelDrag = false;
                    if (this.group.draggable) this.group.draggable(true);
                    if (this._ectelMoved) settle();       // 只是点击则保持原角度
                    this._ectelMoved = false;
                });
            }
        }

        // 慢转选择转换开关：两档，点任一侧即切换（正常 ⇄ 慢转）
        if (G.knobSlow) {
            const K = G.knobSlow;
            const hk = this.addClickablePart('knob-slow', K.cx - K.R, K.cy - K.R, K.R * 2, K.R * 2);
            hk.on('click tap', (e) => {
                this.toggleSlowKnob();
                if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
            });
        }

        // 换向车钟：三档手柄（倒车 ← 停车 → 正车），点击左 / 右半区各走一档，到端点不循环
        if (G.ecRev) {
            const E = G.ecRev;
            const hk = this.addClickablePart('ec-rev',
                E.cx - E.r - 6, E.top - 6, E.r * 2 + 12, (E.bodyY + E.bodyH) - E.top + 12);
            hk.on('click tap', (e) => {
                let dir = 1;                                  // 程序化点击默认向右（正车方向）
                const st = this.sys && this.sys.stage;
                const ptr = st && st.getPointerPosition ? st.getPointerPosition() : null;
                if (ptr) {
                    const lo = hk.getAbsoluteTransform().copy().invert().point(ptr);
                    dir = lo.x >= hk.width() / 2 ? 1 : -1;
                }
                this.stepEcRev(dir);
                if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
            });
        }


        // 63 / 64 号阀：手动按住 ⇒ 下位，松开还原
        ['v63', 'v64'].forEach((k) => {
            const b = G[k];
            if (!b) return;
            const hk = this.addClickablePart('hold-' + k, b.x - 6, b.y - 6, b.w + 12, b.h + 12);
            hk.on('mousedown touchstart', (e) => {
                if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
                if (k === 'v63') this._v63Hold = true; else this._v64Hold = true;
                this._mechSt[k] = { up: false, pressed: true };
                this._mech3Way();
            });
            hk.on('mouseup touchend mouseleave', () => {
                if (k === 'v63') this._v63Hold = false; else this._v64Hold = false;
                this._mechSt[k] = { up: true, pressed: false };
                this._mech3Way();
            });
        });

        // 127 号阀：点击切换阀位
        mk('v127', G.v127.x - 20, G.v127.y - 20, 44, 90, () => this.toggleThreeWay('v127'));

        // 识别用部件（无点击动作，仅供工作流箭头定位）：
        //   115 = 盘车机联锁阀（盘车机左侧机械两位三通）、25 = 正常停车阀（23 号阀上方）
        if (G.mechValve) mk('v115', G.mechValve.x - 6, G.mechValve.y - 8, G.mechValve.w + 12, G.mechValve.h + 16, null);
        if (G.v25) mk('v25', G.v25.x - 8, G.v25.y - 8, G.v25.w + 16, G.v25.h + 16, null);
        //   10 = 正车控制阀、11 = 倒车控制阀（均竖置绘制，热区按旋转后的包围盒）
        ['v10', 'v11'].forEach((k) => {
            const b = G[k];
            if (!b) return;
            const cfg = MECH_VALS.find((v) => v.key === k) || {};
            const rot9 = (Math.abs(cfg.rot || 0) % 180) === 90;
            const w = rot9 ? b.h : b.w, h = rot9 ? b.w : b.h;
            mk(k, b.x + (b.w - w) / 2 - 5, b.y + (b.h - h) / 2 - 5, w + 10, h + 10, null);
        });
        //   29 = 双座止回阀（或门阀）、59 = 减压阀（识别用，无点击动作）
        if (G.sv29) mk('v29', G.sv29.x - 8, G.sv29.y - 8, G.sv29.w + 16, G.sv29.h + 16, null);
        if (G.v59) {
            mk('v59', G.v59.cx - G.v59.w / 2 - 10, G.v59.cy - G.v59.h / 2 - 10,
                G.v59.w + 20, G.v59.h + 20, null);
        }
        //   33 = 起动指令输出阀、26 = 空气分配器控制阀、32 = 油气并进控制阀（单向节流阀）
        ['v33', 'v26'].forEach((k) => {
            const b = G[k];
            if (b) mk(k, b.x - 8, b.y - 8, b.w + 16, b.h + 16, null);
        });
        if (G.v33Vent && G.v33Vent.throttle) {
            const th = G.v33Vent.throttle;
            const air = G.v33Vent.air || { cx: th.x + th.w + 20, cy: th.y + th.h, r: 5 };
            const x0 = th.x - 6, y0 = th.y - 10;
            mk('v32', x0, y0, (air.cx + 10) - x0, (th.y + th.h + 16) - y0, null);
        }
        //   高压油泵（含齿条 / 泄油阀 / 喷油量柱）
        if (G.pump) {
            const p0 = G.pump;
            mk('fuel-pump', p0.x - 44, p0.y - 10, p0.w + 96, p0.h + 34, null);
        }
        //   燃油泵换向凸轮（活塞 + 随动杆 + 滚轮 整块）
        if (G.fp) {
            const F = G.fp;
            const x0 = Math.min(F.brX, F.cylX) - 6, y0 = Math.min(F.brY, F.cylY) - 6;
            const x1 = Math.max(F.brX + F.brW, F.cylX + F.cylW) + 6;
            const y1 = Math.max(F.brY + F.brH, F.cylY + F.cylH) + 6;
            mk('fuel-cam', x0, y0, x1 - x0, y1 - y0, null);
        }

        // 40 号阀：点击切换阀位（84 的复制件）
        mk('v40', G.v40.x - 46, G.v40.y - 46, G.v40.w + 70, G.v40.h + 80, () => this.toggleThreeWay('v40'));

        // 84 / 86 / 88 / 90：点击切换阀位（同一套交互）
        ['v84', 'v86', 'v88', 'v90'].forEach((k) => {
            const b = G[k];
            mk(k, b.x - 60, b.y - 22, b.w + 90, b.h + 44, () => this.toggleThreeWay(k));
        });

        // 三只竖立机械阀：按住阀体＝压下（上位 + 手柄引线减半），松开复原（下位 + 引线还原）
        MECH_VALS.forEach((v) => {
            if (v.noHit) return;
            const b = G[v.geo];
            const hitTop = (v.key === 'v64') ? b.y - 8 : b.y - 30;   // 64 的上沿原会盖住调速手柄扇面
            const hit = this.addClickablePart(v.key, b.x - 6, hitTop, b.w + 12, b.h + 36 - (b.y - 8 - hitTop));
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

        // ── 驾驶台车钟（2/3 复制件）：按住拖动 ⇒ 改写驾驶台车令（与第 1 页车钟共用同一模型）──
        if (G.btel) {
            const B = G.btel;
            const hit = this.addClickablePart('btel', B.x, B.y, B.w, B.h);
            if (hit) this._killPartBg(hit);
            if (hit) hit.on('click tap', (e) => { if (e && e.cancelBubble !== undefined) e.cancelBubble = true; });
            const toLocal = () => {
                const s2 = (this.sys && this.sys.stage) || (hit && hit.getStage && hit.getStage());
                const ptr = s2 && s2.getPointerPosition ? s2.getPointerPosition() : null;
                if (!ptr) return null;
                return this.group.getAbsoluteTransform().copy().invert().point(ptr);
            };
            const apply = (lo) => {
                const B0 = this._geo.btel;
                if (!B0 || !M) return;
                const ry = (lo.y - B0.y) / B0.ky;                // 车钟本地（未缩放）y
                const ratio = Math.max(0, Math.min(1, (ry - 70) / (10 * 24)));
                if (M.setLeverContinuous) M.setLeverContinuous(posToRpm(ratio * 10), 'BRIDGE');
            };
            const move = () => { if (this._btelDrag) { const lo = toLocal(); if (lo) apply(lo); } };
            const up = () => {
                if (!this._btelDrag) return;
                this._btelDrag = false;
                this.group.draggable(true);
                if (M && M.snapLeverAt) M.snapLeverAt('BRIDGE');
            };
            const down = () => {
                if (!this.group.visible()) return;
                const lo = toLocal();
                const B0 = this._geo.btel;
                if (!lo || !B0) return;
                if (lo.x < B0.x - 4 || lo.x > B0.x + B0.w + 4) return;
                if (lo.y < B0.y - 4 || lo.y > B0.y + B0.h + 4) return;
                this._btelDrag = true;
                this.group.draggable(false);
                apply(lo);
                // 首次按下时补挂舞台事件（初始化时组件可能尚未加入图层，getStage() 为空）
                const s2 = (hit && hit.getStage && hit.getStage()) || (this.sys && this.sys.stage);
                if (s2 && !this._btelBound) {
                    this._btelBound = true;
                    s2.on('mousemove.btel touchmove.btel', move);
                    s2.on('mouseup.btel touchend.btel mouseleave.btel', up);
                }
            };
            if (hit) hit.on('mousedown touchstart', (e) => { if (e && e.cancelBubble !== undefined) e.cancelBubble = true; down(); });
        }
        // 电子调速器面板：热区仅作部件标识（无操作）
        if (G.gov) {
            const P0 = G.gov;
            const gh = this.addClickablePart('gov', P0.x - 40, P0.y - 40, P0.w + 80, P0.h + 50);
            if (gh) this._killPartBg(gh);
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

        // 慢转电磁阀（28）工作逻辑：
        //   · 慢转开关在「正常」          ⇒ 一直没电
        //   · 慢转开关在「慢转」+ 27 右位 ⇒ 一直有电
        //   · 慢转开关在「慢转」+ 27 左位 ⇒ 得电 10 s 后失电（慢转完成），直到条件复位
        if (G.knobSlow && this._mv3Parts && this._mv3Parts.abc2) {
            const knobSlow = (this._knobSlow === 'SLOW');
            const v27Left = !!(this._v5State && this._v5State.V5A);
            let want = false;
            if (!knobSlow) {
                this._slowT = 0;
                this._slowDone = false;
            } else if (!v27Left) {
                this._slowT = 0;
                this._slowDone = false;
                want = true;
            } else {
                if (!this._slowDone) {
                    this._slowT = (this._slowT || 0) + dt;
                    if (this._slowT >= 10) this._slowDone = true;
                }
                want = !this._slowDone;
            }
            if (!!this._mv3Parts.abc2.shift !== want) this.setThreeWay('abc2', want);
        }

        // 空气分配器换向凸轮：右腔有气 ⇒ 活塞向左（正车）；左腔有气 ⇒ 活塞向右（倒车）
        if (G.adCam && this._adcPiston) {
            const A = G.adCam;
            const airL = this._airTest('adCamL'), airR = this._airTest('adCamR');
            // 只有一个腔有气才驱动：右腔 ⇒ 活塞向左（正车）；左腔 ⇒ 活塞向右（倒车）
            const drive = (airL && !airR) ? 1 : ((airR && !airL) ? 0 : null);
            const step2 = dt / START_VALVE_TRAVEL_S;
            if (drive !== null) {
                if (this._adcDrive !== drive) {
                    this._adcDrive = drive;
                    this._adcStart = this._adcPos;          // 记录行程起点
                }
                this._adcPos += Math.max(-step2, Math.min(step2, drive - this._adcPos));
                if (Math.abs(this._adcPos - drive) < 1e-9) {
                    this._adcPos = drive;                   // 行程完成 ⇒ 端点即新起点
                    this._adcStart = drive;
                    this._adcDrive = null;
                }
            } else {
                // 行程中途失去气源（两腔都没气 / 同时有气）⇒ 退回行程起点，不允许停在中间
                const back = dt / 0.2;
                const sp = (typeof this._adcStart === 'number') ? this._adcStart : 0;
                this._adcPos += Math.max(-back, Math.min(back, sp - this._adcPos));
                if (Math.abs(this._adcPos - sp) < 1e-9) { this._adcPos = sp; this._adcDrive = null; }
            }
            this._adcPos = Math.max(0, Math.min(1, this._adcPos));
            const q = this._adcPos;
            const px = A.pistX0 + A.travel * q;
            this._adcPiston.x(px);
            const pvx = A.pivot0.x + (A.pivot1.x - A.pivot0.x) * q;
            this._adcRod.points([px, A.rodY, pvx, A.rodY]);
            this._adcPivotDot.position({ x: pvx, y: A.rodY });
            const bx = A.block0.x + (A.block1.x - A.block0.x) * q;      // 活塞右移 ⇒ 滑块左移
            const by = A.block0.y + (A.block1.y - A.block0.y) * q;
            this._adcBlock.position({ x: bx, y: by });
            this._adcPinL.position({ x: bx - 14, y: by + (A.blockH - 14) / 2 });
            this._adcPinR.position({ x: bx + A.blockW, y: by + (A.blockH - 14) / 2 });
            this._adcLever.points([pvx, A.rodY, bx + A.blockW / 2, by]);
            // 转动杆逆时针转动**碰到 55 号阀右端之后**才开始带着它同步移动
            if (G.v55 && this._mechSt.v55) {
                // 触发点：转动杆**右偏 10°** 时开始与 55 同步移动
                const tipX = G.adCam.block0.x + G.adCam.blockW / 2;
                const dyL = G.adCam.block0.y - A.rodY;
                const pivotTouch = tipX + dyL * Math.tan((10 * Math.PI) / 180);  // 右偏 10° 对应的销轴 x
                const qTouch = Math.max(0.05, Math.min(1,
                    (pivotTouch - A.pivot0.x) / (A.pivot1.x - A.pivot0.x)));
                const press55 = Math.max(0, Math.min(1, 1 - q / qTouch));        // 活塞左移越过该角度后一起动

                // 56 号阀：活塞右移、杆左偏 10° 后开始同步移动，到最右压到底（工作于左位）
                if (G.v56) {
                    const pivotTouch56 = tipX - dyL * Math.tan((10 * Math.PI) / 180);
                    const qTouch56 = Math.max(0, Math.min(0.95,
                        (pivotTouch56 - A.pivot0.x) / (A.pivot1.x - A.pivot0.x)));
                    const press56 = Math.max(0, Math.min(1, (q - qTouch56) / (1 - qTouch56)));
                    this._mechSt.v56 = { up: press56 > 0.5, pressed: press56 > 0.5 };
                    if (Math.abs(press56 - (this._v56Frac || 0)) > 0.02) {
                        this._v56Frac = press56;
                        this._mech3Way();
                    }
                }
                this._mechSt.v55 = { up: press55 > 0.5, pressed: press55 > 0.5 };
                if (Math.abs(press55 - (this._v55Frac || 0)) > 0.02) {
                    this._v55Frac = press55;
                    this._mech3Way();
                }
            }
            const le = A.cylX + 2, re = A.cylX + A.cylW - 2;
            this._adcFillL.visible(airL).x(le).width(Math.max(0, px - le));
            this._adcFillR.visible(airR).x(px + A.pistW).width(Math.max(0, re - (px + A.pistW)));
        }

        // 空气分配器滚轮：随凸轮活塞连续移动
        this._updateAdRoller();

        // 燃油泵换向凸轮：右腔有气 ⇒ 活塞向左（正车）；左腔有气 ⇒ 活塞向右（倒车）
        if (G.fp && this._fpPiston) {
            const F = G.fp;
            const airL = this._airTest('fpL'), airR = this._airTest('fpR');
            const tgt = (airL && !airR) ? 1 : ((airR && !airL) ? 0 : this._fpPos);
            const step = dt / START_VALVE_TRAVEL_S;
            this._fpPos += Math.max(-step, Math.min(step, tgt - this._fpPos));
            this._fpPos = Math.max(0, Math.min(1, this._fpPos));
            const pos = this._fpPos;
            const px = F.pistX0 + F.travel * pos;
            this._fpPiston.x(px);
            const pvX = F.pivot0.x + (F.pivot1.x - F.pivot0.x) * pos;
            this._fpRod.points([px, F.rodY, pvX, F.rodY]);
            this._fpPivotDot.position({ x: pvX, y: F.rodY });
            const rx = F.roll0.x + (F.roll1.x - F.roll0.x) * pos;
            const ry = F.roll0.y + (F.roll1.y - F.roll0.y) * pos;
            this._fpArm1.points([pvX, F.rodY, F.elbow.x, F.elbow.y]);
            this._fpArm2.points([F.elbow.x, F.elbow.y, rx, ry]);
            this._fpRoller.position({ x: rx, y: ry });
            const leftEdge = F.cylX + 2, rightEdge = F.cylX + F.cylW - 2;
            this._fpFillL.visible(airL).x(leftEdge).width(Math.max(0, px - leftEdge));
            this._fpFillR.visible(airR).x(px + F.pistW).width(Math.max(0, rightEdge - (px + F.pistW)));
        }

        // 与机旁面板的 100 / 101 / 102 / 105 双向同步（模型为准）
        this._syncFromLocalModel();

        // 换向车钟 → 模型：起动时按此判定正/倒车（车令为 0 的手柄「起动」位）
        if (M) M.reverseSel = (this._ecrReverseDir() < 0);

        // 数值框已删除：无框时不刷新
        this._syncStartBlock();
        this._syncPipes();

        // 驾驶台遥控：主机遥控系统自动操纵 84 / 86 / 88 / 90 四只电磁阀
        this._syncRemoteSolenoids();

        // 53 号机械控制调压阀：杠杆随喷油量摆动
        this._syncV53();
        // 127 号阀（停车电磁阀）：**停车故障未复位期间得电**（如滑油滤器脏堵 → 滑油低压自动停车），
        //   阀位在「上位（导通）」⇒ 128 或门有气 ⇒ 泵顶泄油阀卸油、不喷油；
        //   停车故障复位（车钟拉回 STOP、shutDown 解除）后自动失电、恢复喷油。
        {
            const want127 = !!M.shutDown;
            const cur127 = !!(this._mv3Parts && this._mv3Parts.v127 && this._mv3Parts.v127.shift);
            if (want127 !== cur127) this.setThreeWay('v127', want127);
        }

        // 40 号电磁阀：燃油凸轮在倒车 ⇒ 得电、工作于上位（VIT 改由 59 号减压阀定压，活塞回 50 %）
        {
            const camAst = (M._camDir === -1) || !!(M.localMan && M.localMan.dir === 'ASTERN');
            if (camAst !== this._v40Ast) {
                this._v40Ast = camAst;
                this.setThreeWay('v40', camAst);
            }
        }
        // VIT 伺服装置：活塞随出口气压移动
        this._syncVIT();

        // 驾驶台车钟 + 电子调速器 + 控制地点 / 辅车钟指示灯
        this._syncBridgeTelegraph();
        this._syncGovernor();
        this._syncLamps();

        // 控制气源 / 起动指令变化时重算或门阀与两只控制阀
        const sup = this._airTest('mech');
        const cmd = this._airTest('startCmd');
        const p85 = this._airTest('v85Out');
        if (sup !== this._lastSupply || cmd !== this._lastCmd || p85 !== this._lastP85) {
            this._lastSupply = sup;
            this._lastCmd = cmd;
            this._lastP85 = p85;
            this._updateShuttle();
        }

        // 泵下方组件与机旁操纵台同步
        {
            const L = M.localMan || {};
            const E = G.pumpExt;
            if (this._fuelNeedleG) this._fuelNeedleG.rotation(Number(L.bAngle) || 0);
            if (typeof L.bAngle === 'number') this._fwAngle = L.bAngle;
            // 油门归谁：**只有操纵地点在机旁（100 号阀机旁）且锁定臂在应急**时才由调油手轮控制；
            // 集控室 / 驾驶台操纵时一律由电子调速器控制喷油（否则推车令会断油、起动失败）
            const isLocal = !!(M.isFuelLocal && M.isFuelLocal()) && M.controlPos === 'LOCAL';
            if (this._v63Rod && G.ectel && G.v63) {
                const T0 = G.ectel, V0 = G.v63;
                const ang = this._ectelAngle;
                const inStart = ang > -50 && ang <= -40;
                const inStopOrStart = ang <= -40;       // 停车区 + 起动区 ⇒ 上位（停车信号）
                const rx = V0.x + V0.w / 2, ry = V0.y - 33;   // 小矩形顶边（压在机械端小圆上）
                // 63：连线不动，小矩形在起动区向下「生长」一个阀位
                this._v63Rod.y(ry - 4);
                this._v63Rod.height(inStart ? 8 + V0.h / 2 : 8);
                this._v63Link.points([T0.cx, T0.cy, rx, ry]);
                // 64：扇形末端推杆（上边中点落在末端点），停止 / 起动区向下延伸
                if (this._v64Rod && G.v64) {
                    const V1 = G.v64, T1 = G.ectel;
                    const rad1 = (T1.a1 * Math.PI) / 180;
                    const ax1 = T1.cx + T1.r * Math.sin(rad1), ay1 = T1.cy - T1.r * Math.cos(rad1);
                    this._v64Rod.x(ax1 - 6);
                    this._v64Rod.y(ay1);
                    this._v64Rod.height(inStopOrStart ? 8 + V1.h / 2 : 8);
                }
                // 阀位：63 起动区⇒上位；64 停止/起动区⇒下位（调速区⇒上位）；手动按住时强制下位
                const want63 = this._v63Hold ? false : inStart;
                if (this._mechSt.v63 && this._mechSt.v63.up !== want63) {
                    this._mechSt.v63 = { up: want63, pressed: !!this._v63Hold };
                    this._mech3Way();
                }
                const want64 = this._v64Hold ? false : inStopOrStart;   // 停车区 / 起动区 ⇒ 上位
                if (this._mechSt.v64 && this._mechSt.v64.up !== want64) {
                    this._mechSt.v64 = { up: want64, pressed: !!this._v64Hold };
                    this._mech3Way();
                }
            }

            if (this._cylPiston && G.cyl) {
                const C = G.cyl;
                const rpm = Math.abs(Number(M.rpm) || 0);
                this._cylPhase = ((this._cylPhase || 0) + (rpm / 68) * Math.PI * 2 * 1.2 * 0.34 * (1 / 20)) % (Math.PI * 2);   // 速度缩到 1/3
                const ph = this._cylPhase;
                const topY = C.y + 6;
                const py = topY + (C.stroke * (1 - Math.cos(ph))) / 2;     // 上止点 → 下止点
                this._cylPiston.y(py);
                const px = C.x + C.w / 2;
                this._cylRod.points([px, py + C.pistonH, px, C.crankY]);
                // 曲柄：绕曲轴中心旋转
                const cx0 = px, cy0 = C.crankY;
                const ang = ph + Math.PI;
                this._cylCrank.points([cx0, cy0, cx0 + Math.sin(ang) * C.crankR, cy0 - Math.cos(ang) * C.crankR]);
                this._cylPin.position({ x: cx0 + Math.sin(ang) * C.crankR, y: cy0 - Math.cos(ang) * C.crankR });
                if (this._cylRpmTxt) this._cylRpmTxt.text(String(Math.round(Number(M.rpm) || 0)));   // 倒车显示负值
                // 火焰：贴在活塞上，活塞下行时增大、上行时熄灭
                //  · 起动空气带转阶段（≤25 rpm）不喷油、不燃烧；
                //  · 转速 > 25 rpm 且高压油泵有喷油量 ⇒ 自行点火燃烧（断开主起动阀后仍自持）
                const down = Math.sin(ph);
                const fuelEff = rpm > 25 ? (this._pumpOut || 0) : 0;
                const burning = fuelEff > 0 && down > 0.05;
                this._cylFlame.visible(burning);
                if (burning) {
                    this._cylFlame.position({ x: px, y: py });
                    const k = 0.45 + down * 0.75;
                    this._cylFire1.radius(12 * k).y(-6 * k);
                    this._cylFire2.radius(6 * k).y(-9 * k);
                }
            }

            // 油门开度：**电动执行器遥控 ⇒ 直接由电子调速器的油门开度指令控制**（拉杆 / 齿条刻度 / 喷油柱全都跟随）；
            //           机旁应急 ⇒ 调油手轮 B 的油量
            const govOut = (M.governor && typeof M.governor.out === 'number') ? M.governor.out : 0;
            const fuelPct = Math.max(0, Math.min(100, isLocal ? (Number(L.fuel) || 0) : govOut));
            if (this._leverTopDot && this._leverRod && this._fuelRod) {
                const topX = E.lever.x - (E.lever.x - E.lever.x1) * (fuelPct / 100);
                this._leverTopDot.x(topX);
                this._leverRod.points([topX, E.lever.y0, E.lever.x1, E.lever.y1]);
                this._fuelRod.points(this._rackPoints(topX, G.pump.x + (G.pump.w / 80) * 5, E.lever.y0));
            }
            if (this._leverDash) {
                const tx = isLocal ? (E.wheel.cx - E.wheel.r) : E.act.x;
                const ty = isLocal ? E.wheel.cy : (E.act.y + E.act.h / 2);
                this._leverDash.points([E.lever.x1, E.lever.y1, tx, ty]);
            }
            if (this._remoteLamp) this._remoteLamp.fill(isLocal ? '#3f8f4a' : '#46ff7d');
            if (this._localLamp) this._localLamp.fill(isLocal ? '#ffff3c' : '#8a7d1c');
            if (this._actLamp) this._actLamp.fill(isLocal ? '#c8cccc' : '#46ff7d');
            if (this._pumpRackVal !== fuelPct) { this._pumpRackVal = fuelPct; }
        }

        // 高压油泵：齿条 / 卸油气压变化时刷新
        {
            const sigP = `${this._pumpRackVal}|${this._airTest('pumpAir')}|${this._airTest('v84Out')}`;
            if (sigP !== this._pumpSig) { this._pumpSig = sigP; this._syncPump(); }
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
            this._adWorking = !!(ctrlAd && inAd);          // 分配器在工作（1 号气缸起动阀周期性来气）
            if (ctrlAd && inAd) {
                this._adT = ((this._adT || 0) + dt) % 4;
                this._adOut = this._adT < 1;
            } else {
                this._adT = 0;
                this._adOut = false;
            }
        }
        this._syncCylPiston(this._airTest('adOut'));
        // 1 号气缸起动阀在工作 → 同步给模型：操纵权在机旁时由起动空气把主机缓慢带到 35 rpm（FWE 亦可）
        if (M && M.setCylStartAir) M.setCylStartAir(!!this._adWorking);
        // 起动许可：**集控室换向车钟不在停车位**（有正/倒车方向）或 **1 号气缸起动阀在工作**（机旁应急起动）。
        // 换向车钟在停车 + 气缸起动阀没气 ⇒ 起动空气送不到气缸，主机不能起动。
        // 驾驶台遥控时由遥控系统自动换向，不受集控室换向车钟限制
        if (M) {
            // 机旁操纵时由**机旁换向手柄（105）**给方向，不再要求集控室换向车钟离开停车位
            const locDir = (M.controlPos === 'LOCAL' && M.localMan && M.localMan.dir !== 'STOP');
            M.startPermit = (M.controlPos === 'BRIDGE') || (this._ecRevPos !== 'STOP') || !!this._adWorking || locDir;
        }
        // 或门阀 50 输出有气 ⇒ 车令与（空气分配器 / 燃油）凸轮位置一致，供驾驶台遥控时序判断
        if (M) M.v50Air = this._airTest('v50Out');
        // 实际喷油量同步给模型：卸油阀（128）动作 ⇒ 0 %，模型据此限制「不燃烧只能到 35 rpm」
        if (M && M.setFuelInject) M.setFuelInject(this._pumpOut || 0);
        // 28 号慢转电磁阀通电状态也同步给模型（通电 ⇒ 主起动阀不工作、只经慢转阀带转，3 s 到 5 rpm）
        if (M && M.setSlowTurnPower) M.setSlowTurnPower(!!(this._mv3Parts && this._mv3Parts.abc2 && this._mv3Parts.abc2.shift));

        // 69 号阀：入口失气后出口保持 3 s（延时失气，与 104 同一套）
        {
            const dt60 = 1 / 20;
            if (this._airTest('v64Out')) this._t69 = 3;
            else if ((this._t69 || 0) > 0) this._t69 = Math.max(0, this._t69 - dt60);
        }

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

        // 14 / 15 号阀：与 10 同一套（弹簧常保上位；下端先导口有气 ⇒ 压到下位）
        ['v14', 'v15'].forEach((k) => {
            const pilot = this._airTest(k + 'Pilot');
            const wantUp = !pilot;
            if (this._mechSt[k] && this._mechSt[k].up !== wantUp) {
                this._mechSt[k] = { up: wantUp, pressed: false };
                this._mech3Way();
            }
        });

        // 10 号阀：与 11 同一套
        {
            const pilot10 = this._airTest('v10Pilot');
            const wantUp10 = !pilot10;
            if (this._mechSt.v10 && this._mechSt.v10.up !== wantUp10) {
                this._mechSt.v10 = { up: wantUp10, pressed: false };
                this._mech3Way();
            }
        }

        // 11 号阀：与 37 同一套（弹簧常保上位；下端先导口有气 ⇒ 压到下位并上移一格）
        {
            const pilot11 = this._airTest('v11Pilot');
            const wantUp11 = !pilot11;
            if (this._mechSt.v11 && this._mechSt.v11.up !== wantUp11) {
                this._mechSt.v11 = { up: wantUp11, pressed: false };
                this._mech3Way();
            }
        }

        // 37 号阀：与 33 同一套（弹簧常保上位；下端先导口有气 ⇒ 压到下位并上移一格）
        {
            const pilot37 = this._airTest('v37Pilot');
            const wantUp37 = !pilot37;
            if (this._mechSt.v37 && this._mechSt.v37.up !== wantUp37) {
                this._mechSt.v37 = { up: wantUp37, pressed: false };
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
