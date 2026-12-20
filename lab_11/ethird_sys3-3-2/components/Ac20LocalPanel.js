import Konva from 'konva';
import { BaseComponent } from './BaseComponent.js';
import { ac600Of, TELEGRAPH, CONTROL_POS } from '../tools/AC600Solver.js';

/**
 * Ac20LocalPanel — 主机遥控系统 AC 20 机旁操纵面板
 * ═══════════════════════════════════════════════════════════════
 *  与 AC 600 机旁面板同源（继承 Ac600LocalPanel），差异：
 *    · **删除**「冲车 / 自动 / 慢转起动」三档转换开关与机旁调速旋钮大表盘；
 *    · **EM STOP 移到「试灯」按钮右侧、起动失败指示灯正下方**（与试灯左右对称，74 × 74）；
 *    · **新增机旁操纵台（应急操纵台，简化版）**：100 操作部位转换阀、101 起动阀、
 *      102 停车阀、105 手动换向阀、B 油门调节手轮、A 锁紧手柄、锁定臂（Blocking Arm）、
 *      P 压紧手轮、电动执行器、油门拉杆。
 *
 *  应急操纵流程（100 转至 Emergency 后机旁气源接通、遥控失效）：
 *    ① 检查 105 换向阀位置（只有停车阀 102 压下时才起作用）；
 *    ② 逆时针转 A，使手轮 B 自由；
 *    ③ 锁定臂置「Emergency」；
 *    ④ 转 B 到合适位置，压紧 P → 油门拉杆脱离调速器、接到手轮 B；
 *    ⑤ 100 由「Normal」转「Emergency」→ 机旁操纵成立。
 *    停车：按 102（上位通、停油；无复位弹簧，101 按下才气动复位）；
 *    换向：停车状态下拨 105；起动：按 101（弹簧复位）；
 *    调速：转手轮 B（机旁给的是**油量**，不是转速给定）。
 *
 *  中部：状态矩阵 4×5、试灯、EM STOP（已移到试灯右侧）、机旁操纵台
 *  右侧：三只机旁仪表 + 盘车机遥控盒 + 盘车机控制箱（与 AC 600 相同）
 *
 *  部件 id（新增，工作流 subTarget / op.part）：
 *    lc-102 lc-101 lc-105 lc-100 lc-b lc-a lc-p lc-arm lc-actuator lc-rod
 * ═══════════════════════════════════════════════════════════════
 */

const W = 1550, H = 830;   // 右侧三表与盘车机控制整体右移 50 px 后放宽；操纵台加高后底部到 828

/** 黑色机旁操纵板：宽 390（车钟列一侧收 30 px），两列按钮中心 */
const BOARD_W = 390;
const COL_LEFT = 112;     // 左列（工况 / 位置 / 其他）圆钮中心 x（半径 33）
const COL_TEL = 290;     // 右列（车钟 11 档）圆钮中心 x（半径 29）
const TEL_Y0 = 60;       // 车钟首档（Nav.Full）中心 y（外框距上下边各 15 px）
const TEL_STEP = 70;     // 档距（11 档对称分布）
const BOARD_H = 804;     // 黑色操纵板高度（原 784 + 20）

/** 左列三组按钮（x=92）：组内间距 8px（圆钮直径 68 → 中心距 76） */
const LEFT_BTNS = [
    ['mode-atsea', 'At Sea', 65, 'sea'],
    ['mode-standby', 'Stand By', 141, 'standby'],
    ['mode-fwe', 'FWE', 217, 'fwe'],
    ['pos-bridge', 'Bridge', 334, 'bridge'],
    ['pos-ecr', 'ECR', 410, 'ecr'],
    ['pos-local', 'Local', 486, 'local'],
    ['spare-1', '', 603, 'spare'],
    ['wrong-way', 'Wrong Way', 679, 'wrong'],
    ['lamp-test', 'Lamp Test', 755, 'lamp'],
];

const _rect = (o) => new Konva.Rect(Object.assign({ listening: false }, o));
const _text = (o) => new Konva.Text(Object.assign({ listening: false, fontFamily: 'Arial, Microsoft YaHei' }, o));
const _line = (o) => new Konva.Line(Object.assign({ listening: false }, o));
const _circle = (o) => new Konva.Circle(Object.assign({ listening: false }, o));

const C_PANEL = '#1b1d1f';
const C_FRAME = '#3a3d40';
const C_LABEL = '#c9ccce';
const C_GREEN = '#00d24a';
const C_GREEN_D = '#134a1f';
const C_RED = '#ea1212';
const C_RED_D = '#4e1111';
const C_AMBER = '#c8a800';
// 指示灯颜色：不点亮 = 暗白；点亮 = 亮黄 / 亮绿 / 亮红 / 亮白
const C_LAMP_OFF = '#c8cccc';   // 暗白（未点亮）
const C_LAMP_W = '#ffffff';     // 亮白
const C_LAMP_G = '#46ff7d';     // 亮绿
const C_LAMP_A = '#fff23c';     // 亮黄
const C_LAMP_R = '#ff4d4d';     // 亮红
const C_BLUE_BOX = '#bcd6d8';

/** 机旁三只仪表：矩形黑边框表盘 */
const GAUGE_Y = 25, GAUGE_W = 186, GAUGE_H = 165;

/** 右侧整块（三只仪表 + 盘车机遥控盒/控制箱）整体左移量（90 + 35） */
const RX = -75;    // 右侧整块（三只仪表 + 盘车机遥控盒/控制箱）偏移（原 -125，右移 50）

/** 状态矩阵：4 列 × 5 行**方形按钮**（宽 = 高 = 58，高度保持原值），按钮之间黑色分隔 */
const MX_X0 = 472, MX_Y0 = 12;
const MX_W = 74, MX_H = 70;       // 按钮宽高（原 71 × 69，宽 +3、高 +1）
const MX_GAP = 6;                 // 按钮之间的黑色分隔缝（原 4 px × 1.5）
const MX_LINE = 1.5;              // 分隔/描边线宽（原 1 px × 1.5）
const MX_PW = MX_W + MX_GAP;      // 列距 80
const MX_PH = MX_H + MX_GAP;      // 行距 76


/** 调速旋钮大表盘：中心与矩阵按钮的中间对齐，刻度 −135°…+135° */
/** 机旁应急操纵台（右移 50、加高 50 后的几何） */
const LAMP_CELL = { x: MX_X0 + 4 * MX_PW, y: MX_Y0 + 3 * MX_PH, w: MX_W, h: MX_H };
const EMSTOP_CELL = { x: MX_X0 + 4 * MX_PW, y: MX_Y0 + 4 * MX_PH, w: MX_W, h: MX_H };
EMSTOP_CELL.cx = EMSTOP_CELL.x + MX_W / 2;
EMSTOP_CELL.cy = EMSTOP_CELL.y + MX_H / 2;
// 机旁应急操纵台：左右与上方状态矩阵对齐（x = MX_X0，右缘 = 矩阵右缘 MX_X0 + 4*MX_PW + MX_W），上移 10 px
const CS = { x: MX_X0, y: 426, w: 4 * MX_PW + MX_W, h: 392 };
CS.c102 = CS.x + 36; CS.c101 = CS.x + 108;
CS.c105 = CS.x + 204;   // 换向阀（较原位置左移 12 px）
CS.c100 = CS.x + 316;   // 机旁/遥控转换阀（较原位置右移 8 px）
// 油门拉杆与压紧手轮 / 开度滑块的几何（静态与动态共用，避免中心对不上）
const ROD_Y = CS.y + 250;                       // 拉杆中心线
const ROD_X0 = CS.x + 107, ROD_X1 = CS.x + 296; // 拉杆常态两端（右端接电动执行器）
const P_CX = (ROD_X0 + ROD_X1) / 2;             // P 手轮 / 开度滑块的中心 x
const P_CY = ROD_Y - 50;                        // P 手轮中心 y
const DIAL_CX = 629, DIAL_CY = 690, DIAL_R = 96;
const DIAL_MAX = 135;

/** 亮/暗配对：不亮用暗色，点亮用亮色 */
const DIM_OF = {
    [C_GREEN]: C_GREEN_D,
    [C_RED]: C_RED_D,
    [C_LAMP_R]: '#761d1d',      // 暗红
    [C_LAMP_A]: '#6a5f00',      // 暗黄
    [C_LAMP_W]: C_LAMP_OFF,     // 暗白
    [C_LAMP_OFF]: '#7a8085',    // 备用按钮：不亮灰
};

/** 矩阵一格：color = 点亮色，dim = 不亮色（按色系自动取暗色），alarm = 未确认时闪烁 */
const mx = (id, text, color, key, alarm) => ({
    id, text, color, key,
    dim: DIM_OF[color] || C_GREEN_D,
    alarm: (alarm !== undefined) ? alarm : (color === C_RED),
});

/** 矩阵：5 列 × 5 行（第 5 列 = 3 个备用 + 试灯 + EM STOP） */
const MATRIX = [
    [
        mx('mx-local', '本地\n控制', C_LAMP_R, 'local', false),        // 红：不亮暗红、亮亮红
        mx('mx-ecr', '集控室\n控制', C_LAMP_A, 'ecr', false),          // 黄：不亮暗黄、亮亮黄
        mx('mx-bridge', '驾驶台\n控制', C_GREEN, 'bridge'),
        mx('mx-force', '控制权\n强制获取', C_RED, 'force'),
        mx('mx-spare-1', '备用1', C_LAMP_OFF, 'spare1', false),
    ],
    [
        mx('mx-sld-req', '手动\n降速\n请求', C_RED, 'sldReq', false),
        mx('mx-sld-act', '降速\n激活', C_RED, 'sldAct', false),
        mx('mx-sld-cancel', '降速\n取消', C_RED, 'sldCancel', false),
        mx('mx-sld-reset', '降速\n复位', C_RED, 'sldReset', false),
        mx('mx-spare-2', '备用2', C_LAMP_OFF, 'spare2', false),
    ],
    [
        mx('mx-sd-act', '停车\n激活', C_RED, 'sdAct', false),
        mx('mx-sd-cancel', '停车\n取消', C_RED, 'sdCancel'),
        mx('mx-blower-run', '辅助鼓风机\n运行', C_GREEN, 'blowerRun'),
        mx('mx-blower-alarm', '辅助鼓风机\n报警', C_RED, 'blowerAlarm'),
        mx('mx-spare-3', '备用3', C_LAMP_OFF, 'spare3', false),
    ],
    [
        mx('mx-turn-out', '盘车机\n脱开', C_GREEN, 'turnOut'),
        mx('mx-air-dist', '空气分配器\n在工作位', C_GREEN, 'airDist'),
        mx('mx-main-valve', '主起动阀\n在工作位', C_GREEN, 'mainValve'),
        mx('mx-not-ready', '主机备车\n未完成', C_RED, 'notReady', false),
        mx('mx-lamp-test', '试灯', C_LAMP_W, 'lampTest', false),
    ],
    [
        mx('mx-lim-act', '负荷限制\n激活', C_LAMP_W, 'limAct', false),  // 白：不亮暗白、亮亮白
        mx('mx-lim-up', '负荷限制\n增高', C_LAMP_W, 'limUp', false),    // 白：不亮暗白、亮亮白
        mx('mx-start-block', '起动\n阻塞', C_RED, 'startBlock', false),
        mx('mx-start-fail', '起动\n失败', C_RED, 'startFail'),
        mx('mx-emstop', 'EM STOP', C_LAMP_R, 'emStop', false),
    ],
];

/** 点亮时用深色文字的亮灯色（浅底） */
const DARK_TEXT = new Set([C_GREEN, C_LAMP_G, C_LAMP_A, C_LAMP_W]);

/** 不亮时底色偏亮（暗白）→ 文字用深色，否则灰字看不清 */
const DIM_DARK_TEXT = new Set([C_LAMP_OFF]);

/** 盘车机控制箱指示灯（4 列 × 3 行） */
const TG_LAMPS = [
    ['过载', '#ff3b3b', '#8a1e1e', 'overload', 0, 0],      // 红
    ['电源', '#3cff66', '#1f7a34', 'power', 1, 0],         // 绿
    ['空间加热', '#5a94ff', '#2a4a8c', 'heater', 2, 0],    // 蓝
    ['正转', '#3cff66', '#1f7a34', 'fwd', 0, 1],           // 绿
    ['倒转', '#3cff66', '#1f7a34', 'rev', 1, 1],           // 绿
    ['遥控', '#ff9a3c', '#8a4c14', 'remote', 2, 1],        // 橙红
    ['本地控制', '#fff23c', '#8a7c14', 'local', 3, 1],     // 黄
];

