// 典型控制电路7 —— 备用自动切换控制电路（两台电动机互为备用）
//
// 两页工程：
//   页 1 主电路   —— 两台电动机各用一路三相电源：
//                    三相电源 → QF（空气开关）→ KM 主触头 → FR 热元件 → M（星接）；
//                    每台电动机旁边另画其控制执行回路：
//                    QF 出线两相 → SB3（就地停止）→ FR 常闭触头 → [KA10 常开 ∥ KA12 常开] → KM 线圈；
//                    QF 出线两相另引出控制回路电源端子 1/2、3/4（供第 2 页）
//   页 2 控制电路 —— 每台电动机一组控制回路：
//                    · 遥控支路：SA 打「遥」→ SB1 停止 → SB2 起动（∥KA0 自锁）→ KA0 线圈
//                    · 自动支路：SA 打「自」→ SA1 选「运 / 备」→ 桥式整流 → 直流继电器逻辑：
//                      压力继电器 KPL 动作（压力低）→ KA1 吸合（自保持）→ KT（起动延时 3 s）
//                      → KA2 运行输出 → （回到第 1 页）KA12 常开触点闭合 → KM 线圈吸合；
//                      压力恢复 → KT（停止延时 5 s）→ 常闭触头断开 → KA1 释放 → 停机
//                    · 备用机：SA1 打「备」时经对方「运行输出」触点（常闭）互锁，
//                      只有对方未运行时备用机才允许自动投入
//
// 说明：接触器线圈 KM1 / KM2、热继电器常闭触头 FR1 / FR2、以及 KA10 / KA20 / KA12 / KA22
//      的常开触点都画在主电路页（与教材图一致）；其线圈与逻辑在第 2 页，
//      两页之间用跨页导线电气连接（画面上不显示）。
// 压力继电器整定值 0.30 MPa，见页 1 的「控制滑油压力」面板。

import { DiagramACPower3P } from '../components/DiagramACPower3P.js';
import { DiagramThreePhaseACB } from '../components/DiagramThreePhaseACB.js';
import { DiagramRails } from '../components/DiagramRails.js';
import { DiagramSelectorSwitch } from '../components/DiagramSelectorSwitch.js';
import { DiagramStartButton } from '../components/DiagramStartButton.js';
import { DiagramStopButton } from '../components/DiagramStopButton.js';
import { DiagramTerminalPair } from '../components/DiagramTerminalPair.js';
import { ControlTransformer } from '../device/ControlTransformer.js';
import { MainContact } from '../device/MainContact.js';
import { ThermalHeatElement } from '../device/ThermalHeatElement.js';
import { ThermalNCContact } from '../device/ThermalNCContact.js';
import { AuxNOContact } from '../device/AuxNOContact.js';
import { AuxNCContact } from '../device/AuxNCContact.js';
import { ContactorCoil } from '../device/ContactorCoil.js';
import { TimeRelayCoil } from '../device/TimeRelayCoil.js';
import { TimeDelayNOContact } from '../device/TimeDelayNOContact.js';
import { TimeDelayNCContact } from '../device/TimeDelayNCContact.js';
import { InductionMotor2 } from '../components/InductionMotor2.js';
import { BridgeRectifier } from '../components/BridgeRectifier.js';
import { Capacitor } from '../components/Capacitor.js';
import { Diode } from '../components/Diode.js';
import { DemoPressureContact } from '../components/DemoPressureContact.js';
import { PressureSimulator } from '../components/PressureSimulator.js';
import { TwinPumpUnit } from '../components/TwinPumpUnit.js';

// 仪表（默认隐藏，由「选择仪表」调出）
import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

// ═══════════════════════════════════════════════════════════════
//  布局常量
// ═══════════════════════════════════════════════════════════════

const MAIN_DX = 790;     // 页 1：组 2 相对组 1 的横向偏移
const CTRL_DX = 940;     // 页 2：组 2 相对组 1 的横向偏移

function _controlIds(n) {
    return {
        ra: `ra${n}`, rd: `rd${n}`,
        sa: `sa${n}`, sa1: `sa${n}1`,
        sb1: `sb${n}1`, sb2: `sb${n}2`, sb3: `sb${n}3`,
        ka0: `ka${n}0`, ka0no1: `ka${n}0no1`,
        ka1: `ka${n}1`,
        il: `ka${n === 1 ? 2 : 1}1nc1`,          // 对方「自动起动」继电器常闭（KA21 / KA11）
        ka2: `ka${n}2`, ka2no1: `ka${n}2no1`, ka2no2: `ka${n}2no2`,
        ka3: `ka${n}3`, ka3nc1: `ka${n}3nc1`, ka3no: `ka${n}3no`,
        kmOtherNc: `km${n === 1 ? 2 : 1}nc1`,
        ktS: `kt${n}1`, ktSno: `kt${n}1no`,        // 起动延时 KT{n}1
        ktT: `kt${n}2`, ktTno: `kt${n}2no`,        // 停止延时 KT{n}2（延时闭合触点）
        kplNo: `kpl${n}no`,
        kmNo: `km${n}no1`,
        br: `br${n}`, c: `c${n}`,
        d1: `d${n}a`, d2: `d${n}b`, d3: `d${n}c`,
    };
}

