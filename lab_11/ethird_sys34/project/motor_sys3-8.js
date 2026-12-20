// 典型控制电路8 —— 空压机自动起停控制（竖立格式）
//
// 三页工程：
//   页 1 主电路 —— 两台空压机电动机主回路 + 控制电源（QF 出线 T2 → FU → 控制变压器
//                 → FU → 端子 1/2），右下为储气瓶（排气压力 / 滑油压力模型）
//   页 2 1# 空压机控制电路（竖立格式，上母线 1 → 母线 A → 下母线 2）
//   页 3 2# 空压机控制电路（与页 2 完全对称）
//
// ── 三条母线 ────────────────────────────────────────────────
//   ① 母线 1（最上）：只有「电源指示灯 H1」与「时间继电器 KT1 线圈」两条支路取电；
//   ② 母线 A（中间，标注 A）：KT1 通电延时 10 s 后其常开触头闭合才带电，
//      其余全部控制支路（主接触器、运行指示、空载计时、泄放阀、油压准备、报警回路）都从母线 A 取电；
//   ③ 母线 2（最下）：公共回线。
//
// ── 支路（自上而下取电）────────────────────────────────────
//   · 电源指示灯 H1 + R1            1 → H1 → R1 → 2
//   · KT1 线圈（通电延时 10 s）      1 → KT1 → 2
//   · KT1 常开触头 → 母线 A          1 → KT1 常开 → A
//   · 主接触器回路                    A → FR 常闭 → F12 常闭 → KA4 常闭 → KA3 常闭 → S2 → 见下
//       就地手动：S2「就地」→ S1「手」→ KM 线圈
//       就地自动：S2「就地」→ S1「自」→ S0(1/2) → KP1主/KP1从 → KM 线圈
//       遥控手动：S2「遥控」→ S3「手」→ KM 线圈
//       遥控自动：S2「遥控」→ S3「自」→ S0(1/2) → KP1主/KP1从 → KM 线圈
//   · 运行指示灯 H2 + R2              A → KM 常开 → F1 → H2 → R2 → 2
//   · 空载计时 KT2（5 s）             A → KM 常开 → KT2 线圈 → 2
//   · 泄放阀 Y3                       A → KT2 延时常开 → KT3 断电延时常开 → Y3 → 2
//                                     （Y3 失电＝打开＝泄载；得电＝关闭＝加载）
//   · 延时准备 KT3（断电延时 6 s）     A → KP3（油压正常闭合）→ KT3 线圈 → 2
//   · 报警回路（S4 故障复位后分三路）   A → S4 → KT3 常闭 / F12 常开 / FR 常开
//       KA4 低油压：KT3 断电延时常闭闭合 → KA4 吸合 → H4 亮、KA4 常闭断开 → KM 停机
//       KA3 高温：  F12 常开闭合 → KA3 吸合 → H3 亮、KA3 常闭断开 → KM 停机
//       KA5 过载：  FR 常开闭合 → KA5 吸合 → H5 亮、须手动复位热继电器
//     三只继电器均带自保持常开触点，按 S4（常闭按钮）即复位。

import { DiagramACPower3P } from '../components/DiagramACPower3P.js';
import { DiagramThreePhaseACB } from '../components/DiagramThreePhaseACB.js';
import { DiagramTerminalPair } from '../components/DiagramTerminalPair.js';
import { DiagramRailsH } from '../components/DiagramRailsH.js';
import { DiagramSelectorSwitch } from '../components/DiagramSelectorSwitch.js';
import { ChangeoverSwitch } from '../components/ChangeoverSwitch.js';
import { MachineLocalPanel } from '../components/MachineLocalPanel.js';
import { RemotePanel } from '../components/RemotePanel.js';
import { DiagramStopButton } from '../components/DiagramStopButton.js';
import { SinglePhaseFuse } from '../components/SinglePhaseFuse.js';
import { SmallLamp } from '../components/SmallLamp.js';
import { Resistor } from '../components/Resistor.js';
import { Switch } from '../components/Switch.js';
import { AirReceiver } from '../components/AirReceiver.js';
import { AirPressSwitch } from '../components/AirPressSwitch.js';
import { DumpValve } from '../components/DumpValve.js';
import { ControlTransformer } from '../device/ControlTransformer.js';
import { MainContact } from '../device/MainContact.js';
import { ThermalHeatElement } from '../device/ThermalHeatElement.js';
import { ThermalNCContact } from '../device/ThermalNCContact.js';
import { ThermalNOContact } from '../device/ThermalNOContact.js';
import { AuxNOContact } from '../device/AuxNOContact.js';
import { AuxNCContact } from '../device/AuxNCContact.js';
import { ContactorCoil } from '../device/ContactorCoil.js';
import { TimeRelayCoil } from '../device/TimeRelayCoil.js';
import { TimeDelayNOContact } from '../device/TimeDelayNOContact.js';
import { TimeDelayNCContact } from '../device/TimeDelayNCContact.js';
import { InductionMotor2 } from '../components/InductionMotor2.js';

// 仪表（默认隐藏，由「选择仪表」调出）
import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

// ═══════════════════════════════════════════════════════════════
//  布局常量（控制电路页，竖立格式）
// ═══════════════════════════════════════════════════════════════

const MAIN_DX = 790;        // 页 1：组 2 相对组 1 的横向偏移
const RAIL_TOP = 45;        // 母线 1（上，宽 60 px）
const RAIL_MID = 45;        // 母线 A（与母线 1 同一水平线，接在 KT1 触头之后）
const RAIL_BOT = 845;       // 母线 2（下，与母线 1 相距 800 px）
const VROT = 90;            // 竖立元件的旋转角（端口转成上/下）

/** 上 / 下母线抽头的横向位置 */
/** 母线 1 的端点（2 个，位于左右两边）：左端接端子 1 / KT1 与 H1 支路，右端接 KT1 触头 */
const TOP_X = [30, 90];

/** 母线 2 的抽头（15 个）：各支路回线 + 右端预留（原图最右 FR 常闭支路下端） */
const TAP_X = [30, 230, 380, 880, 1030, 1200, 1360, 1490];

/** 母线 A 的抽头（5 个）：主接触器回路（兼报警回路）、运行指示、空载计时、泄放阀、油压 */
const MID_X = [250, 880, 1030, 1100, 1490];

function _mainIds(n) {
    return {
        ac: `ac${n}`, qf: `qf${n}`, km: `km${n}-mc`, fr: `fr${n}`, m: `m${n}`,
        tc: `tc${n}`, tp: `tp${n}`, fuP: `fu${n}1`, fuS: `fu${n}2`,
    };
}

function _pageOf(n) { return n + 1; }

function _cIds(n) {
    return {
        rails: `cr${n}`,
        // 母线 1 上的两条支路
        kt1Coil: `kt${n}1`, kt1No: `kt${n}1no`,
        // 主接触器回路
        frNc: `frnc${n}`, f12Nc: `f${n}12nc`, ka4Nc: `ka${n}4nc`, ka3Nc: `ka${n}3nc`,
        s2: `s${n}2`, s1: `s${n}1`, s3: `s${n}3`, s0: `s${n}0`, s0b: `s${n}0b`,
        kp1a: `kp1${n}a`, kp1b: `kp1${n}b`, kmCoil: `km${n}coil`,
        // 空载计时 / 泄放阀 / 油压
        kt2Coil: `kt${n}2`, kt2No: `kt${n}2no`,
        kt3No: `kt${n}3no`, y: `y${n}`,
        kp3: `kp${n}3`, kt3Coil: `kt${n}3`,
        // 报警回路
        s4: `s${n}4`,
        kt3Nc: `kt${n}3nc`, ka4Coil: `ka${n}4`, ka4No: `ka${n}4no`,
        f12No: `f${n}12no`, ka3Coil: `ka${n}3`, ka3No: `ka${n}3no`,
        frNo: `frno${n}`, ka5Coil: `ka${n}5`,
    };
}

