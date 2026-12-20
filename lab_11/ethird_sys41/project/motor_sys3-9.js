// ─────────────────────────────────────────────────────────────────────────────
// 典型控制电路9 —— 绕线式异步电机转子串电阻起动控制电路（单页工程）
//
// 主回路：L1/L2/L3 → QS（三极空气开关）→ KM1（主接触器主触头）→ FR（热继电器发热元件）
//         → 电动机 M 定子 U1/V1/W1（定子绕组星形接法，尾端 U2/V2/W2 短接成星点）
//   转子回路：滑环 K/L/M → 转子串电阻起动器（每相串 1R、2R、3R 三段电阻，三相星点短接）
//         KM2 短接 1R → KM3 短接 2R → KM4 短接 3R（逐级切除）
//
// 控制回路（380 V，取自 QS 出线 L3 与 L1，FU 熔断器保护）：
//   L3 → FU2 → SB1（停止，常闭） → SB2（起动，常开）∥ KM1 常开（自锁） → 起动节点 A
//   节点 A 之后各支路（全部经 FR 常闭回到 L1 → FU3）：
//     ① KM1 线圈                     主接触器
//     ② KT1 线圈                     通电延时继电器，起动即开始计时（4 s）
//     ③ KT1 延时闭合触点 → KM2 线圈  短接第一段电阻 1R
//     ④ KM2 常开触点   → KT2 线圈    KM2 吸合后开始计时（3 s）
//     ⑤ KT2 延时闭合触点 → KM3 线圈  短接第二段电阻 2R
//     ⑥ KM3 常开触点   → KT3 线圈    KM3 吸合后开始计时（3 s）
//     ⑦ KT3 延时闭合触点 → KM4 线圈  短接第三段电阻 3R（电阻全部切除）
//
// 原理：转子回路串入电阻后 R₂ 增大 → 起动电流减小、临界转差率 s_m = R₂/(X₁+X₂) 增大，
//       起动点更靠近最大转矩点 → 起动转矩增大；随转速上升逐级切除电阻，机械特性逐级
//       向自然特性靠拢，转速分三段上升，最终稳定在接近额定转速。
// ─────────────────────────────────────────────────────────────────────────────

import { DiagramACPower3P } from '../components/DiagramACPower3P.js';
import { DiagramThreePhaseACB } from '../components/DiagramThreePhaseACB.js';
import { WoundRotorMotor } from '../components/WoundRotorMotor.js';
import { RotorResistorBank } from '../components/RotorResistorBank.js';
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
import { MainContact } from '../device/MainContact.js';
import { ContactorCoil } from '../device/ContactorCoil.js';
import { AuxNOContact } from '../device/AuxNOContact.js';
import { AuxNCContact } from '../device/AuxNCContact.js';
import { ThermalHeatElement } from '../device/ThermalHeatElement.js';
import { ThermalNCContact } from '../device/ThermalNCContact.js';
import { TimeRelayCoil } from '../device/TimeRelayCoil.js';
import { TimeDelayNOContact } from '../device/TimeDelayNOContact.js';

// ═════════════════════════════════════════════════════════════════════════════
// 故障配置（工具栏「故障设置」）
// ═════════════════════════════════════════════════════════════════════════════
export const FAULT_CONFIGS = {
    km2_coil_a1_poor: {
        id: 'km2_coil_a1_poor',
        name: 'KM2 线圈 A1 端子接触不良',
        system: '控制回路',
        check()  { return window.sys?._poorContactPorts?.has('km2-coil_wire_a1'); },
        trigger() { (window.sys._poorContactPorts ??= new Set()).add('km2-coil_wire_a1'); },
        repair() { window.sys._poorContactPorts?.delete('km2-coil_wire_a1'); },
    },
    kt2_coil_a1_poor: {
        id: 'kt2_coil_a1_poor',
        name: 'KT2 线圈 A1 端子接触不良',
        system: '控制回路',
        check()  { return window.sys?._poorContactPorts?.has('kt2-coil_wire_a1'); },
        trigger() { (window.sys._poorContactPorts ??= new Set()).add('kt2-coil_wire_a1'); },
        repair() { window.sys._poorContactPorts?.delete('kt2-coil_wire_a1'); },
    },
};