export class Ac20LocalPanel extends BaseComponent {
    constructor(config, sys) {
        super(config, sys);

        this.W = W;
        this.H = H;
        this.width = W;
        this.height = H;
        this.type = 'ac20_local';
        this.cache = 'fixed';

        this.model = ac600Of(sys);
        this.posKey = CONTROL_POS.LOCAL;      // 本面板位置（控制权转移用）

        this._cells = {};        // 矩阵格子：id → { rect, text, color }
        this._tgLamps = [];      // 盘车机指示灯

        // 两套灯测试互相独立：
        //  · _ltBoard —— 左列「Lamp Test」圆钮：只点亮黑色操纵板上的 20 个灯（9 圆钮 + 11 档车钟）
        //  · _ltPanel —— 中部「试灯」按钮：只点亮右侧状态矩阵的 16 个指示灯（4 个操作按钮格不参与）
        this._ltBoard = false;
        this._ltPanel = false;
        this._gauges = {};

        this._initGroups();
        this._init();

        this.config = { id: this.id };
    }

    /** 机旁面板操作一律不弹浮动提示（只靠指示灯与面板状态反馈）；
     *  AC 20 操纵台也不弹提示 —— 操作时画面不出现任何文字标注。 */
    _tip(msg) { /* 面板式操作：不弹提示 */ }

    _redraw() {
        if (this.sys && this.sys.requestRedraw) this.sys.requestRedraw();
    }

    _init() {
        this._drawStatic();
        this._createDynamic();
        this._bindInteraction();
        this._addDragPlate();
    }

    _addDragPlate() {
        const plate = new Konva.Rect({ x: 0, y: 0, width: W, height: H, fill: 'rgba(0,0,0,0.001)', listening: true });
        this._interactGroup.add(plate);
        plate.moveToBottom();
    }

    // ═══════════════════════════════════════════════════════
    //  静态图形
    // ═══════════════════════════════════════════════════════

    /** 机旁操纵板：黑色底板 + 带指示灯的圆钮 */
    _drawLocalBoard(s) {
        s.add(_rect({ x: 6, y: 8, width: BOARD_W, height: BOARD_H, fill: C_PANEL, stroke: '#0b0c0d', strokeWidth: 2, cornerRadius: 16 }));

        // 每组按钮外围绕白色圆角外框（左列三组 + 车钟 11 档一组）
        const frame = (x, y, w, h) => s.add(_rect({
            x, y, width: w, height: h, cornerRadius: 22,
            stroke: '#ffffff', strokeWidth: 2, fill: 'rgba(0,0,0,0)',
        }));
        frame(COL_LEFT - 42, 23, 84, 236);        // 组1：At Sea / Stand By / FWE
        frame(COL_LEFT - 42, 292, 84, 236);      // 组2：Bridge / ECR / Local
        frame(COL_LEFT - 42, 561, 84, 236);      // 组3：备用（无字）/ Wrong Way / Lamp Test
        frame(COL_TEL - 38, 23, 76, 774);        // 车钟 11 档（与左列同跨距 23…797）

        // 左列：三组按钮（组内间距 8px：直径 68 → 中心距 76）
        LEFT_BTNS.forEach(([id, label, y]) => {
            s.add(_circle({ x: COL_LEFT, y, radius: 33, fill: '#2a2d30', stroke: '#f2f4f5', strokeWidth: 3 }));
            const fs = (label.length > 7) ? 14.5 : 16;
            s.add(_text({
                x: COL_LEFT - 33, y: y - (label.includes(' ') ? 16 : 9), width: 66, align: 'center',
                fontSize: fs, fontStyle: 'bold', lineHeight: 1.15, fill: '#e8ebec', text: label.includes(' ') ? label.replace(' ', '\n') : label,
            }));
            void id;
        });

        // 右列：车钟档位
        TELEGRAPH.forEach((t, i) => {
            const y = TEL_Y0 + i * TEL_STEP;
            s.add(_circle({ x: COL_TEL, y, radius: 29, fill: '#2a2d30', stroke: '#f2f4f5', strokeWidth: 3 }));
            const label = t.label.replace('. ', '.\n').replace('Emp. Astern', 'Emp.\nAstern');
            s.add(_text({
                x: COL_TEL - 29, y: y - 18, height: 36, verticalAlign: 'middle', width: 58, align: 'center',
                fontSize: 15, fontStyle: 'bold', lineHeight: 1.12, fill: '#e8ebec', text: label,
            }));
        });
    }

    /** 中部：状态矩阵 4×5 */
    _drawMatrix(s) {
        // 底板（黑色 = 按钮之间的分隔缝颜色）
        s.add(_rect({
            x: MX_X0 - MX_GAP / 2, y: MX_Y0 - MX_GAP / 2,
            width: 4 * MX_PW + MX_W + MX_GAP, height: 4 * MX_PH + MX_H + MX_GAP,
            fill: '#000000', stroke: '#000000', strokeWidth: MX_LINE,
        }));
        MATRIX.forEach((row, r) => {
            row.forEach((cell, c) => {
                const x = MX_X0 + c * MX_PW, y = MX_Y0 + r * MX_PH;
                s.add(_rect({
                    x, y, width: MX_W, height: MX_H,
                    fill: cell.dim, stroke: '#000000', strokeWidth: MX_LINE,
                }));
                s.add(_text({
                    x: x + 2, y, width: MX_W - 4, height: MX_H,
                    align: 'center', verticalAlign: 'middle',
                    fontSize: 14, lineHeight: 1.12, fill: '#101010', text: cell.text,
                }));
            });
        });
    }

    /** 中部：试灯与 EM STOP 已并入状态矩阵第 5 列，这里只画机旁应急操纵台 */
    _drawSwitches(s) {
        this._drawConsole(s);
    }

    /** 机旁应急操纵台（照图 3-6-4 简化：顶部按钮排 + 台面手轮/执行器/拉杆/锁定机构）
     *  台体右移 50、加高 80（+30 后再 +50），顶部按钮排加高 20，按钮/转换开关半径 +6、标注字号 +2 */
    _drawConsole(s) {
        const X = CS.x, Y = CS.y;
        const PLATE_Y = Y + 6, PLATE_H = 88;
        const FRONT_Y = Y + 100, FRONT_H = CS.h - 112;
        const sy = Y + 50;                     // 顶部按钮排中心线

        // 台体 + 顶部按钮排 + 台面
        s.add(_rect({ x: X, y: Y, width: CS.w, height: CS.h, fill: '#cfd6d8', stroke: '#4d6a6c', strokeWidth: 2, cornerRadius: 4 }));
        s.add(_rect({ x: X + 6, y: PLATE_Y, width: CS.w - 12, height: PLATE_H, fill: '#b9c6c9', stroke: '#4d6a6c', strokeWidth: 1.5, cornerRadius: 3 }));
        s.add(_rect({ x: X + 6, y: FRONT_Y, width: CS.w - 12, height: FRONT_H, fill: '#e8ecee', stroke: '#4d6a6c', strokeWidth: 1.5, cornerRadius: 3 }));
        // 名称标注：居中、字号 +2
        s.add(_text({ x: X, y: Y - 22, width: CS.w, align: 'center', fontSize: 14.5, fontStyle: 'bold', fill: '#12324a', text: '机旁应急操纵台' }));

        // ── 顶部：102 停车阀 / 101 起动阀 / 105 换向阀 / 100 操作部位转换阀 ──
        // 102 停车阀（红色按钮，r 14 → 20）
        s.add(_circle({ x: CS.c102, y: sy, radius: 23, fill: '#3a3d40', stroke: '#20242a', strokeWidth: 1.5 }));
        s.add(_circle({ x: CS.c102, y: sy, radius: 20, fill: '#23262a', stroke: '#101315', strokeWidth: 1 }));
        s.add(_text({ x: CS.c102 - 26, y: Y + 12, width: 48, align: 'center', fontSize: 13, fontStyle: 'bold', fill: '#12324a', text: '102' }));
        s.add(_text({ x: CS.c102 - 30, y: Y + 76, width: 60, align: 'center', fontSize: 11.5, fill: '#12324a', text: '停车' }));
        // 101 起动阀（绿色按钮，r 14 → 20）
        s.add(_circle({ x: CS.c101, y: sy, radius: 23, fill: '#3a3d40', stroke: '#20242a', strokeWidth: 1.5 }));
        s.add(_circle({ x: CS.c101, y: sy, radius: 20, fill: '#23262a', stroke: '#101315', strokeWidth: 1 }));
        s.add(_text({ x: CS.c101 - 26, y: Y + 12, width: 48, align: 'center', fontSize: 13, fontStyle: 'bold', fill: '#12324a', text: '101' }));
        s.add(_text({ x: CS.c101 - 30, y: Y + 76, width: 60, align: 'center', fontSize: 11.5, fill: '#12324a', text: '起动' }));
        // 105 手动换向阀 / 100 操作部位转换阀（转换开关 r 18 → 24，手柄在动态层）
        [[CS.c105, '105', '换向'], [CS.c100, '100', '机旁 / 遥控']].forEach(([x, id, name]) => {
            s.add(_circle({ x, y: sy+2, radius: 24, fill: '#2a2d30', stroke: '#0f1112', strokeWidth: 1.5 }));
            s.add(_text({ x: x - 26, y: Y + 6, width: 48, align: 'center', fontSize: 11.5, fontStyle: 'bold', fill: '#12324a', text: id }));
            s.add(_text({ x: x - 30, y: Y + 80, width: 60, align: 'center', fontSize: 11.5, fill: '#12324a', text: name }));
        });
        // 105 两档刻度：左上 45°（正车）/ 右上 45°（倒车）
        [-45, 45].forEach((deg) => {
            const a = (deg - 90) * Math.PI / 180;
            s.add(_line({
                points: [CS.c105 + Math.cos(a) * 26, Y + 50 + Math.sin(a) * 26,
                    CS.c105 + Math.cos(a) * 32, Y + 50 + Math.sin(a) * 32],
                stroke: '#12324a', strokeWidth: 1.6,
            }));
        });
        // 105 / 100 的档位标注：左上角 / 右上角（两个开关都是「左上 45° / 右上 45°」两档）
        s.add(_text({ x: CS.c105 - 54, y: Y + 12, width: 34, align: 'right', fontSize: 12, fill: '#12324a', text: '正车' }));
        s.add(_text({ x: CS.c105 + 20, y: Y + 12, width: 34, fontSize: 12, fill: '#12324a', text: '倒车' }));
        s.add(_text({ x: CS.c100 - 52, y: Y + 13, width: 34, align: 'right', fontSize: 12, fill: '#12324a', text: '机旁' }));
        s.add(_text({ x: CS.c100 + 18, y: Y + 13, width: 34, fontSize: 12, fill: '#12324a', text: '遥控' }));

        // ── 台面：A 锁紧手柄（蓝色手柄，右 45° = 锁紧 / 左 45° = 自由）──
        const AX = X + 64, AY = Y + 180, ARM_LEN = 34;
        s.add(_text({ x: X + 14, y: Y + 114, width: 120, align: 'center', fontSize: 12.5, fill: '#12324a', text: 'A 锁紧手柄' }));
        s.add(_text({ x: X + 2, y: Y + 138, width: 36, align: 'right', fontSize: 11.5, fill: '#12324a', text: '自由' }));
        s.add(_text({ x: X + 92, y: Y + 138, width: 40, fontSize: 11.5, fill: '#12324a', text: '锁紧' }));
        s.add(_circle({ x: AX, y: AY, radius: 7, fill: '#2a2d30', stroke: '#0f1112', strokeWidth: 1.2 }));

        // ── 台面：锁定臂（手柄，左 45° = 应急 / 右 45° = 遥控）──
        const BX = X + 320, BY = Y + 180;
        s.add(_text({ x: X + 270, y: Y + 114, width: 100, align: 'center', fontSize: 12.5, fill: '#12324a', text: '锁定臂' }));
        s.add(_text({ x: X + 248, y: Y + 138, width: 40, align: 'right', fontSize: 11.5, fill: '#12324a', text: '应急' }));
        s.add(_text({ x: X + 352, y: Y + 138, width: 40, fontSize: 11.5, fill: '#12324a', text: '遥控' }));
        s.add(_circle({ x: BX, y: BY, radius: 7, fill: '#2a2d30', stroke: '#0f1112', strokeWidth: 1.2 }));

        // ── 台面：B 油门调节手轮（整体下移 60 px）──
        const BWX = X + 56, BWY = Y + 250;
        s.add(_circle({ x: BWX, y: BWY, radius: 36, fill: '#f4f6f7', stroke: '#4d6a6c', strokeWidth: 2 }));
        s.add(_circle({ x: BWX, y: BWY, radius: 30, fill: '#ffffff', stroke: '#a9b4b6', strokeWidth: 1 }));
        [0, 90, 180, 270].forEach((a) => {
            const rad = a * Math.PI / 180;
            s.add(_line({
                points: [BWX + Math.cos(rad) * 10, BWY + Math.sin(rad) * 10,
                    BWX + Math.cos(rad) * 28, BWY + Math.sin(rad) * 28],
                stroke: '#8d9498', strokeWidth: 5, lineCap: 'round',
            }));
        });
        s.add(_circle({ x: BWX, y: BWY, radius: 9, fill: '#2a2d30', stroke: '#0f1112', strokeWidth: 1.5 }));
        s.add(_text({ x: X+5 , y: Y + 298, width: 100, align: 'center', fontSize: 12.5, fill: '#12324a', text: 'B 调油手轮' }));

        // ── 台面：油门拉杆（下移 60 px、长度缩短；杆体颜色随连接对象变化，动态层）──
        s.add(_text({ x: ROD_X0 + 16, y: Y + 266, width: 90, align: 'center', fontSize: 12.5, fill: '#12324a', text: '油门拉杆' }));

        // ── 台面：P 压紧手轮（拉杆中部正上方，由立轴与拉杆相连；可拖动旋转）──
        const PWX = P_CX, PWY = P_CY;
        s.add(_line({ points: [PWX, PWY + 34, PWX, ROD_Y], stroke: '#4d6a6c', strokeWidth: 6, lineCap: 'round' }));
        s.add(_circle({ x: PWX, y: PWY, radius: 34, fill: '#f4f6f7', stroke: '#4d6a6c', strokeWidth: 2 }));
        s.add(_circle({ x: PWX, y: PWY, radius: 27, fill: '#ffffff', stroke: '#a9b4b6', strokeWidth: 1 }));
        s.add(_circle({ x: PWX, y: PWY, radius: 9, fill: '#2a2d30', stroke: '#0f1112', strokeWidth: 1.5 }));
        s.add(_text({ x: PWX - 55, y: Y + 146, width: 100, align: 'center', fontSize: 12.5, fill: '#12324a', text: 'P 压紧手轮' }));

        // ── 台面：电动执行器（移到油门拉杆右侧）──
        s.add(_rect({ x: X + 300, y: Y + 224, width: 88, height: 52, fill: '#dfe3e5', stroke: '#4d6a6c', strokeWidth: 1.5 }));
        s.add(_rect({ x: X + 307, y: Y + 231, width: 74, height: 38, fill: '#cfd8da', stroke: '#8d9498', strokeWidth: 1 }));
        s.add(_text({ x: X + 295, y: Y + 288, width: 92, align: 'center', fontSize: 12, fill: '#12324a', text: '电动执行器' }));

        // ── 台面：油门开度滑块（自油门拉杆中部向下引出，指示当前油门开度）──
        const SLX = PWX, SL_Y0 = Y + 287, SL_Y1 = Y + 358;
        s.add(_rect({ x: SLX - 6, y: SL_Y0, width: 12, height: SL_Y1 - SL_Y0, fill: '#c3ccce', stroke: '#4d6a6c', strokeWidth: 1, cornerRadius: 4 }));
        s.add(_line({ points: [SLX, SL_Y0 + 4, SLX, SL_Y1 - 4], stroke: '#8d9498', strokeWidth: 2 }));
    }
    /** 右区：三只机旁仪表（黑边框 + 白面 + 数字框 + 右下黑旋塞，照真机） */
    _drawGauges(s) {
        s.add(_rect({ x: 1006, y: 3, width: 590, height: 201, fill: C_BLUE_BOX, stroke: '#4f7375', strokeWidth: 2 }));
        s.add(_text({ x: 1017, y: 7, width: 186, align: 'center', fontSize: 12.5, fill: '#12324a', text: '启动空气压力' }));
        s.add(_text({ x: 1207, y: 7, width: 186, align: 'center', fontSize: 12.5, fill: '#12324a', text: '主机转速' }));
        s.add(_text({ x: 1397, y: 7, width: 186, align: 'center', fontSize: 12.5, fill: '#12324a', text: '动力液压油压力' }));

        this._staticDial(s, { x: 1017, lo: 0, hi: 40, unit: 'bar', redFrom: 0, redTo: 10 });
        this._staticDial(s, { x: 1207, lo: -120, hi: 120, unit: 'rpm', redOuter: true });
        this._staticDial(s, { x: 1397, lo: 0, hi: 400, unit: 'bar', greenTo: 320 });
    }

