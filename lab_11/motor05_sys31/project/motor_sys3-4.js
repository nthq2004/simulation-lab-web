// 两台电动机顺序起动、顺序停止控制仿真工程
//   主回路：电源 → QF ─┬→ KM2 主触头 → 热元件 FR → 空压机 M1（im01）
//                      └→ KM1 主触头 → 风机 M2（im02，2/3 缩放）
//   控制回路：KM1 线圈回路（SB2 起动风机 / SB1 停止风机）
//            KM2 线圈回路（SB3 起动空压机 / SB4 停止空压机，串 KM1 常开 → 顺序起动）
//            SB1 两端并 KM2 常开 → 空压机运行时 SB1 被短接（顺序停止：先停空压机才能停风机）

import { DiagramACPower3P } from '../components/DiagramACPower3P.js';
import { DiagramThreePhaseACB } from '../components/DiagramThreePhaseACB.js';
import { InductionMotor2 } from '../components/InductionMotor2.js';
import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';
import { TsCurveDisplay } from '../components/TsCurveDisplay.js';
import { SinglePhaseFuse } from '../components/SinglePhaseFuse.js';
import { DiagramStopButton } from '../components/DiagramStopButton.js';
import { DiagramStartButton } from '../components/DiagramStartButton.js';
import { ControlTransformer } from '../device/ControlTransformer.js';
import { MainContact } from '../device/MainContact.js';
import { ContactorCoil } from '../device/ContactorCoil.js';
import { AuxNOContact } from '../device/AuxNOContact.js';
import { AuxNCContact } from '../device/AuxNCContact.js';
import { ThermalHeatElement } from '../device/ThermalHeatElement.js';
import { ThermalNCContact } from '../device/ThermalNCContact.js';

/** 本工程为**单页工程**：不创建 PageManager（consys.js 依长度 0 判定），
 *  全部元件同屏显示，工作流中不写 { type:'page' } 切页 op。 */
export const PROJECT_PAGES = [];

export const FAULT_CONFIGS = {
    km1coil_a1_poor: {
        id: 'km1coil_a1_poor',
        name: '接触器线圈 A1 端子接触不良',
        system: '控制回路',
        check()  { return window.sys?._poorContactPorts?.has('km1-coil_wire_a1'); },
        trigger() { (window.sys._poorContactPorts ??= new Set()).add('km1-coil_wire_a1'); },
        repair() { window.sys._poorContactPorts?.delete('km1-coil_wire_a1'); },
    },
    km1no1_com_poor: {
        id: 'km1no1_com_poor',
        name: '辅助常开 COM 端子接触不良',
        system: '控制回路',
        check()  { return window.sys?._poorContactPorts?.has('km1-no1_wire_com'); },
        trigger() { (window.sys._poorContactPorts ??= new Set()).add('km1-no1_wire_com'); },
        repair() { window.sys._poorContactPorts?.delete('km1-no1_wire_com'); },
    },
};

// ══════════════════════════════════════════════════════════════════════════════
// 工作流：1. 正反转控制电路分析（按平台「最新范式」编写）
//   · find   ：识别元件，箭头指向部件 / 组件中心（按钮指向「btn」热区）
//   · check  ：op 数组，逐个子操作「箭头指示 → 立即执行该 op 的 act → 停留观察」，
//              不把整步动作塞进 step.act()
//   · quiz   ：展示题目 → 指出正确选项 → 给出解析
//   · 每个 check() 与步骤描述逐项对应，演练 / 评估模式同样能判过
//   · 演示中的操作一律「模拟真实交互」：按钮走 mousedown/mouseup，断路器走手柄 click
// ══════════════════════════════════════════════════════════════════════════════

const _sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** 取 ControlSystem：act() 里 this 是 Workflow（this.sys 可用） */
function _sysOf(ctx) {
    if (ctx && ctx.sys) return ctx.sys;
    if (ctx && ctx.comps) return ctx;
    return typeof window !== 'undefined' ? window.sys : null;
}

/** 条件轮询等待（不写死 sleep 猜时间）；超时返回 false，不抛错 */
async function _waitFor(sys, cond, timeout = 15000, interval = 250) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
        let ok = false;
        try { ok = !!cond(); } catch (e) { ok = false; }
        if (ok) return true;
        await _sleep(interval);
    }
    return false;
}

/** 电动机实际转速 rpm（正转为正、反转由相序决定为负） */
function _rpm(sys) {
    return _rpmOf(sys, 'im01');
}