/** 页 1 每台电动机相关的 id */
function _mainIds(n) {
    return {
        ac: `ac${n}`, qf: `qf${n}`, km: `km${n}-mc`, fr: `fr${n}`, m: `m${n}`, tp: `tp${n}`,
        tc: `tc${n}`, frNc: `fr${n}nc`, kmCoil: `km${n}coil`, ka0no: `ka${n}0no2`,
    };
}

// ═══════════════════════════════════════════════════════════════
//  页面定义
// ═══════════════════════════════════════════════════════════════

function _page1Comps() {
    const out = ['pumpunit'];
    [1, 2].forEach((n) => {
        const I = _mainIds(n);
        out.push(I.ac, I.qf, I.km, I.fr, I.m, I.tc, I.frNc, I.ka0no, I.kmCoil, I.tp);
    });
    return out;
}

function _page2Comps() {
    const out = [];
    [1, 2].forEach((n) => {
        const I = _controlIds(n);
        out.push(I.ra, I.rd, I.sa, I.sa1, I.sb1, I.sb2, I.sb3,
            I.ka0, I.ka0no1, I.ka2no2,
            I.ka1, I.il,
            I.ka2, I.ka2no1,
            I.ka3, I.ka3nc1, I.ka3no, I.kmOtherNc,
            I.ktS, I.ktSno, I.ktT, I.ktTno,
            I.kplNo, I.kmNo,
            I.br, I.c, I.d1, I.d2, I.d3);
    });
    out.push('press');           // 控制滑油压力面板放在第 2 页
    out.push('mf47-panel');      // 指针万用表放在第 2 页
    return out;
}

export const PROJECT_PAGES = [
    { id: 0, name: '索引', type: 'index' },
    {
        id: 1,
        name: '主电路（两台电动机主回路）',
        comps: _page1Comps(),
        desc: '两台电动机各一路三相电源：三相电源 → QF1/QF2（空气开关）→ KM1/KM2 主触头 → '
            + 'FR1/FR2 热元件 → M1/M2。电动机旁画其控制执行回路：SB3 就地停止 → FR 常闭触头 → '
            + '[KA10 ∥ KA12] 常开触点 → KM 线圈；并从 QF 出线两相引出控制电源端子 1/2、3/4。',
    },
    {
        id: 2,
        name: '控制电路（备用自动切换）',
        comps: _page2Comps(),
        desc: '两组控制回路：SA 转换开关（遥 / 自 + 运 / 备）、SB 停止 / 起动按钮、'
            + 'KA 中间继电器、KT 时间继电器（起动延时 / 停止延时）、KPL 压力继电器、'
            + '桥式整流 + 电容 + 二极管、KM 常开信号触点；实现遥控起停、压力自动控制、'
            + '备用自动投入与互锁。',
    },
];

// ═══════════════════════════════════════════════════════════════
//  组件
// ═══════════════════════════════════════════════════════════════

function _mainCircuitComps(n, dx) {
    const I = _mainIds(n);
    const labels = n === 1 ? ['1', '2'] : ['3', '4'];
    return [
        // 独立三相电源
        { Class: DiagramACPower3P, id: I.ac, x: 150 + dx, y: 40, vRms: 220, freq: 50,
          isOn: true, phaseSeq: 'pos', visible: true, page: 1 },
        // 空气开关（三极）：极距 59 px
        { Class: DiagramThreePhaseACB, id: I.qf, x: 150 + dx, y: 120, width: 200, height: 120,
          label: `QF${n}`, initState: 'off', ratedVoltage: 380, ratedCurrent: 60,
          tripCurrent: 10, page: 1 },
        // 主回路：主触头 → 热元件 → 电动机
        { Class: MainContact, id: I.km, x: 140 + dx, y: 310, width: 200, height: 120,
          deviceid: `KM${n}`, page: 1 },
        { Class: ThermalHeatElement, id: I.fr, x: 140 + dx, y: 490, width: 200, height: 100,
          deviceid: `FR${n}`, label: `FR${n}`, ratedCurrent: 20, tripClass: 20, page: 1 },
        { Class: InductionMotor2, id: I.m, x: 128 + dx, y: 640, width: 220, height: 270,
          R1: 0.50, Lsigma1: 0.00334, Rc: 300, Lm: 0.0796,
          R2: 0.46, Lsigma2: 0.00334,
          J: 0.12, B: 0.01, polePairs: 2,
          ratedPower: 7.5, ratedSpeed: 1440,
          simpleModel: true, loadTorque: 15, page: 1 },

        // ── 控制电源：控制变压器（一次侧取 QF 出线两相 380 V，二次侧 220 V） ──
        { Class: ControlTransformer, id: I.tc, x: 680 + dx, y: 190, width: 70, height: 110,
          primaryVoltage: 380, secondaryVoltage: 220, ratedPower: 500, page: 1 },
        // 上支路：二次侧 → FR 常闭触头 → 控制回路端子 1
        { Class: ThermalNCContact, id: I.frNc, x: 440 + dx, y: 208, width: 100, height: 80,
          deviceid: `FR${n}`, label: `FR${n}`, page: 1 },
        // 下支路（竖立）：KA0 常开触点 → KM 线圈 → 端子 2
        { Class: AuxNOContact, id: I.ka0no, x: 640 + dx, y: 203, width: 100, height: 60,
          rotation: 90, deviceid: `KA${n}0`, page: 1 },
        { Class: ContactorCoil, id: I.kmCoil, x: 645 + dx, y: 335, width: 124, height: 50,
          rotation: 90, ratedCoilVoltage: 380, deviceid: `KM${n}`, label: `KM${n}`, page: 1 },
        // 控制回路电源端子：1 ← 二次侧（经 FR 常闭）；2 ← 二次侧另一端
        { Class: DiagramTerminalPair, id: I.tp, x: 790 + dx, y: 170, width: 90, height: 118,
          labels, page: 1 },
    ];
}