    /** 单只仪表（黑边框矩形表 + 白面 + 弧形刻度 + 数字框 + 右下黑旋塞） */
    _staticDial(s, o) {
        const x = o.x, y = GAUGE_Y, w = GAUGE_W, h = GAUGE_H;
        const { lo, hi, unit } = o;
        // 黑色边框 + 白色表盘
        s.add(_rect({ x, y, width: w, height: h, fill: '#26292c', stroke: '#0d0f10', strokeWidth: 3, cornerRadius: 8 }));
        s.add(_rect({ x: x + 7, y: y + 7, width: w - 14, height: h - 14, fill: '#fbfbfb', stroke: '#8d9498', strokeWidth: 1, cornerRadius: 6 }));

        const cx = x + w / 2, cy = y + h - 64, R = 73;   // 弧/刻度/指针下移 20，半径 68 → 73
        const arc = (rot, ang, ri, ro, fill) => new Konva.Arc({
            x: cx, y: cy, innerRadius: ri, outerRadius: ro, angle: Math.max(0.01, ang), rotation: rot, fill, listening: false,
        });
        const pct = (v) => (v - lo) / (hi - lo);
        s.add(arc(180, 180, R - 9, R, '#d8d8d8'));
        if (o.redOuter) {                       // 转速：|60| 以外红、以内绿
            s.add(arc(180, pct(-60) * 180, R - 9, R, C_RED));
            s.add(arc(180 + pct(-60) * 180, (pct(60) - pct(-60)) * 180, R - 9, R, C_GREEN));
            s.add(arc(180 + pct(60) * 180, (1 - pct(60)) * 180, R - 9, R, C_RED));
        } else if (o.redFrom != null) {
            s.add(arc(180 + pct(o.redFrom) * 180, (pct(o.redTo) - pct(o.redFrom)) * 180, R - 9, R, C_RED));
            s.add(arc(180 + pct(o.redTo) * 180, (1 - pct(o.redTo)) * 180, R - 9, R, C_GREEN));
        } else if (o.greenTo != null) {
            s.add(arc(180, pct(o.greenTo) * 180, R - 9, R, C_GREEN));
            s.add(arc(180 + pct(o.greenTo) * 180, (1 - pct(o.greenTo)) * 180, R - 9, R, '#c9ccce'));
        } else {
            s.add(arc(180, 180, R - 9, R, C_GREEN));
        }
        // 刻度线
        for (let i = 0; i <= 24; i++) {
            const a = Math.PI + (i / 24) * Math.PI;
            const major = i % 6 === 0;
            const r1 = R - 9 - (major ? 9 : 4);
            s.add(_line({
                points: [cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * (R - 10), cy + Math.sin(a) * (R - 10)],
                stroke: '#2a2d30', strokeWidth: major ? 1.6 : 0.9,
            }));
        }
        // 数字
        for (let i = 0; i < 5; i++) {
            const t = i / 4;
            const a = Math.PI + t * Math.PI;
            s.add(_text({
                x: cx + Math.cos(a) * (R - 22) - 18, y: cy + Math.sin(a) * (R - 22) - 8, width: 36, align: 'center',
                fontSize: 10.5, fill: '#2a2d30', text: String(Math.round(lo + (hi - lo) * t)),
            }));
        }
        // 单位 + 右上角 ▽R 标记
        s.add(_text({ x: x + 13, y: y + 11, width: 56, fontSize: 12, fill: '#12324a', text: unit }));
        s.add(_text({ x: x + w - 40, y: y + 11, width: 30, align: 'center', fontSize: 9, fill: '#5f6669', text: '▽R' }));
        // 数字框（白色，水平居中，较原来下移 15 px）+ 下方小标记
        const boxW = 74, boxX = x + (w - boxW) / 2;
        s.add(_rect({ x: boxX, y: y + 127, width: boxW, height: 22, fill: '#ffffff', stroke: '#2a2d30', strokeWidth: 1.5, cornerRadius: 2 }));
        s.add(_text({ x: boxX, y: y + 151, width: boxW, align: 'center', fontSize: 7, fill: '#5f6669', text: '⊙-1.5|☆' }));
        // 右下黑色旋塞
        s.add(_circle({ x: x + w - 34, y: y + h - 30, radius: 12, fill: '#2a2d30', stroke: '#9aa0a0', strokeWidth: 1.5 }));
        s.add(_circle({ x: x + w - 34, y: y + h - 30, radius: 4, fill: '#6f7679' }));
    }

