// 密封式压力水柜双位（两位式）自动控制仿真工程
//   被控对象：密封式压力水柜（气空间 + 水空间，水位 0~100 %）
//     · 进水：柜底水泵，由主回路的水泵电机（KM 主触头 → FR → M）带动
//       —— 电机运行则水泵抽水，水位按 4 %/s 上升；
//     · 用水：柜左侧出水管 + 截止阀，阀门打开水位按 2 %/s 下降；
//     · 柜顶：压力继电器 KP；其两个触头（KP_H 常闭 / KP_L 常开）在电路中各画一只符号。
//   控制方式：手动 / 自动转换开关 SA（两只单刀双掷机械联动）
//     · 手动：SB1 起动、SB2 停止；
//     · 自动：KPH（常闭，>上限断开发停泵）+ KPL（常开，<下限闭合发启泵），KM 自保持。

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
import { ThermalHeatElement } from '../device/ThermalHeatElement.js';
import { ThermalNCContact } from '../device/ThermalNCContact.js';

// 本工程新增的三个组件
import { PressureWaterTank } from '../components/PressureWaterTank.js';
import { PressSwitchContact } from '../components/PressSwitchContact.js';
import { ManualAutoSwitch } from '../components/ManualAutoSwitch.js';
import { PushManualAutoSwitch } from '../components/PushManualAutoSwitch.js';

/** 单页工程：不创建 PageManager（consys.js 依长度 0 判定），全部元件同屏显示。 */
export const PROJECT_PAGES = [];

// ─────────────────────────────────────────────────────────────────────────────
// 故障：接线端子接触不良
// ─────────────────────────────────────────────────────────────────────────────
export const FAULT_CONFIGS = {
    km1coil_a1_poor: {
        id: 'km1coil_a1_poor',
        name: '接触器线圈 A1 端子接触不良',
        system: '控制回路',
        check()  { return window.sys?._poorContactPorts?.has('km1-coil_wire_a1'); },
        trigger() { (window.sys._poorContactPorts ??= new Set()).add('km1-coil_wire_a1'); },
        repair() { window.sys._poorContactPorts?.delete('km1-coil_wire_a1'); },
    },
    kpl_no_poor: {
        id: 'kpl_no_poor',
        name: '压力继电器 KPL 触头出线端子接触不良',
        system: '控制回路',
        check()  { return window.sys?._poorContactPorts?.has('kpl_wire_r'); },
        trigger() { (window.sys._poorContactPorts ??= new Set()).add('kpl_wire_r'); },
        repair() { window.sys._poorContactPorts?.delete('kpl_wire_r'); },
    },
};

// ─────────────────────────────────────────────────────────────────────────────
// 演示 / 演练辅助
// ─────────────────────────────────────────────────────────────────────────────
const _sleep = (ms) => new Promise(r => setTimeout(r, ms));
const _sysOf = (ctx) => (ctx && ctx.sys) ? ctx.sys : (typeof window !== 'undefined' ? window.sys : null);
const _C = (sys, id) => (sys && sys.comps) ? sys.comps[id] : null;
const _tank = (sys) => _C(sys, 'tank');
const _kph  = (sys) => _C(sys, 'kph');
const _kpl  = (sys) => _C(sys, 'kpl');
const _sa   = (sys) => _C(sys, 'sa');
const _motor = (sys) => _C(sys, 'im01');

/** 条件轮询 */
async function _waitFor(sys, cond, timeout = 40000, interval = 250) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
        let ok = false;
        try { ok = !!cond(); } catch (e) { ok = false; }
        if (ok) return true;
        await _sleep(interval);
    }
    return false;
}

/** 真实点击组件部件（部件在 addClickablePart 时已登记命中节点） */
function _clickPart(sys, compId, partId) {
    const comp = _C(sys, compId);
    if (!comp) return false;
    const node = comp.getClickablePartNode ? comp.getClickablePartNode(partId) : null;
    if (node) { node.fire('click', { evt: null }); return true; }
    if (comp._parts && comp._parts[partId] && comp._parts[partId].node) {
        comp._parts[partId].node.fire('click', { evt: null });
        return true;
    }
    return false;
}

