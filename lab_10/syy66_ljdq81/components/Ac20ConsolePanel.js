import Konva from 'konva';
import { CONTROL_POS } from '../tools/AC600Solver.js';
import { Ac600ConsolePanel } from './Ac600ConsolePanel.js';

/**
 * Ac20ConsolePanel — 主机遥控系统 AC 20 操作面板（驾控台 / 集控台）
 * ═══════════════════════════════════════════════════════════════
 *  版式与 AC 600 同源（继承 Ac600ConsolePanel），差异点：
 *    · 状态条第 1 段：副车钟（At Sea / Stand By / FWE），不显示 Sub Tel Trans
 *    · 状态条第 2 段：默认空白；工作于 5 种特殊模式时显示模式名
 *        Deadband / Fuel Setp / Rough Sea / Shaft Gen. / Consl. Fuel
 *    · 状态条第 3~5 段：控制位置 / Eng. Ready / System Ready（与 AC 600 相同）
 *    · FUEL QUANTITY 表（原 AC 600 的 M/E LOAD 表）
 *    · 主菜单 5 列 × 2 行（10 个按钮）：
 *        Alarms        Limiters      Control Pos   Misc Menu    Fine Tuning
 *        Safety System Engine State  Engine Modes  Seq Diagram  HOME
 *    · 二级菜单（照 AC 20 菜单结构）：
 *        Alarms        → Sys. Critical / Sys. Non-Crit / I/O Fail / Com Err Crit / Com Err / Alarm History
 *        Limiters      → Set Limiter / Lim. Curves / Show Limiters / Load Program
 *        Safety System → Shut Down / Slow Down / EMG stop / RPM detector
 *        Misc Menu     → Misc 2 / Order Printer / VIT Setting / Param Change / Engine data /
 *                        Dimming / Date & Time / User Access
 *        Misc 2        → I/O test / Invalid Tags / Lamp Test / Alarm Test / Nodes
 *    · Engine State / Engine Modes / Control Pos / Seq Diagram / Fine Tuning 为直接页面（无二级菜单）
 *    · Engine State 页面为 AC 20 三栏版式：
 *        STATE / START FAIL/BLOCK / ENGINE NOT READY
 *
 *  部件 id：与 AC 600 一致（cancel-shd/cancel-sld/cancel-limits、ack、silence、alarm-bell、
 *  pos-bridge…、mode-sea…、lever-up/down、em-stop[-cover]、tel-0…tel-10、alarm-bar、telegraph），
 *  主菜单按钮：btn-alarms btn-limiters btn-cpos btn-misc btn-tuning
 *              btn-safety btn-estate btn-modes btn-seq btn-home
 *  二级菜单按钮：sub-<key>（如 sub-set sub-curves sub-show sub-loadprog sub-shd …）
 * ═══════════════════════════════════════════════════════════════
 */

const C_YELLOW = '#ffee00';

/** 主菜单按钮网格（5 列 × 2 行，与 AC 600 的按钮排底板同区） */
const BAND_X = [148, 348, 548, 748, 948];
const BAND_W = 176;
const BAND_H = 43;
const BAND_Y1 = 591;
const BAND_Y2 = 640;
const BAND_COLS = 5;
const BAND_LAMP_OFF = 14;

/** 报警分类（含 AC 20 新增的 Com Err） */
const ALARM_KINDS = ['sys-crit', 'sys-nonc', 'io-fail', 'comerr-c', 'comerr'];

/** 直接页面（点一下直接在液晶区显示，无二级菜单） */
const DIRECT_PAGES = ['estate', 'modes', 'cpos', 'seq', 'tuning'];

/** Misc 2 的第三级菜单项 */
const MISC2_LEAVES = ['iotest', 'invalid', 'lamp', 'alarmtest', 'nodes'];

/** 5 种特殊运行模式（状态条第 2 段显示） */
const SPECIAL_MODES = [
    ['deadband', 'Deadband', '调速器死区抑制（高负荷时抑制转速摆动）'],
    ['fuelSetp', 'Fuel Setp', '燃油量直接给定（Fuel set-point control）'],
    ['roughSea', 'Rough Sea', '大风浪模式（粗海况调速参数组）'],
    ['shaftGen', 'Shaft Gen.', '轴带发电机恒频控制（Shaft generator）'],
    ['conslFuel', 'Consl. Fuel', '恒定燃油量模式（Constant fuel index）'],
];

export class Ac20ConsolePanel extends Ac600ConsolePanel {
    constructor(config, sys) {
        super(config, sys);
        this.type = 'ac20_console';
        this._misc2Active = false;      // Misc Menu → Misc 2 第三级菜单是否展开
        this._ac20Dim = 'DAY';          // Dimming 页：DAY / NIGHT
        this._ac20User = 'NORMAL';      // User Access 页：NORMAL / SUPER / COMMISSION
        this._ac20Now = Date.now();
    }

    /** 静态绘制阶段先设定本机型专属标题（FUEL QUANTITY） */
    _init() {
        this._loadTitle = 'FUEL QUANTITY';
        super._init();
    }

    // ═══════════════════════════════════════════════════════
    //  菜单定义
    // ═══════════════════════════════════════════════════════

    /** 第 1 级：5 列 × 2 行（比 AC 600 多 Seq Diagram / Fine Tuning） */
    _mainMenuCells() {
        return [
            { id: 'btn-alarms', label: 'Alarms', ci: 0, ri: 0, key: 'alarms' },
            { id: 'btn-limiters', label: 'Limiters', ci: 1, ri: 0, key: 'limiters' },
            { id: 'btn-cpos', label: 'Control Pos', ci: 2, ri: 0, key: 'cpos' },
            { id: 'btn-misc', label: 'Misc Menu', ci: 3, ri: 0, key: 'misc' },
            { id: 'btn-tuning', label: 'Fine Tuning', ci: 4, ri: 0, key: 'tuning' },
            { id: 'btn-safety', label: 'Safety System', ci: 0, ri: 1, key: 'safety' },
            { id: 'btn-estate', label: 'Engine State', ci: 1, ri: 1, key: 'estate' },
            { id: 'btn-modes', label: 'Engine Modes', ci: 2, ri: 1, key: 'modes' },
            { id: 'btn-seq', label: 'Seq Diagram', ci: 3, ri: 1, key: 'seq' },
            { id: 'btn-home', label: 'HOME', ci: 4, ri: 1, key: 'home' },
        ];
    }