    /** 右下：盘车机遥控盒（黄色）+ 盘车机控制箱（浅蓝） */
    _drawTurningGear(s) {
        // 遥控盒
        s.add(_rect({ x: 1006, y: 236, width: 120, height: 556, fill: '#f0c14b', stroke: '#a07a10', strokeWidth: 2, cornerRadius: 4 }));
        s.add(_text({ x: 1006, y: 244, width: 120, align: 'center', fontSize: 13, fill: '#3a2c00', text: '盘车机遥控盒' }));
        [['tg-power', '电源', 345, '#f2f2f2'], ['tg-fwd', '正转', 501, '#111111'], ['tg-rev', '倒转', 614, '#111111'], ['tg-estop', '紧急停止', 727, '#c8232c']]
            .forEach(([id, label, y, fill]) => {
                s.add(_text({ x: 1006, y: y - 46, width: 120, align: 'center', fontSize: 12.5, fill: '#3a2c00', text: label }));
                if (id === 'tg-fwd' || id === 'tg-rev') {
                    // 带灯按钮：白色外框 r=30（芯为动态，按下点亮）
                    s.add(_circle({ x: 1066, y, radius: 30, fill: '#e9edf0', stroke: '#9aa0a0', strokeWidth: 2 }));
                } else {
                    s.add(_circle({ x: 1066, y, radius: 30, fill: '#2a2d30', stroke: '#7a5f10', strokeWidth: 2 }));
                    if (id === 'tg-power') {
                        // 电源按钮芯：动态指示灯（电源接通亮白、断开变暗）
                    } else {
                        s.add(_circle({ x: 1066, y, radius: 24, fill, stroke: '#7a5f10', strokeWidth: 1 }));
                    }
                }
                void id;
            });

        // 控制箱
        s.add(_rect({ x: 1136, y: 236, width: 460, height: 556, fill: C_BLUE_BOX, stroke: '#4f7375', strokeWidth: 2, cornerRadius: 4 }));
        s.add(_text({ x: 1136, y: 242, width: 460, align: 'center', fontSize: 16, fontStyle: 'bold', fill: '#12324a', text: '盘车机控制箱' }));
        s.add(_text({ x: 1560, y: 244, width: 28, align: 'center', fontSize: 11, fill: '#12324a', text: '3D' }));

        // 电源开关：黑色底板 + 大圆旋钮（ON 上 / OFF 下，白指示条斜向 ON）
        s.add(_rect({ x: 1173.5, y: 291, width: 124, height: 108, fill: '#3a3d40', stroke: '#1f2225', strokeWidth: 2, cornerRadius: 3 }));
        s.add(_rect({ x: 1175.5, y: 293, width: 46, height: 30, fill: '#2f4a34', stroke: '#1f2225', strokeWidth: 1 }));
        s.add(_text({ x: 1177.5, y: 296, width: 40, height: 20, fontSize: 13, fontStyle: 'bold', align: 'center', fill: '#a6ffa6', text: 'ON' }));
        s.add(_rect({ x: 1175.5, y: 365, width: 46, height: 30, fill: '#4a2f2f', stroke: '#1f2225', strokeWidth: 1 }));
        s.add(_text({ x: 1177.5, y: 370, width: 40, height: 20, fontSize: 13, fontStyle: 'bold', align: 'center', fill: '#ffb0b0', text: 'OFF' }));
        s.add(_circle({ x: 1251, y: 345, radius: 36, fill: '#1a1c1e', stroke: '#0a0c0d', strokeWidth: 2 }));
        s.add(_circle({ x: 1251, y: 339, radius: 28, fill: '#2b2f33', stroke: '#7d8488', strokeWidth: 1.2 }));
        s.add(_circle({ x: 1251, y: 339, radius: 34, fill: 'rgba(0,0,0,0)', stroke: '#e6ebee', strokeWidth: 2.5, listening: false }));
        [-45, -135].forEach((deg) => {   // ON 偏左 45° / OFF 偏左 135°
            const a = (deg - 90) * Math.PI / 180;
            s.add(_line({
                points: [1251 + Math.cos(a) * 37, 339 + Math.sin(a) * 37, 1251 + Math.cos(a) * 44, 339 + Math.sin(a) * 44],
                stroke: '#e6ebee', strokeWidth: 2,
            }));
        });
        s.add(_circle({ x: 1251, y: 339, radius: 6, fill: '#1a1c1e' }));

        // 电流表：与上方三只表同款（黑边框 + 白面 + 弧形刻度 + 数字框 + ▽R + 右下黑旋塞）
        // 右边缘与右列按钮外沿对齐（1558.5）
        const aw = 188, ah = 118, ax = 1558.5 - aw, ay = 287;   // 宽度 +20，右沿仍与右列按钮对齐
        const acx = ax + aw / 2, acy = ay + ah - 38, aR = 62;   // 弧/刻度/指针上移 10，半径 +20
        s.add(_rect({ x: ax, y: ay, width: aw, height: ah, fill: '#26292c', stroke: '#0d0f10', strokeWidth: 3, cornerRadius: 8 }));
        s.add(_rect({ x: ax + 7, y: ay + 7, width: aw - 14, height: ah - 14, fill: '#fbfbfb', stroke: '#8d9498', strokeWidth: 1, cornerRadius: 6 }));
        s.add(_text({ x: ax + 13, y: ay + 9, width: 24, fontSize: 13, fontStyle: 'bold', fill: '#12324a', text: 'A' }));
        s.add(_text({ x: ax + aw - 40, y: ay + 11, width: 30, align: 'center', fontSize: 9, fill: '#5f6669', text: '▽R' }));
        s.add(new Konva.Arc({ x: acx, y: acy, innerRadius: aR - 9, outerRadius: aR, angle: 180, rotation: 180, fill: '#d8d8d8', listening: false }));
        s.add(new Konva.Arc({ x: acx, y: acy, innerRadius: aR - 9, outerRadius: aR, angle: 36, rotation: 324, fill: C_RED, listening: false }));
        for (let i = 0; i <= 20; i++) {
            const a = Math.PI + (i / 20) * Math.PI;
            const major = i % 5 === 0;
            const r1 = aR - 9 - (major ? 7 : 3);
            s.add(_line({
                points: [acx + Math.cos(a) * r1, acy + Math.sin(a) * r1, acx + Math.cos(a) * (aR - 10), acy + Math.sin(a) * (aR - 10)],
                stroke: '#2a2d30', strokeWidth: major ? 1.4 : 0.8,
            }));
        }
        [['0', 0], ['50', 1 / 3], ['100', 2 / 3], ['150', 1]].forEach(([txt, t]) => {
            const a = Math.PI + t * Math.PI;
            s.add(_text({
                x: acx + Math.cos(a) * (aR - 21) - 14, y: acy + Math.sin(a) * (aR - 21) - 6, width: 28, align: 'center',
                fontSize: 8.5, fill: '#2a2d30', text: txt,
            }));
        });
        const aboxW = 58, aboxX = ax + (aw - aboxW) / 2;          // 读数框水平居中
        s.add(_rect({ x: aboxX, y: ay + ah - 30, width: aboxW, height: 22, fill: '#ffffff', stroke: '#2a2d30', strokeWidth: 1.5, cornerRadius: 2 }));
        s.add(_text({ x: aboxX, y: ay + ah - 8, width: aboxW, align: 'center', fontSize: 7, fill: '#5f6669', text: '⊙-1.5|☆' }));
        s.add(_circle({ x: ax + aw - 30, y: ay + ah - 24, radius: 11, fill: '#2a2d30', stroke: '#9aa0a0', strokeWidth: 1.4 }));
        s.add(_circle({ x: ax + aw - 30, y: ay + ah - 24, radius: 3.5, fill: '#6f7679' }));

        // 4 列等间距（左右留白相同）；三排，末排中心距箱底 20 + 30 = 50 px
        // 4 列等距；首/末列外沿到箱边 37.5（原 27.5，各加 10）
        const colX = (c) => 1203.5 + c * 108.333;
        const ROW_Y = [501, 614, 727];   // 上两排各上移 5 / 10，末排上移 15
        const putLabel = (txt, x, y) => s.add(_text({
            x: x - 56, y: y - 46, width: 112, align: 'center', fontSize: 11.5, fill: '#12324a', text: txt,
        }));

        // 上两排：指示灯（文字在上）
        TG_LAMPS.forEach(([txt, color, dim, key, c, r]) => {
            const x = colX(c), y = ROW_Y[r];
            putLabel(txt, x, y);
            s.add(_circle({ x, y, radius: 30, fill: '#141618', stroke: '#000000', strokeWidth: 2 }));   // 黑色外框
            s.add(_circle({ x, y, radius: 24, fill: dim, stroke: '#2f3538', strokeWidth: 1 }));
            this._tgLamps.push({ node: null, x, y, color, dim, key });
        });

        // 第一排右端：试灯按钮（白色外框 + 深色帽）
        {
            const x = colX(3), y = ROW_Y[0];
            putLabel('试灯', x, y);
            s.add(_circle({ x, y, radius: 30, fill: '#d9dde0', stroke: '#9aa0a0', strokeWidth: 2 }));   // 仅白色外框
            s.add(_circle({ x, y, radius: 25, fill: '#3a3d40', stroke: '#1f2225', strokeWidth: 2 }));
        }

        // 末排左二：正转 / 倒转 操作按钮（白色外框 + 深绿帽）
        ['正转', '倒转'].forEach((txt, c) => {
            const x = colX(c), y = ROW_Y[2];
            putLabel(txt, x, y);
            s.add(_circle({ x, y, radius: 30, fill: '#d9dde0', stroke: '#9aa0a0', strokeWidth: 2 }));   // 仅白色外框
            s.add(_circle({ x, y, radius: 25, fill: '#0f7018', stroke: '#062a0b', strokeWidth: 2 }));   // 静态帽（不随按下变化）
        });

        // 末排右二：本地/遥控选择开关、加热断/通开关（白色外框 + 两档刻线 ±45°）
        [['本地', '遥控'], ['断', '通']].forEach(([l1, l2], i) => {
            const c = 2 + i, x = colX(c), y = ROW_Y[2];
            s.add(_text({ x: x - 68, y: y - 46, width: 66, align: 'center', fontSize: 11.5, fill: '#12324a', text: l1 }));
            s.add(_text({ x: x + 2, y: y - 46, width: 66, align: 'center', fontSize: 11.5, fill: '#12324a', text: l2 }));
            s.add(_circle({ x, y, radius: 30, fill: '#d9dde0', stroke: '#9aa0a0', strokeWidth: 2 }));
            s.add(_circle({ x, y, radius: 24, fill: '#1a1c1e', stroke: '#0a0c0d', strokeWidth: 2 }));
            s.add(_circle({ x, y, radius: 19, fill: '#2b2f33', stroke: '#7d8488', strokeWidth: 1.2 }));
            [-45, 45].forEach((deg) => {
                const a = (deg - 90) * Math.PI / 180;
                s.add(_line({
                    points: [x + Math.cos(a) * 21, y + Math.sin(a) * 21, x + Math.cos(a) * 27, y + Math.sin(a) * 27],
                    stroke: '#12324a', strokeWidth: 1.5,
                }));
            });
        });
    }

    _drawStatic() {
        const s = this._staticGroup;
        s.add(_rect({ x: 0, y: 0, width: W, height: H, fill: '#eceff0' }));
        this._drawLocalBoard(s);
        this._drawMatrix(s);
        this._drawSwitches(s);
        const right = new Konva.Group({ x: RX, y: 0, listening: false });
        s.add(right);
        this._drawGauges(right);
        this._drawTurningGear(right);
    }

    /**
     * 灯测试类按钮（自复位、按住亮松手灭）：
     *  · mousedown/touchstart → 点亮（保持）；mouseup/touchend/mouseleave → 熄灭；
     *    ★ 指针在按钮外松开时也能熄灭（舞台级 mouseup 兜底）；
     *  · 程序化 fire('click')（无真实指针事件 e.evt）→ 亮 1.5 s，供自动演示使用；
     *    ★ 真实点击（e.evt 存在）不再额外延时，松手即灭。
     */
    _bindMomentaryLamp(partId, prop) {
        const hit = this.getClickablePartNode(partId);
        if (!hit) return;
        const on = (e) => {
            if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
            this[prop] = true;
            this._redraw();
        };
        const off = () => {
            if (!this[prop]) return;
            this[prop] = false;
            this._redraw();
        };
        hit.on('mousedown touchstart', on);
        hit.on('mouseup touchend', off);
        hit.on('mouseleave', off);
        const stage = this.getStage ? this.getStage() : (this.sys && this.sys.stage);
        if (stage) stage.on('mouseup touchend', off);      // 指针移出按钮后在别处松开
        hit.on('click tap', (e) => {
            if (e && e.evt) return;                        // 真实点击：已由 mousedown/mouseup 处理
            this[prop] = true;
            this._redraw();
            setTimeout(() => { this[prop] = false; this._redraw(); }, 1500);
        });
    }

    // ═══════════════════════════════════════════════════════
    //  动态图形
    // ═══════════════════════════════════════════════════════