/** 一组控制回路（n = 1 / 2）：按参考图排布 ——
 *  上部 AC：端子 1 (左母线) → SA{n}1(手/自) → 停止/起动按钮 → KA{n}0 线圈 → 端子 2 (右母线)；
 *           「自」→ SA{n}2(运/备) → 桥式整流 → 直流段；
 *  下部 DC：+ 母线（左）7 个端子 → 整流器 / 电容 / KA11 / KA12 / KA13 / KT11 / KT12 → − 母线（右）。
 */
function _controlComps(n, dx) {
    const I = _controlIds(n);
    const X = (v) => v + dx;

    const list = [
        // ── 母线端子排（先加，置于底层） ──
        { Class: DiagramRails, id: I.ra, x: X(-100), y: 60, width: 760,
          tapYs: [86, 370],
          leftLabel: n === 1 ? '1' : '3', rightLabel: n === 1 ? '2' : '4', page: 2 },
        { Class: DiagramRails, id: I.rd, x: X(-100), y: 520, width: 760,
          tapYs: [25, 66, 148, 240, 372, 444, 506],
          leftLabel: '+', rightLabel: '−', page: 2 },

        // ── AC 段：SA{n}1（手 / 自）→ 停止 SB1 → 起动 SB2（∥ KA0 自锁）→ KA0 线圈 ──
        { Class: DiagramSelectorSwitch, id: I.sa, x: X(-60), y: 60, width: 76,
          throwLabels: ['手', '自'], initPosition: 1, label: `SA${n}1`, page: 2 },
        { Class: DiagramStopButton, id: I.sb1, x: X(160), y: 70, label: `SB${n}1`, page: 2 },
        { Class: DiagramStartButton, id: I.sb2, x: X(330), y: 60, label: `SB${n}2`, page: 2 },
        { Class: AuxNOContact, id: I.ka0no1, x: X(330), y: 160, width: 100, height: 60,
          deviceid: `KA${n}0`, page: 2 },
        { Class: ContactorCoil, id: I.ka0, x: X(490), y: 100, width: 124, height: 50,
          ratedCoilVoltage: 220, deviceid: `KA${n}0`, label: `KA${n}0`, page: 2 },
        // 自动起动指令：KA2 常开 → KA0 线圈（页 1 的 KA0 触点闭合 → KM 线圈）
        { Class: AuxNOContact, id: I.ka2no2, x: X(390), y: 220, width: 100, height: 60,
          deviceid: `KA${n}2`, page: 2 },

        // ── AC 段：SA{n}2（运 / 备）→ 桥式整流 ──
        { Class: DiagramSelectorSwitch, id: I.sa1, x: X(110), y: 200, width: 76,
          throwLabels: ['运', '备'], initPosition: 1, label: `SA${n}2`, page: 2 },
        // 对方「自动起动」继电器常闭触点（串联在「备」位回路里，紧跟在 SA2 后面）：
        // 组 1 用 KA21 常闭，组 2 用 KA11 常闭
        { Class: AuxNCContact, id: I.il, x: X(300), y: 270, width: 100, height: 80,
          deviceid: `KA${n === 1 ? 2 : 1}1`, page: 2 },
        { Class: BridgeRectifier, id: I.br, x: X(260), y: 350, width: 120, height: 120, page: 2 },

        // ── DC 段第 1 行：电容 C（跨 + / − 母线） ──
        { Class: Capacitor, id: I.c, x: X(300), y: 586, page: 2 },

        // ── DC 段第 2 行：KA11 支路：KA11 线圈 → 二极管 → KA13 常闭 → SB3(就地停止) → KPL1 常开 ──
        { Class: ContactorCoil, id: I.ka1, x: X(-50), y: 643, width: 124, height: 50,
          ratedCoilVoltage: 200, deviceid: `KA${n}1`, label: `KA${n}1`, page: 2 },
        { Class: Diode, id: I.d1, x: X(300), y: 668, page: 2 },
        { Class: AuxNCContact, id: I.ka3nc1, x: X(450), y: 648, width: 100, height: 60,
          deviceid: `KA${n}3`, page: 2 },
        { Class: DemoPressureContact, id: I.kplNo, x: X(450), y: 716, width: 118,
          label: `KPL${n}`, kind: 'NO', sense: 'high', channel: n, page: 2 },

        // ── DC 段第 3 行：KA12 支路：KA12 线圈 → 二极管 → KT11 延时闭合触点 ──
        { Class: ContactorCoil, id: I.ka2, x: X(-50), y: 735, width: 124, height: 50,
          ratedCoilVoltage: 200, deviceid: `KA${n}2`, label: `KA${n}2`, page: 2 },
        { Class: Diode, id: I.d2, x: X(300), y: 760, page: 2 },
        { Class: TimeDelayNOContact, id: I.ktSno, x: X(105), y: 730, width: 110, height: 80,
          deviceid: `KT${n}1`, label: `KT${n}1`, page: 2 },

        // ── DC 段第 4 行：KA13 支路：KA13 线圈 → KT12 延时闭合 → KA12 常开 ──
        { Class: ContactorCoil, id: I.ka3, x: X(-50), y: 867, width: 124, height: 50,
          ratedCoilVoltage: 200, deviceid: `KA${n}3`, label: `KA${n}3`, page: 2 },
        { Class: TimeDelayNOContact, id: I.ktTno, x: X(105), y: 862, width: 110, height: 80,
          deviceid: `KT${n}2`, label: `KT${n}2`, page: 2 },
        { Class: DiagramStopButton, id: I.sb3, x: X(560), y: 892, label: `SB${n}3`, page: 2 },
        { Class: AuxNOContact, id: I.ka2no1, x: X(420), y: 872, width: 100, height: 60,
          deviceid: `KA${n}2`, page: 2 },

        // ── DC 段第 5 行：KT11 线圈（起动延时）← KA11 常开 ──
        { Class: TimeRelayCoil, id: I.ktS, x: X(-50), y: 1026, width: 124, height: 60,
          deviceid: `KT${n}1`, delayTime: 15, label: `KT${n}1`, page: 2 },

        // ── DC 段第 6 行：KT12 线圈（停止延时）← KPL 常闭 + KM 常开 ──
        { Class: TimeRelayCoil, id: I.ktT, x: X(-50), y: 964, width: 124, height: 60,
          deviceid: `KT${n}2`, delayTime: 10, label: `KT${n}2`, page: 2 },
        { Class: AuxNOContact, id: I.kmNo, x: X(430), y: 974, width: 100, height: 60,
          deviceid: `KM${n}`, page: 2 },

        // ── DC 段续流二极管（KA13 支路） ──
        { Class: Diode, id: I.d3, x: X(200), y: 830, page: 2 },
        { Class: AuxNCContact, id: I.kmOtherNc, x: X(300), y: 810, width: 100, height: 60,
          deviceid: `KM${n === 1 ? 2 : 1}`, page: 2 },
        // KT12 常开触点下面：KA13 常开（自保持）
        { Class: AuxNOContact, id: I.ka3no, x: X(150), y: 930, width: 100, height: 60,
          deviceid: `KA${n}3`, page: 2 },
    ];

    // ── 整体位移：整流器上方的 AC 段上移 50 px，下方的 DC 段上移 100 px ──
    const AC_IDS = new Set([I.ra, I.sa, I.sb1, I.sb2, I.ka0no1, I.ka0, I.ka2no2, I.sa1, I.il, I.br]);
    const DC_IDS = new Set([I.rd, I.c, I.ka1, I.d1, I.ka3nc1, I.kplNo, I.ka2, I.d2,
        I.ktSno, I.ka3, I.ktTno, I.d3, I.ka2no1, I.sb3, I.ktT, I.kmNo, I.ktS,
        I.ka3no, I.kmOtherNc]);
    list.forEach((cfg) => {
        if (AC_IDS.has(cfg.id)) cfg.y -= 50;
        else if (DC_IDS.has(cfg.id)) cfg.y -= 100;
    });
    return list;
}

