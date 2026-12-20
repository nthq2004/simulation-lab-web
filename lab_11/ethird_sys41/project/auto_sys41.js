/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  工程：空气压缩机双位控制（auto_sys41）
 *  目录：lab_11/compressor_dpcon
 *
 *  被控对象：空气瓶（50 L）
 *  控制手段：空气压缩机（LOC 机旁人工起停 / REM 遥控由压力开关自动起停）
 *  控制元件：压力开关（压力继电器）—— 双位（两位式）控制
 *      · 瓶压 < 1.0 MPa（下限）→ 励磁，NC 触点闭合 → 向压缩机发出"起动"信号
 *      · 瓶压 > 2.5 MPa（上限）→ 释放，NC 断开 / NO 闭合 → 发出"停止"信号
 *      · 1.0 ~ 2.5 MPa 之间 → 触点保持原状态（切换差 1.5 MPa，防止频繁起停）
 *
 *  气路：压缩机 → 空气瓶 → 三通 ─┬→ 截止阀 → 压力表（测量/用气支路）
 *                                └→ 压力开关（控制支路）
 *  电路：压力开关 NC / COM → 压缩机遥控电气接口（压力低时闭合 = 遥控运行）
 *
 *  说明：本工程只新增工程文件，未改动本目录下任何组件/求解器；
 *        压缩机 LOC/REM 由面板左侧的两档模式旋钮切换（左 = LOC 就地，右 = REM 遥控）。
 *
 *  工作流：
 *    1. 系统元器件认识（逐个识别压缩机、空气瓶、三通、截止阀、压力表、压力开关 + 测验）
 *    2. 双位控制原理演练（LOC 人工升压/放气观察触点动作 → REM 观察自动起停循环）
 * ═══════════════════════════════════════════════════════════════════════════
 */

import { AirCompressor } from '../components/AirCompressor.js';
import { AirBottle } from '../components/AirBottle.js';
import { TeeConnector } from '../components/TeeConnector.js';
import { StopValve } from '../components/StopValve.js';
import { PressMeter } from '../components/PressMeter.js';
import { PressRelay } from '../components/PressRelay.js';

// 7 种标准仪表（默认隐藏，由工具栏「选择仪表」调出）
import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

/** 双位控制的两个切换点（MPa）——与压力开关配置一致 */
const LOW_CUT_IN = 1.00;    // 下限：低于此值 → NC 闭合，起动压缩机
const HIGH_CUT_OUT = 2.50;  // 上限：高于此值 → NC 断开，停止压缩机

// ─────────────────────────────────────────────────────────────────────────────
// 组件配置（由 consys.js 引入并实例化，坐标为 1920×1080 基准）
// ─────────────────────────────────────────────────────────────────────────────
export const componentConfigs = [
    // ══ 7 种标准仪表（默认隐藏）══
    { Class: Multimeter, id: 'multimeter', x: 700, y: 200, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 700, y: 200, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 700, y: 200, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 700, y: 200, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 700, y: 200, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 700, y: 200, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 700, y: 200, visible: false },

    // ══ 空气压缩机（ON / OFF 按钮 + 遥控电气接口；LOC/REM 由参数设置切换）══
    //    refillRate：每物理帧（20 fps）向空气瓶充入的压力，0.006 MPa/帧 ≈ 0.12 MPa/s
    { Class: AirCompressor, id: 'ac', x: 560, y: 60, refillRate: 0.006 },

    // ══ 压力开关（压力继电器）：1.0 MPa 起动 / 2.5 MPa 停止，切换差 1.5 MPa ══
    //    调节范围 0~2 MPa、切换差整定范围 1~2 MPa
    //    lowSet  = lowStart + (lowEnd-lowStart) × setPoint/100  = 0 + 2 × 50 % = 1.0 MPa
    //    highSet = lowSet + diffStart + (diffEnd-diffStart) × differential/100
    //            = 1.0 + 1.0 + (2.0-1.0) × 50 % = 2.5 MPa
    {
        Class: PressRelay, id: 'pressswitch', x: 1200, y: 150,
        model: '压力开关', lowStart: 0, lowEnd: 2.0,
        diffStart: 1.0, diffEnd: 2.0, setPoint: 50, differential: 50
    },

    // ══ 空气瓶（被控对象，容积 50 L；用气速率使瓶压约 0.10 MPa/s 下降）══
    { Class: AirBottle, id: 'cab', x: 920, y: 380, initialPressure: 0.85, unit: 'MPa', volume: 50, consumptionRate: 5.0 },

    // ══ 三通接头：把瓶压分送到测量支路与控制支路 ══
    { Class: TeeConnector, id: 'teeconnector', x: 1160, y: 720, direction: 'up' },

    // ══ 截止阀：测量 / 用气支路开关（打开后压力表指示、瓶压下降）══
    { Class: StopValve, id: 'stopvalve', x: 800, y: 700, isOpen: false },

    // ══ 压力表：就地显示瓶内压力（0 ~ 1.6 MPa）══
    { Class: PressMeter, id: 'pressmeter', x: 660, y: 560, min: 0, max: 5, title: '空气瓶压力 MPa' },
];