    /** 第 2 级（Misc Menu → Misc 2 为第 3 级） */
    _subMenuCells() {
        const TABLE = {
            'btn-alarms': [
                ['Sys. Critical', 'sys-crit', 0, 0], ['Sys. Non-Crit', 'sys-nonc', 1, 0],
                ['I/O Fail', 'io-fail', 2, 0], ['Com Err Crit', 'comerr-c', 3, 0],
                ['Com Err', 'comerr', 4, 0], ['Alarm History', 'history', 0, 1],
            ],
            'btn-limiters': [
                ['Set Limiter', 'set', 0, 0], ['Lim. Curves', 'curves', 1, 0],
                ['Show Limiters', 'show', 2, 0], ['Load Program', 'loadprog', 3, 0],
            ],
            'btn-safety': [
                ['Shut Down', 'shd', 0, 0], ['Slow Down', 'sld', 1, 0],
                ['EMG stop', 'emstop', 2, 0], ['RPM detector', 'detector', 3, 0],
            ],
            'btn-misc': [
                ['Misc 2', 'misc2', 0, 0], ['Order Printer', 'printer', 1, 0],
                ['VIT Setting', 'vit', 2, 0], ['Param Change', 'param', 3, 0],
                ['Engine data', 'edata', 4, 0], ['Dimming', 'dimm', 0, 1],
                ['Date & Time', 'datetime', 1, 1], ['User Access', 'user', 2, 1],
            ],
        };
        const MISC2 = [
            ['I/O test', 'iotest', 0, 0], ['Invalid Tags', 'invalid', 1, 0],
            ['Lamp Test', 'lamp', 2, 0], ['Alarm Test', 'alarmtest', 3, 0],
            ['Nodes', 'nodes', 4, 0],
        ];
        const rows = (this._menuPage === 'btn-misc' && this._misc2Active)
            ? MISC2 : (TABLE[this._menuPage] || []);
        const cells = rows.map(([label, key, ci, ri]) => ({ id: `sub-${key}`, label, key, ci, ri }));
        // Home 固定放在最后一个空位（右下方优先）
        const used = new Set(cells.map((c) => `${c.ci}:${c.ri}`));
        let slot = null;
        for (let ri = 1; ri >= 0 && !slot; ri--) {
            for (let ci = BAND_COLS - 1; ci >= 0; ci--) {
                if (!used.has(`${ci}:${ri}`)) { slot = { ci, ri }; break; }
            }
        }
        if (slot) cells.push({ id: 'sub-home', label: 'Home', key: 'home', ci: slot.ci, ri: slot.ri });
        return cells;
    }

    // ═══════════════════════════════════════════════════════
    //  菜单按钮排（5 列 × 2 行）
    // ═══════════════════════════════════════════════════════

    _renderBand() {
        if (!this._bandGroup) return;
        this._clearBandHits();
        this._bandGroup.destroyChildren();
        const cells = this._menuPage ? this._subMenuCells() : this._mainMenuCells();
        this._bandCells = cells;
        for (let ri = 0; ri < 2; ri++) {
            for (let ci = 0; ci < BAND_COLS; ci++) {
                const x = BAND_X[ci];
                const y = (ri === 0 ? BAND_Y1 : BAND_Y2);
                const cell = cells.find((c) => c.ci === ci && c.ri === ri);
                this._buttonRow(this._bandGroup, x, y, BAND_W, BAND_H, cell ? cell.label : '');
                if (!cell) continue;
                const hit = this.addClickablePart(cell.id, x, y, BAND_W, BAND_H);
                hit.on('click tap', (e) => {
                    e.cancelBubble = true;
                    if (!this._menuPage) this._openMenu(cell.key);
                    else this._openSub(cell.key);
                });
                this._bandHitIds.push(cell.id);
            }
        }
        this._redraw();
    }

    /** 菜单流程指示灯重定位到 5 列网格（多余两列隐藏） */
    _createDynamic() {
        super._createDynamic();
        (this._bandLamps || []).forEach(({ ci, ri, node }) => {
            if (ci < BAND_COLS) {
                node.x(BAND_X[ci] - BAND_LAMP_OFF);
                node.y((ri === 0 ? BAND_Y1 : BAND_Y2) + BAND_H / 2);
                node.radius(7);
            } else {
                node.visible(false);
            }
        });
    }

    /** 点主菜单项：四类进入二级菜单，其余为直接页面 */
    _openMenu(key) {
        if (key === 'home') {
            this._menuPage = null;
            this._subPage = null;
            this._directPage = null;
            this._misc2Active = false;
            this._renderBand();
            this._renderMenu();
            return;
        }
        if (DIRECT_PAGES.includes(key)) {
            this._directPage = this._directPage === key ? null : key;
            this._menuPage = null;
            this._subPage = null;
            this._misc2Active = false;
            this._renderBand();
            this._renderMenu();
            return;
        }
        this._directPage = null;
        this._misc2Active = false;
        const id = `btn-${key}`;
        if (this._menuPage === id) {
            this._menuPage = null;
            this._subPage = null;
        } else {
            this._menuPage = id;
            this._subPage = null;
        }
        this._menuFocus = this._menuPage;
        this._renderBand();
        this._renderMenu();
    }

    /** 点二级/三级按钮 */
    _openSub(key) {
        if (key === 'home') {
            this._menuPage = null;
            this._subPage = null;
            this._directPage = null;
            this._misc2Active = false;
            this._renderBand();
            this._renderMenu();
            return;
        }
        const SAFETY_KINDS = ['shd', 'sld', 'emstop'];
        this._listOffset = 0;
        if (this._subPage !== key) this._safSel = null;
        // Misc Menu → Misc 2 分支：进分支后按钮排保持 Misc 2 的 5 项
        if (key === 'misc2' || MISC2_LEAVES.includes(key)) this._misc2Active = true;
        else this._misc2Active = false;

        if (SAFETY_KINDS.includes(key)) {
            if (this._subPage === key) {
                this._safetyViewMode = this._safetyViewMode === 'all' ? 'active' : 'all';
            } else {
                this._subPage = key;
                this._safetyViewMode = 'all';
            }
        } else if (ALARM_KINDS.includes(key)) {
            if (this._subPage === key) {
                this._alarmViewMode = this._alarmViewMode === 'all' ? 'active' : 'all';
            } else {
                this._subPage = key;
                this._alarmViewMode = 'all';
            }
        } else {
            this._subPage = key;
        }
        this._renderBand();
        this._renderMenu();
    }

    // ═══════════════════════════════════════════════════════
    //  报警清单（新增 Com Err）
    // ═══════════════════════════════════════════════════════