/** 指定电动机的转速 rpm（im01 = 空压机，im02 = 风机） */
function _rpmOf(sys, compId) {
    const m = sys && sys.comps ? sys.comps[compId] : null;
    return m && typeof m.rpm === 'number' ? m.rpm : 0;
}

/** 接触器 / 继电器是否吸合（线圈是否得电） */
function _coilOn(sys, compId) {
    const c = sys && sys.comps ? sys.comps[compId] : null;
    if (!c) return false;
    if (c.deviceRef && typeof c.deviceRef.isPickup === 'function') return !!c.deviceRef.isPickup();
    return !!c._lastPickup;
}

/** 模拟一次真实点击（优先触发组件自身命中节点的 click 逻辑） */
function _clickPart(sys, compId, partId) {
    const comp = sys && sys.comps ? sys.comps[compId] : null;
    const node = comp && typeof comp.getClickablePartNode === 'function'
        ? comp.getClickablePartNode(partId) : null;
    if (!node) return false;
    node.fire('click', { evt: { cancelBubble: false } });
    if (sys.redrawAll) sys.redrawAll();
    return true;
}

/** 按住按钮 holdMs 再松开（真实 mousedown / mouseup；松开后由接触器自锁保持） */
async function _pressButton(sys, compId, holdMs = 900) {
    const comp = sys && sys.comps ? sys.comps[compId] : null;
    if (!comp) return false;
    const node = typeof comp.getClickablePartNode === 'function' ? comp.getClickablePartNode('btn') : null;
    if (node) {
        node.fire('mousedown', { evt: {} });
        await _sleep(holdMs);
        node.fire('mouseup', { evt: {} });
    } else if (typeof comp.setManualOverride === 'function') {
        comp.setManualOverride(true);
        await _sleep(holdMs);
        comp.setManualOverride(false);
    } else {
        return false;
    }
    if (sys.redrawAll) sys.redrawAll();
    return true;
}

/** 合闸 / 分闸：点断路器手柄热区；取不到节点时才用公开方法兜底 */
function _setBreaker(sys, closed) {
    const acb = sys && sys.comps ? sys.comps['acb'] : null;
    if (!acb) return;
    if (closed && !acb.isClosed()) {
        if (!_clickPart(sys, 'acb', 'handle') && typeof acb.close === 'function') acb.close();
    } else if (!closed && acb.isClosed()) {
        if (!_clickPart(sys, 'acb', 'handle') && typeof acb.open === 'function') acb.open();
    }
}