// 单页工程：不启用页面管理
export const PROJECT_PAGES = [];

// 本工程不设故障场景（组件不改动）
export const FAULT_CONFIGS = {};

// 演示时不使用闪烁高亮（与既有工程一致）
export function initSlider(sys) {
    if (sys) sys._noBlinkHighlight = true;
}

// ─────────────────────────────────────────────────────────────────────────────
// 通用小工具
// ─────────────────────────────────────────────────────────────────────────────
const _sysOf = (ctx) => (ctx && ctx.sys) ? ctx.sys : (typeof window !== 'undefined' ? window.sys : null);
const _sleep = (ms) => new Promise(r => setTimeout(r, ms));
const _C = (sys, id) => (sys && sys.comps) ? sys.comps[id] : null;
const _P = (sys) => { const b = _C(sys, 'cab'); return b ? b.pressure : 0; };
const _tip = (sys, msg, ms = 2600) => { if (sys && sys.showFloatingTip) sys.showFloatingTip(msg, ms); };
const _wired = (sys) => !!(sys && Array.isArray(sys.conns) && sys.conns.length >= 7);

/** 端口绝对坐标 */
function _portPos(sys, portId) {
    const did = String(portId).split('_')[0];
    const c = sys && sys.comps ? sys.comps[did] : null;
    return (c && c.getAbsPortPos) ? c.getAbsPortPos(portId) : null;
}

/** 折线路由：vertical=true 先竖后横，false 先横后竖 */
function _ortho(sys, fromPort, toPort, vertical) {
    const a = _portPos(sys, fromPort), b = _portPos(sys, toPort);
    if (!a || !b) return undefined;
    return vertical ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
}

