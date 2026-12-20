// 三相异步电动机正反转控制仿真工程

import { DiagramACPower3P } from '../components/DiagramACPower3P.js';
import { DiagramThreePhaseACB } from '../components/DiagramThreePhaseACB.js';
import { InductionMotor2 } from '../components/InductionMotor2.js';
import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { TsCurveDisplay } from '../components/TsCurveDisplay.js';
import { SinglePhaseFuse } from '../components/SinglePhaseFuse.js';
import { DiagramStopButton } from '../components/DiagramStopButton.js';
import { DiagramStartButton } from '../components/DiagramStartButton.js';
import { Switch } from '../components/Switch.js';
import { ControlTransformer } from '../device/ControlTransformer.js';
import { MainContact } from '../device/MainContact.js';
import { ContactorCoil } from '../device/ContactorCoil.js';
import { AuxNOContact } from '../device/AuxNOContact.js';
import { AuxNCContact } from '../device/AuxNCContact.js';
import { ThermalHeatElement } from '../device/ThermalHeatElement.js';
import { ThermalNCContact } from '../device/ThermalNCContact.js';
import { CarriageControl } from '../components/CarriageControl.js';

// 单页工程：不启用 PageManager（长度为 0 时 consys.js 不会创建 pageMgr）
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

const _sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** 条件轮询等待（不写死 sleep 猜时间） */
async function _waitUntil(cond, timeout = 30000, interval = 150) {
    const now = () => (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const t0 = now();
    while (!cond()) {
        if (now() - t0 > timeout) return false;
        await _sleep(interval);
    }
    return true;
}

function _cart(sys) {
    return (sys && sys.comps) ? sys.comps['carriage'] : null;
}

/** 接触器是否吸合（按线圈设备状态判断） */
function _pickup(sys, compId) {
    const c = (sys && sys.comps) ? sys.comps[compId] : null;
    return !!(c && c.deviceRef && typeof c.deviceRef.isPickup === 'function' && c.deviceRef.isPickup());
}

/**
 * 真实按下按钮：优先通过部件命中节点派发 mousedown/mouseup（触发组件自身逻辑），
 * 取不到节点时回退到 setManualOverride。按住时间足够长，保证自锁触头来得及闭合。
 */
async function _pressButton(sys, compId, partId = 'btn', holdMs = 900) {
    const comp = (sys && sys.comps) ? sys.comps[compId] : null;
    if (!comp) return;
    const node = (typeof comp.getClickablePartNode === 'function') ? comp.getClickablePartNode(partId) : null;
    if (node && typeof node.fire === 'function') {
        node.fire('mousedown', { evt: { button: 0 } }, true);
        await _sleep(holdMs);
        node.fire('mouseup', { evt: { button: 0 } }, true);
        return;
    }
    if (typeof comp.setManualOverride === 'function') {
        comp.setManualOverride(true);
        await _sleep(holdMs);
        comp.setManualOverride(false);
    }
}

export const PROJECT_WORKFLOWS = {
    // ─── 流程 1：行程开关（限位开关）特性 —— 常开触头不接线，撞限位后电动机停转 ───
    'limit-switch-characteristic': {
        id: 'limit-switch-characteristic',
        name: '1. 行程开关（限位开关）特性',
        steps: [
            {
                msg: '第 1 步：自动接线，并合上电源开关 QF。',
                mode: 'check',
                op: [
                    {
                        type: 'wire', msg: '点击工具栏「自动接线」，接好主回路与控制回路',
                        async act() {
                            _autoWire(this.sys);
                            const cart = _cart(this.sys);
                            if (cart) cart.resetCart();     // 小车回到初始位置，便于观察本次行程
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'switch', target: 'acb', msg: '合上电源开关 QF，接通三相电源',
                        async act() {
                            const acb = this.sys.comps['acb'];
                            if (acb && !acb.isClosed()) acb.close();
                            await _sleep(700);
                        },
                    },
                ],
                check() {
                    const c = (a, b) => this.sys.isPortConnected(a, b);
                    const acb = this.sys.comps['acb'];
                    return !!(acb && acb.isClosed())
                        && c('ac_wire_u', 'acb_wire_l1')
                        && c('km1-mc_wire_t1', 'fr_wire_l1')
                        && c('fr_wire_t1', 'im01_wire_u1')
                        && c('tc_wire_s2', 'sb_wire_nc3')
                        && c('sqa-nc_wire_nc', 'km2-coil_wire_a1');
                },
            },
            {
                msg: '第 2 步：按下正转按钮 SB2，电动机正转带动小车右移；小车碰撞右侧限位开关 B 后停止。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'ss', part: 'btn', msg: '按下正转起动按钮 SB2（KM1 吸合、电动机正转）',
                        async act() { await _pressButton(this.sys, 'ss', 'btn', 900); },
                    },
                    {
                        type: 'observe', target: 'carriage', part: 'cart',
                        msg: '电动机正转，小车向右移动（车轮滚动）',
                        async act() { await _waitUntil(() => _cart(this.sys).getCartRatio() > 0.55, 20000); },
                    },
                    {
                        type: 'observe', target: 'carriage', part: 'sw-b',
                        msg: '小车压上限位开关 B：舌片缩短、电动机停转',
                        async act() {
                            await _waitUntil(() => _cart(this.sys).isPressed('B'), 30000);
                            await _sleep(1500);      // 停留观察：舌片缩短 + KM1 释放
                        },
                    },
                ],
                check() {
                    const cart = _cart(this.sys);
                    if (!cart) return false;
                    if (cart.isPressed('B')) this._projFlag.s2Hit = true;
                    return !!this._projFlag.s2Hit && !_pickup(this.sys, 'km1-coil');
                },
            },
            {
                msg: '第 3 步：测试题——小车到达最右端时自动停止的原因。',
                mode: 'quiz',
                quizConfig: {
                    question: '小车向右移动到最右端、碰撞限位开关 B 后，电动机自动停止运行，其原因是（　）。',
                    options: [
                        '限位开关 B 的常闭触头断开，切断 KM1 线圈回路，KM1 释放、电动机断电停转',
                        '限位开关 B 的常开触头闭合，使 KM2 得电，电动机被反接制动而停车',
                        '热继电器 FR 动作，切断电动机主回路',
                        '电源开关 QF 自动跳闸',
                    ],
                    answer: 0,
                    analysis: '限位开关 B 的常闭触头串接在 KM1 线圈回路中，小车撞到 B 时其常闭触头断开，KM1 线圈失电释放，主触头断开使电动机停电，小车停在此极限位置；B 的常开触头同时闭合（本实验未接线，若按流程 2 接入 KM2 自锁回路即可自动反转）。',
                },
            },
            {
                msg: '第 4 步：按下反转按钮 SB3，电动机反转，观察小车左移、限位开关 B 复位。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'sb3', part: 'btn', msg: '按下反转起动按钮 SB3（KM2 吸合、电动机反转）',
                        async act() { await _pressButton(this.sys, 'sb3', 'btn', 900); },
                    },
                    {
                        type: 'observe', target: 'carriage', part: 'sw-b',
                        msg: '小车离开 B，舌片恢复原长、常闭触头重新闭合',
                        async act() {
                            await _waitUntil(() => !_cart(this.sys).isPressed('B'), 10000);
                            await _sleep(600);
                        },
                    },
                    {
                        type: 'observe', target: 'carriage', part: 'cart',
                        msg: '电动机反转，小车向左移动（车轮反向滚动）',
                        async act() { await _waitUntil(() => _cart(this.sys).getCartRatio() < 0.8, 20000); },
                    },
                ],
                check() {
                    const cart = _cart(this.sys);
                    if (!cart) return false;
                    if (!cart.isPressed('B') && cart.getCartRatio() < 0.85) this._projFlag.s4Left = true;
                    return !!this._projFlag.s4Left && _pickup(this.sys, 'km2-coil');
                },
            },
        ],
    },

    // ─── 流程 2：小车自动往返接线与控制 —— 接入两只常开触头后实现自动往返 ───
    'carriage-auto-reciprocation': {
        id: 'carriage-auto-reciprocation',
        name: '2. 小车自动往返接线与控制',
        steps: [
            {
                msg: '第 1 步：自动接线，合上电源开关 QF。',
                mode: 'check',
                op: [
                    {
                        type: 'wire', msg: '点击工具栏「自动接线」，接好主回路与控制回路',
                        async act() {
                            _autoWire(this.sys);
                            const cart = _cart(this.sys);
                            if (cart) cart.resetCart();     // 小车回到初始位置，便于观察本次行程
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'switch', target: 'acb', msg: '合上电源开关 QF，接通三相电源',
                        async act() {
                            const acb = this.sys.comps['acb'];
                            if (acb && !acb.isClosed()) acb.close();
                            await _sleep(700);
                        },
                    },
                ],
                check() {
                    const c = (a, b) => this.sys.isPortConnected(a, b);
                    const acb = this.sys.comps['acb'];
                    return !!(acb && acb.isClosed())
                        && c('ac_wire_u', 'acb_wire_l1')
                        && c('fr_wire_t1', 'im01_wire_u1')
                        && c('tc_wire_s2', 'sb_wire_nc3');
                },
            },
            {
                msg: '第 2 步：把 SQA、SQB 的常开触头分别并联到 KM1、KM2 自锁触头两端。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'sqa-no', ports: ['sqa-no_wire_com', 'km1-no1_wire_com'],
                        msg: 'SQA 常开触头一端 → KM1 自锁触头左端（com）',
                        async act() {
                            this.sys.connMgr.addConn({ from: 'sqa-no_wire_com', to: 'km1-no1_wire_com', type: 'wire' });
                            this.sys.redrawAll();
                        },
                    },
                    {
                        type: 'observe', target: 'sqa-no', ports: ['sqa-no_wire_no', 'km1-no1_wire_no'],
                        msg: 'SQA 常开触头另一端 → KM1 自锁触头右端（no）',
                        async act() {
                            this.sys.connMgr.addConn({ from: 'sqa-no_wire_no', to: 'km1-no1_wire_no', type: 'wire' });
                            this.sys.redrawAll();
                        },
                    },
                    {
                        type: 'observe', target: 'sqb-no', ports: ['sqb-no_wire_com', 'km2-no1_wire_com'],
                        msg: 'SQB 常开触头一端 → KM2 自锁触头左端（com）',
                        async act() {
                            this.sys.connMgr.addConn({ from: 'sqb-no_wire_com', to: 'km2-no1_wire_com', type: 'wire' });
                            this.sys.redrawAll();
                        },
                    },
                    {
                        type: 'observe', target: 'sqb-no', ports: ['sqb-no_wire_no', 'km2-no1_wire_no'],
                        msg: 'SQB 常开触头另一端 → KM2 自锁触头右端（no）',
                        async act() {
                            this.sys.connMgr.addConn({ from: 'sqb-no_wire_no', to: 'km2-no1_wire_no', type: 'wire' });
                            this.sys.redrawAll();
                        },
                    },
                ],
                check() {
                    const c = (a, b) => this.sys.isPortConnected(a, b);
                    return c('sqa-no_wire_com', 'km1-no1_wire_com')
                        && c('sqa-no_wire_no', 'km1-no1_wire_no')
                        && c('sqb-no_wire_com', 'km2-no1_wire_com')
                        && c('sqb-no_wire_no', 'km2-no1_wire_no');
                },
            },
            {
                msg: '第 3 步：按下正转按钮 SB2，观察小车自动往返运动。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'ss', part: 'btn', msg: '按下正转起动按钮 SB2（KM1 吸合、电动机正转）',
                        async act() { await _pressButton(this.sys, 'ss', 'btn', 900); },
                    },
                    {
                        type: 'observe', target: 'carriage', part: 'cart',
                        msg: '小车向右移动，直到碰撞右侧限位开关 B',
                        async act() { await _waitUntil(() => _cart(this.sys).isPressed('B'), 35000); },
                    },
                    {
                        type: 'observe', target: 'carriage', part: 'sw-b',
                        msg: 'B 的常开触头闭合 → KM2 自动吸合，小车反向（向左）运动',
                        async act() {
                            const sys = this.sys;
                            await _waitUntil(() => _pickup(sys, 'km2-coil') && !_pickup(sys, 'km1-coil'), 15000);
                            await _sleep(800);
                        },
                    },
                    {
                        type: 'observe', target: 'carriage', part: 'cart',
                        msg: '小车向左移动（自动往返），手不动按钮',
                        async act() { await _waitUntil(() => _cart(this.sys).getCartRatio() < 0.55, 25000); },
                    },
                ],
                check() {
                    const cart = _cart(this.sys);
                    if (!cart) return false;
                    if (cart.isPressed('B')) this._projFlag.s3HitB = true;
                    if (this._projFlag.s3HitB && cart.getCartRatio() < 0.9 && _pickup(this.sys, 'km2-coil')) {
                        this._projFlag.s3Back = true;
                    }
                    return !!this._projFlag.s3Back;
                },
            },
            {
                msg: '第 4 步：测试题——常开触头在自动往返中的作用。',
                mode: 'quiz',
                quizConfig: {
                    question: 'SQA、SQB 的常开触头并联在正反转按钮（各自锁触头）两端，它们在小车自动往返中起的作用是（　）。',
                    options: [
                        '小车撞到限位开关时，该开关的常开触头闭合，自动短接起动按钮回路使另一台接触器吸合，实现自动换向',
                        '小车撞到限位开关时，常开触头闭合把电动机直接短接，使电动机迅速停止',
                        '常开触头只在按下起动按钮时闭合，用来代替接触器的自锁触头',
                        '常开触头用于发出"小车已到位"的声光信号，不参与控制',
                    ],
                    answer: 0,
                    analysis: '小车撞到 B（或 A）时，该限位开关的常闭触头先断开原来的接触器，使其释放；同时它的常开触头闭合——由于它并联在另一台接触器「自锁触头」的两端，等于短接了自锁触头所在的这条支路（等效于按下起动按钮），另一台接触器立即吸合并经自身自锁触头保持，电动机反向运转。小车每到一个极限位置就自动换向，形成往复运动。',
                },
            },
        ],
    },
};