export const PROJECT_WORKFLOWS = {
    'sequential-start-stop': {
        id: 'sequential-start-stop', name: '1. 顺序起动、顺序停止电路分析',
        steps: [
            {
                msg: '第 1 步：按下自动接线按钮，接通电路，并合上电源开关 QF。',
                mode: 'check',
                op: [
                    {
                        type: 'wire', msg: '点击工具栏「自动接线」，接好主回路与控制回路',
                        async act() {
                            const sys = this.sys;
                            _autoWire(sys);
                            await _sleep(800);
                        },
                    },
                    {
                        type: 'switch', target: 'acb', part: 'handle', msg: '合上电源开关 QF，接通电路',
                        async act() {
                            const sys = this.sys;
                            _setBreaker(sys, true);
                            await _waitFor(sys, () => sys.comps['acb'] && sys.comps['acb'].isClosed(), 6000);
                            await _sleep(600);       // 留出看清「两台电动机都不转」的时间
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const c = (a, b) => sys.isPortConnected(a, b);
                    const mainOk = c('ac_wire_u', 'acb_wire_l1')
                        && c('acb_wire_t1', 'km2-mc_wire_l1')       // KM2 → 空压机
                        && c('km2-mc_wire_t1', 'fr_wire_l1')
                        && c('fr_wire_t1', 'im01_wire_u1')
                        && c('acb_wire_t1', 'km1-mc_wire_l1')       // KM1 → 风机
                        && c('km1-mc_wire_t1', 'im02_wire_u1');
                    const ctrlOk = c('tc_wire_s2', 'sb_wire_nc3')
                        && c('sb_wire_nc4', 'ss_wire_no1')          // 风机支路
                        && c('sb_wire_nc4', 'sb4_wire_nc3')         // 空压机支路
                        && c('km1-no2_wire_no', 'km2-coil_wire_a1') // 顺序起动联锁
                        && c('sb_wire_nc3', 'km2-no2_wire_com');    // 顺序停止联锁
                    return mainOk && ctrlOk && !!sys.comps['acb'] && sys.comps['acb'].isClosed()
                        && Math.abs(_rpmOf(sys, 'im01')) < 50 && Math.abs(_rpmOf(sys, 'im02')) < 50;
                },
            },
            {
                msg: '第 2 步：按空压机起动按钮 SB3，空压机不得电、不能运行。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'sb3', part: 'btn', msg: '按住空压机起动按钮 SB3（KM1 常开未闭合，KM2 不能吸合）',
                        async act() {
                            const sys = this.sys;
                            await _pressButton(sys, 'sb3', 1200);
                            await _sleep(600);
                            // 记「本轮确实达成过」：松手后状态不变，但演练模式仍需知道按过
                            this._projFlag.s2 = !_coilOn(sys, 'km2-coil') && Math.abs(_rpmOf(sys, 'im01')) < 50;
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const sb3 = sys.comps['sb3'];
                    const notStarted = !_coilOn(sys, 'km2-coil') && Math.abs(_rpmOf(sys, 'im01')) < 50;
                    const pressed = !!(sb3 && (sb3._isPressed || sb3._everPressed));
                    return notStarted && (pressed || !!(this._projFlag && this._projFlag.s2));
                },
            },
            {
                msg: '第 3 步：先按 SB2 起动风机，再按 SB3 起动空压机。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'ss', part: 'btn', msg: '按住风机起动按钮 SB2，风机起动',
                        async act() {
                            const sys = this.sys;
                            await _pressButton(sys, 'ss', 900);
                            await _waitFor(sys, () => _rpmOf(sys, 'im02') > 1000, 15000);
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'btn', target: 'sb3', part: 'btn', msg: '再按住空压机起动按钮 SB3（KM1 已吸合，允许起动）',
                        async act() {
                            const sys = this.sys;
                            await _pressButton(sys, 'sb3', 900);
                            await _waitFor(sys, () => _rpmOf(sys, 'im01') > 1000, 15000);
                            await _sleep(600);
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    return _coilOn(sys, 'km1-coil') && _rpmOf(sys, 'im02') > 1000
                        && _coilOn(sys, 'km2-coil') && _rpmOf(sys, 'im01') > 1000;
                },
            },
            {
                msg: '第 4 步：按风机停止按钮 SB1，风机无法停止。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'sb', part: 'btn', msg: '按住风机停止按钮 SB1（被 KM2 常开短接）',
                        async act() {
                            const sys = this.sys;
                            await _pressButton(sys, 'sb', 1600);
                            // 松手后风机仍在运行，记录本轮达成过（演练模式兜底）
                            this._projFlag.s4 = _coilOn(sys, 'km1-coil') && _rpmOf(sys, 'im02') > 1000;
                            await _sleep(500);
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const sb = sys.comps['sb'];
                    const running = _coilOn(sys, 'km1-coil') && _rpmOf(sys, 'im02') > 1000;
                    const pressed = !!(sb && sb._isPressed);
                    return running && (pressed || !!(this._projFlag && this._projFlag.s4));
                },
            },
            {
                msg: '第 5 步：按 SB4 停空压机，再按 SB1 停风机。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'sb4', part: 'btn', msg: '按住空压机停止按钮 SB4，空压机停车',
                        async act() {
                            const sys = this.sys;
                            await _pressButton(sys, 'sb4', 900);
                            await _waitFor(sys, () => !_coilOn(sys, 'km2-coil'), 6000);
                            await _waitFor(sys, () => Math.abs(_rpmOf(sys, 'im01')) < 200, 20000);
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'btn', target: 'sb', part: 'btn', msg: '再按住风机停止按钮 SB1，风机停车',
                        async act() {
                            const sys = this.sys;
                            await _pressButton(sys, 'sb', 900);
                            await _waitFor(sys, () => Math.abs(_rpmOf(sys, 'im02')) < 200, 20000);
                            await _sleep(400);
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    return !_coilOn(sys, 'km2-coil') && Math.abs(_rpmOf(sys, 'im01')) < 500
                        && !_coilOn(sys, 'km1-coil') && Math.abs(_rpmOf(sys, 'im02')) < 500;
                },
            },
            {
                msg: '第 6 步：测试题——设置连锁控制的目的。',
                mode: 'quiz',
                quizConfig: {
                    question: '在空压机与风机顺序控制电路中，设置连锁控制（KM1 常开触点串入 KM2 线圈回路、KM2 常开触点并接在风机停止按钮 SB1 两端）的目的是什么？',
                    options: [
                        '保证先起动风机、后起动空压机，先停空压机、后停风机，避免空压机在无冷却风的情况下运行',
                        '缩短两台电动机的起动时间',
                        '防止两台电动机同时过载烧毁',
                        '提高电动机的功率因数',
                    ],
                    answer: 0,
                    analysis: 'KM1（风机）常开触点串在 KM2（空压机）线圈回路中，风机不起动则空压机不能起动（顺序起动）；KM2 常开触点并接在 SB1 两端，空压机运行时 SB1 被短接，风机停不下来，必须先停空压机（顺序停止）。这样可保证空压机始终在风机运行（通风冷却）的前提下工作。',
                },
            },
        ],
    },
};

export const componentConfigs = [
    { Class: DiagramACPower3P, id: 'ac', x: 80, y: 30, vRms: 220, freq: 50, isOn: true, phaseSeq: 'pos', visible: true },
    { Class: DiagramThreePhaseACB, id: 'acb', x: 80, y: 140, height: 105, initState: 'off', label: 'QF', ratedVoltage: 380, ratedCurrent: 100, tripCurrent: 10, visible: true },
    // 主回路支路 1（空压机）：KM2 主触头 → 热元件 FR → 空压机 M1
    { Class: MainContact, id: 'km2-mc', x: 70, y: 350, height: 105, deviceid: 'KM2', visible: true },
    { Class: ThermalHeatElement, id: 'fr', x: 70, y: 540, height: 100, deviceid: 'FR1', ratedCurrent: 100, tripClass: 20, visible: true },
    { Class: InductionMotor2, id: 'im01', x: 40, y: 680, label: '空压机', visible: true,
        R1: 0.50, Lsigma1: 0.00334, Rc: 300, Lm: 0.0796,
        R2: 0.46, Lsigma2: 0.00334,
        J: 0.12, B: 0.01, polePairs: 2,
        ratedPower: 10, ratedSpeed: 1440,
        simpleModel: true, loadTorque: 20 },
    // 主回路支路 2（风机）：KM1 主触头 → 风机 M2（整机按 2/3 缩小）
    { Class: MainContact, id: 'km1-mc', x: 310, y: 350, height: 105, deviceid: 'KM1', visible: true },
    { Class: InductionMotor2, id: 'im02', x: 318, y: 700, label: '风机', scale: 2 / 3, visible: true,
        R1: 0.60, Lsigma1: 0.00334, Rc: 360, Lm: 0.0796,
        R2: 0.56, Lsigma2: 0.00334,
        J: 0.10, B: 0.01, polePairs: 2,
        ratedPower: 7.5, ratedSpeed: 1440,
        simpleModel: true, loadTorque: 15 },

    // 控制回路：熔断器 → 控制变压器 → 停止按钮 → [正转支路|反转支路] → 热继电器常闭 → 熔断器 → 回到变压器
    { Class: SinglePhaseFuse, id: 'fu4', x: 280, y: 150, label: 'FU4', ratedCurrent: 5, rotation: -90, visible: true },
    { Class: ControlTransformer, id: 'tc', x: 420, y: 110, primaryVoltage: 380, secondaryVoltage: 220, visible: true },
    { Class: SinglePhaseFuse, id: 'fu5', x: 580, y: 160, label: 'FU5', ratedCurrent: 5, rotation: -90, visible: true },
    { Class: DiagramStopButton, id: 'sb', x: 680, y: 200, visible: true, label: 'SB1' },
    // SB1（风机停止）下面：KM2 常开触点，与 SB1 并联 —— 空压机运行时 SB1 被短接（顺序停止）
    { Class: AuxNOContact, id: 'km2-no2', x: 680, y: 300, deviceid: 'KM2', visible: true },
    // ── 风机（KM1）起停支路：SB2 起动 ∥ KM1 自锁 ──
    { Class: DiagramStartButton, id: 'ss', x: 980, y: 190, visible: true, label: 'SB2' },
    { Class: AuxNOContact, id: 'km1-no1', x: 980, y: 300, deviceid: 'KM1', visible: true },
    { Class: ContactorCoil, id: 'km1-coil', x: 1180, y: 200, deviceid: 'KM1', visible: true },
    // ── 空压机（KM2）起停支路：SB4 停止 → SB3 起动 ∥ KM2 自锁 → KM1 常开（顺序起动）→ KM2 线圈 ──
    { Class: DiagramStopButton, id: 'sb4', x: 800, y: 400, visible: true, label: 'SB4' },
    { Class: DiagramStartButton, id: 'sb3', x: 980, y: 400, visible: true, label: 'SB3' },
    { Class: AuxNOContact, id: 'km2-no1', x: 980, y: 500, deviceid: 'KM2', visible: true },
    { Class: AuxNOContact, id: 'km1-no2', x: 1200, y: 400, deviceid: 'KM1', visible: true },
    { Class: ContactorCoil, id: 'km2-coil', x: 1380, y: 400, deviceid: 'KM2', visible: true },
    { Class: ThermalNCContact, id: 'fr-nc', x: 1350, y: 100, deviceid: 'FR1', visible: true },

    { Class: TsCurveDisplay, id: 'ts-curve', x: 1350, y: 100, visible: false, quadrants: 1 },
    { Class: Multimeter, id: 'multimeter', x: 1080, y: 440, visible: false },    
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1250, y: 180, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 120, y: 120, visible: false },
];

// ─── 接线辅助 ───

function _autoWire(sys) {
    sys.conns.length = 0;
    const cons = [
        // ───── 主回路 ─────
        // 电源 → 断路器
        { from: 'ac_wire_u', to: 'acb_wire_l1', type: 'wire' },
        { from: 'ac_wire_v', to: 'acb_wire_l2', type: 'wire' },
        { from: 'ac_wire_w', to: 'acb_wire_l3', type: 'wire' },
        // 支路 1（空压机）：QF → KM2 主触头 → 热元件 FR → 空压机 M1（星形接法）
        { from: 'acb_wire_t1', to: 'km2-mc_wire_l1', type: 'wire' },
        { from: 'acb_wire_t2', to: 'km2-mc_wire_l2', type: 'wire' },
        { from: 'acb_wire_t3', to: 'km2-mc_wire_l3', type: 'wire' },
        { from: 'km2-mc_wire_t1', to: 'fr_wire_l1', type: 'wire' },
        { from: 'km2-mc_wire_t2', to: 'fr_wire_l2', type: 'wire' },
        { from: 'km2-mc_wire_t3', to: 'fr_wire_l3', type: 'wire' },
        { from: 'fr_wire_t1', to: 'im01_wire_u1', type: 'wire' },
        { from: 'fr_wire_t2', to: 'im01_wire_v1', type: 'wire' },
        { from: 'fr_wire_t3', to: 'im01_wire_w1', type: 'wire' },
        { from: 'im01_wire_u2', to: 'im01_wire_v2', type: 'wire' },
        { from: 'im01_wire_v2', to: 'im01_wire_w2', type: 'wire' },
        // 支路 2（风机）：QF → KM1 主触头 → 风机 M2（星形接法）
        { from: 'acb_wire_t1', to: 'km1-mc_wire_l1', type: 'wire' },
        { from: 'acb_wire_t2', to: 'km1-mc_wire_l2', type: 'wire' },
        { from: 'acb_wire_t3', to: 'km1-mc_wire_l3', type: 'wire' },
        { from: 'km1-mc_wire_t1', to: 'im02_wire_u1', type: 'wire' },
        { from: 'km1-mc_wire_t2', to: 'im02_wire_v1', type: 'wire' },
        { from: 'km1-mc_wire_t3', to: 'im02_wire_w1', type: 'wire' },
        { from: 'im02_wire_u2', to: 'im02_wire_v2', type: 'wire' },
        { from: 'im02_wire_v2', to: 'im02_wire_w2', type: 'wire' },

        // ───── 控制回路电源 ─────
        { from: 'acb_wire_t3', to: 'fu4_wire_l', type: 'wire' },
        { from: 'fu4_wire_t', to: 'tc_wire_p1', type: 'wire' },
        { from: 'km2-mc_wire_l2', to: 'tc_wire_p2', type: 'wire' },

        // ───── 停止按钮 SB1（风机停止，常闭）+ KM2 常开并联（顺序停止）─────
        { from: 'tc_wire_s2', to: 'sb_wire_nc3', type: 'wire' },
        { from: 'sb_wire_nc3', to: 'km2-no2_wire_com', type: 'wire' },
        { from: 'km2-no2_wire_no', to: 'sb_wire_nc4', type: 'wire' },

        // ───── 风机（KM1）支路：SB2 ∥ KM1 自锁 → KM1 线圈 ─────
        { from: 'sb_wire_nc4', to: 'ss_wire_no1', type: 'wire' },
        { from: 'ss_wire_no1', to: 'km1-no1_wire_com', type: 'wire' },
        { from: 'km1-no1_wire_no', to: 'ss_wire_no2', type: 'wire' },
        { from: 'ss_wire_no2', to: 'km1-coil_wire_a1', type: 'wire' },

        // ───── 空压机（KM2）支路：SB4 停止 → SB3 ∥ KM2 自锁 → KM1 常开（顺序起动）→ KM2 线圈 ─────
        { from: 'km2-no2_wire_no', to: 'sb4_wire_nc3', type: 'wire' },
        { from: 'sb4_wire_nc4', to: 'sb3_wire_no1', type: 'wire' },
        { from: 'sb3_wire_no1', to: 'km2-no1_wire_com', type: 'wire' },
        { from: 'km2-no1_wire_no', to: 'sb3_wire_no2', type: 'wire' },
        { from: 'sb3_wire_no2', to: 'km1-no2_wire_com', type: 'wire' },
        { from: 'km1-no2_wire_no', to: 'km2-coil_wire_a1', type: 'wire' },

        // ───── 线圈回零线：热继电器常闭 → FU5 → 变压器副边 s1 ─────
        { from: 'km1-coil_wire_a2', to: 'fr-nc_wire_nc', type: 'wire' },
        { from: 'km2-coil_wire_a2', to: 'fr-nc_wire_nc', type: 'wire' },
        { from: 'fr-nc_wire_com', to: 'fu5_wire_t', type: 'wire' },
        { from: 'fu5_wire_l', to: 'tc_wire_s1', type: 'wire' },
    ];
    cons.forEach(c => sys.connMgr.addConn(c));
    sys.redrawAll();
}

function _powerOn(sys) {
    //将空气断路器合上
    const acb = sys.comps['acb'];
    if (acb) {
        acb.close();
    }
}

export function initSlider(_sys) { }

/**
 * 自动接线。
 * ⚠ 平台约定：`ControlSystem.init()` 会以 `applyAllPresets.call(this, { init: true })` 调用本函数
 * （此时 this 是 ControlSystem，没有 this.sys），**初始化阶段不预接线**；
 * 只有工具栏「自动接线」（WorkflowManager 调用，this.sys 存在）才把线全部接好。
 */
export function applyAllPresets(opts) {
    if (opts && opts.init) return;
    const sys = _sysOf(this);
    if (!sys || !sys.connMgr) return;
    _autoWire(sys);
}

/** 起动系统：接好线并合上电源开关 QF（电动机待操作，不自行起动） */
export async function applyStartSystem() {
    const sys = _sysOf(this);
    if (!sys || !sys.connMgr) return;
    _autoWire(sys);
    await _sleep(300);
    _powerOn(sys);
    if (sys.redrawAll) sys.redrawAll();
}

/**
 * 5 点步进：依次演示「接线合闸 → 按 SB3（空压机，无效）→ 按 SB2 起动风机 →
 * 按 SB3 起动空压机并试按 SB1（停不掉风机）→ 先按 SB4 停空压机、再按 SB1 停风机」。
 */
let _step5Idx = 0;
export function fiveStep() {
    const sys = _sysOf(this);
    if (!sys) return;
    const seq = [
        async () => {                                   // ① 接线并合闸
            _autoWire(sys);
            await _sleep(300);
            _setBreaker(sys, true);
        },
        async () => { await _pressButton(sys, 'sb3', 900); },   // ② SB3 空压机起动：KM1 未吸合，无效
        async () => { await _pressButton(sys, 'ss', 900); },    // ③ SB2 → KM1 吸合，风机起动
        async () => {                                           // ④ SB3 → 空压机起动，再按 SB1（停不掉风机）
            await _pressButton(sys, 'sb3', 900);
            await _sleep(1200);
            await _pressButton(sys, 'sb', 900);
        },
        async () => {                                           // ⑤ 先按 SB4 停空压机，再按 SB1 停风机
            await _pressButton(sys, 'sb4', 900);
            await _sleep(400);
            await _pressButton(sys, 'sb', 900);
        },
    ];
    const act = seq[_step5Idx % seq.length];
    _step5Idx = (_step5Idx + 1) % seq.length;
    act().catch(() => { });
}