// ═══════════════════════════════════════════════════════════════
//  竖立布局表：[元件 id, 锚点端口, 列 x, 锚点 y]
// ═══════════════════════════════════════════════════════════════

function _layoutTable(n) {
    const I = _cIds(n);
    // 母线 2 上各元件的下端统一距母线 60 px（母线 2 在 y=845 → 下端 785）
    return [
        // 母线 1（60 px，两端点）：左端接 KT1 线圈
        [I.kt1Coil, 'a1', 30, 685],
        // KT1 延时闭合常开触头（横向，接在母线 1 右端 → 母线 A）
        [I.kt1No, 'com', 115, 45],

        // 主链（横向 y=120）：FR 常闭 → F12 常闭 → KA4 常闭 → KA3 常闭 → S2
        [I.frNc, 'com', 256, 100],
        // F12 常闭（立式）与常开（立式）上下并列
        [I.f12Nc, 'l', 470, 90],
        [I.f12No, 'l', 540, 90],
        // KA13 常闭在 FR1 常闭下方；KA14 常闭在 KA13 常闭右边
        [I.ka3Nc, 'com', 230, 170],
        [I.ka4Nc, 'com', 350, 170],
        // S12：KA13 常闭左端水平引到它的上端
        [I.s2, 'com', 190, 170],

        // 就地：S1（手 / 0 / 自）；遥控：S3（手 / 0 / 自）；主/备：S0（1 / 2）
        // S11 在 S12 左下（就地）、S13 在 S12 右下（遥控）
        [I.s1, 'com', 140, 400],
        [I.s3, 'com', 320, 312],
        [I.s0, 'c1a', 480, 264],    // 上只（触头 1、2）：KP1 主/从 上方
        [I.s0b, 'c1a', 480, 540],   // 下只（触头 3、4）：KP1 主/从 下方
        // 压力继电器 KP1 主 / 从
        [I.kp1a, 'l', 480, 400], [I.kp1b, 'l', 620, 400],

        // ── 母线 2 上的设备（自左向右，按原图顺序；下端均在 y=785）──
        [I.kmCoil, 'a1', 230, 685],        // KM 主接触器线圈（高 100）
        [I.kt2Coil, 'a1', 380, 685],       // KT2 空载计时线圈
        [I.kp3, 'l', 880, 200],            // KT3 支路：KP3
        [I.kt3Coil, 'a1', 880, 685],       // KT3 油压延时线圈
        [I.kt2No, 'com', 1030, 200],       // Y1 支路：KT2 常开
        [I.kt3No, 'com', 1030, 340],       //            KT3 常开
        [I.kt3Nc, 'com', 1108, 341],       //            KT3 常闭（与常开同一水平线、左侧）
        [I.y, 'l', 1030, 685],             // 卸放阀 Y1

        // 报警回路：S4 故障复位 → 三路
        [I.s4, 'nc3', 1100, 285],   // 与 KT12 常开同高
        [I.ka3Coil, 'a1', 1200, 685],
        [I.ka3No, 'com', 1200, 510],   // 与 KA13 线圈同轴、下移 80
        [I.ka4Coil, 'a1', 1360, 685],
        [I.ka4No, 'com', 1360, 510],   // 与 KA14 线圈同轴、与 KA13 常开等高
        [I.frNo, 'com', 1490, 510], [I.ka5Coil, 'a1', 1490, 685],   // FR1 常开：与 KA14 常开等高
    ];
}

// ═══════════════════════════════════════════════════════════════
//  页面定义
// ═══════════════════════════════════════════════════════════════

function _page1Comps() {
    const out = [];
    [1, 2].forEach((n) => {
        const I = _mainIds(n);
        out.push(I.ac, I.qf, I.km, I.fr, I.m, I.fuP, I.tc, I.fuS, I.tp);
    });
    out.push('air');
    return out;
}

function _pageCtrlComps(n) {
    const I = _cIds(n);
    return [
        I.rails,
        I.kt1Coil, I.kt1No,
        I.frNc, I.f12Nc, I.ka4Nc, I.ka3Nc, I.s2, I.s1, I.s3, I.s0, I.s0b,
        I.kp1a, I.kp1b, I.kmCoil,
        I.kt2Coil,
        I.kt2No, I.kt3No, I.y, I.kp3, I.kt3Coil,
        I.s4, I.kt3Nc, I.ka4Coil, I.ka4No,
        I.f12No, I.ka3Coil, I.ka3No,
        I.frNo, I.ka5Coil,
        ...(n === 1 ? ['lpanel', 'rpanel'] : []),
    ];
}

export const PROJECT_PAGES = [
    { id: 0, name: '索引', type: 'index' },
    {
        id: 1,
        name: '主电路（两台空压机主回路）',
        comps: _page1Comps(),
        desc: '两台空压机各一路三相电源：三相电源 → QF1/QF2 → KM1/KM2 主触头 → FR1/FR2 热元件 → M1/M2。'
            + '控制电源由 QF 出线两相经 FU11（一次侧）→ 控制变压器 → FU12（二次侧）→ 端子 1/2（3/4）引出。'
            + '右下为储气瓶（排气压力 / 滑油压力模型，用气阀可点击）。',
    },
    {
        id: 2,
        name: '1# 空压机控制电路',
        comps: _pageCtrlComps(1),
        desc: '1# 空压机控制电路（母线 1 → 母线 A（KT1 延时后）→ 母线 2，竖立格式）。'
            + '含电源指示灯、KT1 起动延时、主接触器回路（就地 / 遥控 × 手动 / 自动 + S0 主备选择）、'
            + '运行指示、KT2 空载计时与泄放阀 Y3、KT3 油压延时准备、'
            + 'KA4 低油压 / KA3 高温 / KA5 过载三路报警与 S4 故障复位。',
    },
    {
        id: 3,
        name: '2# 空压机控制电路',
        comps: _pageCtrlComps(2),
        desc: '2# 空压机控制电路 —— 与 1# 完全对称（编号末位改为 2）。',
    },
];

// ═══════════════════════════════════════════════════════════════
//  组件 —— 页 1 主电路
// ═══════════════════════════════════════════════════════════════