export const componentConfigs = [
    // ── 页 1：两台电动机主回路 + 控制执行回路 ──
    ..._mainCircuitComps(1, 0),
    ..._mainCircuitComps(2, MAIN_DX),

    // ── 页 1：双泵运行组件（截止阀 → 泵 → 压力开关 → 单向阀，两台泵并联） ──
    { Class: TwinPumpUnit, id: 'pumpunit', x: 1230, y: 560, width: 520, height: 300,
      pumpIds: ['m1', 'm2'], page: 1 },

    // ── 页 2：控制滑油压力（两个测压点，放在两组控制回路右侧空白处） ──
    { Class: PressureSimulator, id: 'press', x: 630, y: 200, width: 250, height: 200,
      motorIds: ['m1', 'm2'], setpoint: 0.30, initValue: 0, page: 2 },

    // ── 页 2：两组控制回路 ──
    ..._controlComps(1, 0),
    ..._controlComps(2, CTRL_DX),

    // ── 仪表（默认隐藏） ──
    { Class: Multimeter, id: 'multimeter', x: 1080, y: 440, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1570, y: 570, visible: false, page: 2 },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 50, y: 50, visible: false },
];

// ═══════════════════════════════════════════════════════════════
//  故障
// ═══════════════════════════════════════════════════════════════

export const FAULT_CONFIGS = {
    'pump1-leak': {
        id: 'pump1-leak',
        name: '1# 泵出口管路泄漏',
        system: '控制电路',
        alarm: 'PRESS LOW',
        check() {
            const s = window.sys;
            return !!(s && s.pressModels && s.pressModels[1] && s.pressModels[1].leak);
        },
        trigger() {
            const s = window.sys;
            if (s && s.pressModels && s.pressModels[1]) s.pressModels[1].leak = true;
        },
        repair() {
            const s = window.sys;
            if (s && s.pressModels && s.pressModels[1]) s.pressModels[1].leak = false;
        },
    },
};

function _compOf(id) {
    const sys = window.sys;
    return (sys && sys.comps) ? (sys.comps[id] || null) : null;
}

// ═══════════════════════════════════════════════════════════════
//  接线
// ═══════════════════════════════════════════════════════════════