/** 全部气路 + 电气连线（压缩机 → 空气瓶 → 三通 → 测量支路 / 控制支路；NC/COM → 压缩机遥控口） */
function _buildConns(sys) {
    const pairs = [
        { from: 'ac_pipe_o', to: 'cab_pipe_i', type: 'pipe', v: true },          // 排气 → 空气瓶
        { from: 'cab_pipe_o', to: 'teeconnector_pipe_u', type: 'pipe', v: true }, // 空气瓶 → 三通
        { from: 'teeconnector_pipe_l', to: 'stopvalve_pipe_i', type: 'pipe', v: true },  // 三通 → 截止阀
        { from: 'stopvalve_pipe_o', to: 'pressmeter_pipe_i', type: 'pipe', v: false },   // 截止阀 → 压力表
        { from: 'teeconnector_pipe_r', to: 'pressswitch_pipe_i', type: 'pipe', v: false },// 三通 → 压力开关
        { from: 'ac_wire_r', to: 'pressswitch_wire_NC', type: 'wire' },          // 压力开关 NC → 压缩机
        { from: 'ac_wire_l', to: 'pressswitch_wire_COM', type: 'wire' },         // 压力开关 COM → 压缩机
    ];
    return pairs.map(p => {
        const conn = { from: p.from, to: p.to, type: p.type };
        if (p.type === 'pipe') {
            const mid = _ortho(sys, p.from, p.to, p.v);
            if (mid) conn.midPoint = mid;
        }
        return conn;
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// 一键自动接线
// ─────────────────────────────────────────────────────────────────────────────
export function applyAllPresets(opts) {
    if (opts && opts.init) return;          // 初始化时不预接线
    const sys = _sysOf(this);
    if (!sys) return;
    sys.conns = _buildConns(sys);
    sys.redrawAll();
}

// ─────────────────────────────────────────────────────────────────────────────
// 工作流用的操作辅助（一律走真实交互 / 参数配置界面）
// ─────────────────────────────────────────────────────────────────────────────

/** 保证已接线 */
async function _ensureWired(sys) {
    if (!sys) return;
    if (_wired(sys)) return;
    sys.applyAllPresets();
    await _sleep(400);
}

/** 转动压缩机的 LOC/REM 模式旋钮（真实点击旋钮，点 1~2 次到目标档位） */
async function _setCompMode(wf, sys, mode) {
    const ac = _C(sys, 'ac');
    if (!ac) return;
    const label = mode === 'remote' ? 'REM（遥控）' : 'LOC（就地）';

    if (typeof ac.getMode === 'function' && ac.getMode() === mode) {
        if (wf && wf._tipWorkflow) wf._tipWorkflow(`压缩机模式旋钮已在 ${label}`, 2200);
        await _sleep(500);
        return;
    }
    // 旋钮是两档开关：点一次即翻转，最多点两次确保到位
    for (let i = 0; i < 2 && ac.getMode() !== mode; i++) {
        if (ac.knobGroup) ac.knobGroup.fire('click');
        await _sleep(450);
    }
    if (typeof ac.getMode === 'function' && ac.getMode() !== mode && ac.setMode) ac.setMode(mode);   // 兜底
    await _sleep(200);
    _tip(sys, `压缩机模式旋钮已转到 ${label}`, 2600);
}

/** 点压缩机的 ON / OFF 按钮（真实点击处理） */
function _pressCompressor(wf, sys, which) {
    const ac = _C(sys, 'ac');
    if (!ac) return;
    if (which === 'on') {
        if (ac.mode !== 'local') {
            if (wf && wf._tipWorkflow) wf._tipWorkflow('LOC 机旁才能用面板按钮起停压缩机', 2600);
            return;
        }
        ac.startGroup && ac.startGroup.fire('click');
    } else {
        if (ac.mode !== 'local') {
            if (wf && wf._tipWorkflow) wf._tipWorkflow('LOC 机旁才能用面板按钮起停压缩机', 2600);
            return;
        }
        ac.stopGroup && ac.stopGroup.fire('click');
    }
}

/** 点截止阀手柄（真实点击） */
function _clickValve(sys) {
    const v = _C(sys, 'stopvalve');
    if (!v) return;
    if (v.handleGroup) v.handleGroup.fire('click');
    else if (typeof v.toggle === 'function') v.toggle();
}

/** 压力开关触点状态文字 */
function _contactText(sys) {
    const r = _C(sys, 'pressswitch');
    if (!r) return '';
    return r.isEnergized ? 'NC 闭合（低压动作）' : 'NC 断开 / NO 闭合（高压）';
}

// ─────────────────────────────────────────────────────────────────────────────
// 工作流 1：系统元器件认识
// ─────────────────────────────────────────────────────────────────────────────
const WF_IDENTIFY = [
    {
        msg: '1. 识别空气压缩机组（控制模式、ON/OFF 按钮、遥控电气接口）。',
        mode: 'find', target: 'ac'
    },
    {
        msg: '2. 识别空气瓶（储存压缩空气，面板显示瓶内压力）。',
        mode: 'find', target: 'cab'
    },
    {
        msg: '3. 识别三通接头（把瓶压分送给压力表与压力开关）。',
        mode: 'find', target: 'teeconnector'
    },
    {
        msg: '4. 识别截止阀（测量 / 用气支路开关）。',
        mode: 'find', target: 'stopvalve'
    },
    {
        msg: '5. 识别压力表（就地显示瓶内压力）。',
        mode: 'find', target: 'pressmeter'
    },
    {
        msg: '6. 识别压力开关（调节范围 0~2 MPa，按下限 1.0 / 上限 2.5 MPa 切换触点）。',
        mode: 'find', target: 'pressswitch'
    },
    {
        msg: '测试题：三通接头在气路中的作用是什么？',
        mode: 'quiz',
        quizConfig: {
            question: '三通接头在气路中的作用是什么？',
            options: [
                '把空气瓶压力分送到压力表（测量）和压力开关（控制）两条支路',
                '把瓶内压力升高到压缩机的排气压力',
                '切断压缩机与空气瓶之间的气路',
                '把压缩空气转换成电信号'
            ],
            answer: 0,
            analysis: '三通只是一个分流节点：一口进气、两口出气。压力表支路就地监视，压力开关支路取出压力信号去控制压缩机。'
        }
    },
    {
        msg: '测试题：压力开关在双位控制中扮演什么角色？',
        mode: 'quiz',
        quizConfig: {
            question: '压力开关（压力继电器）在双位控制中扮演什么角色？',
            options: [
                '把瓶压与上下限比较，用触点通断向压缩机发出起动 / 停止信号',
                '直接给压缩机供电，断电压缩机就停',
                '调节压缩机的排气量',
                '只显示压力数值，不参与控制'
            ],
            answer: 0,
            analysis: '压力开关是"比较元件 + 开关量输出"：低于下限 NC 触点闭合（起动），高于上限断开（停止），压缩机遥控接口据此自动起停。'
        }
    },
];

// ─────────────────────────────────────────────────────────────────────────────
// 工作流 2：双位控制原理演练
// ─────────────────────────────────────────────────────────────────────────────
const WF_TWO_POSITION = [
    // ── 1. 接线、LOC、关阀、初始瓶压 ──
    {
        msg: '1. 接好气路与电路，压缩机置 LOC，关截止阀。',
        mode: 'check',
        op: [
            {
                type: 'wire', target: 'ac',
                msg: '按图接好压缩机—空气瓶—三通—压力表 / 压力开关',
                async act() {
                    const sys = _sysOf(this);
                    await _ensureWired(sys);
                }
            },
            {
                type: 'switch', target: 'ac', part: 'mode',
                msg: '把压缩机模式旋钮扳到 LOC（就地）',
                async act() {
                    await _setCompMode(this, _sysOf(this), 'local');
                }
            },
            {
                type: 'switch', target: 'stopvalve',
                msg: '截止阀保持关闭',
                async act() {
                    const sys = _sysOf(this);
                    const v = _C(sys, 'stopvalve');
                    if (v && v.isOpen) _clickValve(sys);
                    await _sleep(300);
                }
            },
            {
                type: 'observe', target: 'cab',
                msg: '空气瓶初始压力 0.85 MPa（低于下限 1.0 MPa）',
                async act() {
                    const sys = _sysOf(this);
                    const cab = _C(sys, 'cab');
                    if (cab && cab.setPressure) cab.setPressure(0.85);
                    await _sleep(400);
                    _tip(sys, '瓶压 0.85 MPa 低于下限 1.0 MPa：压力开关已发出"起动"信号', 2800);
                }
            }
        ],
        check() {
            const sys = _sysOf(this);
            return _wired(sys)
                && _C(sys, 'ac').getMode() === 'local'
                && !_C(sys, 'stopvalve').isOpen;
        }
    },

    // ── 2. LOC 人工起动，瓶压上升 ──
    {
        msg: '2. 按 ON 起动压缩机，观察瓶压与压力开关测量值上升。',
        mode: 'check',
        op: [
            {
                type: 'btn', target: 'ac', part: 'on',
                msg: '按下面板 ON 按钮（LOC 位才有效）',
                async act() {
                    const sys = _sysOf(this);
                    _pressCompressor(this, sys, 'on');
                    await _sleep(400);
                    _tip(sys, '压缩机运行 → 压缩空气进入空气瓶，瓶压与测量压力同步上升', 2600);
                }
            }
        ],
        waitFor() { return _P(_sysOf(this)) >= 1.35; },
        waitMsg: '等待瓶压升到 1.35 MPa 以上…',
        check() {
            const sys = _sysOf(this);
            return _C(sys, 'ac').isRunning() && _P(sys) > 1.10;
        }
    },

    // ── 3. 到上限：NC 触点断开 → LOC 必须人工按 OFF ──
    {
        msg: '3. 瓶压到 2.5 MPa：NC 触点断开，按 OFF 停机。',
        mode: 'check',
        op: [
            {
                type: 'btn', target: 'ac', part: 'off',
                msg: '观察压力开关触点断开后，按 OFF 停机',
                // 先等瓶压真的越过上限、触点切换，再指向 OFF（避免箭头提前指过去）
                async beforeIntro() {
                    const sys = _sysOf(this);
                    for (let i = 0; i < 160; i++) {
                        if (_P(sys) > HIGH_CUT_OUT && !_C(sys, 'pressswitch').ncClosed) break;
                        await _sleep(150);
                    }
                    _tip(sys, `瓶压 ${_P(sys).toFixed(2)} MPa：${_contactText(sys)}`, 2600);
                },
                async act() {
                    const sys = _sysOf(this);
                    _pressCompressor(this, sys, 'off');
                    await _sleep(400);
                    _tip(sys, 'LOC 为人工控制：压力开关的"停止"信号送不到压缩机，必须人工按 OFF', 3000);
                }
            }
        ],
        waitFor() { return !_C(_sysOf(this), 'ac').isRunning(); },
        waitMsg: '等待压缩机停止…',
        check() {
            const sys = _sysOf(this);
            const r = _C(sys, 'pressswitch');
            return !!r && !r.ncClosed && !_C(sys, 'ac').isRunning();
        }
    },

    // ── 5. 开截止阀：压力表指示、瓶压下降 ──
    {
        msg: '4. 打开截止阀：压力表开始指示，瓶压随用气下降。',
        mode: 'check',
        op: [
            {
                type: 'switch', target: 'stopvalve', part: 'handle',
                msg: '点击截止阀手柄，打开阀门',
                async act() {
                    const sys = _sysOf(this);
                    const v = _C(sys, 'stopvalve');
                    if (v && !v.isOpen) _clickValve(sys);
                    await _sleep(500);
                    _tip(sys, '截止阀打开：压力表开始指示瓶压，同时相当于用户用气，瓶压下降', 3000);
                }
            }
        ],
        waitFor() { return _P(_sysOf(this)) < 2.6; },
        waitMsg: '等待瓶压下降到 2.6 MPa 以下…',
        check() {
            const sys = _sysOf(this);
            return !!_C(sys, 'stopvalve').isOpen && _P(sys) < 3.0;
        }
    },

    // ── 6. 到下限：NC 复位闭合，LOC 不起动 ──
    {
        msg: '5. 瓶压降到 1.0 MPa：触点复位闭合，LOC 仍不起动。',
        mode: 'check',
        op: [
            {
                type: 'observe', target: 'pressswitch', part: 'nc',
                msg: '观察触点复位（NC 闭合 = 已发出起动信号）',
                async beforeIntro() {
                    const sys = _sysOf(this);
                    for (let i = 0; i < 160; i++) {
                        if (_P(sys) < LOW_CUT_IN && _C(sys, 'pressswitch').ncClosed) break;
                        await _sleep(150);
                    }
                },
                async act() {
                    const sys = _sysOf(this);
                    _tip(sys, `瓶压 ${_P(sys).toFixed(2)} MPa：${_contactText(sys)}；但 LOC 位压缩机不会自动起动`, 3000);
                    await _sleep(300);
                    // 关阀停止用气：瓶压不再继续下降，便于下一步做遥控试验
                    const v = _C(sys, 'stopvalve');
                    if (v && v.isOpen) _clickValve(sys);
                    _tip(sys, '关闭截止阀（停止用气）：瓶压保持在下限附近', 2600);
                    await _sleep(600);
                }
            }
        ],
        waitFor() {
            const sys = _sysOf(this);
            const r = _C(sys, 'pressswitch');
            return _P(sys) < LOW_CUT_IN && !!r && r.ncClosed === true;
        },
        waitMsg: '等待瓶压降到 1.0 MPa 以下、触点复位…',
        check() {
            const sys = _sysOf(this);
            const r = _C(sys, 'pressswitch');
            return !!r && r.ncClosed === true && !_C(sys, 'ac').isRunning();
        }
    },

    // ── 7. 切到 REM：触点已闭合 → 自动起动 ──
    {
        msg: '6. 切到 REM（遥控）：触点已闭合，压缩机自动起动。',
        mode: 'check',
        op: [
            {
                type: 'switch', target: 'ac', part: 'mode',
                msg: '把压缩机模式旋钮扳到 REM（遥控）',
                async act() {
                    await _setCompMode(this, _sysOf(this), 'remote');
                    const sys = _sysOf(this);
                    _tip(sys, 'REM 遥控：压力开关 NC 触点直接控制压缩机起停，触点已闭合 → 自动起动', 3000);
                }
            }
        ],
        waitFor() { return _C(_sysOf(this), 'ac').isRunning(); },
        waitMsg: '等待压缩机自动起动…',
        check() {
            const sys = _sysOf(this);
            const ac = _C(sys, 'ac');
            return ac.getMode() === 'remote' && ac.isRunning();
        }
    },

    // ── 8. 到上限：自动停止 ──
    {
        msg: '7. 瓶压升到 2.5 MPa：触点断开 → 压缩机自动停止。',
        mode: 'check',
        op: [
            {
                type: 'observe', target: 'pressswitch', part: 'nc',
                msg: '观察触点断开，压缩机随之停止',
                async act() {
                    const sys = _sysOf(this);
                    _tip(sys, `瓶压 ${_P(sys).toFixed(2)} MPa：${_contactText(sys)} → 压缩机自动停止（高位切出）`, 3000);
                    await _sleep(800);
                }
            }
        ],
        waitFor() {
            const sys = _sysOf(this);
            return _P(sys) > HIGH_CUT_OUT && !_C(sys, 'ac').isRunning();
        },
        waitMsg: '等待瓶压升到上限、压缩机自动停止…',
        check() {
            const sys = _sysOf(this);
            return _P(sys) > HIGH_CUT_OUT && !_C(sys, 'ac').isRunning();
        }
    },

    // ── 9. 再次到下限：再次自动起动（循环）──
    {
        msg: '8. 再打开截止阀放气：瓶压降到下限，压缩机又自动起动。',
        mode: 'check',
        op: [
            {
                type: 'switch', target: 'stopvalve', part: 'handle',
                msg: '重新打开截止阀（恢复用气）',
                async act() {
                    const sys = _sysOf(this);
                    const v = _C(sys, 'stopvalve');
                    if (v && !v.isOpen) _clickValve(sys);
                    _tip(sys, '恢复用气：瓶压继续下降，等压力开关再次动作', 2600);
                    await _sleep(600);
                }
            }
        ],
        waitFor() {
            const sys = _sysOf(this);
            return _P(sys) < LOW_CUT_IN && _C(sys, 'ac').isRunning();
        },
        waitMsg: '等待瓶压再次降到 1.0 MPa 以下、压缩机重新起动…',
        check() { return _C(_sysOf(this), 'ac').isRunning(); }
    },

    // ── 10. 测验 ──
    {
        msg: '测试题：为什么压缩机不会在动作值附近频繁起停？',
        mode: 'quiz',
        quizConfig: {
            question: '压力处在 1.0 ~ 2.5 MPa 之间时，压力开关的触点状态是？',
            options: [
                '保持上一次的状态不变（切换差 1.5 MPa，防止来回抖动、频繁起停）',
                '压力每变化一点就翻转一次触点',
                '始终闭合，压缩机连续运行',
                '始终断开，压缩机始终停止'
            ],
            answer: 0,
            analysis: '双位控制有切换差（本系统 1.5 MPa）：低于 1.0 MPa 才闭合、高于 2.5 MPa 才断开，中间区保持原状态。压缩机每次起动都要充到 2.5 MPa 才停，不会在 1.0 MPa 附近反复起停。'
        }
    },
];

// ─────────────────────────────────────────────────────────────────────────────
// 工作流注册表
// ─────────────────────────────────────────────────────────────────────────────
export const PROJECT_WORKFLOWS = {
    0: { id: 0, name: '1. 系统元器件认识', steps: WF_IDENTIFY },
    1: { id: 1, name: '2. 双位控制原理演练', steps: WF_TWO_POSITION },
};

// ─────────────────────────────────────────────────────────────────────────────
// 起动系统：接线 + 压缩机置 REM + 瓶压 0.85 MPa（低于下限，随即自动充气）
// ─────────────────────────────────────────────────────────────────────────────
export async function applyStartSystem() {
    const sys = _sysOf(this);
    if (!sys) return;
    applyAllPresets.call({ sys });
    const ac = _C(sys, 'ac');
    const cab = _C(sys, 'cab');
    const v = _C(sys, 'stopvalve');
    if (v && v.isOpen) _clickValve(sys);          // 关截止阀
    if (cab && cab.setPressure) cab.setPressure(0.85);
    if (ac && ac.setMode) ac.setMode('remote');
    await _sleep(300);
    _tip(sys, '系统已起动：压缩机 REM 遥控，由压力开关自动维持瓶压 1.0 ~ 2.5 MPa', 3200);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5 点步进：依次把瓶压置到 5 个点，观察压力开关触点何时翻转
// ─────────────────────────────────────────────────────────────────────────────
export function fiveStep() {
    const sys = _sysOf(this);
    const cab = _C(sys, 'cab');
    const relay = _C(sys, 'pressswitch');
    const ac = _C(sys, 'ac');
    if (!cab || !relay) return;

    // 逐点观察需要"静态"瓶压：切到 LOC 并停机、关闭截止阀
    if (ac) {
        if (ac.getMode() === 'remote') ac.setMode('local');
        if (ac.isRunning()) ac.stopGroup && ac.stopGroup.fire('click');
    }
    const v = _C(sys, 'stopvalve');
    if (v && v.isOpen) _clickValve(sys);

    const seq = [0.85, 2.90, 2.20, 0.95, 1.60];
    if (sys._pressStep === undefined || sys._pressStep >= seq.length - 1) sys._pressStep = -1;
    sys._pressStep += 1;
    const target = seq[sys._pressStep];

    if (cab.setPressure) cab.setPressure(target);
    relay.update(cab.pressure);

    const inBand = target > relay.lowSet && target < relay.highSet;
    const closed = relay.ncClosed;
    _tip(sys,
        `瓶压 ${target.toFixed(2)} MPa → 触点 ${closed ? 'NC 闭合（起动）' : 'NC 断开 / NO 闭合（停止）'}`
        + (inBand ? '　※在切换差内，保持原状态' : ''),
        3000);
}