function _mainCircuitComps(n, dx) {
    const I = _mainIds(n);
    const labels = n === 1 ? ['1', '2'] : ['3', '4'];
    return [
        { Class: DiagramACPower3P, id: I.ac, x: 150 + dx, y: 40, vRms: 220, freq: 50,
          isOn: true, phaseSeq: 'pos', visible: true, page: 1 },
        { Class: DiagramThreePhaseACB, id: I.qf, x: 150 + dx, y: 120, width: 200, height: 120,
          label: `QS${n}`, initState: 'off', ratedVoltage: 380, ratedCurrent: 60,
          tripCurrent: 10, page: 1 },
        { Class: MainContact, id: I.km, x: 140 + dx, y: 310, width: 200, height: 120,
          deviceid: `KM${n}`, page: 1 },
        { Class: ThermalHeatElement, id: I.fr, x: 140 + dx, y: 490, width: 200, height: 100,
          deviceid: `FR${n}`, label: `FR${n}`, ratedCurrent: 16, tripClass: 20,
          manualReset: true, page: 1 },   // 取消自动复位：必须按「复位」按钮
        { Class: InductionMotor2, id: I.m, x: 128 + dx, y: 640, width: 220, height: 270,
          R1: 0.50, Lsigma1: 0.00334, Rc: 300, Lm: 0.0796,
          R2: 0.46, Lsigma2: 0.00334,
          J: 0.12, B: 0.01, polePairs: 2,
          ratedPower: 7.5, ratedSpeed: 1440,
          simpleModel: true, loadTorque: 15, page: 1 },
        { Class: SinglePhaseFuse, id: I.fuP, x: 465 + dx, y: 254, label: `FU${n}1`,
          ratedCurrent: 16, rotation: -90, width: 28, height: 80, page: 1 },
        { Class: ControlTransformer, id: I.tc, x: 580 + dx, y: 190, width: 70, height: 110,
          primaryVoltage: 380, secondaryVoltage: 220, ratedPower: 500, page: 1 },
        { Class: SinglePhaseFuse, id: I.fuS, x: 672 + dx, y: 232, label: `FU${n}2`,
          ratedCurrent: 16, rotation: -90, width: 28, height: 80, page: 1 },
        { Class: DiagramTerminalPair, id: I.tp, x: 760 + dx, y: 170, width: 90, height: 118,
          labels, page: 1 },
    ];
}

// ═══════════════════════════════════════════════════════════════
//  组件 —— 页 2 / 页 3 控制电路（竖立格式）
// ═══════════════════════════════════════════════════════════════

function _controlComps(n) {
    const I = _cIds(n);
    const P = _pageOf(n);
    const KM = `KM${n}`, FR = `FR${n}`;
    const R = VROT;

    return [
        // ── 母线 1 / 母线 A / 母线 2 ──
        { Class: DiagramRailsH, id: I.rails, x: -70, y: RAIL_TOP - 22, width: 1860,
          height: RAIL_BOT - RAIL_TOP + 44,
          topTapXs: TOP_X.map((x) => x - 30),                // 母线 1：2 个抽头
          botTapXs: TAP_X.map((x) => x - 30),                // 母线 2：15 个抽头
          topSpan: [0, 60],                                  // 母线 1 宽 60 px
          midY: RAIL_MID - (RAIL_TOP - 22),
          midTapXs: MID_X.map((x) => x - 30),
          topLabel: '1', bottomLabel: '2', page: P },

        // ── 母线 1 上的支路：KT1 线圈（通电延时 10 s）──
        { Class: TimeRelayCoil, id: I.kt1Coil, x: 150, y: 60, width: 100, height: 60,
          deviceid: `KT${n}1`, delayTime: 10, mode: 'on', label: `KT${n}1`,
          ratedVoltage: 220, rotation: R, page: P },
        // KT1 通电延时闭合常开触头：横向串在母线 1 与母线 A 之间
        { Class: TimeDelayNOContact, id: I.kt1No, x: 90, y: 45, width: 100, height: 80,
          deviceid: `KT${n}1`, label: `KT${n}1`, page: P },

        // ── 主链（横向 y=300）：FR 常闭 → F12 常闭 → KA4 常闭 → KA3 常闭 → S2 ──
        { Class: ThermalNCContact, id: I.frNc, x: 330, y: 300, width: 100, height: 60,
          deviceid: FR, label: FR, page: P },
        { Class: Switch, id: I.f12Nc, x: 470, y: 100, label: `F${n}2`,
          onLabel: '正常', offLabel: '高温', isOn: true, rotation: R,
          labelShift: [-20, 20], page: P },
        { Class: AuxNCContact, id: I.ka4Nc, x: 350, y: 170, width: 100, height: 60,
          deviceid: `KA${n}4`, label: `KA${n}4`, labelOffsetY: 20, page: P },
        { Class: AuxNCContact, id: I.ka3Nc, x: 230, y: 170, width: 100, height: 60,
          deviceid: `KA${n}3`, label: `KA${n}3`, labelOffsetY: 20, page: P },
        // S12 竖立式：左边「就地」、右边「遥控」（竖置后 t2 在左、t1 在右）
        { Class: DiagramSelectorSwitch, id: I.s2, x: 190, y: 170, width: 150,
          throwLabels: ['遥控', '就地'], initPosition: 2, label: `S${n}2`, rotation: R,
          leadUpShrink: 8, leadDownShrink: 6, bladeShrink: 0, bladeScale: 0.5,
          labelOffsets: [[3, -5], [8, 50]], redThrows: [1], gapPx: 46, page: P },

        // ── 就地：S1（手 / 0 / 自） ──
        // S11：左边「手」、右边「自」（竖置后 t1 在右＝自、t3 在左＝手）
        { Class: DiagramSelectorSwitch, id: I.s1, x: 140, y: 400, width: 150,
          throwLabels: ['自', '0', '手'], initPosition: 2, label: `S${n}1`, rotation: R,
          leadUpShrink: 8, leadDownShrink: 6, bladeShrink: 0, bladeScale: 0.5, gapPx: 46,
          redThrows: [1], page: P },
        // ── 遥控：S3（手 / 0 / 自） ──
        { Class: DiagramSelectorSwitch, id: I.s3, x: 320, y: 342, width: 150,
          throwLabels: ['自', '0', '手'], initPosition: 2, label: `S${n}3`, rotation: R,
          leadUpShrink: 8, leadDownShrink: 6, bladeShrink: 0, bladeScale: 0.5, gapPx: 46,
          redThrows: [1], page: P },
        // ── 主 / 备用：S0（4 触头 / 8 引出端：上只画 1、2，下只画 3、4；1、3 常闭，2、4 常开） ──
        { Class: ChangeoverSwitch, id: I.s0, x: 946, y: 600, width: 200, height: 120,
          contactLabels: ['1', '2', '3', '4'], initPosition: 1, label: 'S0', linkSpan: 276,
          redContacts: [1, 2], page: P },
        { Class: ChangeoverSwitch, id: I.s0b, x: 946, y: 760, width: 200, height: 120,
          contactLabels: ['1', '2', '3', '4'], initPosition: 1, label: 'S0',
          redContacts: [1, 2], page: P },

        // ── 压力继电器：KP1 主（2.5~3.0）/ KP1 从（2.3~2.8）──
        { Class: AirPressSwitch, id: I.kp1a, x: 820, y: 740, width: 110, height: 96,
          label: 'KP1', sub: '主', mode: 'low', low: 2.5, high: 3.0,
          pressLabelDy: 25, setLabelDy: 10,
          source: 'air', channel: 'air', rotation: R, page: P },
        { Class: AirPressSwitch, id: I.kp1b, x: 960, y: 740, width: 110, height: 96,
          label: 'KP1', sub: '从', mode: 'low', low: 2.3, high: 2.8,
          pressLabelDy: 25, setLabelDy: 10,
          source: 'air', channel: 'air', rotation: R, page: P },

        // ── 主接触器线圈 ──
        { Class: ContactorCoil, id: I.kmCoil, x: 1100, y: 880, width: 100, height: 50,
          ratedCoilVoltage: 220, deviceid: KM, label: KM, rotation: R, page: P },

        // ── 运行指示灯 H2：KM 常开 → F1 → H2 + R2 ──
        // ── 空载计时 KT2（5 s）：KM 常开 → KT2 线圈 ──
        { Class: TimeRelayCoil, id: I.kt2Coil, x: 1410, y: 380, width: 100, height: 60,
          deviceid: `KT${n}2`, delayTime: 5, mode: 'on', label: `KT${n}2`,
          ratedVoltage: 220, rotation: R, page: P },

        // ── 泄放阀 Y3：KT2 延时常开 → KT3 断电延时常开 → Y3 ──
        { Class: TimeDelayNOContact, id: I.kt2No, x: 1500, y: 250, width: 110, height: 80,
          deviceid: `KT${n}2`, label: `KT${n}2`, rotation: R, labelShift: [15, 0], page: P },
        { Class: TimeDelayNOContact, id: I.kt3No, x: 1500, y: 380, width: 110, height: 80,
          deviceid: `KT${n}3`, label: `KT${n}3`, rotation: R, labelShift: [15, 0], page: P },
        { Class: DumpValve, id: I.y, x: 1500, y: 520, width: 100, height: 60,
          label: `Y${n}`, rotation: R, page: P },

        // ── 延时准备 KT3（断电延时 6 s）：KP3（油压正常闭合）→ KT3 线圈 ──
        { Class: AirPressSwitch, id: I.kp3, x: 1590, y: 250, width: 118, height: 96,
          label: `KP${n}3`, sub: '', mode: 'high', low: 0.10, high: 0.15,
          pressLabelDy: 25, setLabelDy: 10,
          source: 'air', channel: n === 1 ? 'oil1' : 'oil2', rotation: R, page: P },
        { Class: TimeRelayCoil, id: I.kt3Coil, x: 1590, y: 390, width: 100, height: 60,
          deviceid: `KT${n}3`, delayTime: 6, mode: 'off', label: `KT${n}3`,
          ratedVoltage: 220, rotation: R, page: P },

        // ── 报警回路：S4 故障复位 → 三路 ──
        { Class: DiagramStopButton, id: I.s4, x: 300, y: 430, label: `S${n}4`, page: P },

        // 低油压 KA4：KT3 断电延时常闭 → KA4 线圈；KA4 常开自保持
        { Class: TimeDelayNCContact, id: I.kt3Nc, x: 380, y: 720, width: 100, height: 60,
          deviceid: `KT${n}3`, label: `KT${n}3`, rotation: R, labelShift: [41, 0], page: P },
        { Class: ContactorCoil, id: I.ka4Coil, x: 380, y: 850, width: 100, height: 50,
          ratedCoilVoltage: 220, deviceid: `KA${n}4`, label: `KA${n}4`, rotation: R, page: P },
        { Class: AuxNOContact, id: I.ka4No, x: 440, y: 720, width: 100, height: 60,
          deviceid: `KA${n}4`, label: `KA${n}4`, rotation: R, labelShift: [15, 0], page: P },
        // 高温 KA3：F12 常开 → KA3 线圈；KA3 常开自保持
        { Class: Switch, id: I.f12No, x: 500, y: 720, label: `F${n}2`,
          onLabel: '高温', offLabel: '正常', isOn: false, rotation: R,
          labelShift: [-20, 20], page: P },
        { Class: ContactorCoil, id: I.ka3Coil, x: 500, y: 850, width: 100, height: 50,
          ratedCoilVoltage: 220, deviceid: `KA${n}3`, label: `KA${n}3`, rotation: R, page: P },
        { Class: AuxNOContact, id: I.ka3No, x: 560, y: 720, width: 100, height: 60,
          deviceid: `KA${n}3`, label: `KA${n}3`, rotation: R, labelShift: [15, 0], page: P },
        // 过载 KA5：FR 常开 → KA5 线圈；KA5 常开自保持
        { Class: ThermalNOContact, id: I.frNo, x: 620, y: 720, width: 100, height: 60,
          deviceid: FR, label: FR, rotation: R, labelShift: [15, 0], page: P },
        { Class: ContactorCoil, id: I.ka5Coil, x: 620, y: 850, width: 100, height: 50,
          ratedCoilVoltage: 220, deviceid: `KA${n}5`, label: `KA${n}5`, rotation: R, page: P },

        // ── 机旁操作面板 / 遥控操作面板（**只建一份**，放页面 2） ──
        ...(n === 1 ? [
            { Class: MachineLocalPanel, id: 'lpanel', x: 469, y: 779, width: 330, height: 200,
              machines: [
                  { name: '1#', power: 'qf1', local: 's12', handauto: 's11' },
                  { name: '2#', power: 'qf2', local: 's22', handauto: 's21' },
              ], page: 2 },
            { Class: RemotePanel, id: 'rpanel', x: 1203, y: 62, width: 370, height: 200,
              lamps: [
                  { name: '1#', power: 'qf1', run: 'KM1', hot: 'KA13', oil: 'KA14', ovl: 'KA15' },
                  { name: '2#', power: 'qf2', run: 'KM2', hot: 'KA23', oil: 'KA24', ovl: 'KA25' },
              ],
              s0: 's10', handauto: ['s13', 's23'], page: 2 },
        ] : []),
    ];
}