/** 主电路（页 1）：电源 → QF → KM 主触头 → FR 热元件 → 电动机；另有执行回路 */
function _mainWiring(n) {
    const I = _mainIds(n);
    const ph = ['1', '2', '3'];
    const uvw = ['u', 'v', 'w'];
    const cons = [];
    const W = (from, to) => cons.push({ from, to, type: 'wire' });

    // 三相电源 → 空气开关 → 主触头 → 热元件 → 电动机
    [['u', 1], ['v', 2], ['w', 3]].forEach(([port, i]) => W(`${I.ac}_wire_${port}`, `${I.qf}_wire_l${i}`));
    ph.forEach((p) => W(`${I.qf}_wire_t${p}`, `${I.km}_wire_l${p}`));
    ph.forEach((p) => W(`${I.km}_wire_t${p}`, `${I.fr}_wire_l${p}`));
    ph.forEach((p, i) => W(`${I.fr}_wire_t${p}`, `${I.m}_wire_${uvw[i]}1`));
    // 电动机绕组星形短接
    W(`${I.m}_wire_u2`, `${I.m}_wire_v2`);
    W(`${I.m}_wire_v2`, `${I.m}_wire_w2`);

    // ── 控制电源取自第 2、第 3 根火线（T2 / T3）：
    //    T2 → FR 常闭触头 → KA0 触头上端（A 点）；变压器一次侧上端从 **KA0 触头上端**引
    //    （不从 FR 触头右端引）；一次侧下端从 KM 线圈下端（B 点）引，B 点再回到 T3 ──
    W(`${I.qf}_wire_t2`, `${I.frNc}_wire_com`);
    W(`${I.frNc}_wire_nc`, `${I.ka0no}_wire_com`);
    W(`${I.ka0no}_wire_com`, `${I.tc}_wire_p1`);

    // ── 线圈回路：与变压器一次侧并联（380 V，经 FR 常闭）
    //    A 点 → KA0 常开触点（竖立）→ KM 线圈（竖立）→ B 点（一次侧下端）→ T3 ──
    W(`${I.ka0no}_wire_no`, `${I.kmCoil}_wire_a1`);
    W(`${I.kmCoil}_wire_a2`, `${I.tc}_wire_p2`);
    // 线圈下端（B 点）从 KM 主触头的 L3 引电（不从 QF 的 T3 直接引）
    W(`${I.kmCoil}_wire_a2`, `${I.km}_wire_l3`);

    // ── 控制回路电源端子：1 ← 二次侧 s1；2 ← 二次侧 s2 ──
    W(`${I.tc}_wire_s1`, `${I.tp}_wire_a`);
    W(`${I.tc}_wire_s2`, `${I.tp}_wire_b`);
    return cons;
}