    _createDynamic() {
        const d = this._dynamicGroup;

        // 左列圆钮的指示灯
        this._btnLamp = {};
        LEFT_BTNS.map(([id, , y]) => [id, COL_LEFT, y]).forEach(([id, x, y]) => {
            const lamp = _circle({ x: x - 23, y: y - 23, radius: 7, fill: C_LAMP_OFF });
            d.add(lamp);
            this._btnLamp[id] = lamp;
        });

        // 车钟档位灯
        this._telLamp = TELEGRAPH.map((t, i) => {
            const lamp = _circle({ x: COL_TEL - 21, y: TEL_Y0 + i * TEL_STEP - 21, radius: 7, fill: C_LAMP_OFF });
            d.add(lamp);
            return lamp;
        });

        // 矩阵格子（动态层：亮灯底色 + 文字）
        MATRIX.forEach((row, r) => {
            row.forEach((cell, c) => {
                const x = MX_X0 + c * MX_PW, y = MX_Y0 + r * MX_PH, w = MX_W, h = MX_H;
                const rect = _rect({ x, y, width: w, height: h, fill: cell.dim, stroke: '#000000', strokeWidth: MX_LINE });
                d.add(rect);
                const txt = _text({ x: x + 2, y, width: w - 4, height: h, align: 'center', verticalAlign: 'middle', fontSize: 14, lineHeight: 1.12, fill: '#f0f0f0', text: cell.text });
                d.add(txt);
                this._cells[cell.key] = {
                    rect, txt, id: cell.id,
                    color: cell.color,      // 点亮色
                    dim: cell.dim,          // 不亮时的暗色
                    alarm: cell.alarm,      // 未确认时闪烁
                };
            });
        });

        // （AC 20：删除「冲车 / 自动 / 慢转」三档转换开关手柄）

        // EM STOP 外盖（合上时遮住按钮，点击才能打开）—— AC 20：在状态矩阵第 5 列、第 5 行
        this._emCoverOpen = false;
        this._emCover = new Konva.Group({ x: EMSTOP_CELL.x, y: EMSTOP_CELL.y, listening: false });
        // 金属盖板：不透明浅灰实心板 + 深色描边 + 内嵌框 + 四角螺钉 + 底部提手，遮盖感明显
        this._emCover.add(new Konva.Rect({
            width: MX_W, height: MX_H, cornerRadius: 6,
            fill: '#c6ccd0', stroke: '#3f464a', strokeWidth: 3, listening: false,
        }));
        this._emCover.add(new Konva.Rect({
            x: 5, y: 5, width: MX_W - 10, height: MX_H - 10, cornerRadius: 4,
            fill: '#b6bdc2', stroke: '#8d959a', strokeWidth: 1, listening: false,
        }));
        [[14, 14], [MX_W - 14, 14], [14, MX_H - 10], [MX_W - 14, MX_H - 10]].forEach(([sx, sy]) => {
            this._emCover.add(new Konva.Circle({ x: sx, y: sy, radius: 3.5, fill: '#7c848a', stroke: '#4a5155', strokeWidth: 1, listening: false }));
        });
        this._emCover.add(new Konva.Rect({ x: 23, y: MX_H - 10, width: 28, height: 8, cornerRadius: 3, fill: '#565d61', stroke: '#343a3e', strokeWidth: 1, listening: false }));
        this._emCover.add(_text({ x: 0, y: 22, width: MX_W, align: 'center', fontSize: 13, fontStyle: 'bold', fill: '#262b2e', text: '外盖' }));
        d.add(this._emCover);

        // EM STOP 红色按钮帽（无指示灯/高光）：
        // AC 20：EM STOP 已并入状态矩阵（第 5 列第 5 行），格子本身就是红色按钮面——
        // 按下时由矩阵格点亮为红色表示自锁状态，不再另画圆帽（否则会叠在格子文字“EM STOP”上）。

        // （AC 20：删除机旁调速旋钮大表盘指针）

        // ── 机旁应急操纵台动态件 ──
        this._createConsoleDynamic(d);

        // 三只仪表指针 + 数值
        // 右侧整块动态节点放进偏移组（与静态层同步左移）
        const rd = new Konva.Group({ x: RX, y: 0, listening: false });
        d.add(rd);

        // 表盘指针圆心 = (x + W/2, GAUGE_Y + H - 34)；动态数值在白色数字框内水平居中
        const gy = GAUGE_Y + GAUGE_H - 64;
        const gv = (x, t) => _text({
            x: x + (GAUGE_W - 74) / 2, y: GAUGE_Y + 131, width: 74, align: 'center',
            fontSize: 13, fontStyle: 'bold', fill: '#12324a', text: t,
        });
        this._gauges.air = { needle: this._mkNeedle(1110, gy, 54, 3.5, rd), value: gv(1017, '28') };
        this._gauges.rpm = { needle: this._mkNeedle(1300, gy, 54, 3.5, rd), value: gv(1207, '68.0') };
        this._gauges.hyd = { needle: this._mkNeedle(1490, gy, 54, 3.5, rd), value: gv(1397, '280') };
        rd.add(this._gauges.air.value, this._gauges.rpm.value, this._gauges.hyd.value);

        // 盘车机指示灯（动态）
        this._tgLamps.forEach((l) => {
            const node = _circle({ x: l.x, y: l.y, radius: 24, fill: l.dim || '#1a1c1e' });
            rd.add(node);
            l.node = node;
        });

        // 控制箱：电源开关旋钮指针（ON 指左上 / OFF 指左下）
        this._tgPowerOn = true;
        // 电流表动态读数（居中于读数框，字号 14）
        this._gauges.amp = {
            needle: this._mkNeedle(1464.5, 367, 40, 2.5, rd),
            value: _text({ x: 1435.5, y: 287 + 118 - 27, width: 58, align: 'center', fontSize: 14, fontStyle: 'bold', fill: '#12324a', text: '0' }),
        };
        rd.add(this._gauges.amp.value);

        // 遥控盒电源按钮芯（随电源通断）
        this._tgRemotePower = _circle({ x: 1066, y: 345, radius: 24, fill: '#f2f2f2', stroke: '#7a5f10', strokeWidth: 1 });
        rd.add(this._tgRemotePower);

        // 遥控盒 正转 / 倒转 带灯按钮的灯芯
        this._tgRemoteJog = [
            _circle({ x: 1066, y: 501, radius: 25, fill: '#111111', stroke: '#7a5f10', strokeWidth: 1 }),
            _circle({ x: 1066, y: 614, radius: 25, fill: '#111111', stroke: '#7a5f10', strokeWidth: 1 }),
        ];
        this._tgRemoteJog.forEach((n) => rd.add(n));

        this._tgPowerPtr = new Konva.Group({ x: 1251, y: 339, rotation: 0, listening: false });
        this._tgPowerPtr.add(new Konva.Line({ points: [0, 0, -24, -22], stroke: '#e9eef0', strokeWidth: 9, lineCap: 'round', listening: false }));
        rd.add(this._tgPowerPtr);

        // 矩阵第 3 行：本地/遥控选择开关、加热器通断开关（白色指示条 -> 左/右）
        this._tgSelLocal = (String(this.model && this.model.turningGearMode || 'REMOTE') === 'LOCAL');
        this._tgHeaterOn = true;
        this._tgSwitchPtr = [1420.2, 1528.5].map((x) => {
            const g = new Konva.Group({ x, y: 727, rotation: 0, listening: false });
            g.add(new Konva.Line({ points: [0, 0, 0, -16], stroke: '#e9eef0', strokeWidth: 6, lineCap: 'round', listening: false }));
            rd.add(g);
            return g;
        });
    }

    /** 机旁应急操纵台：手柄 / 手轮 / 拉杆等动态件（静态台体见 _drawConsole()） */
    _createConsoleDynamic(d) {
        const mkLever = (x, y, len, col) => {
            const g = new Konva.Group({ x, y, rotation: -45, listening: false });
            g.add(new Konva.Line({ points: [0, 0, 0, -len], stroke: col, strokeWidth: 7, lineCap: 'round', listening: false }));
            g.add(new Konva.Circle({ x: 0, y: -len, radius: 5, fill: col, listening: false }));
            g.add(new Konva.Circle({ x: 0, y: 0, radius: 6, fill: '#20242a', stroke: '#0f1112', strokeWidth: 1, listening: false }));
            d.add(g);
            return g;
        };
        // 105 换向阀 / 100 操作部位转换阀 手柄
        this._lcLever105 = mkLever(CS.c105, CS.y + 50, 30, '#f2f2f2');
        this._lcLever100 = mkLever(CS.c100, CS.y + 50, 30, '#f2c14e');

        // B 油门调节手轮（整体旋转 = 油量）
        this._lcB = new Konva.Group({ x: CS.x + 56, y: CS.y + 250, rotation: -135, listening: false });
        this._lcB.add(new Konva.Line({ points: [0, 0, 0, -30], stroke: '#d0232c', strokeWidth: 6, lineCap: 'round', listening: false }));
        this._lcB.add(new Konva.Circle({ x: 0, y: -30, radius: 5, fill: '#d0232c', listening: false }));
        d.add(this._lcB);

        // P 压紧手轮（压紧时十字手柄转一个角度、手轮略下沉）
        // P 压紧手轮：只有一根短指示条（可拖动旋转），默认右下 135°
        this._lcP = new Konva.Group({ x: P_CX, y: P_CY, rotation: 135, listening: false });
        this._lcP.add(new Konva.Line({ points: [0, 0, 0, -30], stroke: '#1f6f43', strokeWidth: 6, lineCap: 'round', listening: false }));
        this._lcP.add(new Konva.Circle({ x: 0, y: -30, radius: 5, fill: '#1f6f43', listening: false }));
        d.add(this._lcP);

        // A 锁紧手柄
        this._lcA = new Konva.Group({ x: CS.x + 64, y: CS.y + 180, rotation: 45, listening: false });
        this._lcA.add(new Konva.Line({ points: [0, 0, 0, -34], stroke: '#2f7fd8', strokeWidth: 8, lineCap: 'round', listening: false }));
        this._lcA.add(new Konva.Circle({ x: 0, y: -34, radius: 6, fill: '#2f7fd8', stroke: '#0f3f7a', strokeWidth: 1.2, listening: false }));
        d.add(this._lcA);

        // 锁定臂（Blocking Arm）
        this._lcArm = new Konva.Group({ x: CS.x + 320, y: CS.y + 180, rotation: 45, listening: false });
        this._lcArm.add(new Konva.Line({ points: [0, 0, 0, -34], stroke: '#ffb300', strokeWidth: 8, lineCap: 'round', listening: false }));
        this._lcArm.add(new Konva.Circle({ x: 0, y: -34, radius: 6, fill: '#ffb300', stroke: '#7a5200', strokeWidth: 1.2, listening: false }));
        d.add(this._lcArm);

        // 油门拉杆 + 端部夹头
        this._lcRod = new Konva.Line({
            points: [CS.x + 107, CS.y + 250, CS.x + 296, CS.y + 250], stroke: '#1f6f43', strokeWidth: 8, lineCap: 'round', listening: false,
        });
        d.add(this._lcRod);
        // 油门拉杆左右对称的小矩形块（两端接头）
        this._lcRodCapL = new Konva.Rect({ x: CS.x + 100, y: CS.y + 242, width: 14, height: 16, fill: '#4d6a6c', stroke: '#2f4345', strokeWidth: 1, listening: false });
        this._lcRodCapR = new Konva.Rect({ x: CS.x + 289, y: CS.y + 242, width: 14, height: 16, fill: '#4d6a6c', stroke: '#2f4345', strokeWidth: 1, listening: false });
        d.add(this._lcRodCapL, this._lcRodCapR);

        // 油门开度滑块（沿拉杆中部的导轨上下移动，0 % 在下 / 100 % 在上）
        this._lcSlide = new Konva.Rect({
            x: P_CX - 5.5, y: CS.y + 343, width: 11, height: 10, cornerRadius: 2.5,
            fill: '#2f7fd8', stroke: '#0f3f7a', strokeWidth: 1.2, listening: false,
        });
        d.add(this._lcSlide);

        // 电动执行器状态灯 / 102 停车阀按钮芯 / 101 起动阀按钮芯
        this._lcActLamp = new Konva.Circle({ x: CS.x + 344, y: CS.y + 250, radius: 8, fill: '#8d9498', stroke: '#20242a', strokeWidth: 1.2, listening: false });
        d.add(this._lcActLamp);
        this._lcStop = new Konva.Circle({ x: CS.c102, y: CS.y + 50, radius: 20, fill: '#8a1418', stroke: '#4e0b0f', strokeWidth: 1.5, listening: false });
        d.add(this._lcStop);
        this._lcStart = new Konva.Circle({ x: CS.c101, y: CS.y + 50, radius: 20, fill: '#14702e', stroke: '#0a3d1a', strokeWidth: 1.5, listening: false });
        d.add(this._lcStart);

        // 状态文字
        this._lcFuelTxt = _text({ x: CS.x + 186, y: CS.y + 316, width: 160, align: 'center', fontSize: 15, fontStyle: 'bold', fill: '#12324a', text: '油量 0 %' });
        d.add(this._lcFuelTxt);
    }

    /** 机旁应急操纵台每帧刷新 */
    _tickConsole(M) {
        const lm = M.localMan || {};
        const local = !!(M.isLocalManual && M.isLocalManual());
        const fuel = Math.max(0, Math.min(100, Number(lm.fuel) || 0));

        // 100 / 105 手柄角度：左上 45°（−45）/ 正上 0° / 右上 45°（+45）
        //  105（三档）：左上 = 正车、正上 = 停止（不标注）、右上 = 倒车
        //  100（两档）：左上 = 机旁（Emergency）、右上 = 遥控（Normal）
        if (this._lcLever100) this._lcLever100.rotation(local ? -45 : 45);
        if (this._lcLever105) {
            this._lcLever105.rotation(lm.dir === 'ASTERN' ? 45 : -45);   // 两档：倒车 +45 / 正车 −45
        }
        // B 手轮：0…100 % → −135°…+135°
        if (this._lcB) {
            // 手轮指针按自身角度画（手轮未接拉杆时可空转，但开度不变）
            const bDeg = (typeof lm.bAngle === 'number') ? lm.bAngle : (-135 + (fuel / 100) * 270);
            this._lcB.rotation(bDeg);
            this._lcBAngle = bDeg;                      // 与拖动时的角度记录保持同步
        }
        // P 压紧手轮
        if (this._lcP) this._lcP.rotation((typeof lm.pAngle === 'number') ? lm.pAngle : 135);
        // A 锁紧手柄（松开 = 右倾 40°）
        if (this._lcA) this._lcA.rotation(lm.lockA ? -45 : 45);   // 松开（自由）= 左 45°；锁紧 = 右 45°
        // 锁定臂（Remote / Emergency）
        if (this._lcArm) this._lcArm.rotation(lm.arm === 'EMERGENCY' ? -45 : 45);   // 应急 = 左 45°；遥控 = 右 45°

        // 油门拉杆：红色 = 手轮 B 直接拉动；绿色 = 调速器/电动执行器驱动
        const link = M.fuelLinkSource ? M.fuelLinkSource() : 'GOVERNOR';
        const hand = (link === 'HANDBWHEEL');
        const rodShift = (typeof M.localRodOffset === 'function') ? M.localRodOffset() : 0;
        if (this._lcRod) {
            this._lcRod.stroke(hand ? '#d0232c' : (link === 'NONE' ? '#8d9498' : '#1f6f43'));
            this._lcRod.points([CS.x + 107 + rodShift, CS.y + 250, CS.x + 296 + rodShift, CS.y + 250]);
        }
        if (this._lcRodCapL) this._lcRodCapL.x(CS.x + 100 + rodShift);
        if (this._lcRodCapR) this._lcRodCapR.x(CS.x + 289 + rodShift);
        // 电动执行器灯：只有拉杆回到执行器端（GOVERNOR）才亮绿，手轮 B 接手或中途都灭
        if (this._lcActLamp) this._lcActLamp.fill(link === 'GOVERNOR' ? '#46ff7d' : '#4e1111');

        // 102 停车阀（按下 = 上位通，停油）/ 101 起动阀（按下 = 起动中）
        //  视觉约定：**默认（弹出）= 暗色**；**按下 = 亮色**（102 亮红 / 101 亮绿）并下沉
        if (this._lcStop) {
            const pressed = !!lm.stop;
            this._lcStop.y(CS.y + (pressed ? 55 : 50));
            this._lcStop.radius(pressed ? 19 : 20);
            this._lcStop.fill(pressed ? '#ff2d2d' : '#8a1418');
            this._lcStop.stroke(pressed ? '#ffb3b3' : '#4e0b0f');
        }
        if (this._lcStart) {
            // 101 起动阀：本地按住 / 主机起动中 / **气动页双击锁定**（localMan.startHeld）都显示为按下
            const on = !!this._lcStartHeld || !!M.starting || !!(M.localMan && M.localMan.startHeld);
            this._lcStart.y(CS.y + (on ? 55 : 50));
            this._lcStart.radius(on ? 19 : 20);
            this._lcStart.fill(on ? '#3cff66' : '#14702e');
            this._lcStart.stroke(on ? '#c8ffd8' : '#0a3d1a');
        }

        // 油门开度滑块（跟随手轮 B 的油量，0 % 在下、100 % 在上）
        if (this._lcSlide) {
            const y0 = CS.y + 295, y1 = CS.y + 348;
            this._lcSlide.y(y1 - (fuel / 100) * (y1 - y0) - 5);
        }

        // 状态文字
        if (this._lcFuelTxt) this._lcFuelTxt.text(`油门开度 ${fuel.toFixed(0)} %`);
    }