export const componentConfigs = [
    { Class: DiagramACPower3P, id: 'ac', x: 280, y: 30, vRms: 220, freq: 50, isOn: true, phaseSeq: 'pos', visible: true },
    { Class: DiagramThreePhaseACB, id: 'acb', x: 280, y: 140, height: 105, initState: 'off', label: 'QF', ratedVoltage: 380, ratedCurrent: 100, tripCurrent: 10, visible: true },
    // 主回路：KM2（反转）主触头在左，KM1（正转）主触头在右
    { Class: MainContact, id: 'km2-mc', x: 10, y: 350, height: 105, deviceid: 'KM2', visible: true },
    { Class: MainContact, id: 'km1-mc', x: 270, y: 350, height: 105, deviceid: 'KM1', visible: true },
    { Class: ThermalHeatElement, id: 'fr', x: 270, y: 540, height: 100, deviceid: 'FR1', ratedCurrent: 100, tripClass: 20, visible: true },
    { Class: InductionMotor2, id: 'im01', x: 240, y: 700, visible: true,
        R1: 0.50, Lsigma1: 0.00334, Rc: 300, Lm: 0.0796,
        R2: 0.46, Lsigma2: 0.00334,
        J: 0.12, B: 0.01, polePairs: 2,
        ratedPower: 10, ratedSpeed: 1440,
        simpleModel: true, loadTorque: 20 },

    // 控制回路：熔断器 → 控制变压器 → 停止按钮 → [正转支路|反转支路] → 热继电器常闭 → 熔断器 → 回到变压器
    { Class: SinglePhaseFuse, id: 'fu4', x: 480, y: 150, label: 'FU4', ratedCurrent: 5, rotation: -90, visible: true },
    { Class: ControlTransformer, id: 'tc', x: 620, y: 110, primaryVoltage: 380, secondaryVoltage: 220, visible: true },
    { Class: SinglePhaseFuse, id: 'fu5', x: 780, y: 160, label: 'FU5', ratedCurrent: 5, rotation: -90, visible: true },
    { Class: DiagramStopButton, id: 'sb', x: 780, y: 200, visible: true, label: 'SB1' },
    // ── 正转（KM1）自锁电路 ──
    { Class: DiagramStartButton, id: 'ss', x: 980, y: 190, visible: true, label: 'SB2' },
    { Class: AuxNOContact, id: 'km1-no1', x: 980, y: 300, deviceid: 'KM1', visible: true },
    { Class: AuxNCContact, id: 'km2-nc', x: 1190, y: 180, deviceid: 'KM2', visible: true },
    { Class: AuxNCContact, id: 'sqb-nc', x: 1350, y: 180, limit: 'B', label: 'SQB', visible: true },
    { Class: ContactorCoil, id: 'km1-coil', x: 1480, y: 200, deviceid: 'KM1', visible: true },
    // SQB 常开触头：放在 KM1 自锁触头【KM2 自锁】……见下方统一说明（默认不接线）
    { Class: AuxNOContact, id: 'sqb-no', x: 980, y: 640, limit: 'B', label: 'SQB', visible: true },

    // ── 反转（KM2）自锁电路：整路下移 60 px ──
    { Class: DiagramStartButton, id: 'sb3', x: 980, y: 460, visible: true, label: 'SB3' },
    { Class: AuxNOContact, id: 'km2-no1', x: 980, y: 560, deviceid: 'KM2', visible: true },
    { Class: AuxNCContact, id: 'km1-nc', x: 1190, y: 460, deviceid: 'KM1', visible: true },
    { Class: AuxNCContact, id: 'sqa-nc', x: 1350, y: 460, limit: 'A', label: 'SQA', visible: true },
    { Class: ContactorCoil, id: 'km2-coil', x: 1480, y: 460, deviceid: 'KM2', visible: true },

    { Class: ThermalNCContact, id: 'fr-nc', x: 1350, y: 100, deviceid: 'FR1', visible: true },

    // ── 行程（限位）开关触头 ──
    // 常闭：SQA 串在 KM2 线圈回路（停反转/左行），SQB 串在 KM1 线圈回路（停正转/右行）
    // 常开：SQA 放在 KM1 自锁触头正下方、SQB 放在 KM2 自锁触头正下方，**默认不接线**（由学员自行接线）
    { Class: AuxNOContact, id: 'sqa-no', x: 980, y: 380, limit: 'A', label: 'SQA', visible: true },

    // ── 小车自动往返控制对象 ──
    { Class: CarriageControl, id: 'carriage', x: 660, y: 740, width: 900, height: 200, travelTime: 20, ratedRpm: 1440, visible: true },

    { Class: TsCurveDisplay, id: 'ts-curve', x: 1350, y: 100, visible: false, quadrants: 1 },
    { Class: Multimeter, id: 'multimeter', x: 1080, y: 440, visible: false },    
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1250, y: 180, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
];