// 页 1（主电路 + 空气瓶）整体左移量
const PAGE1_SHIFT_X = -100;
const _p1 = (list) => list.map((c) => ({ ...c, x: (Number(c.x) || 0) + PAGE1_SHIFT_X }));

export const componentConfigs = [
    ..._p1(_mainCircuitComps(1, 0)),
    ..._p1(_mainCircuitComps(2, MAIN_DX)),
    ..._p1([{ Class: AirReceiver, id: 'air', x: 1345, y: 450, width: 345, height: 430,
      label: '空气瓶', initPressure: 2.2, maxPressure: 3.4, fillRate: 0.05, usePerOutlet: 0.4,
      machines: [{ contactor: 'KM1', valve: 'y1' }, { contactor: 'KM2', valve: 'y2' }],
      page: 1 }]),

    ..._controlComps(1),
    ..._controlComps(2),

    // 仪表（默认隐藏）
    { Class: Multimeter, id: 'multimeter', x: 1080, y: 440, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1570, y: 570, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 50, y: 50, visible: false },
];

// ═══════════════════════════════════════════════════════════════
//  竖立布局（按锚点把元件摆到列上；位号文字反向旋转保持水平）
// ═══════════════════════════════════════════════════════════════

/**
 * 把元件摆到「锚点端口 = 设计坐标 (x, y)」的位置。
 * 说明：平台只缩放组件坐标、不缩放组件内部几何，因此控制电路各元件统一按
 * **母线组件的实际原点**做平移（与母线内部抽头同一个未缩放坐标系），
 * 这样「元件下端距母线 2 的距离」等几何关系才准确。
 */
function _anchorPort(sys, compId, portName, x, y, origin) {
    const c = sys.comps[compId];
    if (!c || !c.group) return;
    const pid = String(portName).includes('_wire_') ? portName : `${compId}_wire_${portName}`;
    const p = (c.ports || []).find((q) => q.id === pid);
    if (!p) return;
    const rad = ((c.group.rotation() || 0) * Math.PI) / 180;
    const rx = p.x * Math.cos(rad) - p.y * Math.sin(rad);
    const ry = p.x * Math.sin(rad) + p.y * Math.cos(rad);
    const ox = origin ? origin.x : 0;
    const oy = origin ? origin.y : 0;
    c.group.position({ x: x + ox - rx, y: y + oy - ry });
}

/**
 * 按组件配置 `labelShift: [dxScreen, dyScreen]` 把组件内所有文字整体位移。
 * 位移按屏幕像素给定，自动换算成组件局部坐标（兼容 rotation / 90° 竖置）。
 */