/** 按住按钮（自复位按钮：mousedown 闭合，mouseup 松开） */
async function _pressButton(sys, compId, holdMs = 700) {
    const comp = _C(sys, compId);
    if (!comp) return false;
    const node = comp.getClickablePartNode ? comp.getClickablePartNode('btn') : null;
    if (!node) return false;
    node.fire('mousedown', { evt: null });
    await _sleep(holdMs);
    node.fire('mouseup', { evt: null });
    return true;
}

/** 把 SA 转换开关打到指定档位（点手柄循环切换，最多 3 次） */
async function _saTo(sys, mode) {
    const sa = _sa(sys);
    if (!sa) return;
    for (let i = 0; i < 3; i++) {
        const ok = (mode === 'auto') ? sa.isAuto() : sa.isManual();
        if (ok) break;
        _clickPart(sys, 'sa', 'handle');
        await _sleep(420);
    }
    const now = (mode === 'auto') ? sa.isAuto() : sa.isManual();
    if (!now && sa.setPosition) sa.setPosition(mode);   // 兜底（仅节点取不到时）
    await _sleep(260);
}

/** 开关用水阀到指定状态 */
async function _valveTo(sys, open) {
    const tank = _tank(sys);
    if (!tank) return;
    if (!!open === !!tank.isValveOpen()) return;
    _clickPart(sys, 'tank', 'valve');
    await _sleep(320);
    if (!!open !== !!tank.isValveOpen() && tank.setValve) tank.setValve(open);
    await _sleep(160);
}

/** 合上 / 断开电源开关 QS */
async function _acbTo(sys, closed) {
    const acb = _C(sys, 'acb');
    if (!acb) return;
    if (closed && !acb.isClosed()) { acb.close(); await _sleep(650); }
    if (!closed && acb.isClosed()) { acb.open(); await _sleep(400); }
}

/** 演示 / 演练开始前的干净起点 */
async function _resetRig(sys) {
    if (!sys) return;
    sys.conns = [];
    sys.redrawAll && sys.redrawAll();
    const tank = _tank(sys);
    if (tank) { tank.setValve(false); tank.setLevel(50); }
    const sa = _sa(sys);
    if (sa && !sa.isManual()) _clickPart(sys, 'sa', 'handle');
    await _sleep(200);
    const acb = _C(sys, 'acb');
    if (acb && acb.isClosed()) acb.open();
    await _sleep(200);
}

// ─────────────────────────────────────────────────────────────────────────────
// 接线（主回路 + 控制回路）
// ─────────────────────────────────────────────────────────────────────────────
/** 折线路由：返回单个拐点，保证两段都正交 */
function _elbow(sys, fromPort, toPort, mode) {
    const a = _portPos(sys, fromPort), b = _portPos(sys, toPort);
    if (!a || !b) return undefined;
    return (mode === 'v') ? { x: a.x, y: b.y } : { x: b.x, y: a.y };
}

function _portPos(sys, portId) {
    const did = String(portId).split('_')[0];
    const c = sys && sys.comps ? sys.comps[did] : null;
    return (c && c.getAbsPortPos) ? c.getAbsPortPos(portId) : null;
}