    _mkNeedle(cx, cy, R, w, parent) {
        const g = new Konva.Group({ x: cx, y: cy, rotation: 180, listening: false });
        g.add(new Konva.Line({ points: [0, 0, R, 0], stroke: '#20242a', strokeWidth: w + 1.5, lineCap: 'round', listening: false }));
        g.add(new Konva.Circle({ x: 0, y: 0, radius: 4, fill: '#20242a', listening: false }));
        (parent || this._dynamicGroup).add(g);
        return g;
    }

    // ═══════════════════════════════════════════════════════
    //  交互
    // ═══════════════════════════════════════════════════════

    _bindInteraction() {
        const M = this.model;
        const mk = (id, x, y, w, h, onClick) => {
            const hit = this.addClickablePart(id, x, y, w, h);
            if (onClick) hit.on('click tap', (e) => { e.cancelBubble = true; onClick(); this._redraw(); });
            return hit;
        };

        // 左列圆钮
        const tap = {
            // 副车钟（工况）由驾驶台/集控室两步回令切换，机旁只显示、不参与
            'mode-atsea': null,
            'mode-standby': null,
            'mode-fwe': null,
            'pos-bridge': () => this._setPos(CONTROL_POS.BRIDGE),
            'pos-ecr': () => this._setPos(CONTROL_POS.ECR),
            'pos-local': () => this._setPos(CONTROL_POS.LOCAL),
            'wrong-way': () => { },
            'lamp-test': null,
            'spare-1': () => { },
        };
        LEFT_BTNS.forEach(([id, , y]) => mk(id, COL_LEFT - 33, y - 33, 66, 66, tap[id]));

        // 左列 Lamp Test 圆钮：按住（mousedown）保持灯亮，松手（mouseup）灯灭
        this._bindMomentaryLamp('lamp-test', '_ltBoard');

        // 中部「试灯」按钮（矩阵第 5 列第 4 行）：只控制矩阵内的指示灯
        this.addClickablePart('test-lamp', LAMP_CELL.x, LAMP_CELL.y, MX_W, MX_H);
        this._bindMomentaryLamp('test-lamp', '_ltPanel');


        // 车钟档位
        TELEGRAPH.forEach((t, i) => {
            mk(`tel-${i}`, COL_TEL - 29, TEL_Y0 + i * TEL_STEP - 29, 58, 58, () => {
                // 应急操纵（100 在 Emergency）：机旁指令由 102 / 101 / 105 / 手轮 B 给出，车钟只作显示
                if (M.isLocalManual && M.isLocalManual()) {
                    this._tip(`应急操纵中：车令由机旁操纵台给出（102 停车 / 101 起动 / 105 换向 / 手轮 B 调速），车钟仅显示`);
                    return;
                }
                // 任何时候都能按：只对机旁车令（不动调速手柄）；控制权在机旁时才改变主机给定
                M.setLeverById(t.id, CONTROL_POS.LOCAL, true);
                this._tip(M.controlPos === CONTROL_POS.LOCAL
                    ? `机旁车令对到：${t.label}`
                    : `机旁车令预置：${t.label}（控制权不在机旁，仅作请求）`);
            });
        });

        // 矩阵格：可操作的按语义绑定
        const cellAt = (id) => {
            let out = null;
            MATRIX.forEach((row, r, ) => row.forEach((c, ci) => { if (c.id === id) out = { x: MX_X0 + ci * MX_PW, y: MX_Y0 + r * MX_PH }; }));
            return out;
        };
        const mkCell = (id, onClick) => {
            const p = cellAt(id);
            if (p) mk(id, p.x, p.y, MX_PW, MX_PH, onClick);
        };
        mkCell('mx-local', () => this._setPos(CONTROL_POS.LOCAL));
        // 带灯按钮：降速取消 = Cancel SLD；停车取消 = Cancel SHD；负荷限制增高 = Cancel Limits
        mkCell('mx-sld-cancel', () => {
            const on = !M.cancelSLD;
            if (on) {
                M.setManualSlowDown(false);            // 点降速取消：手动降速请求灯熄灭
                this._sldActHeld = false;              // 降速激活不会自动触发，需再次请求
            }
            M.setCancel('SLD', on, CONTROL_POS.LOCAL);
            M.setCancelAlarm('sld', M.cancelSLD);
            this._tip(on ? '降速取消（Cancel SLD）：越控自动减速' : '取消越控：恢复自动减速');
        });
        mkCell('mx-sd-cancel', () => {
            const on = !M.cancelSHD;
            M.setCancel('SHD', on, CONTROL_POS.LOCAL);
            M.setCancelAlarm('shd', M.cancelSHD);
            this._tip(on ? '停车取消（Cancel SHD）：越控自动停车' : '取消越控：恢复自动停车');
        });
        mkCell('mx-ecr', () => this._setPos(CONTROL_POS.ECR));
        mkCell('mx-bridge', () => this._setPos(CONTROL_POS.BRIDGE));
        mkCell('mx-force', () => { M.forceTakeControl(); this._tip('控制权强制获取：机旁接管'); });
        // 手动降速请求：与自动减速同一套动作（置 slowDown、减速到 40 rpm、报警栏两行）
        mkCell('mx-sld-req', () => {
            M.setManualSlowDown(!M.slowDownReq);
            this._sldActHeld = true;                   // 再次触发后「降速激活」才亮
            this._tip(M.slowDownReq ? '手动降速请求' : '手动降速请求已撤销');
        });
        mkCell('mx-sld-act', () => this._tip('降速激活（自动减速动作中）'));
        mkCell('mx-sld-reset', () => {
            M.setManualSlowDown(false);
            M.slowDown = false;                        // 复位：解除减速锁存
            M.sldAwaitReset = false;
            this._tip('降速复位');
        });
        mkCell('mx-sd-act', () => this._tip('停车激活（自动停车动作中）'));

        mkCell('mx-blower-run', () => this._tip('辅助鼓风机运行中'));
        mkCell('mx-blower-alarm', () => this._tip('辅助鼓风机报警'));
        mkCell('mx-turn-out', null);          // 纯指示灯：盘车机脱开/合上在气动操纵系统里操作
        mkCell('mx-air-dist', () => this._tip('空气分配器在工作位'));
        mkCell('mx-main-valve', () => this._tip('主起动阀在工作位'));
        mkCell('mx-not-ready', () => this._tip('主机备车未完成'));
        mkCell('mx-lim-act', null);            // 纯指示灯：只显示负荷限制是否激活，按下无效
        mkCell('mx-lim-up', () => {
            const on = !M.cancelLimits;
            M.setCancel('LIM', on, CONTROL_POS.LOCAL);
            M.setCancelAlarm('lim', M.cancelLimits);
            this._tip(on ? '负荷限制增高（Cancel Limits）：取消各项限制' : '恢复限制');
        });
        mkCell('mx-start-block', () => this._tip('起动阻塞：盘车机/空气分配器/主起动阀不在位'));
        mkCell('mx-start-fail', () => this._tip('起动失败'));
        // 第 5 列：3 个备用按钮（预留，按下仅提示）
        mkCell('mx-spare-1', () => this._tip('备用按钮 1（预留）'));
        mkCell('mx-spare-2', () => this._tip('备用按钮 2（预留）'));
        mkCell('mx-spare-3', () => this._tip('备用按钮 3（预留）'));

        // EM STOP（矩阵第 5 列第 5 行）：合上外盖时不可操作，先点外盖打开
        mk('em-stop', EMSTOP_CELL.x, EMSTOP_CELL.y, MX_W, MX_H, () => {
            if (!this._emCoverOpen) { this._tip('请先打开 EM STOP 外盖'); return; }
            M.emStopCoverOpen = true;                  // 与组件外盖同步，交给模型的自锁逻辑
            const latched = M.pressEmStop('LOCAL');    // 按一次 → 机旁紧急停车并保持（记录 LOCAL 开关动作）
            this._tip(latched ? '机旁紧急停车：燃油切断，主机停车（按钮自锁）' : '按钮已弹出：报警保持，控制权面板车钟拉回 STOP 才复位');
        });
        const emCoverHit = this.addClickablePart('em-stop-cover', EMSTOP_CELL.x, EMSTOP_CELL.y, MX_W, MX_H);
        const placeCover = () => {
            // 合上：盖板盖住按钮；打开：**立在按钮左边缘旁边**（侧视薄板 712…730），再点一次盖回
            const open = this._emCoverOpen;
            const hitGroup = emCoverHit.getParent();
            const bgRect = hitGroup && hitGroup.getChildren()[0];
            // 打开时盖板立在格子左侧（不遮住格内「EM STOP」文字）
            const ox = open ? EMSTOP_CELL.x - 18 : EMSTOP_CELL.x;
            if (hitGroup) { hitGroup.x(ox); hitGroup.y(EMSTOP_CELL.y); }
            const hw = open ? 18 : MX_W;
            emCoverHit.width(hw);
            if (bgRect) bgRect.width(hw);
            if (this._parts && this._parts['em-stop-cover']) {
                this._parts['em-stop-cover'].x = ox;
                this._parts['em-stop-cover'].y = EMSTOP_CELL.y;
                this._parts['em-stop-cover'].w = hw;
                this._parts['em-stop-cover'].h = MX_H;
            }
            if (this._emCover) {
                this._emCover.x(ox);
                this._emCover.y(EMSTOP_CELL.y);
                this._emCover.rotation(0);
                this._emCover.scaleX(open ? 0.18 : 1);     // 立起来的盖板：侧视为窄条
                this._emCover.visible(true);
                const t = this._emCover.find('Text')[0];
                if (t) t.visible(!open);                    // 背面无文字
            }
        };
        emCoverHit.on('click tap', (e) => {
            e.cancelBubble = true;
            this._emCoverOpen = !this._emCoverOpen;
            placeCover();
            this._tip(this._emCoverOpen ? 'EM STOP 外盖已打开' : 'EM STOP 外盖已合上');
            this._redraw();
        });
        this._placeEmCover = placeCover;

        // （AC 20：删除冲车 / 自动 / 慢转三档转换开关与机旁调速旋钮）

        // ── 机旁应急操纵台 ──
        const LM = () => (M.localMan || {});
        // 102 停车阀：按下即停油并保持（无复位弹簧，101 按下才复位）
        // 102 停车阀（自锁）：动作无条件 —— 任何控制位置都能按下并保持；机旁时才真正停油
        mk('lc-102', CS.c102 - 20, CS.y + 30, 40, 40, () => {
            M.pressStopValve102();
            this._redraw();
        });
        // 101 起动阀：弹簧复位；同时使 102 复位
        // 101 起动阀（自复位）：按住才动作 —— 按下即起动、亮绿并陷下；松手/移出立即复位
        const startHit = mk('lc-101', CS.c101 - 20, CS.y + 30, 40, 40, null);
        this._lcStartHeld = false;
        const startDown = (e) => {
            if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
            this._lcStartHeld = true;
            const r = M.pressStartValve101();
            if (r === 'blocked-dir') {
                this._tip('不能起动：换向阀 105 在停止档，先选正车或倒车');
            } else if (r === 'blocked') {
                this._tip('不能起动：100 未转到「机旁」，或主机安保停车 / 未备车');
            } else {
                this._tip('起动阀 101 按住：起动空气转车、102 停车阀复位（松手即复位）');
            }
            this._redraw();
        };
        const startUp = () => {
            if (!this._lcStartHeld) return;
            this._lcStartHeld = false;
            if (M.releaseStartValve101) M.releaseStartValve101();
            this._redraw();
        };
        startHit.on('mousedown touchstart', startDown);
        startHit.on('mouseup touchend mouseleave', startUp);
        startHit.on('click tap', (e) => {
            if (e && e.evt) return;                 // 真实点击已由 mousedown/mouseup 处理
            this._lcStartHeld = true;               // 程序化点击：按住 1 s 供自动演示
            M.pressStartValve101();
            this._redraw();
            setTimeout(() => startUp(), 1000);
        });
        // 105 手动换向阀（两档：正车 / 倒车）：点左半 → 正车、点右半 → 倒车
        //  手柄操作**无条件**（遥控位也能拨，只是不影响系统）
        const rev105Hit = this.addClickablePart('lc-105', CS.c105 - 28, CS.y + 22, 56, 56);
        rev105Hit.on('click tap', (e) => {
            if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
            const stage0 = this.sys && this.sys.stage;
            const ptr = stage0 && stage0.getPointerPosition ? stage0.getPointerPosition() : null;
            let next;
            if (ptr) {
                const lo = this.group.getAbsoluteTransform().copy().invert().point(ptr);
                next = lo.x >= CS.c105 ? 'ASTERN' : 'AHEAD';   // 右半 → 倒车；左半 → 正车
            } else {
                next = (M.localMan.dir === 'ASTERN') ? 'AHEAD' : 'ASTERN';   // 程序化点击：两档切换
            }
            M.setReversing105(next);
            this._redraw();
        });
        // 100 操作部位转换阀：Normal ⇄ Emergency
        mk('lc-100', CS.c100 - 28, CS.y + 22, 56, 56, () => {
            const mode = M.toggleLocalChangeover();
            if (mode === 'EMERGENCY') {
                const lm = LM();
                const warn = !(lm.arm === 'EMERGENCY' && lm.impact)
                    ? '（锁定臂未置 Emergency 或 P 未压紧：手轮 B 尚未接到油门拉杆）' : '';
                this._tip(`100 转换阀 → Emergency：机旁气源接通、遥控气路切断，改用机旁器具操车${warn}`);
            } else {
                this._tip('100 转换阀 → Normal：恢复遥控操纵（集控室 / 驾驶台）');
            }
            this._redraw();
        });
        // A 锁紧手柄：松开后手轮 B 才自由
        mk('lc-a', CS.x + 16, CS.y + 140, 96, 80, () => {
            const free = M.toggleLockHandleA();
            this._tip(free ? 'A 锁紧手柄：逆时针松开，油门调节手轮 B 自由' : 'A 锁紧手柄：锁紧手轮 B');
            this._redraw();
        });
        // 锁定臂：Remote ⇄ Emergency
        mk('lc-arm', CS.x + 272, CS.y + 140, 96, 80, () => {
            const arm = M.toggleBlockingArm();
            this._tip(arm === 'EMERGENCY' ? '锁定臂：Emergency 位（应急操纵）' : '锁定臂：Remote 位（调速器遥控）');
            this._redraw();
        });
        // P 压紧手轮：压紧 → 油门拉杆脱离调速器、接到手轮 B
        // P 压紧手轮：拖动旋转（点击/拖动的事件在下面「P 压紧手轮」块里绑定）
        mk('lc-p', P_CX - 38, P_CY - 38, 76, 76, null);
        // 油门拉杆 / 电动执行器：仅作状态说明
        mk('lc-actuator', CS.x + 300, CS.y + 224, 88, 52, () => {
            const lk = M.fuelLinkSource();
            this._tip(lk === 'HANDBWHEEL' ? '电动执行器：已与油门拉杆脱开（机旁手轮 B 接手）'
                : '电动执行器：正在驱动油门拉杆（调速器遥控）');
        });
        mk('lc-rod', CS.x + 92, CS.y + 242, 204, 18, () => {
            const lk = M.fuelLinkSource();
            this._tip(lk === 'HANDBWHEEL' ? '油门拉杆：由手轮 B 经离合器直接拉动（机旁给油量）'
                : '油门拉杆：由调速器 / 电动执行器驱动');
        });

        // B 油门调节手轮：按住手轮拖动（0~100 % 油量）
        //  · 角度范围 −135°…+135°（0° 正上）；**下方死角不能越过**：指针落在 ±135° 之外、
        //    或一步跳变超过 90°（相当于从右上跨到左上）时一律挡住，只能回调。
        const lcBHit = this.addClickablePart('lc-b', CS.x + 18, CS.y + 212, 76, 76);
        this._lcBAngle = -135;
        this._applyFuelWheel = () => {
            const st = this.sys && this.sys.stage;
            const ptr = st && st.getPointerPosition ? st.getPointerPosition() : null;
            if (!ptr) return;
            if (!M.localMan.lockA) {                                 // A 未松开：手轮被锁住
                this._tip('手轮 B 被锁紧：先逆时针松开锁定手柄 A');
                return;
            }
            const lo = this.group.getAbsoluteTransform().copy().invert().point(ptr);
            const dx = lo.x - (CS.x + 56), dy = lo.y - (CS.y + 250);
            const deg = Math.atan2(dx, -dy) * 180 / Math.PI;         // 0 = 正上
            if (Math.abs(deg) > 135) return;                         // 下方死角：挡住
            if (Math.abs(deg - this._lcBAngle) > 90) return;         // 禁止跨死角跳变
            this._lcBAngle = deg;
            M.setFuelWheelAngle(deg);        // 只有接着拉杆时才会改变油门开度
            this._redraw();
        };
        this._lcBDrag = false;
        lcBHit.on('mousedown touchstart', (e) => {
            e.cancelBubble = true;
            if (!M.localMan.lockA) { this._tip('手轮 B 被锁紧：先逆时针松开锁定手柄 A'); return; }
            this._lcBDrag = true;
            if (this.group.draggable) this.group.draggable(false);  // 拖手轮时不要拖动整块面板
            this._applyFuelWheel();
        });
        lcBHit.on('click tap', (e) => {
            if (e && e.evt) return;                                  // 真实点击由拖动处理
            if (!M.localMan.lockA) { this._tip('手轮 B 被锁紧：先逆时针松开锁定手柄 A'); return; }
            M.setFuelHandwheel(Math.min(100, (M.localMan.fuel || 0) + 10));   // 程序化点击：+10 %
            this._redraw();
        });
        const stage = this.sys && this.sys.stage;
        if (stage) {
            stage.on('mousemove touchmove', () => { if (this._lcBDrag) { this._applyFuelWheel(); } });
            stage.on('mouseup touchend', () => {
                if (!this._lcBDrag) return;
                this._lcBDrag = false;
                if (this.group.draggable) this.group.draggable(true);
            });
        }

        // P 压紧手轮：同样只有短指示条，可拖动旋转（默认右下 135°，可逆时针拉到左下 135°）
        const lcPHit = this.getClickablePartNode('lc-p');
        this._applyImpactWheel = () => {
            const st = this.sys && this.sys.stage;
            const ptr = st && st.getPointerPosition ? st.getPointerPosition() : null;
            if (!ptr) return;
            const lo = this.group.getAbsoluteTransform().copy().invert().point(ptr);
            const dx = lo.x - P_CX, dy = lo.y - P_CY;
            const deg = Math.atan2(dx, -dy) * 180 / Math.PI;         // 0 = 正上
            if (Math.abs(deg) > 135) return;                         // 下方死角：挡住
            const cur = (typeof M.localMan.pAngle === 'number') ? M.localMan.pAngle : 135;
            if (Math.abs(deg - cur) > 90) return;                    // 禁止跨死角跳变
            M.setImpactAngle(deg);
            this._redraw();
        };
        this._lcPDrag = false;
        if (lcPHit) {
            lcPHit.on('mousedown touchstart', (e) => {
                if (e && e.cancelBubble !== undefined) e.cancelBubble = true;
                this._lcPDrag = true;
                if (this.group.draggable) this.group.draggable(false);
                this._applyImpactWheel();
            });
            lcPHit.on('click tap', (e) => {
                if (e && e.evt) return;                              // 真实点击由拖动处理
                // 程序化点击：在右下 135°（松开）与左下 135°（压紧）之间切换
                const cur = (typeof M.localMan.pAngle === 'number') ? M.localMan.pAngle : 135;
                M.setImpactAngle(cur > 0 ? -135 : 135);
                this._redraw();
            });
        }
        if (stage) {
            stage.on('mousemove touchmove', () => { if (this._lcPDrag) { this._applyImpactWheel(); } });
            stage.on('mouseup touchend', () => {
                if (!this._lcPDrag) return;
                this._lcPDrag = false;
                if (this.group.draggable) this.group.draggable(true);
            });
        }

        // 遥控盒
        // 遥控盒「电源」：常亮指示（不动作，也不影响盘车机脱开/合上）
        mk('tg-power', 1036 + RX, 315, 60, 60, null);
        // 遥控盒 正转 / 倒转：带灯按钮，按住点动、松手熄灭
        const jogRemote = (id, dir, name, y) => {
            const hit = this.addClickablePart(id, 1036 + RX, y, 60, 60);
            hit.on('mousedown touchstart', (e) => {
                e.cancelBubble = true;
                if (!M.turningGearPower) { this._tip('盘车机电源未接通'); return; }
                if (M.turningGearMode !== 'REMOTE') { this._tip('控制方式为「本地」：遥控盒按钮不起作用'); return; }
                M.setTurningGearJog(dir, 'REMOTE');
                this._tip(`遥控盒：盘车机${name}（点动，松手停止）`);
                this._redraw();
            });
            const stop = () => { if (M.turningGearJog) { M.setTurningGearJog(0); this._redraw(); } };
            hit.on('mouseup touchend mouseleave', stop);
            const stg = this.sys && this.sys.stage;
            if (stg) stg.on('mouseup touchend', stop);
            hit.on('click tap', (e) => {
                if (e && e.evt) return;
                if (!M.turningGearPower) return;
                if (M.turningGearMode !== 'REMOTE') { this._tip('控制方式为「本地」：遥控盒按钮不起作用'); return; }
                M.setTurningGearJog(dir, 'REMOTE');
                setTimeout(() => { M.setTurningGearJog(0); this._redraw(); }, 1000);
            });
        };
        jogRemote('tg-fwd', 1, '正转', 471);
        jogRemote('tg-rev', -1, '倒转', 584);
        // 控制箱电源开关旋钮：ON ⇄ OFF（只控制电源）
        mk('tg-power-knob', 1209 + RX, 301, 88, 92, () => {
            const on = M.toggleTurningGearPower();
            this._tgPowerOn = on;
            this._tip(on ? '盘车机控制箱电源：ON' : '盘车机控制箱电源：OFF');
        });

        // 正转 / 倒转 点动按钮：按下并保持才接通电机，松手立即停机
        this._bindJog = (id, dir, name, x, y, w) => {
            const hit = this.addClickablePart(id, x, y, w || 60, w || 60);
            hit.on('mousedown touchstart', (e) => {
                e.cancelBubble = true;
                if (!M.turningGearPower) { this._tip('盘车机控制箱电源未接通'); return; }
                if (M.turningGearMode !== 'LOCAL') { this._tip('控制方式为「遥控」：控制箱按钮不起作用'); return; }
                M.setTurningGearJog(dir, 'LOCAL');
                this._tip(`盘车机${name}（点动，松手停止）`);
                this._redraw();
            });
            const stop = () => { if (M.turningGearJog) { M.setTurningGearJog(0); this._redraw(); } };
            hit.on('mouseup touchend mouseleave', stop);
            const stage0 = this.sys && this.sys.stage;
            if (stage0) stage0.on('mouseup touchend', stop);
            hit.on('click tap', (e) => {       // 程序化点击：点动 1 s
                if (e && e.evt) return;
                if (!M.turningGearPower) return;
                if (M.turningGearMode !== 'LOCAL') { this._tip('控制方式为「遥控」：控制箱按钮不起作用'); return; }
                M.setTurningGearJog(dir, 'LOCAL');
                setTimeout(() => { M.setTurningGearJog(0); this._redraw(); }, 1000);
            });
        };
        // 试灯按钮（按住 → 控制箱所有指示灯点亮，松手还原）；必须先注册热区再绑定
        this.addClickablePart('tg-lamp-test', 1498 + RX, 471, 60, 60);
        this._bindMomentaryLamp('tg-lamp-test', '_tgLampTest');
        // 控制箱末排：正转 / 倒转（点动，指示由上一排指示灯显示）
        this._bindJog('tg-jog-fwd', 1, '正转', 1173 + RX, 697);
        this._bindJog('tg-jog-rev', -1, '倒转', 1281 + RX, 697);

        // 本地 / 遥控选择开关
        mk('tg-sel', 1390 + RX, 697, 60, 60, () => {
            if (!M.turningGearPower) { this._tip('盘车机控制箱电源未接通'); return; }
            const mode = M.toggleTurningGearMode();
            this._tgSelLocal = mode === 'LOCAL';
            this._tip(mode === 'LOCAL' ? '盘车机控制：本地（由机旁控制箱操作）' : '盘车机控制：遥控（由遥控盒操作）');
        });
        // 加热器通断开关
        mk('tg-heat', 1498 + RX, 697, 60, 60, () => {
            if (!M.turningGearPower) { this._tip('盘车机控制箱电源未接通'); return; }
            this._tgHeaterOn = !this._tgHeaterOn;
            this._tip(this._tgHeaterOn ? '加热器：通' : '加热器：断');
        });
        mk('tg-estop', 1036 + RX, 697, 60, 60, () => {
            M.turningGearEmergencyStop();
            this._tip('盘车机应急停止（只停盘车机，不影响主机）');
        });

        // 控制箱
    }