function _applyLabelShift(comp) {
    const sh = comp && comp.config && comp.config.labelShift;
    if (!Array.isArray(sh)) return;
    const rot = ((comp.group && comp.group.rotation()) || 0) * Math.PI / 180;
    const sx = Number(sh[0]) || 0, sy = Number(sh[1]) || 0;
    const lx = sx * Math.cos(rot) + sy * Math.sin(rot);
    const ly = -sx * Math.sin(rot) + sy * Math.cos(rot);
    [comp._staticGroup, comp._dynamicGroup].filter(Boolean).forEach((g) => {
        let list = [];
        try { list = g.find('Text'); } catch (e) { list = []; }
        list.forEach((t) => { t.x(t.x() + lx); t.y(t.y() + ly); });
    });
    if (typeof comp._forceStaticRecache === 'function') comp._forceStaticRecache();
    else if (typeof comp._refreshCache === 'function') comp._refreshCache();
}

function _uprightTexts(comp) {
    const rot = comp.group ? (comp.group.rotation() || 0) : 0;
    const groups = [comp._staticGroup, comp._dynamicGroup].filter(Boolean);
    groups.forEach((g) => {
        let list = [];
        try { list = g.find('Text'); } catch (e) { list = []; }
        list.forEach((t) => {
            if (Math.abs(t.rotation() || 0) > 1) return;
            const w = (typeof t.width() === 'number' && t.width() > 0)
                ? t.width() : (t.getTextWidth ? t.getTextWidth() : 0);
            const h = (typeof t.height() === 'number' && t.height() > 0)
                ? t.height() : (t.fontSize() || 12) * 1.2;
            t.offsetX((t.offsetX() || 0) + w / 2);
            t.offsetY((t.offsetY() || 0) + h / 2);
            t.x(t.x() + w / 2);
            t.y(t.y() + h / 2);
            t.rotation(-rot);
        });
    });
    if (typeof comp._forceStaticRecache === 'function') comp._forceStaticRecache();
    else if (typeof comp._refreshCache === 'function') comp._refreshCache();
}

let _layoutDone = false;

/** F12 温度保护开关：常闭触头与常开触头联动（点任一即同时动作） */
/**
 * S0 是同一只开关：两只符号（触点 1/2 与 3/4）+ 两个页面上的符号**全部机械联动**，
 * 点任意一处，四处同时换档。
 */
function _bindS0Gang(sys) {
    const list = ['s10', 's10b', 's20', 's20b'].map((id) => sys.comps[id]).filter(Boolean);
    if (list.length < 2) return;
    let lock = false;
    list.forEach((src) => {
        src.group.on('switchChange', (e) => {
            if (lock) return;
            lock = true;
            const p = (e && e.pos) || src.getPosition();
            list.forEach((dst) => {
                if (dst !== src && dst.getPosition() !== p) dst.setPosition(p);
            });
            lock = false;
        });
    });
    const base = list[0].getPosition();
    list.forEach((d) => { if (d.getPosition() !== base) d.setPosition(base); });
}

function _bindTempSwitch(sys, n) {
    const I = _cIds(n);
    const nc = sys.comps[I.f12Nc];
    const no = sys.comps[I.f12No];
    if (!nc || !no) return;
    // 两副触头机械联动：状态一定相反（一个闭合另一个必断开）
    nc.group.on('switchChange', (e) => {
        const want = !(e && e.isOn !== undefined ? e.isOn : nc.isOn);
        if (no.isOn !== want) no.isOn = want;
    });
    no.group.on('switchChange', (e) => {
        const want = !(e && e.isOn !== undefined ? e.isOn : no.isOn);
        if (nc.isOn !== want) nc.isOn = want;
    });
    // 初始也强制相反
    if (no.isOn === nc.isOn) no.isOn = !nc.isOn;
}

function _applyControlLayout(sys) {
    if (!sys || !sys.comps) return;
    [1, 2].forEach((n) => {
        const rails = sys.comps[_cIds(n).rails];
        // 母线组件放置时其坐标已被平台缩放：取它的实际位置作为本页控制电路的坐标原点
        const origin = rails && rails.group
            ? { x: rails.group.x() - 30, y: rails.group.y() - 23 }
            : { x: 0, y: 0 };
        _layoutTable(n).forEach(([id, port, x, y]) => _anchorPort(sys, id, port, x, y, origin));
    });
    if (!_layoutDone) {
        [1, 2].forEach((n) => {
            _pageCtrlComps(n).forEach((id) => {
                const c = sys.comps[id];
                if (c && c.group && Math.abs(c.group.rotation() || 0) > 1) _uprightTexts(c);
                if (c) _applyLabelShift(c);
            });
            _bindTempSwitch(sys, n);
        });
        _bindS0Gang(sys);
        _layoutDone = true;
    }
    sys.requestRedraw && sys.requestRedraw();
}

// ═══════════════════════════════════════════════════════════════
//  故障
// ═══════════════════════════════════════════════════════════════

const _air = () => {
    const s = window.sys;
    return s && s.comps ? s.comps.air : null;
};

// ── 故障辅助：延时触发 / 过载斜坡 ──────────────────────────
const _faultTimers = {};
/** 延时 sec 秒后把 n# 排气温度（F12）打到高温/复位 */
function _setTempHighLater(n, on, sec) {
    const key = `temp${n}`;
    clearTimeout(_faultTimers[key]);
    if (!on) { _setTempHigh(n, false); return; }
    _faultTimers[key] = setTimeout(() => { _setTempHigh(n, true); }, Math.max(0, sec) * 1000);
}

const OVL_RATIO = 1.3;          // 过载目标 = 1.3 倍额定负载
let _ovlTimer = null;
let _ovlBase = null;
/** n# 空压机负载在 5 s 内由当前值升到 1.3 倍额定转矩（≈1.3 倍额定负载） */
function _rampOverload(n) {
    const m = _compOf(`m${n}`);
    if (!m) return;
    const ratedT = (m.ratedPower && m.ratedSpeed)
        ? (m.ratedPower * 1000) / (m.ratedSpeed * Math.PI / 30) : 50;
    if (_ovlBase === null) _ovlBase = m.loadTorque;
    const from = m.loadTorque;
    const to = ratedT * OVL_RATIO;
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    clearInterval(_ovlTimer);
    _ovlTimer = setInterval(() => {
        const k = Math.min(1, ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) / 5000);
        m.loadTorque = from + (to - from) * k;
        if (k >= 1) clearInterval(_ovlTimer);
    }, 100);
}
function _stopOverload(n) {
    clearInterval(_ovlTimer);
    _ovlTimer = null;
    const m = _compOf(`m${n}`);
    if (m && _ovlBase !== null) m.loadTorque = _ovlBase;
}

function _setTempHigh(n, on) {
    const s = window.sys;
    if (!s || !s.comps) return;
    const I = _cIds(n);
    const nc = s.comps[I.f12Nc], no = s.comps[I.f12No];
    if (nc) nc.isOn = !on;
    if (no) no.isOn = !!on;
}