/** 控制电路（页 2）：一组控制回路的全部接线 */
function _controlWiring(n) {
    const I = _controlIds(n);
    const M = _mainIds(n);
    const other = n === 1 ? 2 : 1;
    const O = _controlIds(other);
    const cons = [];
    const W = (from, to) => cons.push({ from, to, type: 'wire' });

    // ── 控制电源：主电路端子 → 控制回路母线（跨页，画面上不显示） ──
    W(`${M.tp}_wire_a`, `${I.ra}_wire_l1`);
    W(`${M.tp}_wire_b`, `${I.ra}_wire_r1`);

    // ══════════ 上部 AC 段 ══════════
    // 手动支路：端子1 → SA1(手) → SB1 停止 → [SB2 ∥ KA0-NO] → KA0 线圈 → 端子2
    W(`${I.ra}_wire_l1`, `${I.sa}_wire_com`);
    W(`${I.sa}_wire_t1`, `${I.sb1}_wire_nc3`);
    W(`${I.sb1}_wire_nc4`, `${I.sb2}_wire_no1`);
    W(`${I.sb2}_wire_no2`, `${I.ka0}_wire_a1`);
    W(`${I.ka0}_wire_a2`, `${I.ra}_wire_r1`);
    W(`${I.sb1}_wire_nc4`, `${I.ka0no1}_wire_com`);
    W(`${I.ka0no1}_wire_no`, `${I.ka0}_wire_a1`);

    // 自动支路：SA(自) → SA2(运 / 备)
    W(`${I.sa}_wire_t2`, `${I.sa1}_wire_com`);
    // 运：SA2.运 → KA2 常开触点 → KA0 线圈
    W(`${I.sa1}_wire_t1`, `${I.ka2no2}_wire_com`);
    W(`${I.ka2no2}_wire_no`, `${I.ka0}_wire_a1`);
    // 备：SA2.备 → 对方「自动起动」继电器常闭（KA21 / KA11）→ 并入 KA2 常开的左端
    //     （与「运」位并联后共用 KA2 常开 → KA0 线圈，因而同样受压力逻辑控制）
    W(`${I.sa1}_wire_t2`, `${I.il}_wire_com`);
    W(`${I.il}_wire_nc`, `${I.ka2no2}_wire_com`);
    // 整流器两端直接接 1 / 2 端子排的下端子（控制电源常供）
    W(`${I.br}_wire_ac1`, `${I.ra}_wire_l2`);
    W(`${I.br}_wire_ac2`, `${I.ra}_wire_r2`);

    // ══════════ 下部 DC 段（+ 母线 7 个端子 → − 母线） ══════════
    // 端子 1：整流器输出
    W(`${I.br}_wire_pp`, `${I.rd}_wire_l1`);
    W(`${I.br}_wire_nn`, `${I.rd}_wire_r1`);

    // 端子 2：滤波电容
    W(`${I.c}_wire_l`, `${I.rd}_wire_l2`);
    W(`${I.c}_wire_r`, `${I.rd}_wire_r2`);

    // 端子 3：KA11 线圈 → 二极管 → KA13 常闭 → SB3 就地停止 → KPL 常开 → −
    W(`${I.rd}_wire_l3`, `${I.ka1}_wire_a1`);
    W(`${I.ka1}_wire_a2`, `${I.d1}_wire_l`);
    W(`${I.d1}_wire_r`, `${I.ka3nc1}_wire_com`);
    // KA13 常闭右端直接接 − 端子排的对应端口
    W(`${I.ka3nc1}_wire_nc`, `${I.rd}_wire_r3`);
    // KA13 常闭左端并接到 KPL1 触点的左端（两者构成并联通道）
    W(`${I.ka3nc1}_wire_com`, `${I.kplNo}_wire_l`);

    // 端子 4：KA12 线圈 → 二极管 → KT11 延时闭合触点 → −
    W(`${I.rd}_wire_l4`, `${I.ka2}_wire_a1`);
    W(`${I.ka2}_wire_a2`, `${I.ktSno}_wire_com`);
    // KA12 线圈右端 → 二极管 → 对方 KM 常闭 → KA12 常开触点左端
    W(`${I.ka2}_wire_a2`, `${I.d3}_wire_l`);
    W(`${I.d3}_wire_r`, `${I.kmOtherNc}_wire_com`);
    W(`${I.kmOtherNc}_wire_nc`, `${I.ka2no1}_wire_com`);
    W(`${I.ktSno}_wire_no`, `${I.d2}_wire_l`);
    W(`${I.d2}_wire_r`, `${I.kplNo}_wire_l`);
    // 经 KPL1 触点接 − 端子排
    W(`${I.kplNo}_wire_r`, `${I.rd}_wire_r4`);

    // 端子 5：KA13 线圈 → 二极管 → KT12 延时闭合 → KA12 常开 → −
    W(`${I.rd}_wire_l5`, `${I.ka3}_wire_a1`);
    // KA13 线圈右端直接接 KT12 常开触点的左端（不经过二极管）
    W(`${I.ka3}_wire_a2`, `${I.ktTno}_wire_com`);
    // KT12 常开下面的 KA13 常开：KA13 线圈右端 → 该常开 → SB13 左端（自保持）
    W(`${I.ka3}_wire_a2`, `${I.ka3no}_wire_com`);
    W(`${I.ka3no}_wire_no`, `${I.sb3}_wire_nc3`);
    W(`${I.ktTno}_wire_no`, `${I.ka2no1}_wire_com`);
    W(`${I.ka2no1}_wire_no`, `${I.sb3}_wire_nc3`);
    W(`${I.sb3}_wire_nc4`, `${I.rd}_wire_r5`);

    // 端子 6：KT12 线圈（停止延时）← KM 常开（运行中计时）
    W(`${I.rd}_wire_l6`, `${I.ktT}_wire_a1`);
    W(`${I.ktT}_wire_a2`, `${I.kmNo}_wire_com`);
    W(`${I.kmNo}_wire_no`, `${I.rd}_wire_r6`);

    // 端子 7：KT11 线圈（起动延时）← KA11 常开
    W(`${I.rd}_wire_l7`, `${I.ktS}_wire_a1`);
    W(`${I.ktS}_wire_a2`, `${I.rd}_wire_r7`);

    return cons;
}

function _autoWire(sys) {
    sys.conns.length = 0;
    const cons = [
        ..._mainWiring(1),
        ..._mainWiring(2),
        ..._controlWiring(1),
        ..._controlWiring(2),
    ];
    cons.forEach((c) => sys.connMgr.addConn(c));
    sys.redrawAll();
    if (sys.pageMgr && typeof sys.pageMgr.refresh === 'function') sys.pageMgr.refresh();
}

// ═══════════════════════════════════════════════════════════════
//  工作流
// ═══════════════════════════════════════════════════════════════

const _sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function _waitFor(sys, cond, timeout = 20000, interval = 200) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
        if (cond()) return true;
        await _sleep(interval);
    }
    return cond();
}

function _comp(sys, id) { return sys.comps[id]; }

/** 点击组件内的可点击部件（优先真实节点点击） */
function _click(sys, compId, partId) {
    const c = _comp(sys, compId);
    if (!c) return false;
    const node = c.getClickablePartNode && c.getClickablePartNode(partId);
    if (node && node.fire) { node.fire('click'); return true; }
    console.warn(`[wiring] 部件取不到节点：${compId}/${partId}`);
    return false;
}

function _dev2(deviceId) {
    const sys = window.sys;
    return sys && sys.deviceManager ? sys.deviceManager.get(deviceId) : null;
}

/** 继电器 / 接触器是否吸合 */
function _on(deviceId) {
    const d = _dev2(deviceId);
    return !!(d && d.isPickup && d.isPickup());
}

/** 在部件的左 / 右半区派发真实鼠标事件（转换开关按指针位置判顺 / 逆时针） */
function _clickPartAt(sys, compId, partId, side) {
    const c = _comp(sys, compId);
    if (!c) return false;
    const node = c.getClickablePartNode && c.getClickablePartNode(partId);
    const stage = c.group.getStage();
    if (!node || !stage) return false;
    const box = node.getClientRect();                 // stage 坐标
    const x = box.x + box.width * (side === 'left' ? 0.22 : 0.78);
    const y = box.y + box.height / 2;
    const canvas = stage.container().querySelector('canvas');
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    const kx = rect.width / stage.width();
    const ky = rect.height / stage.height();
    const opt = {
        bubbles: true, cancelable: true, view: window, button: 0,
        clientX: rect.left + x * kx, clientY: rect.top + y * ky,
    };
    ['mousedown', 'mouseup', 'click'].forEach((t) => canvas.dispatchEvent(new MouseEvent(t, opt)));
    return true;
}