    _alarmItems(kind) {
        if (kind === 'comerr') {
            const N = (desc, value, alarm) => ({ desc, value, alarm: !!alarm });
            return [
                N('COMM ERR MAN B&W SIO LIN 1X7', 'NORMAL', false),
                N('COMM ERR MAN B&W SIO LIN 2X7', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&SCU', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&ESU', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&DGU/ME', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&PBT', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&C2', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&TAO 8', 'NORMAL', false),
                N('COMM ERR PORT BRIDGE WING', 'NORMAL', false),
                N('COMM ERR STBD BRIDGE WING', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&ACP BR', 'NORMAL', false),
                N('COMM ERR BETW. ACP-ECR&ACP EC', 'NORMAL', false),
            ];
        }
        return super._alarmItems(kind);
    }

    // ═══════════════════════════════════════════════════════
    //  液晶区页面
    // ═══════════════════════════════════════════════════════

    _renderMenuRaw() {
        if (!this._menuGroup) return;
        this._clearMenuHits();
        this._menuGroup.destroyChildren();
        const M = this.model;

        // 直接页面（Engine State / Engine Modes / Control Pos / Seq Diagram / Fine Tuning）
        if (this._directPage) {
            this._menuGroup.visible(true);
            const pg = this._directPage;
            if (pg === 'estate') this._paintEngineState();
            else if (pg === 'modes') this._paintAc20EngineModes();
            else if (pg === 'cpos') this._paintAc20ControlPos();
            else if (pg === 'seq') this._paintAc20SeqDiagram();
            else if (pg === 'tuning') this._paintAc20FineTuning();
            return;
        }
        if (!this._menuPage || !this._subPage) {
            this._menuGroup.visible(false);
            return;
        }
        this._menuGroup.visible(true);
        const sub = this._subPage;
        const g = this._menuGroup;

        // ── Alarms ──
        if (ALARM_KINDS.includes(sub)) {
            g.add(new Konva.Rect({ x: 126, y: 70, width: 1020, height: 430, fill: '#2b2b2b', listening: false }));
            let items = this._alarmItems(sub)
                .map((it) => ({ ...it, st: this._alm(`alm:${sub}-${it.desc}`, it.alarm) }));
            if (this._alarmViewMode === 'active') items = items.filter((it) => it.st !== 'none');
            this._pgListTable(items, 70, { showHeader: true });
            return;
        }
        if (sub === 'history') { this._paintAc20History(); return; }

        // ── Safety System ──
        if (sub === 'shd') { this._paintSafetyTable(this._shdItems()); return; }
        if (sub === 'sld') { this._paintSafetyTable(this._sldItems()); return; }
        if (sub === 'emstop') { this._paintSafetyTable(this._emItems()); return; }
        if (sub === 'detector') { this._paintRpmDetector(); return; }

        // ── Limiters ──
        if (sub === 'set') { this._paintSetLimiters(this._pgBase('LIMITERS — SET LIMITER')); return; }
        if (sub === 'show') { this._paintShowLimiters(this._pgBase('LIMITERS — SHOW LIMITERS')); return; }
        if (sub === 'curves') { this._paintAc20LimCurves(); return; }
        if (sub === 'loadprog') { this._paintAc20LoadProgram(); return; }

        // ── Misc（含 Misc 2 第三级）──
        this._paintAc20MiscPage(sub, M);
    }

    /** 报警历史（与 AC 600 相同规则：未应答红 / 已应答黄 / 已恢复绿） */
    _paintAc20History() {
        const M = this.model;
        const g = this._menuGroup;
        const y = 70;
        g.add(new Konva.Rect({ x: 126, y, width: 1020, height: 430, fill: '#2b2b2b', listening: false }));
        const cols = [[126, 90, 'Nack'], [216, 190, 'Date/Time'], [406, 470, 'Description'],
            [876, 130, 'Event'], [1006, 120, 'Value']];
        g.add(new Konva.Rect({ x: 126, y, width: 1006, height: 26, fill: '#eceef0', stroke: '#8d9498', strokeWidth: 1, listening: false }));
        cols.forEach(([x, w, t]) => g.add(new Konva.Text({
            x: x + 6, y: y + 4, width: w, fontSize: 14.5, fill: '#101010', text: t,
            fontFamily: 'Arial, Microsoft YaHei', listening: false,
        })));

        const pad = (n) => String(n).padStart(2, '0');
        const fmt = (ts) => {
            const d = new Date(ts || Date.now());
            return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} `
                + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        };
        const rows = (this._histRows || []).slice().sort((a, b) => b.t0 - a.t0);
        const acked = !!M.acked;
        rows.forEach((r, i) => {
            const ry = y + 26 + i * 24.5;
            const active = r.state === 'active';
            const color = active ? (acked ? '#ffd400' : '#ff3b30') : '#00c000';
            g.add(new Konva.Rect({ x: 126, y: ry, width: 1006, height: 24.5, fill: i % 2 ? '#2b2b2b' : '#323232', listening: false }));
            g.add(new Konva.Circle({
                x: 150, y: ry + 12.2, radius: 6.5, listening: false,
                fill: (active && !acked) ? '#ff3b30' : '#ffffff', stroke: '#8d9498', strokeWidth: 1,
            }));
            g.add(new Konva.Text({ x: 222, y: ry + 4, width: 184, fontSize: 13.5, fill: color, text: fmt(r.t0), fontFamily: 'Arial, Microsoft YaHei', listening: false }));
            g.add(new Konva.Text({ x: 412, y: ry + 4, width: 464, fontSize: 13.5, fill: color, text: r.desc, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
            g.add(new Konva.Text({ x: 1012, y: ry + 4, width: 114, fontSize: 13.5, fill: color, text: r.value, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        });
        if (!rows.length) {
            g.add(new Konva.Text({
                x: 126, y: y + 60, width: 1006, align: 'center', fontSize: 15, fill: '#9fd3ff',
                text: '（当前无报警记录）', fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
        }
    }

    // ═══════════════════════════════════════════════════════
    //  Engine State（AC 20 三栏版式）
    // ═══════════════════════════════════════════════════════

    _paintEngineState() {
        const M = this.model;
        const g = this._menuGroup;
        const trip = M.trip || {};
        const bc = (typeof M.blockCauses === 'object' && M.blockCauses) ? M.blockCauses : {
            dist: !M.airDistributorOk, msv: !M.mainStartValveOk,
            gear: !M.turningGearOut, ctrlAir: !!M.controlAirVented,
        };
        const tripped = (typeof M.engineTripped === 'boolean') ? M.engineTripped
            : !!(M.shutDown && !M.cancelSHD) || !!trip.lo || !!trip.jcw;
        const airLow = (typeof M.startAirLow === 'boolean') ? M.startAirLow : (M.startAir < 20);
        const stateText = String(M.stateText || '');
        const readyForStart = !!M.engineReady && !M.running && !M.starting
            && Math.abs(M.rpmCmd) < 0.5 && Math.abs(M.rpm) <= 25;
        const slowTurning = /slow/i.test(stateText) || (M.startKnob === 'SLOW' && !!M._airTurn);
        // 「起动中」：起动计时阶段 **或** 起动空气正在带转（遥控 / 气缸起动阀带转都算），
        // 但冲车 / 慢转不算（那两个各亮各自的灯）
        const startingNow = !!M.starting
            || (!!M._airTurn && !slowTurning && stateText !== 'Blowing');
        const stopping = (Math.abs(M.rpmCmd) < 0.5 || tripped) && Math.abs(M.rpm) > 25;

        g.add(new Konva.Rect({ x: 126, y: 70, width: 1020, height: 430, fill: '#1414a8', listening: false }));

        const boxes = [
            {
                x: 140, y: 88, w: 272, h: 392, title: 'STATE',
                items: [
                    ['Start Blocked', !!M.startBlocked, 'alarm'],
                    ['Ready for Start', readyForStart, 'ok'],
                    ['Slow Turning', !!slowTurning, 'warn'],
                    ['Starting', !!startingNow, 'warn'],
                    ['Repeated Start', !!M.startFail, 'alarm'],
                    ['Running', !!M.running, 'ok'],
                    ['Crash Astern', !!M.crashAsternOn, 'warn'],
                    ['Stopping', stopping, 'warn'],
                    ['Engine Tripped', tripped, 'alarm'],
                ],
            },
            {
                x: 428, y: 88, w: 316, h: 392, title: 'START FAIL/BLOCK',
                items: [
                    ['3 Starts failed', !!M.startFail, 'alarm'],
                    ['Start too long', false, 'alarm'],
                    ['Start air pressure low', airLow, 'alarm'],
                    ['RPM detector fail', false, 'alarm'],
                    ['Engine tripped', tripped, 'alarm'],
                    ['Engine not ready', !M.engineReady, 'alarm'],
                ],
            },
            {
                x: 760, y: 88, w: 372, h: 392, title: 'ENGINE NOT READY',
                items: [
                    ['Start air distributor blocked', !!bc.dist, 'alarm'],
                    ['Main start valve blocked', !!bc.msv, 'alarm'],
                    ['Turning gear engaged', !!bc.gear || !M.turningGearOut, 'alarm'],
                    ['Governor disconnected', !!M.governorDisconnected || !!(M.isFuelLocal && M.isFuelLocal()), 'alarm'],   // 机旁调油（手轮接手油门拉杆）⇒ 调速器断开
                ],
            },
        ];

        boxes.forEach((b) => {
            g.add(new Konva.Rect({ x: b.x, y: b.y, width: b.w, height: b.h, stroke: '#ffffff', strokeWidth: 3, cornerRadius: 16, listening: false }));
            g.add(new Konva.Text({
                x: b.x + 8, y: b.y + 12, width: b.w - 16, align: 'center', fontSize: 21,
                fontStyle: 'bold', fill: '#ffe000', text: b.title,
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            b.items.forEach(([label, on, tone], i) => {
                const cx = b.x + 30, cy = b.y + 66 + i * 35;
                // 亮=按色调（绿/橙/红），暗=灰白
                const col = !on ? '#c8cccc'
                    : (tone === 'ok' ? '#00c000' : (tone === 'warn' ? '#f0a000' : '#e01818'));
                const stk = !on ? '#8d9498'
                    : (tone === 'ok' ? '#007a00' : (tone === 'warn' ? '#a06a00' : '#8f0f0f'));
                g.add(new Konva.Circle({ x: cx, y: cy, radius: 13, fill: col, stroke: stk, strokeWidth: 1.5, listening: false }));
                g.add(new Konva.Text({
                    x: cx + 20, y: cy - 10, width: b.w - 58, fontSize: 18,
                    fill: on ? '#ffffff' : '#e8ecf2', text: label,
                    fontFamily: 'Arial, Microsoft YaHei', listening: false,
                }));
            });
        });
    }

    // ═══════════════════════════════════════════════════════
    //  Engine Modes（5 种特殊模式）
    // ═══════════════════════════════════════════════════════

    _paintAc20EngineModes() {
        const M = this.model;
        const g = this._menuGroup;
        const y = this._pgBase('ENGINE MODES');
        const modes = M.specialModes || {};
        SPECIAL_MODES.forEach(([key, label, desc], i) => {
            const on = !!modes[key];
            const ry = y + 6 + i * 40;
            g.add(new Konva.Rect({
                x: 136, y: ry, width: 990, height: 34, cornerRadius: 3, listening: false,
                fill: on ? '#0a4a12' : '#2b2b2b', stroke: on ? '#2ecc40' : '#4a5560', strokeWidth: 1.2,
            }));
            g.add(new Konva.Circle({ x: 162, y: ry + 17, radius: 9, fill: on ? '#00c000' : '#8d9498', stroke: '#101010', listening: false }));
            g.add(new Konva.Text({
                x: 182, y: ry + 8, width: 260, fontSize: 15, fontStyle: 'bold',
                fill: on ? '#ffffff' : '#c8d2da', text: label, fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            g.add(new Konva.Text({
                x: 450, y: ry + 10, width: 420, fontSize: 13, fill: '#9fd3ff',
                text: desc, fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            this._pgSoftKey(940, ry + 2, 170, 30, on ? 'OFF' : 'ON', `menu-sp-${key}`,
                () => { M.toggleSpecialMode(key); });
        });
        // Engine Running Mode（Economy / Emission）
        const emission = M.runMode === 'EMISSION';
        const ry = y + 6 + SPECIAL_MODES.length * 40 + 10;
        g.add(new Konva.Text({
            x: 136, y: ry + 6, width: 380, fontSize: 15, fill: '#e6ecf2',
            text: `Engine running mode：${emission ? 'Emission' : 'Economy'}`, fontFamily: 'Arial, Microsoft YaHei', listening: false,
        }));
        this._pgSoftKey(520, ry, 220, 30, emission ? 'SET ECONOMY' : 'SET EMISSION', 'menu-runmode',
            () => { M.runMode = emission ? 'ECONOMY' : 'EMISSION'; });
        g.add(new Konva.Text({
            x: 136, y: 470, width: 940, fontSize: 12.5, fill: '#9fd3ff',
            text: '特殊模式生效时，状态条第 2 段显示对应模式名；未被使用时段内为空白。',
            fontFamily: 'Arial, Microsoft YaHei', listening: false,
        }));
    }

    // ═══════════════════════════════════════════════════════
    //  Control Pos（直接页面）
    // ═══════════════════════════════════════════════════════

    _paintAc20ControlPos() {
        const M = this.model;
        const g = this._menuGroup;
        const y = this._pgBase('CONTROL POSITION');
        const pos = M.controlPos;
        const lever = M.leverRpm || {};
        [['PORT WING', false], ['BRIDGE', pos === CONTROL_POS.BRIDGE], ['STB. WING', false],
            ['ECR', pos === CONTROL_POS.ECR], ['LOCAL', pos === CONTROL_POS.LOCAL]].forEach(([label, on], i) => {
            const bx = 140 + i * 194, by = y + 12;
            g.add(new Konva.Rect({
                x: bx, y: by, width: 174, height: 62, cornerRadius: 4, listening: false,
                fill: on ? '#0aaa20' : '#3a3a3a', stroke: '#9fb6c4', strokeWidth: 2,
            }));
            g.add(new Konva.Text({
                x: bx, y: by + 12, width: 174, align: 'center', fontSize: 15, fontStyle: 'bold',
                fill: '#ffffff', text: label, fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            g.add(new Konva.Text({
                x: bx, y: by + 34, width: 174, align: 'center', fontSize: 12.5,
                fill: on ? '#0a2408' : '#9fd3ff', text: on ? 'IN COMMAND' : 'STANDBY',
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
        });
        g.add(new Konva.Text({
            x: 140, y: y + 92, width: 960, fontSize: 15, fill: '#e6ecf2',
            text: `LEVER   BRIDGE ${Number(lever.BRIDGE || 0).toFixed(1)} rpm      `
                + `ECR ${Number(lever.ECR || 0).toFixed(1)} rpm      `
                + `LOCAL ${Number(lever.LOCAL || 0).toFixed(1)} rpm`,
            fontFamily: 'Arial, Microsoft YaHei', listening: false,
        }));
        [['BRIDGE', 'BRIDGE'], ['ECR', 'ECR'], ['LOCAL', 'LOCAL']].forEach(([label], i) => {
            this._pgSoftKey(140 + i * 240, y + 128, 210, 34, `请求 ${label}`, `menu-cpos-${label}`,
                () => M.setControlPos(label));
        });
        g.add(new Konva.Text({
            x: 140, y: y + 178, width: 960, fontSize: 13, fill: '#9fd3ff',
            text: 'Transfer：new position requests → old position acknowledges → new position takes command.',
            fontFamily: 'Arial, Microsoft YaHei', listening: false,
        }));
    }

    // ═══════════════════════════════════════════════════════
    //  Seq Diagram（起动时序图）
    // ═══════════════════════════════════════════════════════

    _paintAc20SeqDiagram() {
        const M = this.model;
        const g = this._menuGroup;
        const y = this._pgBase('SEQ DIAGRAM — START SEQUENCE');
        const steps = [
            ['LEVER ORDER', Math.abs(M.rpmCmd) > 0.5],
            ['START AIR\nDISTRIBUTOR', !!M.airDistributorOk],
            ['MAIN START\nVALVE', !!M.mainStartValveOpen || !!M.mainStartValveOk],
            ['STARTING\nAIR', !!M.starting],
            ['FUEL\nINDEX', M.running && M.rpm > 10],
            ['RUNNING', !!M.running],
        ];
        const bw = 148, bh = 74, gap = 14;
        const x0 = 136;
        steps.forEach(([label, on], i) => {
            const bx = x0 + i * (bw + gap), by = y + 40;
            g.add(new Konva.Rect({
                x: bx, y: by, width: bw, height: bh, cornerRadius: 6, listening: false,
                fill: on ? '#0a6b16' : '#2b2b2b', stroke: on ? '#2ecc40' : '#6f7a84', strokeWidth: 2,
            }));
            g.add(new Konva.Text({
                x: bx + 4, y: by + 16, width: bw - 8, align: 'center', fontSize: 13.5, fontStyle: 'bold',
                fill: on ? '#ffffff' : '#c8d2da', text: label, lineHeight: 1.15,
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            if (i < steps.length - 1) {
                const ax = bx + bw + 2, ay = by + bh / 2;
                g.add(new Konva.Line({
                    points: [ax, ay, ax + gap - 4, ay], stroke: '#c8d2da', strokeWidth: 2,
                    listening: false,
                }));
                g.add(new Konva.Line({
                    points: [ax + gap - 10, ay - 5, ax + gap - 3, ay, ax + gap - 10, ay + 5],
                    closed: true, fill: '#c8d2da', listening: false,
                }));
            }
        });
        const rows = [
            ['Engine state', M.stateText || '—'],
            ['Ordered rpm', `${Number(M.rpmCmd || 0).toFixed(1)} rpm`],
            ['Set point', `${Number(M.setp || 0).toFixed(1)} rpm`],
            ['Actual rpm', `${Number(M.rpm || 0).toFixed(1)} rpm`],
            ['Start air', `${Number(M.startAir || 0).toFixed(1)} bar`],
            ['Starting attempts', String(M.startAttempts || 0)],
        ];
        rows.forEach(([k, v], i) => {
            const ry = y + 150 + i * 30;
            g.add(new Konva.Rect({ x: 136, y: ry, width: 960, height: 26, fill: i % 2 ? '#2b2b2b' : '#323232', listening: false }));
            g.add(new Konva.Text({ x: 146, y: ry + 5, width: 420, fontSize: 14, fill: '#e6ecf2', text: k, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
            g.add(new Konva.Text({ x: 580, y: ry + 5, width: 480, fontSize: 14, fontStyle: 'bold', fill: '#7ef08a', text: v, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        });
    }

    // ═══════════════════════════════════════════════════════
    //  Fine Tuning（调速器细调参数）
    // ═══════════════════════════════════════════════════════

    _paintAc20FineTuning() {
        const M = this.model;
        const g = this._menuGroup;
        const y = this._pgBase('FINE TUNING — GOVERNOR');
        const lim = M.limits || {};
        const rows = [
            ['Governor Kp (DGU)', '1.20'],
            ['Governor Ti', '2.50 s'],
            ['Governor Kd', '0.10'],
            ['Speed droop', '0 %'],
            ['Acceleration rate', `${lim.accelRate ?? 2} rpm/s`],
            ['Deceleration rate', `${lim.decelRate ?? -3} rpm/s`],
            ['Load up program', `${lim.loadUpFrom ?? 57} → ${lim.loadUpTo ?? 68} rpm`],
            ['Load down program', `${lim.loadDownFrom ?? 68} → ${lim.loadDownTo ?? 57} rpm`],
            ['Minimum stable speed', `${lim.steadyMin ?? 21} rpm`],
            ['Critical speed range', `${lim.critLo ?? 30} ~ ${lim.critHi ?? 37} rpm`],
            ['Overspeed level', `${M.overspeedTest ? M.overspeedTest.osLevel : 78} rpm`],
            ['Deadband (special mode)', (M.specialModes && M.specialModes.deadband) ? 'ENABLED' : 'DISABLED'],
        ];
        rows.forEach(([k, v], i) => {
            const ry = y + 4 + i * 27;
            g.add(new Konva.Rect({ x: 136, y: ry, width: 960, height: 24, fill: i % 2 ? '#2b2b2b' : '#323232', listening: false }));
            g.add(new Konva.Text({ x: 146, y: ry + 4, width: 520, fontSize: 14, fill: '#e6ecf2', text: k, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
            g.add(new Konva.Rect({ x: 700, y: ry + 2, width: 200, height: 20, fill: '#ffffff', stroke: '#8a9095', strokeWidth: 1.2, listening: false }));
            g.add(new Konva.Text({ x: 706, y: ry + 4, width: 188, align: 'center', fontSize: 13.5, fontStyle: 'bold', fill: '#101010', text: String(v), fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        });
        g.add(new Konva.Text({
            x: 136, y: 470, width: 940, fontSize: 12.5, fill: '#9fd3ff',
            text: '白框内为调速器细调值（Kp / Ti / Kd 由 DGU 数字调速器执行）；改动须在 ECR 经授权后进行。',
            fontFamily: 'Arial, Microsoft YaHei', listening: false,
        }));
    }

    // ═══════════════════════════════════════════════════════
    //  Limiters — Lim. Curves / Load Program
    // ═══════════════════════════════════════════════════════

    _paintAc20LimCurves() {
        const M = this.model;
        const g = this._menuGroup;
        const y = this._pgBase('LIMITERS — LIM. CURVES');
        // 坐标区
        const ox = 220, oy = y + 250, w = 760, h = 230;
        g.add(new Konva.Rect({ x: ox, y: oy - h, width: w, height: h, fill: '#1b1b1b', stroke: '#6f7a84', strokeWidth: 1.2, listening: false }));
        for (let i = 1; i <= 9; i++) {
            const gx = ox + (w * i) / 10;
            g.add(new Konva.Line({ points: [gx, oy - h, gx, oy], stroke: '#39404a', strokeWidth: 1, listening: false }));
        }
        for (let i = 0; i <= 5; i++) {
            const gy = oy - (h * i) / 5;
            g.add(new Konva.Line({ points: [ox, gy, ox + w, gy], stroke: '#39404a', strokeWidth: 1, listening: false }));
        }
        // 扫气压力限制线（3 点折线：0 bar-50 % / 1.15 bar-80 % / 2.3 bar-100 %）
        const scav = [[0, 50], [1.15, 80], [2.3, 100]];
        g.add(new Konva.Line({
            points: scav.flatMap(([p, f]) => [ox + (f / 100) * w, oy - (p / 2.5) * h]),
            stroke: '#2ecc40', strokeWidth: 3, listening: false,
        }));
        // 转矩限制线
        const torque = [[0, 50], [1.15, 90], [2.3, 110]];
        g.add(new Konva.Line({
            points: torque.flatMap(([p, f]) => [ox + (Math.min(100, f) / 100) * w, oy - (p / 2.5) * h]),
            stroke: '#ffd400', strokeWidth: 3, listening: false,
        }));
        // 负荷程序线（57 → 68 rpm）
        const lp = M.limits || {};
        const fy = (rpm) => oy - (Math.max(0, Math.min(2.5, 0.03 * Math.max(0, rpm))) / 2.5) * h;
        g.add(new Konva.Line({
            points: [ox + 0.57 * w, fy(lp.loadUpFrom ?? 57), ox + 0.68 * w, fy(lp.loadUpTo ?? 68)],
            stroke: '#3fa3e8', strokeWidth: 2.5, dash: [8, 5], listening: false,
        }));
        // 当前工况点：燃料指数（X）与扫气压力（Y）
        const fi = Math.max(0, Math.min(100, Number(M.fuelIndex || M.load || 0)));
        const sp = Math.max(0, Math.min(2.5, Number(M.scavAir || 0)));
        const px = ox + (fi / 100) * w, py = oy - (sp / 2.5) * h;
        g.add(new Konva.Circle({ x: px, y: py, radius: 7, fill: '#ff4040', stroke: '#ffffff', strokeWidth: 2, listening: false }));
        g.add(new Konva.Text({ x: px + 12, y: py - 9, width: 130, fontSize: 13, fill: '#ffffff', text: `FUEL ${fi.toFixed(1)} %`, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        // 轴标注
        g.add(new Konva.Text({ x: ox, y: oy + 8, width: w, align: 'center', fontSize: 13, fill: '#c8d2da', text: 'FUEL INDEX 0 … 100 %', fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        g.add(new Konva.Text({ x: 150, y: oy - h - 6, width: 62, align: 'right', fontSize: 12, fill: '#c8d2da', text: '2.5 bar', fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        g.add(new Konva.Text({ x: 150, y: oy - 12, width: 62, align: 'right', fontSize: 12, fill: '#c8d2da', text: '0 bar', fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        // 图例
        [['Scav. air limiter', '#2ecc40'], ['Torque limiter', '#ffd400'], ['Load program', '#3fa3e8']].forEach(([t, c], i) => {
            const ly = y + 8 + i * 22;
            g.add(new Konva.Line({ points: [1000, ly + 8, 1030, ly + 8], stroke: c, strokeWidth: 3, listening: false }));
            g.add(new Konva.Text({ x: 1036, y: ly, width: 110, fontSize: 12.5, fill: '#e6ecf2', text: t, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        });
    }

    _paintAc20LoadProgram() {
        const M = this.model;
        const g = this._menuGroup;
        const y = this._pgBase('LIMITERS — LOAD PROGRAM');
        const rpm = Math.abs(Number(M.rpm || 0));
        const up = [['57 rpm', '3 min'], ['68 rpm', 'Load up program']];
        const dn = [['68 rpm', '2 min'], ['57 rpm', 'Load down program']];
        const rows = [
            ['Load up', `${up[0][0]} → ${up[1][0]}`, up[0][1]],
            ['Load down', `${dn[0][0]} → ${dn[1][0]}`, dn[0][1]],
            ['Current rpm', `${(Number(M.rpm) || 0).toFixed(1)} rpm`, M.activeLimiter || '—'],   // 倒车显示负值
            ['Load program active', (M.activeLimiter === 'Load Up' || M.activeLimiter === 'Load Down') ? 'ACTIVE' : 'INACTIVE', ''],
            ['Fuel index', `${Number(M.fuelIndex || 0).toFixed(1)} %`, ''],
        ];
        rows.forEach(([a, b, c], i) => {
            const ry = y + 10 + i * 34;
            g.add(new Konva.Rect({ x: 136, y: ry, width: 960, height: 30, fill: i % 2 ? '#2b2b2b' : '#323232', listening: false }));
            g.add(new Konva.Text({ x: 148, y: ry + 6, width: 300, fontSize: 14.5, fill: '#e6ecf2', text: a, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
            g.add(new Konva.Text({ x: 460, y: ry + 6, width: 380, fontSize: 14.5, fontStyle: 'bold', fill: '#7ef08a', text: b, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
            g.add(new Konva.Text({ x: 880, y: ry + 6, width: 210, fontSize: 13, fill: '#ffd400', text: c, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        });
        // 进度条：57 → 68 rpm 的负荷程序进度
        const p0 = 57, p1 = 68;
        const pct = Math.max(0, Math.min(1, (rpm - p0) / (p1 - p0)));
        const by = y + 10 + rows.length * 34 + 16;
        g.add(new Konva.Text({ x: 148, y: by - 2, width: 260, fontSize: 13.5, fill: '#c8d2da', text: 'Load program progress', fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        g.add(new Konva.Rect({ x: 460, y: by, width: 500, height: 22, fill: '#1b1b1b', stroke: '#6f7a84', strokeWidth: 1.2, listening: false }));
        g.add(new Konva.Rect({ x: 460, y: by, width: 500 * pct, height: 22, fill: '#2ecc40', listening: false }));
        g.add(new Konva.Text({ x: 970, y: by + 3, width: 120, fontSize: 13, fill: '#ffffff', text: `${(pct * 100).toFixed(0)} %`, fontFamily: 'Arial, Microsoft YaHei', listening: false }));
        g.add(new Konva.Text({
            x: 148, y: 470, width: 940, fontSize: 12.5, fill: '#9fd3ff',
            text: '负荷程序：加速到 57 rpm 后按设定时间（Load up）缓慢升至 68 rpm；减速反之。',
            fontFamily: 'Arial, Microsoft YaHei', listening: false,
        }));
    }

    // ═══════════════════════════════════════════════════════
    //  Misc Menu / Misc 2 各页
    // ═══════════════════════════════════════════════════════

    _paintAc20MiscPage(sub, M) {
        const g = this._menuGroup;
        const y = this._pgBase('MISC MENU');
        const row = (i, a, b, c) => this._pgRow(136, y + 4 + i * 26, 990, [
            { w: 420, text: a, color: '#e6ecf2' },
            { w: 340, text: b, color: '#cfd8ff' },
            { w: 220, text: c || '', color: '#7ef08a' },
        ], { bg: i % 2 ? '#2b2b2b' : '#323232' });

        if (sub === 'misc2') {
            g.add(new Konva.Text({
                x: 136, y: y + 10, width: 940, fontSize: 15, fill: '#e6ecf2',
                text: 'Misc 2：I/O test / Invalid Tags / Lamp Test / Alarm Test / Nodes（点上方按钮进入）',
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            return;
        }
        if (sub === 'printer') {
            row(0, 'Order Printer', 'Bridge 命令打印机', 'READY');
            row(1, 'Scheduled status logs', '06:00 / 10:00 / 14:00 / 18:00 / 22:00 / 02:00', '');
            row(2, 'Paper', '正常', 'OK');
            this._pgSoftKey(700, y + 108, 200, 32, 'PRINT NOW', 'menu-print-now',
                () => M.pushMessage('STATUS LOG PRINTED'));
            return;
        }
        if (sub === 'vit') {
            row(0, 'VIT fuel injection timing', 'VIT 装置（可变喷油定时）', 'AUTO');
            row(1, 'VIT index at MCR', '100 %', '');
            row(2, 'VIT index at part load', '55 %', '');
            row(3, 'Fuel quality', 'HFO 380 cSt', '');
            return;
        }
        if (sub === 'param') {
            row(0, 'Start / Stop', '起动转速 / 起动时间 / 停车指令', '—');
            row(1, 'Reversing', '制动空气 / 换向燃油量', '—');
            row(2, 'Crash astern', '应急倒车手柄位置 / 重起动限制', '—');
            row(3, 'Governor (DGU PID)', 'Kp / Ti / Kd / 转速偏差', '—');
            row(4, 'Safety', '自动停车 / 自动减速延时', '—');
            g.add(new Konva.Text({
                x: 136, y: y + 150, width: 940, fontSize: 13, fill: '#9fd3ff',
                text: '参数变更需授权（Super User / Commissioning access）。',
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            return;
        }
        if (sub === 'edata') {
            row(0, 'ME run hours', `${Number(M.runHours || 0).toFixed(1)} h`, '');
            row(1, 'Revolutions', `${Math.round(M.rev || 0)}`, '');
            row(2, 'Actual rpm', `${Number(M.rpm || 0).toFixed(1)} rpm`, '');
            row(3, 'Engine load', `${Number(M.load || 0).toFixed(1)} %`, '');
            row(4, 'Fuel index', `${Number(M.fuelIndex || 0).toFixed(1)} %`, '');
            row(5, 'Running state', String(M.stateText || '—'), '');
            return;
        }
        if (sub === 'dimm') {
            g.add(new Konva.Text({
                x: 136, y: y + 6, width: 300, fontSize: 15, fill: '#e6ecf2',
                text: `Dimming：${this._ac20Dim === 'DAY' ? 'DAY（日间）' : 'NIGHT（夜间）'}`,
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            this._pgSoftKey(136, y + 40, 200, 34, 'DAY', 'menu-dim-day', () => { this._ac20Dim = 'DAY'; });
            this._pgSoftKey(352, y + 40, 200, 34, 'NIGHT', 'menu-dim-night', () => { this._ac20Dim = 'NIGHT'; });
            row(3, 'Backlight', '面板背光亮度', this._ac20Dim === 'DAY' ? '80 %' : '30 %');
            return;
        }
        if (sub === 'datetime') {
            const d = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            row(0, 'Date', `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`, '');
            row(1, 'Time', `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, '');
            row(2, 'Time zone', 'UTC + 8（船时）', '');
            row(3, 'Source', 'Ship clock / GPS', '');
            return;
        }
        if (sub === 'user') {
            const lv = this._ac20User;
            row(0, 'Normal access', '一般操作（Alarms / Limiters）', lv === 'NORMAL' ? 'ACTIVE' : '');
            row(1, 'Super User access', '参数变更 / 特殊模式', lv === 'SUPER' ? 'ACTIVE' : '');
            row(2, 'Commission access', '调试 / Fine Tuning', lv === 'COMMISSION' ? 'ACTIVE' : '');
            this._pgSoftKey(136, y + 110, 210, 32, 'NORMAL', 'menu-user-normal', () => { this._ac20User = 'NORMAL'; });
            this._pgSoftKey(360, y + 110, 210, 32, 'SUPER', 'menu-user-super', () => { this._ac20User = 'SUPER'; });
            this._pgSoftKey(584, y + 110, 210, 32, 'COMMISSION', 'menu-user-comm', () => { this._ac20User = 'COMMISSION'; });
            return;
        }
        if (sub === 'iotest') {
            row(0, 'I/O test — DPU 1920 ESU', '巡检中…', 'OK');
            row(1, 'I/O test — DPU 1921 RPME', '巡检中…', 'OK');
            row(2, 'I/O test — DPU 1922 RPME', '巡检中…', 'OK');
            row(3, 'I/O test — DPU 1925 LTU11', '巡检中…', 'OK');
            row(4, 'I/O test — DPU 1928 BPU11', '巡检中…', 'OK');
            row(5, 'I/O test — DPU 1931 PBT', '巡检中…', 'OK');
            return;
        }
        if (sub === 'invalid') {
            row(0, 'INVALID TAGS 一览', '被判定为无效的测点（不作报警判定）', '');
            row(1, 'PBW POT. METER', '电位器断线或超范围', 'VALID');
            row(2, 'SBW POT. METER', '电位器断线或超范围', 'VALID');
            row(3, 'TELEGRAPH SYS', '车钟系统通信', 'VALID');
            row(4, 'RPM PICKUP 2.2', '备用转速探头', 'VALID');
            return;
        }
        if (sub === 'lamp') {
            g.add(new Konva.Text({
                x: 136, y: y + 6, width: 940, fontSize: 15, fill: '#e6ecf2',
                text: 'Lamp Test：面板全部指示灯点亮约 2 s，用于检查灯泡损坏。',
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            this._pgSoftKey(136, y + 40, 220, 34, 'LAMP TEST', 'menu-lamp-test', () => M.lampTest());
            return;
        }
        if (sub === 'alarmtest') {
            g.add(new Konva.Text({
                x: 136, y: y + 6, width: 940, fontSize: 15, fill: '#e6ecf2',
                text: 'Alarm Test：向报警系统注入一条测试报警，检查报警链路（可再按 ACK 应答）。',
                fontFamily: 'Arial, Microsoft YaHei', listening: false,
            }));
            this._pgSoftKey(136, y + 40, 220, 34, 'ALARM TEST', 'menu-alarm-test',
                () => M.raiseAlarm('ALARM TEST, ACTIVE'));
            return;
        }
        if (sub === 'nodes') {
            row(0, 'ACP 600 BRIDGE', '操作站（驾驶台）', 'ONLINE');
            row(1, 'ACP 600 ECR', '操作站（集控室）', 'ONLINE');
            row(2, 'DPU 1920 ESU', '主机安全单元', 'ONLINE');
            row(3, 'DPU 1921 / 1922 RPME', '转速测量单元', 'ONLINE');
            row(4, 'DPU 1925 / 1927 LTU11', '车钟单元', 'ONLINE');
            row(5, 'DPU 1926 / 1928 BPU11', '按钮面板单元', 'ONLINE');
            row(6, 'DPU 1931 PBT', '电位器板', 'ONLINE');
            return;
        }
        // 兜底
        g.add(new Konva.Text({
            x: 136, y: y + 10, width: 940, fontSize: 15, fill: '#9fd3ff',
            text: '该页面暂无内容。', fontFamily: 'Arial, Microsoft YaHei', listening: false,
        }));
    }

    // ═══════════════════════════════════════════════════════
    //  菜单流程指示灯（5 列）
    // ═══════════════════════════════════════════════════════

    _updateBandLamps() {
        const M = this.model;
        const cells = this._bandCells || this._mainMenuCells();
        const alarmLive = ALARM_KINDS.some((k) => this._alarmItems(k)
            .some((it) => this._alm(`alm:${k}-${it.desc}`, it.alarm) !== 'none'));
        const faults = {
            alarms: alarmLive,
            limiters: !!(M.loadLimit && !M.cancelLimits),
            misc: false,
            tuning: false,
            safety: !!M.engineTripped || !!M.slowDown,
            estate: !!(M.startBlocked || M.startFail || !M.engineReady),
            modes: false,
            cpos: !!M.transferReq,
            seq: false,
        };
        const subFaults = {
            shd: !!(this._shdAlarmLive || M.emStopped || M.emStopLatched),
            sld: !!M.slowDown,
            emstop: !!(M.emStopped || M.emStopLatched),
            detector: false,
        };
        this._bandLamps.forEach(({ ci, ri, node }) => {
            const cell = cells.find((c) => c.ci === ci && c.ri === ri);
            if (!cell) { node.visible(false); return; }
            let has = false;
            if (!this._menuPage) {
                has = !!faults[cell.key];
            } else if (this._menuPage === 'btn-safety') {
                has = !!subFaults[cell.key];
            } else if (this._menuPage === 'btn-alarms' && ALARM_KINDS.includes(cell.key)) {
                has = this._alarmItems(cell.key)
                    .some((it) => this._alm(`alm:${cell.key}-${it.desc}`, it.alarm) !== 'none');
            }
            node.visible(has);
            node.fill('#e01717');
            node.stroke('#8f0f0f');
        });
    }

    // ═══════════════════════════════════════════════════════
    //  每帧刷新：状态条第 1、2 段按 AC 20 语义修正
    // ═══════════════════════════════════════════════════════

    tick() {
        super.tick();
        const M = this.model;
        if (!M || !this._segText || !this._segHi) return;

        // 第 1 段：副车钟（At Sea / Stand By / FWE）—— 不显示 Sub Tel Trans
        const md = M.engineMode;
        const sea = md !== 'STANDBY' && md !== 'FWE';
        const t0 = sea ? 'At Sea' : (md === 'STANDBY' ? 'Stand By' : 'FWE');
        this._segText[0].text(t0);
        this._segHi[0].fill(sea ? '#28c72a' : (md === 'STANDBY' ? C_YELLOW : '#d81e1e'));
        this._segHi[0].opacity(1);
        this._segText[0].fill(md === 'FWE' ? '#ffffff' : '#101010');

        // 第 2 段：特殊模式（默认空白；5 种特殊模式任一投入时显示其名）
        const sp = (typeof M.activeSpecialMode === 'function') ? M.activeSpecialMode() : null;
        if (sp) {
            this._segText[1].text(sp.label);
            this._segHi[1].fill('#28c72a');
            this._segHi[1].opacity(1);
            this._segText[1].fill('#101010');
        } else {
            this._segText[1].text('');
            this._segHi[1].fill('#101080');
            this._segHi[1].opacity(1);
        }

        this._redraw();
    }
}