    _setPos(pos) {
        const M = this.model;
        const name = { BRIDGE: '驾驶台', ECR: '集控室', LOCAL: '机旁' }[pos];
        const cur = { BRIDGE: '驾驶台', ECR: '集控室', LOCAL: '机旁' }[M.controlPos] || M.controlPos;
        // 应急操纵（100 在 Emergency）：遥控气源已切断，控制位置不能转移
        if (M.isLocalManual && M.isLocalManual() && pos !== CONTROL_POS.LOCAL) {
            this._tip('应急操纵中：100 在 Emergency，遥控气路已切断，只能由机旁操纵台操车');
            return;
        }
        const r = M.pressPosButton(this.posKey, pos);
        if (r === 'give') this._tip(`请求把控制位置交给${name}（车钟一致后在${name}按同位置键确认）`);
        else if (r === 'take') this._tip(`请求从${cur}接管控制位置（车钟一致后由${cur}按同位置键确认交出）`);
        else if (r === 'ok') this._tip(`控制位置已转到${name}`);
        else if (r === 'mismatch') this._tip(`车钟不一致：先把${name}与${cur}的车钟拉一致再确认`);
        else if (r === 'cancel') this._tip('已取消控制位置转移');
        else if (r === 'blocked') this._tip(`控制权在${cur}：只能由${cur}按键交出控制权，本位置不能直接接管`);
        else this._tip(`当前控制位置：${cur}`);
    }