/** 按住式按钮（停止 / 起动按钮靠 mousedown、mouseup 动作，不响应 click） */
async function _pressButton(sys, compId, partId, holdMs = 800) {
    const c = _comp(sys, compId);
    if (!c) return false;
    const node = c.getClickablePartNode && c.getClickablePartNode(partId);
    if (!node || !node.fire) return false;
    node.fire('mousedown');
    await _sleep(holdMs);
    node.fire('mouseup');
    await _sleep(400);
    return true;
}

/** 把转换开关打到指定档位（优先真实点击，取不到节点时用 setPosition 兜底） */
async function _setSelector(sys, compId, target) {
    const c = _comp(sys, compId);
    if (!c || typeof c.getPosition !== 'function') return false;
    for (let i = 0; i < 4 && c.getPosition() !== target; i++) {
        const side = c.getPosition() < target ? 'right' : 'left';
        if (!_clickPartAt(sys, compId, 'handle', side)) {
            c.setPosition(c.getPosition() + (side === 'right' ? 1 : -1));
        }
        await _sleep(600);
    }
    if (c.getPosition() !== target) c.setPosition(target);
    await _sleep(300);
    return c.getPosition() === target;
}

export const PROJECT_WORKFLOWS = {
    // ─────────── 流程 1：备用自动切换电路的演示 ───────────
    'standby-transfer': {
        id: 'standby-transfer',
        name: '1. 备用自动切换电路的演示',
        steps: [
            // ① 自动接线
            {
                msg: '第 1 步：点击「自动接线」，接好主电路与控制电路的全部线路。',
                mode: 'check',
                op: [{
                    type: 'wire',
                    button: 'btnAutoWire',
                    msg: '点击工具栏「自动接线」',
                    async act() {
                        const btn = document.getElementById('btnAutoWire');
                        if (btn) btn.click();
                        await _sleep(1500);
                    },
                }],
                check() {
                    const sys = window.sys;
                    return !!(sys && sys.conns && sys.conns.length >= 100);
                },
            },

            // ② 回第 1 页合闸
            {
                msg: '第 2 步：回到第 1 页，合上空气开关 QF1、QF2。',
                mode: 'check',
                op: [
                    {
                        type: 'page', page: 1, msg: '切换到第 1 页（主电路）',
                        async act() {
                            const sys = this.sys;
                            if (sys.pageMgr) sys.pageMgr.navigateTo(1);
                            await _sleep(900);
                        },
                    },
                    {
                        type: 'switch', target: 'qf1', part: 'handle', msg: '合上 QF1',
                        async act() {
                            const sys = this.sys;
                            const c = _comp(sys, 'qf1');
                            if (c && !c.isClosed()) _click(sys, 'qf1', 'handle');
                            await _sleep(1000);
                        },
                    },
                    {
                        type: 'switch', target: 'qf2', part: 'handle', msg: '合上 QF2',
                        async act() {
                            const sys = this.sys;
                            const c = _comp(sys, 'qf2');
                            if (c && !c.isClosed()) _click(sys, 'qf2', 'handle');
                            await _sleep(1000);
                        },
                    },
                ],
                check() {
                    const sys = window.sys;
                    const q1 = sys.comps.qf1, q2 = sys.comps.qf2;
                    return !!(sys.pageMgr && sys.pageMgr.currentPage === 1
                        && q1 && q1.isClosed() && q2 && q2.isClosed());
                },
            },

            // ③ 第 2 页设置转换开关
            {
                msg: '第 3 步：SA12 置「运行」、SA22 置「备用」，SA11、SA21 置「自动」。',
                mode: 'check',
                op: [
                    {
                        type: 'page', page: 2, msg: '切换到第 2 页（控制电路）',
                        async act() {
                            const sys = this.sys;
                            if (sys.pageMgr) sys.pageMgr.navigateTo(2);
                            await _sleep(900);
                        },
                    },
                    {
                        type: 'knob', target: 'sa11', part: 'handle', msg: 'SA12 打到「运行」',
                        async act() { await _setSelector(this.sys, 'sa11', 1); },
                    },
                    {
                        type: 'knob', target: 'sa21', part: 'handle', msg: 'SA22 打到「备用」',
                        async act() { await _setSelector(this.sys, 'sa21', 2); },
                    },
                    {
                        type: 'knob', target: 'sa1', part: 'handle', msg: 'SA11 打到「自动」',
                        async act() { await _setSelector(this.sys, 'sa1', 2); },
                    },
                    {
                        type: 'knob', target: 'sa2', part: 'handle', msg: 'SA21 打到「自动」',
                        async act() { await _setSelector(this.sys, 'sa2', 2); },
                    },
                ],
                check() {
                    const sys = window.sys;
                    const p = (id) => (sys.comps[id] && sys.comps[id].getPosition ? sys.comps[id].getPosition() : 0);
                    return !!(sys.pageMgr && sys.pageMgr.currentPage === 2
                        && p('sa11') === 1 && p('sa21') === 2 && p('sa1') === 2 && p('sa2') === 2);
                },
            },

            // ④ 观察 1# 自动起动、建压，等 KT12 停止延时
            {
                msg: '第 4 步：观察 1# 泵自动起动、压力建立，等 KT12 停止延时到。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'km1-mc',
                        msg: '等 KT11 起动延时（15 s）到，1# 自动起动（KM1 吸合）',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, () => _on('KM1'), 60000, 400);
                            await _sleep(1500);
                        },
                    },
                    {
                        type: 'observe', target: 'press',
                        msg: '观察 1# 泵出口压力建立（P1 上升到 0.60 MPa）',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, () => sys.pressModels[1].value > 0.40, 30000, 300);
                            await _sleep(1200);
                        },
                    },
                    {
                        type: 'observe', target: 'kt12',
                        msg: '等 KT12 停止延时（10 s）到（KA13 吸合）',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, () => _on('KA13'), 60000, 300);
                            await _sleep(1200);
                        },
                    },
                ],
                check() {
                    const f = this._projFlag;
                    const km1 = _dev2('KM1'), ka13 = _dev2('KA13');
                    if (km1 && km1.isPickup && km1.isPickup()) f.s4run = true;
                    if (ka13 && ka13.isPickup && ka13.isPickup()) f.s4kt12 = true;
                    return !!(f.s4run && f.s4kt12);
                },
            },

            // ⑤ 故障：1# 泵出口管路泄漏 → 压力下降 → 备用机投入、运行机停止
            {
                msg: '第 5 步：设故障「1# 泵出口管路泄漏」，压力下降后备用机投入、1# 停机。',
                mode: 'check',
                op: [
                    {
                        type: 'fault', fault: 'pump1-leak',
                        msg: '设置故障：1# 泵出口管路泄漏',
                        async act() { await _sleep(1500); },
                    },
                    {
                        type: 'observe', target: 'press',
                        msg: '等待 P1 压力降到 0.30 MPa 以下（约 30 s）',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, () => sys.pressModels[1].value < 0.30, 90000, 500);
                            await _sleep(1200);
                        },
                    },
                    {
                        type: 'observe', target: 'km2-mc',
                        msg: '观察 2# 备用机自动投入（KM2 吸合）、1# 运行机停止（KM1 释放）',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, () => _on('KM2') && !_on('KM1'), 60000, 400);
                            await _sleep(1500);
                        },
                    },
                ],
                check() {
                    const sys = window.sys;
                    const f = this._projFlag;
                    const m1 = sys.pressModels && sys.pressModels[1];
                    if (_on('KM2') && !_on('KM1')) f.s5swap = true;
                    return !!(f.s5swap && m1 && m1.leak && m1.value < 0.30);
                },
            },

            // ⑥ 1# 复位并转备用，2# 转运行
            {
                msg: '第 6 步：1# 就地复位，SA12 切「备用」、SA22 切「运行」。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'sb13', part: 'btn',
                        msg: '按 1# 就地停止 SB13，解除自动停止（复位）',
                        async act() {
                            const sys = this.sys;
                            await _pressButton(sys, 'sb13', 'btn', 800);
                            await _sleep(800);
                        },
                    },
                    {
                        type: 'knob', target: 'sa11', part: 'handle', msg: 'SA12 打到「备用」',
                        async act() { await _setSelector(this.sys, 'sa11', 2); },
                    },
                    {
                        type: 'knob', target: 'sa21', part: 'handle', msg: 'SA22 打到「运行」',
                        async act() { await _setSelector(this.sys, 'sa21', 1); },
                    },
                ],
                check() {
                    const sys = window.sys;
                    const f = this._projFlag;
                    const p = (id) => (sys.comps[id] && sys.comps[id].getPosition ? sys.comps[id].getPosition() : 0);
                    if (!_on('KA13')) f.s6rst = true;          // 1# 已复位
                    return !!(f.s6rst && p('sa11') === 2 && p('sa21') === 1);
                },
            },
        ],
    },
};