export const FAULT_CONFIGS = {
    'oil-filter-clog': {
        id: 'oil-filter-clog',
        name: '1# 滑油滤器堵塞（10 s 后滑油低压）',
        system: '空压机控制电路',
        alarm: '低油压',
        check() { const a = _air(); return !!(a && a.isOilClog && a.isOilClog()); },
        trigger() { const a = _air(); a && a.setOilClog && a.setOilClog(true); },
        repair() { const a = _air(); a && a.setOilClog && a.setOilClog(false); },
    },
    'overload': {
        id: 'overload',
        name: '1# 负载过载（5 s 内升到 1.3 倍额定负载）',
        system: '空压机控制电路',
        alarm: '过载',
        check() {
            const s = window.sys;
            const m = s && s.comps ? s.comps.m1 : null;
            return !!(m && m._ovlApplied);
        },
        trigger() {
            const m = _compOf('m1');
            if (m) m._ovlApplied = true;
            _rampOverload(1);
        },
        repair() {
            const m = _compOf('m1');
            if (m) m._ovlApplied = false;
            _stopOverload(1);
        },
    },
    'temp-high': {
        id: 'temp-high',
        name: '1# 空压机排气温度高（F12 动作）',
        system: '空压机控制电路',
        alarm: '高温',
        check() {
            const s = window.sys;
            const f = s && s.comps ? s.comps.f112no : null;
            return !!(f && f.isOn);
        },
        trigger() { _setTempHigh(1, true); },
        repair() { _setTempHigh(1, false); },
    },
};

function _compOf(id) {
    const sys = window.sys;
    return (sys && sys.comps) ? (sys.comps[id] || null) : null;
}

// ═══════════════════════════════════════════════════════════════
//  接线
// ═══════════════════════════════════════════════════════════════

function _mainWiring(n) {
    const I = _mainIds(n);
    const ph = ['1', '2', '3'];
    const uvw = ['u', 'v', 'w'];
    const cons = [];
    const W = (from, to) => cons.push({ from, to, type: 'wire' });

    [['u', 1], ['v', 2], ['w', 3]].forEach(([port, i]) => W(`${I.ac}_wire_${port}`, `${I.qf}_wire_l${i}`));
    ph.forEach((p) => W(`${I.qf}_wire_t${p}`, `${I.km}_wire_l${p}`));
    ph.forEach((p) => W(`${I.km}_wire_t${p}`, `${I.fr}_wire_l${p}`));
    ph.forEach((p, i) => W(`${I.fr}_wire_t${p}`, `${I.m}_wire_${uvw[i]}1`));
    W(`${I.m}_wire_u2`, `${I.m}_wire_v2`);
    W(`${I.m}_wire_v2`, `${I.m}_wire_w2`);

    W(`${I.qf}_wire_t2`, `${I.fuP}_wire_l`);
    W(`${I.fuP}_wire_t`, `${I.tc}_wire_p1`);
    W(`${I.tc}_wire_p2`, `${I.qf}_wire_t3`);
    W(`${I.tc}_wire_s1`, `${I.fuS}_wire_l`);
    W(`${I.fuS}_wire_t`, `${I.tp}_wire_a`);
    W(`${I.tc}_wire_s2`, `${I.tp}_wire_b`);
    return cons;
}

/** 控制电路（竖立格式）：母线 1 →（KT1 延时）母线 A → 元件 → 母线 2 */
function _controlWiring(n) {
    const I = _cIds(n);
    const M = _mainIds(n);
    const cons = [];
    const W = (from, to) => cons.push({ from, to, type: 'wire' });
    const WR = (from, to) => cons.push({ from, to, type: 'wire', color: '#e60c0c' });   // 红色导线（S0 触头 1、2）
    const p = (id, port) => `${id}_wire_${port}`;
    const U = (x) => p(I.rails, `u${TOP_X.indexOf(x) + 1}`);
    const D = (x) => p(I.rails, `d${TAP_X.indexOf(x) + 1}`);
    const A = (x) => p(I.rails, `m${MID_X.indexOf(x) + 1}`);

    // 控制电源：页 1 端子 → 母线 1 / 母线 2（跨页）
    W(p(M.tp, 'a'), U(30));
    W(p(M.tp, 'b'), D(30));

    // ① 母线 1：KT1 线圈（通电延时 10 s）
    W(U(30), p(I.kt1Coil, 'a1'));
    W(p(I.kt1Coil, 'a2'), D(30));
    // KT1 常开触头闭合后，母线 A 带电
    W(U(90), p(I.kt1No, 'com'));
    W(p(I.kt1No, 'no'), A(250));

    // ② 主链：A → FR 常闭 → F12 常闭 → KA4 常闭 → KA3 常闭 → S2
    W(A(250), p(I.frNc, 'com'));
    W(p(I.frNc, 'nc'), p(I.f12Nc, 'l'));        // FR1 常闭 → F12 常闭（立式，上端 l 进）
    W(p(I.f12Nc, 'r'), p(I.ka4Nc, 'nc'));       // F12 常闭下端 r → KA14 常闭右端
    W(p(I.ka4Nc, 'com'), p(I.ka3Nc, 'nc'));     // KA14 左端 → KA13 右端
    W(p(I.ka3Nc, 'com'), p(I.s2, 'com'));       // KA13 左端 → S12 上端

    // ③ 就地：S2「就地」(t2) → S1 手 / 自
    W(p(I.s2, 't2'), p(I.s1, 'com'));
    W(p(I.s1, 't3'), p(I.kmCoil, 'a1'));      // 手 → KM
    W(p(I.s1, 't1'), p(I.s3, 't1'));          // S11「自」先并到 S13「自」节点（不直接进 S10）
    // ④ 遥控：S2「遥控」(t1) → S3 手 / 自
    W(p(I.s2, 't1'), p(I.s3, 'com'));
    W(p(I.s3, 't3'), p(I.kmCoil, 'a1'));      // 手 → KM
    // ⑤ S0（4 触头联动；S0 与 KP1 主/从 是 1#、2# 空压机共用，仅接线分页不同）
    // ── 上只：1、2 下端短接 → KP1 主上端；3、4 下端短接 → KP1 从上端 ──
    WR(p(I.s0, 'c1b'), p(I.kp1a, 'l'));
    WR(p(I.s0, 'c2b'), p(I.kp1a, 'l'));
    W(p(I.s0, 'c3b'), p(I.kp1b, 'l'));
    W(p(I.s0, 'c4b'), p(I.kp1b, 'l'));
    // ── 下只：1、2 上端短接 → KP1 主下端；3、4 上端短接 → KP1 从下端 ──
    WR(p(I.s0b, 'c1a'), p(I.kp1a, 'r'));
    WR(p(I.s0b, 'c2a'), p(I.kp1a, 'r'));
    W(p(I.s0b, 'c3a'), p(I.kp1b, 'r'));
    W(p(I.s0b, 'c4a'), p(I.kp1b, 'r'));
    if (n === 1) {
        // 1#（本页）：1、4 上端短接 → S13「自」；1、4 下端短接 → KT12 线圈上端
        WR(p(I.s3, 't1'), p(I.s0, 'c1a'));
        W(p(I.s3, 't1'), p(I.s0, 'c4a'));
        WR(p(I.s0b, 'c1b'), p(I.kt2Coil, 'a1'));
        W(p(I.s0b, 'c4b'), p(I.kt2Coil, 'a1'));
    } else {
        // 2#（本页）：2、3 上端短接 → S23「自」；2、3 下端短接 → KT22 线圈上端
        WR(p(I.s3, 't1'), p(I.s0, 'c2a'));
        W(p(I.s3, 't1'), p(I.s0, 'c3a'));
        WR(p(I.s0b, 'c2b'), p(I.kt2Coil, 'a1'));
        W(p(I.s0b, 'c3b'), p(I.kt2Coil, 'a1'));
    }
    W(p(I.kmCoil, 'a2'), D(230));

    // ⑥ KT2 空载计时（5 s）：KT2 线圈与 KM 线圈并联（上端同接起动节点）
    W(p(I.kmCoil, 'a1'), p(I.kt2Coil, 'a1'));
    W(p(I.kt2Coil, 'a2'), D(380));

    // ⑦ 油压延时准备 KT3：A → KP3 → KT3 线圈
    W(A(880), p(I.kp3, 'l'));
    W(p(I.kp3, 'r'), p(I.kt3Coil, 'a1'));
    W(p(I.kt3Coil, 'a2'), D(880));

    // ⑧ 卸放阀 Y1：A → KT2 常开 → KT3 常开 → Y1
    W(A(1030), p(I.kt2No, 'com'));
    W(p(I.kt2No, 'no'), p(I.kt3No, 'com'));
    W(p(I.kt3No, 'no'), p(I.y, 'l'));
    W(p(I.y, 'r'), D(1030));

    // ⑨ 报警回路：A → S4（故障复位常闭）
    W(A(1100), p(I.s4, 'nc3'));
    // 高温 KA3：F12 常开上端并到 F12 常闭上端 → 线圈；KA3 常开自保持（经 S14）
    W(p(I.f12Nc, 'l'), p(I.f12No, 'l'));       // F12 常闭上端 → F12 常开上端
    W(p(I.f12No, 'r'), p(I.ka3Coil, 'a1'));
    W(p(I.s4, 'nc4'), p(I.ka3No, 'com'));
    W(p(I.ka3No, 'no'), p(I.ka3Coil, 'a1'));
    W(p(I.ka3Coil, 'a2'), D(1200));
    // 低油压 KA4：KT3 断电延时常闭（取自 KT2 常开之后）→ 线圈；KA4 常开自保持（经 S14）
    W(p(I.kt2No, 'no'), p(I.kt3Nc, 'com'));
    W(p(I.kt3Nc, 'nc'), p(I.ka4Coil, 'a1'));
    W(p(I.s4, 'nc4'), p(I.ka4No, 'com'));
    W(p(I.ka4No, 'no'), p(I.ka4Coil, 'a1'));
    W(p(I.ka4Coil, 'a2'), D(1360));
    // 过载 KA15：母线 A 最右端点 → FR1 常开 → KA15 线圈（自保持已删除）
    W(A(1490), p(I.frNo, 'com'));
    W(p(I.frNo, 'no'), p(I.ka5Coil, 'a1'));
    W(p(I.ka5Coil, 'a2'), D(1490));

    return cons;
}