// ─── 接线辅助 ───

function _autoWire(sys) {
    sys.conns.length = 0;
    const cons = [
        // 主回路：电源 → 断路器 → (KM2 ∥ KM1) 主触头 → 热继电器发热元件 → 电动机
        { from: 'ac_wire_u', to: 'acb_wire_l1', type: 'wire' },
        { from: 'ac_wire_v', to: 'acb_wire_l2', type: 'wire' },
        { from: 'ac_wire_w', to: 'acb_wire_l3', type: 'wire' },
        { from: 'acb_wire_t1', to: 'km1-mc_wire_l1', type: 'wire' },
        { from: 'acb_wire_t2', to: 'km1-mc_wire_l2', type: 'wire' },
        { from: 'acb_wire_t3', to: 'km1-mc_wire_l3', type: 'wire' },
        { from: 'acb_wire_t1', to: 'km2-mc_wire_l1', type: 'wire' },
        { from: 'acb_wire_t2', to: 'km2-mc_wire_l2', type: 'wire' },
        { from: 'acb_wire_t3', to: 'km2-mc_wire_l3', type: 'wire' },
        // KM1 正转：正常相序 U-V-W
        { from: 'km1-mc_wire_t1', to: 'fr_wire_l1', type: 'wire' },
        { from: 'km1-mc_wire_t2', to: 'fr_wire_l2', type: 'wire' },
        { from: 'km1-mc_wire_t3', to: 'fr_wire_l3', type: 'wire' },
        // KM2 反转：交换 U/W 两相
        { from: 'km2-mc_wire_t1', to: 'fr_wire_l3', type: 'wire' },
        { from: 'km2-mc_wire_t2', to: 'fr_wire_l2', type: 'wire' },
        { from: 'km2-mc_wire_t3', to: 'fr_wire_l1', type: 'wire' },
        { from: 'fr_wire_t1', to: 'im01_wire_u1', type: 'wire' },
        { from: 'fr_wire_t2', to: 'im01_wire_v1', type: 'wire' },
        { from: 'fr_wire_t3', to: 'im01_wire_w1', type: 'wire' },
        { from: 'im01_wire_u2', to: 'im01_wire_v2', type: 'wire' },
        { from: 'im01_wire_v2', to: 'im01_wire_w2', type: 'wire' },
        // 控制回路电源：L3 → FU4 → 变压器一次侧 → L2
        { from: 'acb_wire_t3', to: 'fu4_wire_l', type: 'wire' },
        { from: 'fu4_wire_t', to: 'tc_wire_p1', type: 'wire' },
        { from: 'km1-mc_wire_l2', to: 'tc_wire_p2', type: 'wire' },
        // 控制回路：变压器副边下端(s2) → 停止按钮 SB1
        { from: 'tc_wire_s2', to: 'sb_wire_nc3', type: 'wire' },
        // SB1 输出 → 正转支路 / 反转支路
        { from: 'sb_wire_nc4', to: 'ss_wire_no1', type: 'wire' },
        { from: 'sb_wire_nc4', to: 'sb3_wire_no1', type: 'wire' },
        // 正转支路：SB2 ∥ KM1-NO 自锁 → KM2-NC 互锁 → SQB-NC（右端限位）→ KM1 线圈
        { from: 'ss_wire_no1', to: 'km1-no1_wire_com', type: 'wire' },
        { from: 'km1-no1_wire_no', to: 'ss_wire_no2', type: 'wire' },
        // 注：SQA-NO / SQB-NO 默认**不接线**（由学员自行接到自锁触头的并联位置）
        { from: 'ss_wire_no2', to: 'km2-nc_wire_com', type: 'wire' },
        { from: 'km2-nc_wire_nc', to: 'sqb-nc_wire_com', type: 'wire' },
        { from: 'sqb-nc_wire_nc', to: 'km1-coil_wire_a1', type: 'wire' },
        // 反转支路：SB3 ∥ KM2-NO 自锁 → KM1-NC 互锁 → SQA-NC（左端限位）→ KM2 线圈
        { from: 'sb3_wire_no1', to: 'km2-no1_wire_com', type: 'wire' },
        { from: 'km2-no1_wire_no', to: 'sb3_wire_no2', type: 'wire' },
        { from: 'sb3_wire_no2', to: 'km1-nc_wire_com', type: 'wire' },
        { from: 'km1-nc_wire_nc', to: 'sqa-nc_wire_com', type: 'wire' },
        { from: 'sqa-nc_wire_nc', to: 'km2-coil_wire_a1', type: 'wire' },
        // 线圈汇合：KM2 线圈右端 → KM1 线圈右端 → 热继电器常闭 → FU5 → 变压器副边上端(s1)
        { from: 'km2-coil_wire_a2', to: 'km1-coil_wire_a2', type: 'wire' },
        { from: 'km1-coil_wire_a2', to: 'fr-nc_wire_nc', type: 'wire' },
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

export function applyAllPresets() {
    const sys = this && this.sys ? this.sys : window.sys;
    if (!sys) return;
    _autoWire(sys);
}

export async function applyStartSystem() {
    const sys = this && this.sys ? this.sys : window.sys;
    if (!sys) return;
    _autoWire(sys);
    _powerOn(sys);
}

export function fiveStep() { }