    // ═══════════════════════════════════════════════════════
    //  每帧刷新
    // ═══════════════════════════════════════════════════════

    _angleFor(v, lo, hi) {
        const pct = Math.max(0, Math.min(1, (v - lo) / ((hi - lo) || 1)));
        return 180 + pct * 180;
    }

    tick() {
        const M = this.model;
        if (!M) return;

        // 左列圆钮指示灯（不亮 = 白；试灯按住时按各自颜色全部点亮）
        // 配色：Stand By / ECR / Stop = 黄；FWE / Local / Wrong Way / Lamp Test / 倒车档 = 红；其余 = 绿
        const lampOn = (on, color) => ((on || this._ltBoard) ? color : C_LAMP_OFF);
        // 工况灯：已生效常亮；驾驶台/集控室请求待回令时该工况灯闪烁
        const modeOn = (m) => M.engineMode === m;
        const modeReq = (m) => !!(M.modeReq && M.modeReq.to === m) && !!(M.blink !== undefined ? M.blink : true);
        this._btnLamp['mode-atsea'].fill(lampOn(modeOn('SEA') || modeReq('SEA'), C_LAMP_G));
        this._btnLamp['mode-standby'].fill(lampOn(modeOn('STANDBY') || modeReq('STANDBY'), C_LAMP_A));
        this._btnLamp['mode-fwe'].fill(lampOn(modeOn('FWE') || modeReq('FWE'), C_LAMP_R));
        // 控制权转移进行中：目标位置的指示灯闪烁（如 ECR → 机旁时 Local 灯闪烁）
        const flashing = (pos) => !!(M.transferReq && M.transferReq.to === pos) && M.blink;
        this._btnLamp['pos-bridge'].fill(lampOn(M.controlPos === CONTROL_POS.BRIDGE || flashing(CONTROL_POS.BRIDGE), C_LAMP_G));
        this._btnLamp['pos-ecr'].fill(lampOn(M.controlPos === CONTROL_POS.ECR || flashing(CONTROL_POS.ECR), C_LAMP_A));
        this._btnLamp['pos-local'].fill(lampOn(M.controlPos === CONTROL_POS.LOCAL || flashing(CONTROL_POS.LOCAL), C_LAMP_R));
        this._btnLamp['wrong-way'].fill(lampOn(M.wrongWay, C_LAMP_R));
        this._btnLamp['lamp-test'].fill(lampOn(this._ltBoard, C_LAMP_W));
        if (this._btnLamp['spare-1']) this._btnLamp['spare-1'].fill(lampOn(false, C_LAMP_G));

        // 车钟档位灯（只用于对车令，不影响速度设定）：
        //  · 机旁车令所在档 —— 常亮；
        //  · 与驾驶台车令不一致时，驾驶台对应的档位 —— 闪烁；
        //  · 两者一致时只有该档常亮。
        // 0~4 正车档 = 绿，5 = Stop 黄，6~10 倒车档 = 红
        const telColor = (i) => (i === 5 ? C_LAMP_A : (i > 5 ? C_LAMP_R : C_LAMP_G));
        const iLocDetent = Math.round(M.leverPosAt ? M.leverPosAt(CONTROL_POS.LOCAL) : 0);
        const iBrgDetent = Math.round(M.leverPosAt ? M.leverPosAt(CONTROL_POS.BRIDGE) : 0);
        const sameOrder = (iLocDetent === iBrgDetent);
        this._telLamp.forEach((n, i) => {
            if (this._ltBoard) { n.fill(telColor(i)); return; }        // 试灯：全亮
            if (i === iLocDetent) { n.fill(telColor(i)); return; }     // 机旁选择的档：常亮
            if (!sameOrder && i === iBrgDetent) {                      // 驾驶台档：车令不一致时闪烁
                n.fill(M.blink ? telColor(i) : C_LAMP_OFF);
                return;
            }
            n.fill(C_LAMP_OFF);
        });

        // 矩阵状态
        const S = {
            local: M.controlPos === CONTROL_POS.LOCAL,
            ecr: M.controlPos === CONTROL_POS.ECR,
            bridge: M.controlPos === CONTROL_POS.BRIDGE,
            force: M.forceTake,
            sldReq: M.slowDownReq,
            sldAct: !!M.slowDown && !M.cancelSLD && this._sldActHeld !== false,
            sldCancel: M.cancelSLD,
            sldReset: false,
            sdAct: !!M.engineTripped,
            sdCancel: M.cancelSHD,
            blowerRun: M.auxBlower,
            blowerAlarm: M.auxBlowerAlarm,
            turnOut: M.turningGearOut,
            airDist: M.airDistributorOk,
            mainValve: M.mainStartValveOk,
            notReady: !M.engineReady,
            limAct: M.loadLimit && !M.cancelLimits,
            limUp: M.cancelLimits,
            startBlock: M.startBlocked,
            startFail: M.startFail,
            lampTest: this._ltPanel,
            emStop: !!M.emStopLatched,
            spare1: false, spare2: false, spare3: false,
        };
        const blinkOn = M.blink;
        Object.entries(this._cells).forEach(([key, cell]) => {
            const on = !!S[key];
            // 报警类（红）未确认时闪烁；状态类常亮
            const isAlarm = !!cell.alarm;
            const lt = this._ltPanel;                          // 试灯：矩阵 20 个带灯按钮（含 4 个操作按钮）全部点亮
            const lit = lt ? true : (isAlarm ? (on && (M.acked || blinkOn)) : on);
            cell.rect.fill(lit ? cell.color : cell.dim);
            cell.txt.fill(lit
                ? (DARK_TEXT.has(cell.color) ? '#101010' : '#ffffff')
                : (DIM_DARK_TEXT.has(cell.dim) ? '#2f3538' : '#9aa3a6'));
        });

        // EM STOP 外盖：合上时遮住按钮
        if (this._placeEmCover) this._placeEmCover();
        if (this._emCap) {
            const pressed = !!M.emStopLatched;
            this._emCapShadow.visible(!pressed);                // 凸起时底部露落影
            this._emCapBody.radius(pressed ? 27 : 28);
            this._emCapBody.y(pressed ? 4 : -2);                // 凹陷下沉 / 凸起上浮
            this._emCapBody.fill(pressed ? '#8e1119' : '#d0232c');
            this._emCapBody.stroke(pressed ? '#5c0a10' : '#ef5b64');
        }

        // 机旁应急操纵台（手柄 / 手轮 / 拉杆 / 状态文字）
        this._tickConsole(M);

        // 三只仪表
        this._gauges.air.needle.rotation(this._angleFor(M.startAir, 0, 40));
        this._gauges.air.value.text(String(Math.round(M.startAir)));
        this._gauges.rpm.needle.rotation(this._angleFor(M.rpm, -120, 120));
        this._gauges.rpm.value.text(M.rpm.toFixed(1));
        this._gauges.hyd.needle.rotation(this._angleFor(M.hydOil, 0, 400));
        this._gauges.hyd.value.text(String(Math.round(M.hydOil)));
        // 盘车机电流表：不转 0；脱开空转很小；合上带主机很大
        const tgA = (typeof M.turningGearCurrent === 'number') ? M.turningGearCurrent : 0;
        this._gauges.amp.needle.rotation(this._angleFor(tgA, 0, 150));
        this._gauges.amp.value.text(String(Math.round(tgA)));

        // 盘车机指示灯
        const tgOn = {
            overload: false,
            power: true,                                  // 电源常亮
            // 空间加热：加热开关在"通" 且 盘车机未运行（正/反转点动中自动停止加热）
            heater: !!this._tgHeaterOn && !(M.turningGearJog || 0),
            fwd: (M.turningGearJog || 0) > 0,      // 点动正转 → 上排「正转」指示灯亮
            rev: (M.turningGearJog || 0) < 0,      // 点动倒转 → 上排「倒转」指示灯亮
            remote: M.turningGearMode !== 'LOCAL', local: M.turningGearMode === 'LOCAL',
        };
        const pwr = !!M.turningGearPower;
        this._tgLamps.forEach((l) => {
            const on = pwr && (this._tgLampTest ? true : !!tgOn[l.key]);
            l.node.fill(on ? l.color : (l.dim || '#1a1c1e'));
        });
        if (this._tgRemotePower) this._tgRemotePower.fill(pwr ? '#f2f2f2' : '#4a4f53');
        if (this._tgRemoteJog) {
            const jog = M.turningGearJog || 0;
            this._tgRemoteJog[0].fill(pwr && jog > 0 ? '#3cff66' : '#111111');
            this._tgRemoteJog[1].fill(pwr && jog < 0 ? '#3cff66' : '#111111');
        }

        // 旋钮 / 开关指针
        if (this._tgPowerPtr) this._tgPowerPtr.rotation(this._tgPowerOn ? 0 : -90);   // ON 偏左 45° / OFF 偏左 135°
        if (this._tgSwitchPtr) {
            this._tgSwitchPtr[0].rotation((M.turningGearMode === 'LOCAL') ? -45 : 45);   // 本地：左 45°；遥控：右 45°
            this._tgSwitchPtr[1].rotation(this._tgHeaterOn ? 45 : -45);   // 通：右 45°；断：左 45°
        }

        this.markDirty();
        this._refreshIfDirty();
        this._redraw();
    }
}