// ═════════════════════════════════════════════════════════════════════════════
// 工作流
// ═════════════════════════════════════════════════════════════════════════════
export const PROJECT_WORKFLOWS = {
    'wr-start': {
        id: 'wr-start',
        name: '1. 绕线式电机转子串电阻起动的操作与原理',
        steps: [
            {
                msg: '第 1 步：识别转子串电阻起动器（1R、2R、3R 三级电阻）。',
                mode: 'find',
                target: 'rotor-bank',
                subTarget: 'body',
            },
            {
                msg: '第 2 步：自动接好线路并合上电源开关 QS，电动机不应自行起动。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'qs', msg: '自动接好全部线路',
                        async act() { _autoWire(this.sys); await _sleep(400); },
                    },
                    {
                        type: 'switch', target: 'qs', part: 'handle', msg: '合上电源开关 QS',
                        async act() {
                            const qs = this.sys.comps['qs'];
                            if (qs && typeof qs.close === 'function' && qs._state !== 'on') qs.close();
                            await _sleep(800);
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const qs = sys.comps['qs'];
                    const motor = sys.comps['wr-motor'];
                    return !!(qs && qs._state === 'on')
                        && (sys.conns?.length || 0) >= 30
                        && motor && Math.abs(motor.rpm) < 50;
                },
            },
            {
                msg: '第 3 步：按下起动按钮 SB2。KM1、KT1 吸合，电动机以转子串全部电阻起动（起动电流小、起动转矩大）。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'ss', part: 'btn', msg: '按下起动按钮 SB2',
                        async act() {
                            _pressButton(this.sys, 'ss', 1200);
                            await _sleep(2000);
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const km1 = sys.comps['km1-coil'];
                    const motor = sys.comps['wr-motor'];
                    const bank = sys.comps['rotor-bank'];
                    const km1On = !!(km1 && km1.deviceRef && km1.deviceRef.isPickup());
                    if (km1On && bank && bank.getShortedStages() === 0 && motor && motor.rpm > 20) this._s3Full = true;
                    return km1On && !!motor && motor.rpm > 30;
                },
            },
            {
                msg: '第 4 步：KT1 延时到，KM2 短接 1R；KT2 延时到，KM3 短接 2R；KT3 延时到，KM4 短接 3R，转速分级上升。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'km2-coil', msg: '等 KT1 延时到，KM2 吸合短接 1R',
                        async act() { await _waitFor(this.sys, _pickup('km2-coil'), 12000); },
                    },
                    {
                        type: 'observe', target: 'km3-coil', msg: '等 KT2 延时到，KM3 吸合短接 2R',
                        async act() { await _waitFor(this.sys, _pickup('km3-coil'), 12000); },
                    },
                    {
                        type: 'observe', target: 'km4-coil', msg: '等 KT3 延时到，KM4 吸合短接 3R',
                        async act() { await _waitFor(this.sys, _pickup('km4-coil'), 12000); await _sleep(2500); },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const bank = sys.comps['rotor-bank'];
                    const motor = sys.comps['wr-motor'];
                    const km2 = sys.comps['km2-coil']?.deviceRef?.isPickup?.();
                    const km3 = sys.comps['km3-coil']?.deviceRef?.isPickup?.();
                    const km4 = sys.comps['km4-coil']?.deviceRef?.isPickup?.();
                    return !!(km2 && km3 && km4)
                        && bank && bank.getShortedStages() === 3
                        && motor && motor.rpm > 1200;
                },
            },
            {
                msg: '第 5 步：按下停止按钮 SB1，接触器全部释放，电动机断电，转子串电阻起动器复位。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'sb', part: 'btn', msg: '按下停止按钮 SB1',
                        async act() {
                            _pressButton(this.sys, 'sb', 1200);
                            await _sleep(2500);
                        },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const motor = sys.comps['wr-motor'];
                    const anyOn = ['km1-coil', 'km2-coil', 'km3-coil', 'km4-coil']
                        .some(id => sys.comps[id]?.deviceRef?.isPickup?.());
                    return !anyOn && !!motor && Math.abs(motor.rpm) < 200;
                },
            },
            {
                msg: '第 6 步：测验题——转子串电阻起动的作用',
                mode: 'quiz',
                quizConfig: {
                    question: '绕线式异步电动机起动时在转子回路串入适当电阻，其主要作用是？',
                    options: [
                        '减小起动电流，同时增大起动转矩',
                        '只减小起动电流，起动转矩不变',
                        '提高功率因数，减小运行电流',
                        '降低转速，实现调速运行',
                    ],
                    answer: 0,
                    analysis: '转子串电阻使转子回路总电阻 R₂ 增大：① 起动电流 I_st 减小；② 临界转差率 s_m = R₂/(X₁+X₂) 增大，起动点（s=1）更靠近最大转矩点，起动转矩增大。随转速上升逐级切除电阻，机械特性逐级回到自然特性。串电阻调速则属于变转差率调速，转差功率以发热形式消耗在电阻上，效率较低。',
                },
            },
        ],
    },
};