/** 返回全部导线（含折点），供自动接线 / 工作流逐个演示 */
export function buildWires(sys) {
    const raw = [
        // ── 主回路：电源 → QS（空气开关）→ KM 主触头 → FR → 电动机 ──
        { from: 'ac_wire_u', to: 'acb_wire_l1', type: 'wire', e: 'v' },
        { from: 'ac_wire_v', to: 'acb_wire_l2', type: 'wire', e: 'v' },
        { from: 'ac_wire_w', to: 'acb_wire_l3', type: 'wire', e: 'v' },
        { from: 'acb_wire_t1', to: 'km1-mc_wire_l1', type: 'wire', e: 'v' },
        { from: 'acb_wire_t2', to: 'km1-mc_wire_l2', type: 'wire', e: 'v' },
        { from: 'acb_wire_t3', to: 'km1-mc_wire_l3', type: 'wire', e: 'v' },
        { from: 'km1-mc_wire_t1', to: 'fr_wire_l1', type: 'wire', e: 'v' },
        { from: 'km1-mc_wire_t2', to: 'fr_wire_l2', type: 'wire', e: 'v' },
        { from: 'km1-mc_wire_t3', to: 'fr_wire_l3', type: 'wire', e: 'v' },
        { from: 'fr_wire_t1', to: 'im01_wire_u1', type: 'wire', e: 'v' },
        { from: 'fr_wire_t2', to: 'im01_wire_v1', type: 'wire', e: 'v' },
        { from: 'fr_wire_t3', to: 'im01_wire_w1', type: 'wire', e: 'v' },
        { from: 'im01_wire_u2', to: 'im01_wire_v2', type: 'wire' },
        { from: 'im01_wire_v2', to: 'im01_wire_w2', type: 'wire' },

        // ── 控制电源：QS 取一相 → FU4 → TC 一次侧；TC 一次侧下端接 KM1 主触头中间入口 ──
        { from: 'acb_wire_t3', to: 'fu4_wire_l', type: 'wire', e: 'h' },
        { from: 'fu4_wire_t', to: 'tc_wire_p1', type: 'wire', e: 'h' },
        { from: 'km1-mc_wire_l2', to: 'tc_wire_p2', type: 'wire', e: 'v' },
        { from: 'fu5_wire_l', to: 'tc_wire_s1', type: 'wire', e: 'h' },

        // ── 二次侧：s2 → SB2 → SA；SA 右端 → SB1 ──
        { from: 'tc_wire_s2', to: 'sb2_wire_nc3', type: 'wire', e: 'v' },
        { from: 'sb2_wire_nc4', to: 'sa_wire_left', type: 'wire', e: 'h' },
        { from: 'sa_wire_right', to: 'sb1_wire_no1', type: 'wire', e: 'h' },
        // 手动位：SA 两只上触头短接（两刀串联接通手动支路）
        { from: 'sa_wire_tl', to: 'sa_wire_tr', type: 'wire' },
        // 自动位：SA 左下 → KP_H → KP_L → 线圈；SA 右下与 KP_H 并联
        { from: 'sa_wire_bl', to: 'kph_wire_l', type: 'wire', e: 'v' },
        { from: 'sa_wire_br', to: 'kph_wire_r', type: 'wire', e: 'v' },
        { from: 'kph_wire_r', to: 'kpl_wire_l', type: 'wire', e: 'h' },
        { from: 'kpl_wire_r', to: 'km1-coil_wire_a1', type: 'wire', e: 'h' },
        // 手动支路：SB1 ∥ KM 常开自锁 → 线圈
        { from: 'sb1_wire_no2', to: 'km1-coil_wire_a1', type: 'wire', e: 'h' },
        { from: 'km1-no1_wire_com', to: 'sb1_wire_no1', type: 'wire', e: 'v' },
        { from: 'km1-no1_wire_no', to: 'sb1_wire_no2', type: 'wire', e: 'v' },
        // 线圈 → 热继电器常闭 → FU5
        { from: 'km1-coil_wire_a2', to: 'fr-nc_wire_nc', type: 'wire', e: 'v' },
        { from: 'fr-nc_wire_com', to: 'fu5_wire_t', type: 'wire', e: 'h' },
    ];
    return raw.map(w => {
        const conn = { from: w.from, to: w.to, type: w.type };
        const mid = _elbow(sys, w.from, w.to, w.e);
        if (mid) conn.midPoint = mid;
        return conn;
    });
}

function _autoWire(sys) {
    if (!sys) return;
    sys.conns.length = 0;
    buildWires(sys).forEach(c => sys.connMgr.addConn(c));
    sys.redrawAll && sys.redrawAll();
}

function _powerOn(sys) {
    const acb = _C(sys, 'acb');
    if (acb) acb.close();
}