function _autoWire(sys) {
    sys.conns.length = 0;
    const cons = [
        ..._mainWiring(1), ..._mainWiring(2),
        ..._controlWiring(1), ..._controlWiring(2),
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

function _click(sys, compId, partId) {
    const c = _comp(sys, compId);
    if (!c) return false;
    const node = c.getClickablePartNode && c.getClickablePartNode(partId);
    if (node && node.fire) { node.fire('click'); return true; }
    console.warn(`[sys3-8] 部件取不到节点：${compId}/${partId}`);
    return false;
}

function _dev(deviceId) {
    const sys = window.sys;
    return sys && sys.deviceManager ? sys.deviceManager.get(deviceId) : null;
}

function _on(deviceId) {
    const d = _dev(deviceId);
    if (!d) return false;
    if (typeof d.isPickup === 'function') return d.isPickup();
    if (typeof d.isEnergized === 'function') return d.isEnergized();
    return false;
}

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

async function _setSelector(sys, compId, target) {
    const c = _comp(sys, compId);
    if (!c || typeof c.getPosition !== 'function') return false;
    for (let i = 0; i < 4 && c.getPosition() !== target; i++) {
        const node = c.getClickablePartNode && c.getClickablePartNode('handle');
        if (node && node.fire) node.fire('click'); else c.setPosition(c.getPosition() + 1);
        await _sleep(450);
    }
    if (c.getPosition() !== target) c.setPosition(target);
    await _sleep(250);
    return c.getPosition() === target;
}

export const PROJECT_WORKFLOWS = {
    'compressor-auto': {
        id: 'compressor-auto',
        name: '1. 空压机自动起停控制的演示',
        steps: [
            {
                msg: '第 1 步：点击「自动接线」，接好主电路与控制电路的全部线路。',
                mode: 'check',
                op: [{
                    type: 'wire', button: 'btnAutoWire', msg: '点击工具栏「自动接线」',
                    async act() {
                        const btn = document.getElementById('btnAutoWire');
                        if (btn) btn.click();
                        await _sleep(1500);
                    },
                }],
                check() {
                    const sys = window.sys;
                    return !!(sys && sys.conns && sys.conns.length >= 110);
                },
            },
            {
                msg: '第 2 步：回第 1 页合上 QF1、QF2，控制变压器带电。',
                mode: 'check',
                op: [
                    {
                        type: 'page', page: 1, msg: '切换到第 1 页（主电路）',
                        async act() {
                            if (this.sys.pageMgr) this.sys.pageMgr.navigateTo(1);
                            await _sleep(800);
                        },
                    },
                    {
                        type: 'switch', target: 'qf1', part: 'handle', msg: '合上 QS1',
                        async act() {
                            const c = _comp(this.sys, 'qf1');
                            if (c && !c.isClosed()) _click(this.sys, 'qf1', 'handle');
                            await _sleep(900);
                        },
                    },
                    {
                        type: 'switch', target: 'qf2', part: 'handle', msg: '合上 QS2',
                        async act() {
                            const c = _comp(this.sys, 'qf2');
                            if (c && !c.isClosed()) _click(this.sys, 'qf2', 'handle');
                            await _sleep(900);
                        },
                    },
                ],
                check() {
                    const sys = window.sys;
                    const q1 = sys.comps.qf1, q2 = sys.comps.qf2;
                    return !!(q1 && q1.isClosed() && q2 && q2.isClosed());
                },
            },
            {
                msg: '第 3 步：S12 由「就地」打到「遥控」，S0 打「1」（主用），S13 打「自」。',
                mode: 'check',
                op: [
                    {
                        type: 'page', page: 2, msg: '切换到第 2 页（1# 控制电路）',
                        async act() {
                            if (this.sys.pageMgr) this.sys.pageMgr.navigateTo(2);
                            await _sleep(800);
                        },
                    },
                    {
                        type: 'observe', target: 'kt11', msg: 'KT1 通电延时 10 s 后闭合，母线 A 带电',
                        async act() {
                            await _waitFor(this.sys, () => _on('KT11'), 25000, 300);
                            await _sleep(12000);
                        },
                    },
                    {
                        type: 'knob', target: 's12', part: 'handle', msg: 'S12 由「就地」转到「遥控」',
                        async act() { await _setSelector(this.sys, 's12', 1); },
                    },
                    {
                        type: 'knob', target: 's10', part: 'handle', msg: 'S0 打到「1」（主用）',
                        async act() { await _setSelector(this.sys, 's10', 1); },
                    },
                    {
                        type: 'knob', target: 's13', part: 'handle', msg: 'S13 打到「自」（遥控位）',
                        async act() { await _setSelector(this.sys, 's13', 1); },
                    },
                ],
                check() {
                    const sys = window.sys;
                    const g = (id) => (sys.comps[id] && sys.comps[id].getPosition ? sys.comps[id].getPosition() : 0);
                    return !!(g('s12') === 1 && g('s10') === 1 && g('s13') === 1);
                },
            },
            {
                msg: '第 4 步：压力低于 2.5 MPa，KP1主 闭合 → KM1 吸合（泄放阀 Y1 失电泄载）。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'kp11a', msg: '观察 KP1主：压力 <2.5 MPa 时闭合',
                        async act() {
                            await _waitFor(this.sys, () => { const c = _comp(this.sys, 'kp11a'); return c && c.isClosed(); }, 20000, 200);
                            await _sleep(800);
                        },
                    },
                    {
                        type: 'observe', target: 'km1coil', msg: '主接触器 KM1 吸合，机组起动',
                        async act() {
                            await _waitFor(this.sys, () => _on('KM1'), 20000, 200);
                            await _sleep(1200);
                        },
                    },
                ],
                check() {
                    const f = this._projFlag;
                    if (_on('KM1')) f.s4run = true;
                    return !!f.s4run;
                },
            },
            {
                msg: '第 5 步：泄载 5 s（KT2）后卸放阀 Y1 得电关闭，机组加载充气。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'y1', msg: '等 KT2（5 s）到，Y1 得电关闭 → 加载',
                        async act() {
                            await _waitFor(this.sys, () => { const y = _comp(this.sys, 'y1'); return y && y.isEnergized(); }, 40000, 200);
                            await _sleep(1200);
                        },
                    },
                    {
                        type: 'observe', target: 'air', msg: '空气瓶压力上升（见第 1 页）',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, () => (sys.comps.air ? sys.comps.air.getPressure('air') : 0) > 2.7, 90000, 300);
                            await _sleep(800);
                        },
                    },
                ],
                check() {
                    const f = this._projFlag;
                    const y = _comp(window.sys, 'y1');
                    if (y && y.isEnergized && y.isEnergized()) f.s5load = true;
                    return !!f.s5load;
                },
            },
            {
                msg: '第 6 步：压力升到 3.0 MPa，KP1主 断开 → KM1 释放停机、Y1 泄载。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'kp11a', msg: '压力 ≥3.0 MPa 时 KP1主 断开',
                        async act() {
                            await _waitFor(this.sys, () => { const c = _comp(this.sys, 'kp11a'); return c && !c.isClosed(); }, 120000, 300);
                            await _sleep(1000);
                        },
                    },
                    {
                        type: 'observe', target: 'km1coil', msg: 'KM1 释放，卸放阀失电泄载',
                        async act() {
                            await _waitFor(this.sys, () => !_on('KM1'), 20000, 200);
                            await _sleep(1000);
                        },
                    },
                ],
                check() {
                    const f = this._projFlag;
                    const y = _comp(window.sys, 'y1');
                    if (!_on('KM1') && y && !y.isEnergized()) f.s6stop = true;
                    return !!f.s6stop;
                },
            },
        ],
    },

    'compressor-oil-low': {
        id: 'compressor-oil-low',
        name: '2. 低油压报警停机与故障复位',
        steps: [
            {
                msg: '第 1 步：点击「起动系统」，等 1# 空压机起动、空气瓶压力升到 2.5 MPa 以上。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'air', msg: '点击工具栏「起动系统」',
                        async act() {
                            if (this.sys.applyStartSystem) await this.sys.applyStartSystem();
                            await _sleep(800);
                        },
                    },
                    {
                        type: 'observe', target: 'air', msg: '等 1# 起动、压力升到 2.5 MPa 以上',
                        async act() {
                            await _waitFor(this.sys, () => {
                                const a = _comp(this.sys, 'air');
                                return !!(a && a.getPressure('air') > 2.5);
                            }, 90000, 300);
                            await _sleep(800);
                        },
                    },
                ],
                check() {
                    const a = this.sys.comps.air;
                    return !!(a && a.getPressure('air') > 2.5);
                },
            },
            {
                msg: '第 2 步：设故障「1# 滑油滤器堵塞」，10 s 后滑油压力降至低压 → KP3 断开、KT3 失电开始计时。',
                mode: 'check',
                op: [{
                    type: 'fault', fault: 'oil-filter-clog', msg: '设置故障：1# 滑油滤器堵塞',
                    async act() { await _sleep(1500); },
                }],
                check() {
                    const a = window.sys.comps.air;
                    return !!(a && a.isOilLow && a.isOilLow());
                },
            },
            {
                msg: '第 3 步：KT3 断电延时 6 s 到 → Y1 失电泄载、KA4 得电停机、低油压故障指示灯亮。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'kp13', msg: 'KP3 断开（滑油压力低于 0.10 MPa）',
                        async act() {
                            await _waitFor(this.sys, () => { const c = _comp(this.sys, 'kp13'); return c && !c.isClosed(); }, 30000, 200);
                            await _sleep(600);
                        },
                    },
                    {
                        type: 'observe', target: 'kt13', msg: '等 KT3 断电延时 6 s，KA4 吸合停机',
                        async act() {
                            await _waitFor(this.sys, () => _on('KA14'), 30000, 200);
                            await _sleep(1200);
                        },
                    },
                ],
                check() {
                    const f = this._projFlag;
                    const y = _comp(window.sys, 'y1');
                    if (_on('KA14') && !_on('KM1') && y && !y.isEnergized()) f.s3trip = true;
                    return !!f.s3trip;
                },
            },
            {
                msg: '第 4 步：排除故障后按 S14（手动复位），KA4 释放，机组可重新起动。',
                mode: 'check',
                op: [
                    {
                        type: 'fault', fault: 'oil-filter-clog', repair: true,
                        msg: '修复故障：1# 滑油滤器堵塞',
                        async act() { await _sleep(1200); },
                    },
                    {
                        type: 'btn', target: 's14', part: 'btn',
                        msg: '按 S14 手动复位',
                        async act() {
                            await _pressButton(this.sys, 's14', 'btn', 900);
                            await _sleep(800);
                        },
                    },
                ],
                check() {
                    const f = this._projFlag;
                    if (!_on('KA14')) f.s4reset = true;
                    return !!f.s4reset;
                },
            },
        ],
    },
};