// ═══════════════════════════════════════════════════════════════
//  系统级钩子
// ═══════════════════════════════════════════════════════════════

export function initSlider(_sys) { }

/** 「自动接线」按钮：接通全部导线（系统初始化时不接线） */
export function applyAllPresets(opts) {
    const holder = this;
    const sys = (holder && holder.comps) ? holder
        : (holder && holder.sys) ? holder.sys
            : window.sys;
    if (!sys) return;
    if (opts && opts.init) return;     // 初始化时不预接线
    _autoWire(sys);
}

/** 「启动系统」：自动接线 + 合上 QF1 / QF2，恢复初始压力 */
export async function applyStartSystem() {
    const holder = this;
    const sys = (holder && holder.comps) ? holder
        : (holder && holder.sys) ? holder.sys
            : window.sys;
    if (!sys) return;
    _autoWire(sys);
    const qf1 = _comp(sys, 'qf1');
    const qf2 = _comp(sys, 'qf2');
    if (qf1) qf1.close();
    if (qf2) qf2.close();
    // 起动系统后两个测压点压力仍为 0（压力只能由泵运行建立），并清除泄漏故障
    if (sys.pressModels) {
        [1, 2].forEach((ch) => { sys.pressModels[ch].value = 0; sys.pressModels[ch].leak = false; });
    }
    if (sys.pageMgr) sys.pageMgr.navigateTo(2);   // 起动后停留在第 2 页（控制电路）
    await _sleep(400);
}

export function fiveStep() { }