// ─────────────────────────────────────────────────────────────────────────────
// 工作流
// ─────────────────────────────────────────────────────────────────────────────
export const PROJECT_WORKFLOWS = {

    // ═════════ 1. 系统组成与元器件识别 ═════════
    'wp-identify': {
        id: 'wp-identify', name: '1. 密封式压力水柜控制系统识图',
        steps: [
            { msg: '第 1 步：识别密封式压力水柜（上部气空间、下部水空间）。', mode: 'find', target: 'tank', subTarget: 'tank' },
            { msg: '第 2 步：识别进水水泵。', mode: 'find', target: 'tank', subTarget: 'pump' },
            { msg: '第 3 步：识别用水阀（出口管上的截止阀）。', mode: 'find', target: 'tank', subTarget: 'valve' },
            { msg: '第 4 步：识别柜顶压力继电器 KP。', mode: 'find', target: 'tank', subTarget: 'kp' },
            { msg: '第 5 步：识别压力继电器的高压触头 KPH（常闭）。', mode: 'find', target: 'kph', subTarget: 'contact' },
            { msg: '第 6 步：识别压力继电器的低压触头 KPL（常开）。', mode: 'find', target: 'kpl', subTarget: 'contact' },
            { msg: '第 7 步：识别手动 / 自动转换开关 SA（双刀联动）。', mode: 'find', target: 'sa', subTarget: 'handle' },
            { msg: '第 8 步：识别手动起动按钮 SB1。', mode: 'find', target: 'sb1', subTarget: 'btn' },
            { msg: '第 9 步：识别手动停止按钮 SB2。', mode: 'find', target: 'sb2', subTarget: 'btn' },
            { msg: '第 10 步：识别接触器 KM 线圈。', mode: 'find', target: 'km1-coil' },
            {
                msg: '测试题：双位压力开关的两个触头各起什么作用？', mode: 'quiz',
                quizConfig: {
                    question: '密封式压力水柜双位自动控制中，KPL（常开）与 KPH（常闭）各起什么作用？',
                    options: [
                        'KPL 在水位低于下限时闭合发出启泵信号；KPH 在水位高于上限时断开发出停泵信号',
                        'KPL 在水位高于上限时闭合发出启泵信号；KPH 在水位低于下限时断开发出停泵信号',
                        '两个触头都只发报警信号，不控制水泵',
                        '两个触头串联后只起短路保护作用',
                    ],
                    answer: 0,
                    analysis: '上下限之间的切换差（本例 30 %~70 %）靠两只触头配合实现：水位低于下限 KPL 闭合启泵，水位高于上限 KPH 断开停泵，中间区段保持原状态，避免水泵频繁启停。',
                },
            },
        ],
    },

    // ═════════ 2. 手动控制水位 ═════════
    'wp-manual': {
        id: 'wp-manual', name: '2. 手动控制水位',
        steps: [
            {
                msg: '第 1 步：接线并合上电源开关 QS。', mode: 'check',
                op: [
                    {
                        type: 'wire', button: 'btnAutoWire', msg: '点击工具栏「自动接线」',
                        async act() {
                            const sys = _sysOf(this);
                            await _resetRig(sys);
                            _autoWire(sys);
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'switch', target: 'acb', msg: '合上电源开关 QS',
                        async act() { await _acbTo(_sysOf(this), true); },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const c = (a, b) => sys.isPortConnected(a, b);
                    return c('ac_wire_u', 'acb_wire_l1')
                        && c('acb_wire_t1', 'km1-mc_wire_l1')
                        && c('km1-mc_wire_t1', 'fr_wire_l1')
                        && c('fr_wire_t1', 'im01_wire_u1')
                        && !!(_C(sys, 'acb') || {}).isClosed?.();
                },
            },
            {
                msg: '第 2 步：把 SA 转换开关打到「手动」。', mode: 'check',
                op: [{
                    type: 'switch', target: 'sa', part: 'handle', msg: '拨到「手动」档',
                    async act() { await _saTo(_sysOf(this), 'manual'); },
                }],
                check() { const sa = _sa(this.sys); return !!(sa && sa.isManual()); },
            },
            {
                msg: '第 3 步：按 SB1 起动，观察水位上升。', mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'sb1', part: 'btn', msg: '按住 SB1 起动',
                        async act() { await _pressButton(_sysOf(this), 'sb1', 700); },
                    },
                    {
                        type: 'observe', target: 'tank', part: 'tank', msg: '观察水泵运行、水位上升',
                        async act() {
                            const sys = _sysOf(this);
                            await _waitFor(sys, () => { const t = _tank(sys); return t && t.getLevel() > 56; }, 20000);
                        },
                    },
                ],
                check() {
                    const t = _tank(this.sys);
                    return !!(t && t.isPumpRunning());
                },
            },
            {
                msg: '第 4 步：按 SB2 停止水泵。', mode: 'check',
                op: [{
                    type: 'btn', target: 'sb2', part: 'btn', msg: '按下 SB2 停止',
                    async act() { await _pressButton(_sysOf(this), 'sb2', 700); },
                }],
                check() {
                    const t = _tank(this.sys);
                    const m = _motor(this.sys);
                    return !!(t && !t.isPumpRunning() && (!m || Math.abs(m.getSpeed ? m.getSpeed() : 0) < 300));
                },
            },
            {
                msg: '第 5 步：打开用水阀，观察水位下降。', mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'tank', part: 'valve', msg: '打开用水阀',
                        async act() { await _valveTo(_sysOf(this), true); },
                    },
                    {
                        type: 'observe', target: 'tank', part: 'tank', msg: '水位按约 2 %/s 下降',
                        async act() {
                            const sys = _sysOf(this);
                            const t0 = _tank(sys) ? _tank(sys).getLevel() : 0;
                            await _waitFor(sys, () => { const t = _tank(sys); return t && t.getLevel() < t0 - 3; }, 12000);
                        },
                    },
                ],
                check() {
                    const t = _tank(this.sys);
                    return !!(t && t.isValveOpen() && !t.isPumpRunning());
                },
            },
            {
                msg: '测试题：手动控制方式的特点。', mode: 'quiz',
                quizConfig: {
                    question: '把手动 / 自动转换开关 SA 打到「手动」位时，水泵的启停由什么控制？',
                    options: [
                        '由按钮 SB1（起动）和 SB2（停止）人工控制',
                        '由双位压力开关 KPH、KPL 自动控制',
                        '由热继电器 FR 自动控制',
                        '由水位高低自动控制',
                    ],
                    answer: 0,
                    analysis: '手动位时自动支路被 SA 断开，只有 SB1、SB2 与 KM 自锁触点构成的支路接通；水位高低只影响用水与进水，不参与控制。',
                },
            },
        ],
    },

    // ═════════ 3. 双位自动控制 ═════════
    'wp-auto': {
        id: 'wp-auto', name: '3. 双位（两位式）自动控制',
        steps: [
            {
                msg: '第 1 步：自动接线并合上电源开关 QS。', mode: 'check',
                op: [
                    {
                        type: 'wire', button: 'btnAutoWire', msg: '点击工具栏「自动接线」',
                        async act() {
                            const sys = _sysOf(this);
                            await _resetRig(sys);
                            _autoWire(sys);
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'switch', target: 'acb', msg: '合上电源开关 QS',
                        async act() { await _acbTo(_sysOf(this), true); },
                    },
                ],
                check() {
                    const sys = this.sys;
                    const c = (a, b) => sys.isPortConnected(a, b);
                    return c('ac_wire_u', 'acb_wire_l1')
                        && c('acb_wire_t1', 'km1-mc_wire_l1')
                        && c('km1-mc_wire_t1', 'fr_wire_l1')
                        && c('fr_wire_t1', 'im01_wire_u1')
                        && !!(_C(sys, 'acb') || {}).isClosed?.();
                },
            },
            {
                msg: '第 2 步：SA 打到「自动」并打开用水阀，让水位下降。', mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'sa', part: 'handle', msg: '拨到「自动」档',
                        async act() { await _saTo(_sysOf(this), 'auto'); },
                    },
                    {
                        type: 'switch', target: 'tank', part: 'valve', msg: '打开用水阀',
                        async act() { await _valveTo(_sysOf(this), true); },
                    },
                ],
                check() {
                    const t = _tank(this.sys);
                    const sa = _sa(this.sys);
                    return !!(sa && sa.isAuto() && t && t.isValveOpen());
                },
            },
            {
                msg: '第 3 步：水位降到下限以下，KP_L 闭合，水泵自动起动。', mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'kpl', part: 'contact', msg: '水位低于下限，KP_L 闭合',
                        async act() {
                            const sys = _sysOf(this);
                            await _waitFor(sys, () => { const k = _kpl(sys); return k && k.isClosed(); }, 60000);
                        },
                    },
                    {
                        type: 'observe', target: 'tank', part: 'pump', msg: '水泵自动起动，水位开始上升',
                        async act() {
                            const sys = _sysOf(this);
                            await _waitFor(sys, () => { const t = _tank(sys); return t && t.isPumpRunning(); }, 20000);
                        },
                    },
                ],
                check() {
                    const t = _tank(this.sys);
                    const k = _kpl(this.sys);
                    return !!(t && t.isPumpRunning() && k && k.isClosed());
                },
            },
            {
                msg: '第 4 步：关闭用水阀，水泵继续向水柜充水。', mode: 'check',
                op: [{
                    type: 'switch', target: 'tank', part: 'valve', msg: '关闭用水阀',
                    async act() { await _valveTo(_sysOf(this), false); },
                }],
                check() { const t = _tank(this.sys); return !!(t && !t.isValveOpen()); },
            },
            {
                msg: '第 5 步：水位升到上限以上，KP_H 断开，水泵自动停止。', mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'kph', part: 'contact', msg: '水位超过上限，KP_H 断开',
                        async act() {
                            const sys = _sysOf(this);
                            await _waitFor(sys, () => { const k = _kph(sys); return k && !k.isClosed(); }, 90000);
                        },
                    },
                    {
                        type: 'observe', target: 'tank', part: 'pump', msg: '水泵自动停止',
                        async act() {
                            const sys = _sysOf(this);
                            await _waitFor(sys, () => { const t = _tank(sys); return t && !t.isPumpRunning(); }, 20000);
                        },
                    },
                ],
                check() {
                    const t = _tank(this.sys);
                    const kh = _kph(this.sys);
                    return !!(t && !t.isPumpRunning() && kh && !kh.isClosed()
                        && t.getLevel() >= t.getHighLimit() - 1);
                },
            },
            {
                msg: '测试题：双位控制的切换差。', mode: 'quiz',
                quizConfig: {
                    question: '上限 70 %、下限 30 % 的双位控制，与「水位一到 30 % 就开泵、一到 30 % 就停泵」相比有什么优点？',
                    options: [
                        '有 40 % 的切换差，水泵启停次数大大减少，避免频繁动作',
                        '水泵出力更大，充水更快',
                        '水位可以超过 100 %',
                        '可以省掉控制变压器',
                    ],
                    answer: 0,
                    analysis: 'KP 用一只常开（KP_L，低于下限闭合）和一只常闭（KP_H，高于上限断开）触头，把启泵、停泵分成两个切换点，形成切换差；自动位下 SA 第 2 刀把 KM 常开自锁触点并在 KP_L 两端，水泵才能一直运行到上限、KP_H 断开才停。',
                },
            },
        ],
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// 组件配置（1920 × 1080 基准坐标）
// ─────────────────────────────────────────────────────────────────────────────
export const componentConfigs = [
    // ══ 被控对象：密封式压力水柜（水泵随 im01 电机运行）══
    { Class: PressureWaterTank, id: 'tank', x: -60, y: 80, width: 380, height: 470,
      sourceMotor: 'im01', speedThreshold: 20, lowLimit: 30, highLimit: 70,
      fillRate: 4, drainRate: 2, initialLevel: 50, valveOpen: false, label: '密封式压力水柜' },

    // ══ 主回路：三相电源 → QS（空气开关，兼作短路保护）→ KM 主触头 → FR → 水泵电动机 ══
    { Class: DiagramACPower3P, id: 'ac', x: 350, y: 20, vRms: 220, freq: 50, phaseSeq: 'pos', isOn: true, visible: true },
    { Class: DiagramThreePhaseACB, id: 'acb', x: 360, y: 85, height: 105, initState: 'off', label: 'QS', ratedVoltage: 380, ratedCurrent: 100, tripCurrent: 10, visible: true },
    { Class: MainContact, id: 'km1-mc', x: 350, y: 265, height: 105, deviceid: 'KM', visible: true },
    { Class: ThermalHeatElement, id: 'fr', x: 350, y: 450, height: 100, deviceid: 'FR', ratedCurrent: 60, tripClass: 20, visible: true },
    { Class: InductionMotor2, id: 'im01', x: 330, y: 600, visible: true,
      R1: 0.50, Lsigma1: 0.00334, Rc: 300, Lm: 0.0796,
      R2: 0.46, Lsigma2: 0.00334,
      J: 0.12, B: 0.01, polePairs: 2,
      ratedPower: 10, ratedSpeed: 1440,
      simpleModel: true, loadTorque: 20 },

    // ══ 电机右侧的两只元器件（按要求：只作符号摆放，不接线）══
    // 按压式手动 / 自动转换开关：弹起＝手动位、按下＝自动位（点一下切换）
    { Class: PushManualAutoSwitch, id: 'sa2', x: 560, y: 600, width: 98, height: 162,
      position: 'manual', label: '按压式手动 / 自动 转换开关' },
    // 接触器 KM 的另一只常开辅助触头（备用，未接线）
    { Class: AuxNOContact, id: 'km1-no2', x: 790, y: 640, width: 100, height: 80,
      deviceid: 'KM', visible: true },

    // ══ 控制回路电源：FU4 → 控制变压器 TC（380/220 V）→ FU5 ══
    { Class: SinglePhaseFuse, id: 'fu4', x: 540, y: 100, label: 'FU4', ratedCurrent: 16, rotation: -90, visible: true },
    { Class: ControlTransformer, id: 'tc', x: 655, y: 85, primaryVoltage: 380, secondaryVoltage: 220, visible: true },
    { Class: SinglePhaseFuse, id: 'fu5', x: 790, y: 110, label: 'FU5', ratedCurrent: 16, rotation: -90, visible: true },

    // ══ 手动 / 自动切换（双刀联动）+ 手动按钮 ══
    { Class: ManualAutoSwitch, id: 'sa', x: 765, y: 230, width: 192, height: 182, position: 'manual', label: '手动 / 自动 转换开关 SA' },
    { Class: DiagramStartButton, id: 'sb1', x: 1040, y: 265, visible: true, label: 'SB1' },
    { Class: DiagramStopButton,  id: 'sb2', x: 620, y: 265, visible: true, label: 'SB2' },

    // ══ 压力继电器 KP 的两个电触头（随水柜水位联动）：KPH 常闭 / KPL 常开 ══
    { Class: PressSwitchContact, id: 'kph', x: 820, y: 475, width: 100, height: 90, kind: 'NC', sourceTank: 'tank', label: 'KP' },
    { Class: PressSwitchContact, id: 'kpl', x: 1020, y: 475, width: 100, height: 90, kind: 'NO', sourceTank: 'tank', label: 'KP' },

    // ══ 接触器 KM 线圈与辅助触点、热继电器常闭 ══
    { Class: ContactorCoil, id: 'km1-coil', x: 1215, y: 270, deviceid: 'KM', visible: true },
    { Class: AuxNOContact, id: 'km1-no1', x: 1040, y: 375, width: 100, height: 80, deviceid: 'KM', visible: true },
    { Class: ThermalNCContact, id: 'fr-nc', x: 1020, y: 60, deviceid: 'FR', visible: true },

    // ══ 7 种标准仪表（默认隐藏）══
    { Class: TsCurveDisplay, id: 'ts-curve', x: 1350, y: 100, visible: false, quadrants: 1 },
    { Class: Multimeter, id: 'multimeter', x: 1080, y: 440, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1250, y: 180, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 50, y: 50, visible: false },
];

// ─────────────────────────────────────────────────────────────────────────────
// 工程导出（工具栏 / 初始化调用）
// ─────────────────────────────────────────────────────────────────────────────
export function initSlider(_sys) { }

export function applyAllPresets(opts) {
    // 初始化时不预接线（与平台约定一致）：只有工具栏「自动接线」/工作流 act 才接线
    if (opts && opts.init) return;
    const sys = _sysOf(this);
    if (!sys) return;
    _autoWire(sys);
}

export async function applyStartSystem() {
    const sys = _sysOf(this);
    if (!sys) return;
    _autoWire(sys);
    _powerOn(sys);
    await _sleep(400);
}

export function fiveStep() { }