// ═══════════════════════════════════════════════════════════════
//  系统级钩子
// ═══════════════════════════════════════════════════════════════

export function initSlider(sys) {
    _applyControlLayout(sys && sys.comps ? sys : window.sys);
}

export function applyAllPresets(opts) {
    const holder = this;
    const sys = (holder && holder.comps) ? holder
        : (holder && holder.sys) ? holder.sys
            : window.sys;
    if (!sys) return;
    if (opts && opts.init) return;
    _applyControlLayout(sys);
    _autoWire(sys);
}

export async function applyStartSystem() {
    const holder = this;
    const sys = (holder && holder.comps) ? holder
        : (holder && holder.sys) ? holder.sys
            : window.sys;
    if (!sys) return;
    _applyControlLayout(sys);
    _autoWire(sys);
    // 电源开关 QS1 / QS2 合闸
    const qf1 = _compOf('qf1');
    const qf2 = _compOf('qf2');
    if (qf1) qf1.close();
    if (qf2) qf2.close();
    // 空气瓶初始压力 2.2 MPa
    const air = _compOf('air');
    if (air && air.reset) air.reset();
    // 转换开关位置：S12、S22 → 遥控；S13、S23 → 自动；S0 → 1 位（1 主 2 从）
    ['s12', 's22'].forEach((id) => { const c = _compOf(id); if (c && c.setPosition) c.setPosition(1); });
    ['s13', 's23'].forEach((id) => { const c = _compOf(id); if (c && c.setPosition) c.setPosition(1); });
    ['s10', 's20'].forEach((id) => { const c = _compOf(id); if (c && c.setPosition) c.setPosition(1); });
    ['KA13', 'KA14', 'KA15', 'KA23', 'KA24', 'KA25'].forEach((id) => {
        const d = _dev(id);
        if (d && typeof d.reset === 'function') d.reset();
    });
    _setTempHigh(1, false);
    _setTempHigh(2, false);
    if (sys.pageMgr) sys.pageMgr.navigateTo(2);
    await _sleep(400);
}

export function fiveStep() { }