// ═════════════════════════════════════════════════════════════════════════════
// 元件布置（1920 × 1080 设计坐标）
// ═════════════════════════════════════════════════════════════════════════════
export const componentConfigs = [
    // ── 主回路：电源 → QS → KM1 → FR → 电动机定子 ──
    // ── 主回路（中间相统一对齐到 x = 125，相邻组件竖直间距均为 33px）──
    { Class: DiagramACPower3P, id: 'ac', x: 60, y: 8, vRms: 220, freq: 50, isOn: true, phaseSeq: 'pos', visible: true },
    { Class: DiagramThreePhaseACB, id: 'qs', x: 51, y: 66, width: 170, height: 100, label: 'QS', initState: 'off',
        ratedVoltage: 380, ratedCurrent: 100, tripCurrent: 60, visible: true },
    { Class: MainContact, id: 'km1-mc', x: 55, y: 199, width: 150, height: 85, deviceid: 'KM1', visible: true },
    { Class: ThermalHeatElement, id: 'fr', x: 55, y: 317, width: 150, height: 87, deviceid: 'FR1', ratedCurrent: 60, tripClass: 20, visible: true },
    { Class: WoundRotorMotor, id: 'wr-motor', x: 20, y: 437, width: 210, height: 190,
        R1: 0.50, Lsigma1: 0.00334, Rc: 300, Lm: 0.0796,
        R2: 0.46, Lsigma2: 0.00334, J: 1.0, B: 0.02, polePairs: 2,
        ratedPower: 10, ratedSpeed: 1440, loadTorque: 20, visible: true },

    // ── 转子串电阻起动器（KM2/KM3/KM4 逐级短接 1R/2R/3R）──
    { Class: RotorResistorBank, id: 'rotor-bank', x: 0, y: 660, width: 250, height: 290,
        motorId: 'wr-motor', contactors: { km2: 'km2-coil', km3: 'km3-coil', km4: 'km4-coil' },
        stageR: [3.0, 1.5, 0.8], visible: true },

    // ══ 控制回路（380 V）：竖直干线 + 水平母线（全部为普通连线，不用导线组件）══
    // 干线 x=700：FU1(横置) → SB1 → SB2 ∥ KM1常开 → KM2(NC) → KM3(NC) → KM4(NC) → 合并点(468)
    //   → FR(NC) → KM1 线圈 → 下熔断器 FU3（左端接 KM1 主触头 L2）
    { Class: SinglePhaseFuse, id: 'fu2', x: 402, y: 16, width: 28, height: 80, label: 'FU', ratedCurrent: 5, rotation: 90, visible: true },
    { Class: DiagramStopButton, id: 'sb', x: 500, y: 29, label: 'SB1', rotation: 90, visible: true },
    { Class: DiagramStartButton, id: 'ss', x: 510, y: 146, label: 'SB2', rotation: 90, visible: true },
    { Class: AuxNOContact, id: 'km1-no1', x: 600, y: 146, deviceid: 'KM1', rotation: 90, visible: true },
    { Class: AuxNCContact, id: 'km2-nc2', x: 490, y: 284, width: 60, height: 60, deviceid: 'KM2', labelOffsetY: -15, rotation: 90, visible: true },
    { Class: AuxNCContact, id: 'km3-nc2', x: 490, y: 382, width: 60, height: 60, deviceid: 'KM3', labelOffsetY: -15, rotation: 90, visible: true },
    { Class: AuxNCContact, id: 'km4-nc2', x: 490, y: 480, width: 60, height: 60, deviceid: 'KM4', labelOffsetY: -15, rotation: 90, visible: true },
    { Class: ThermalNCContact, id: 'fr-nc', x: 500, y: 585, deviceid: 'FR1', rotation: 90, visible: true },
    { Class: ContactorCoil, id: 'km1-coil', x: 495, y: 730, width: 100, height: 50, deviceid: 'KM1', ratedCoilVoltage: 380, rotation: 90, visible: true },
    { Class: SinglePhaseFuse, id: 'fu3', x: 402, y: 816, width: 28, height: 80, label: 'FU', ratedCurrent: 5, rotation: 90, visible: true },

    // ── 支路 1：KM2 常闭 → KT1 线圈(4 s) → KM3 常闭 → KM4 常闭 → 回线 ──
    { Class: AuxNCContact, id: 'km2-nc1', x: 730, y: 340, deviceid: 'KM2', rotation: 90, visible: true },
    { Class: TimeRelayCoil, id: 'kt1-coil', x: 730, y: 492, width: 100, deviceid: 'KT1', delayTime: 4, ratedVoltage: 380, rotation: 90, visible: true },
    { Class: AuxNCContact, id: 'km3-nc1', x: 730, y: 628, width: 80, height: 80, deviceid: 'KM3', rotation: 90, visible: true },
    { Class: AuxNCContact, id: 'km4-nc1', x: 730, y: 750, width: 80, height: 80, deviceid: 'KM4', rotation: 90, visible: true },

    // ── 支路 2：KT1 延时闭合 ∥ KM2 常开 → KM2 线圈 ──
    { Class: TimeDelayNOContact, id: 'kt1-no', x: 850, y: 340, deviceid: 'KT1', rotation: 90, visible: true },
    { Class: AuxNOContact, id: 'km2-no1', x: 934, y: 340, deviceid: 'KM2', rotation: 90, visible: true },
    { Class: ContactorCoil, id: 'km2-coil', x: 845, y: 492, width: 100, height: 50, deviceid: 'KM2', ratedCoilVoltage: 380, rotation: 90, visible: true },

    // ── 支路 3：KM2 常开 → KT2 线圈 ──
    { Class: AuxNOContact, id: 'km2-no2', x: 1060, y: 340, deviceid: 'KM2', rotation: 90, visible: true },
    { Class: TimeRelayCoil, id: 'kt2-coil', x: 1060, y: 492, width: 100, deviceid: 'KT2', delayTime: 3, ratedVoltage: 380, rotation: 90, visible: true },

    // ── 支路 4：KT2 延时闭合 ∥ KM3 常开 → KM3 线圈 ──
    { Class: TimeDelayNOContact, id: 'kt2-no', x: 1180, y: 340, deviceid: 'KT2', rotation: 90, visible: true },
    { Class: AuxNOContact, id: 'km3-no1', x: 1264, y: 340, deviceid: 'KM3', rotation: 90, visible: true },
    { Class: ContactorCoil, id: 'km3-coil', x: 1175, y: 606, width: 100, height: 50, deviceid: 'KM3', ratedCoilVoltage: 380, rotation: 90, visible: true },

    // ── 支路 5：KM3 常开 → KT3 线圈 ──
    { Class: AuxNOContact, id: 'km3-no2', x: 1390, y: 340, deviceid: 'KM3', rotation: 90, visible: true },
    { Class: TimeRelayCoil, id: 'kt3-coil', x: 1390, y: 606, width: 100, deviceid: 'KT3', delayTime: 3, ratedVoltage: 380, rotation: 90, visible: true },

    // ── 支路 6：KT3 延时闭合 ∥ KM4 常开 → KM4 线圈 ──
    { Class: TimeDelayNOContact, id: 'kt3-no', x: 1510, y: 340, deviceid: 'KT3', rotation: 90, visible: true },
    { Class: AuxNOContact, id: 'km4-no1', x: 1594, y: 340, deviceid: 'KM4', rotation: 90, visible: true },
    { Class: ContactorCoil, id: 'km4-coil', x: 1505, y: 730, width: 100, height: 50, deviceid: 'KM4', ratedCoilVoltage: 380, rotation: 90, visible: true },

    // ── 仪表（默认隐藏，由「选择仪表」调出）──
    { Class: TsCurveDisplay, id: 'ts-curve', x: 1350, y: 620, visible: false, quadrants: 1 },
    { Class: Multimeter, id: 'multimeter', x: 1080, y: 640, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1250, y: 640, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
];

// ═════════════════════════════════════════════════════════════════════════════
// 自动接线
// ═════════════════════════════════════════════════════════════════════════════
function _autoWire(sys) {
    if (!sys) return;
    sys.conns.length = 0;
    const cons = [
        // ── 主回路 ──
        { from: 'ac_wire_u', to: 'qs_wire_l1', type: 'wire' },
        { from: 'ac_wire_v', to: 'qs_wire_l2', type: 'wire' },
        { from: 'ac_wire_w', to: 'qs_wire_l3', type: 'wire' },
        { from: 'qs_wire_t1', to: 'km1-mc_wire_l1', type: 'wire' },
        { from: 'qs_wire_t2', to: 'km1-mc_wire_l2', type: 'wire' },
        { from: 'qs_wire_t3', to: 'km1-mc_wire_l3', type: 'wire' },
        { from: 'km1-mc_wire_t1', to: 'fr_wire_l1', type: 'wire' },
        { from: 'km1-mc_wire_t2', to: 'fr_wire_l2', type: 'wire' },
        { from: 'km1-mc_wire_t3', to: 'fr_wire_l3', type: 'wire' },
        { from: 'fr_wire_t1', to: 'wr-motor_wire_u1', type: 'wire' },
        { from: 'fr_wire_t2', to: 'wr-motor_wire_v1', type: 'wire' },
        { from: 'fr_wire_t3', to: 'wr-motor_wire_w1', type: 'wire' },
        // 定子绕组星点（U2/V2/W2 短接）
        { from: 'wr-motor_wire_u2', to: 'wr-motor_wire_v2', type: 'wire' },
        { from: 'wr-motor_wire_v2', to: 'wr-motor_wire_w2', type: 'wire' },
        // 转子滑环 → 转子串电阻起动器
        { from: 'wr-motor_wire_k', to: 'rotor-bank_wire_k', type: 'wire' },
        { from: 'wr-motor_wire_l', to: 'rotor-bank_wire_l', type: 'wire' },
        { from: 'wr-motor_wire_m', to: 'rotor-bank_wire_m', type: 'wire' },

        // ── 控制回路电源：QS.T3 → FU1(左)；FU1(右) → SB1 ──
        { from: 'qs_wire_t3', to: 'fu2_wire_t', type: 'wire' },
        { from: 'fu2_wire_l', to: 'sb_wire_nc3', type: 'wire' },
        // 下熔断器：左端接 KM1 主触头上端 L2
        { from: 'km1-mc_wire_l2', to: 'fu3_wire_t', type: 'wire' },

        // ── SB1 → SB2（∥ KM1 常开）→ KM2/KM3/KM4 常闭 → 合并点(468) ──
        { from: 'sb_wire_nc4', to: 'ss_wire_no1', type: 'wire' },
        { from: 'ss_wire_no1', to: 'km1-no1_wire_com', type: 'wire' },
        { from: 'ss_wire_no2', to: 'km2-nc2_wire_com', type: 'wire' },
        { from: 'km2-nc2_wire_nc', to: 'km3-nc2_wire_com', type: 'wire' },
        { from: 'km3-nc2_wire_nc', to: 'km4-nc2_wire_com', type: 'wire' },
        // 合并点 = 母线起点；KM1 自锁下端直接并在这里
        { from: 'km1-no1_wire_no', to: 'km2-nc1_wire_com', type: 'wire' },
        { from: 'km4-nc2_wire_nc', to: 'km2-nc1_wire_com', type: 'wire' },
        { from: 'km4-nc2_wire_nc', to: 'fr-nc_wire_com', type: 'wire' },

        // ── 水平母线（y=472）→ 各支路上端 ──
        { from: 'km2-nc1_wire_com', to: 'kt1-no_wire_com', type: 'wire' },
        { from: 'kt1-no_wire_com', to: 'km2-no1_wire_com', type: 'wire' },
        { from: 'km2-no1_wire_com', to: 'km2-no2_wire_com', type: 'wire' },
        { from: 'km2-no2_wire_com', to: 'kt2-no_wire_com', type: 'wire' },
        { from: 'kt2-no_wire_com', to: 'km3-no1_wire_com', type: 'wire' },
        { from: 'km3-no1_wire_com', to: 'km3-no2_wire_com', type: 'wire' },
        { from: 'km3-no2_wire_com', to: 'kt3-no_wire_com', type: 'wire' },
        { from: 'kt3-no_wire_com', to: 'km4-no1_wire_com', type: 'wire' },

        // ── 支路 1：KM2 常闭 → KT1 → KM3 常闭 → KM4 常闭 → 回线 ──
        { from: 'km2-nc1_wire_nc', to: 'kt1-coil_wire_a1', type: 'wire' },
        { from: 'kt1-coil_wire_a2', to: 'km3-nc1_wire_com', type: 'wire' },
        { from: 'km3-nc1_wire_nc', to: 'km4-nc1_wire_com', type: 'wire' },
        { from: 'km4-nc1_wire_nc', to: 'km1-coil_wire_a2', type: 'wire' },

        // ── 支路 2：KT1 延时闭合 ∥ KM2 常开 → KM2 线圈 ──
        { from: 'kt1-no_wire_no', to: 'km2-coil_wire_a1', type: 'wire' },
        { from: 'km2-no1_wire_no', to: 'kt1-no_wire_no', type: 'wire' },

        // ── 支路 3：KM2 常开 → KT2 线圈 ──
        { from: 'km2-no2_wire_no', to: 'kt2-coil_wire_a1', type: 'wire' },

        // ── 支路 4：KT2 延时闭合 ∥ KM3 常开 → KM3 线圈 ──
        { from: 'kt2-no_wire_no', to: 'km3-coil_wire_a1', type: 'wire' },
        { from: 'km3-no1_wire_no', to: 'kt2-no_wire_no', type: 'wire' },

        // ── 支路 5：KM3 常开 → KT3 线圈 ──
        { from: 'km3-no2_wire_no', to: 'kt3-coil_wire_a1', type: 'wire' },

        // ── 支路 6：KT3 延时闭合 ∥ KM4 常开 → KM4 线圈 ──
        { from: 'kt3-no_wire_no', to: 'km4-coil_wire_a1', type: 'wire' },
        { from: 'km4-no1_wire_no', to: 'kt3-no_wire_no', type: 'wire' },

        // ── 干线：FR 常闭 → KM1 线圈 ──
        { from: 'fr-nc_wire_nc', to: 'km1-coil_wire_a1', type: 'wire' },

        // ── 线圈下端：A 组汇到 KT1 下端；B 组汇到 KM3 常闭下端 ──
        { from: 'kt1-coil_wire_a2', to: 'km2-coil_wire_a2', type: 'wire' },
        { from: 'km2-coil_wire_a2', to: 'kt2-coil_wire_a2', type: 'wire' },
        { from: 'km3-nc1_wire_nc', to: 'km3-coil_wire_a2', type: 'wire' },
        { from: 'km3-coil_wire_a2', to: 'kt3-coil_wire_a2', type: 'wire' },
        // KM4 线圈下端 → KM4 常闭下端
        { from: 'km4-coil_wire_a2', to: 'km4-nc1_wire_nc', type: 'wire' },

        // ── KM1 线圈下端 → 下熔断器(右) / 回线 ──
        { from: 'km1-coil_wire_a2', to: 'fu3_wire_l', type: 'wire' },
    ];
    cons.forEach(c => sys.connMgr.addConn(c));
    sys.redrawAll();
}

function _powerOn(sys) {
    const qs = sys?.comps?.['qs'];
    if (qs && typeof qs.close === 'function') qs.close();
}

/** 模拟按下按钮：按下 duration ms 后松开 */
function _pressButton(sys, compId, duration = 400) {
    const comp = sys?.comps?.[compId];
    if (!comp) return;
    if (typeof comp.setPressedExternal === 'function') {
        comp.setPressedExternal(true);
        setTimeout(() => comp.setPressedExternal(false), duration);
        return;
    }
    // 兜底
    comp._isPressed = true;
    comp._bladeGroup?.rotation(comp.special === 'START-BTN' ? -5 : 22.5);
    comp._updatePlunger?.();
    setTimeout(() => {
        comp._isPressed = false;
        comp._bladeGroup?.rotation(comp.special === 'START-BTN' ? -22.5 : 5);
        comp._updatePlunger?.();
    }, duration);
}

/** 接触器是否吸合 */
function _pickup(compId) {
    return () => {
        const c = window.sys?.comps?.[compId];
        return !!(c && c.deviceRef && c.deviceRef.isPickup && c.deviceRef.isPickup());
    };
}

function _sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

/** 条件轮询（不写死等待时间） */
async function _waitFor(sys, cond, timeout = 12000, interval = 150) {
    const t0 = performance.now();
    while (performance.now() - t0 < timeout) {
        if (cond()) return true;
        await _sleep(interval);
    }
    return false;
}

// ═════════════════════════════════════════════════════════════════════════════
// 平台接口
// ═════════════════════════════════════════════════════════════════════════════
export function initSlider(_sys) { }

/** 初始化时不预接线（由「自动接线」/「起动系统」按需接线） */
export function applyAllPresets() {
    const sys = this && this.sys ? this.sys : window.sys;
    if (!sys) return;          // init() 阶段 window.sys 尚未创建 → 不接线
    _autoWire(sys);
}

export async function applyStartSystem() {
    const sys = this && this.sys ? this.sys : window.sys;
    if (!sys) return;
    _autoWire(sys);
    _powerOn(sys);
    await _sleep(300);
}

export function fiveStep() { }
