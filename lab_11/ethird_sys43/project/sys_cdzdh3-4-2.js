// ═══════════════════════════════════════════════════════════════
// 项目 4.1 —— 压力变送器的校对
//
// 组成（单页工程，1920×1080 基准坐标）：
//   cab      空气瓶（压力源，id 固定为 'cab'）
//   stopv    截止阀（打开后气源送往下游）
//   preg     调压阀（减压/稳压，输出 = min(输入, 设定压力)）
//   v3       三通转换阀（手动：a 调压阀侧 / b 压力校验台侧 → c 公共出口，
//                        默认转到调压阀那一端）
//   bench    压力校验台（手压杆粗调、微调旋转手柄、泄压阀、标准压力表、
//                        两个被检表接口）
//   ptrans   两线制压力变送器（0 ~ max MPa → 4 ~ 20 mA）
//   cali     过程校验仪（MEASURE-mA LOOP：24V 回路供电并测量 4~20mA）
//
// 气路：
//   空气瓶 → 截止阀 → 调压阀 → 三通转换阀(a) → 压力变送器
//   压力校验台 → 三通转换阀(b)
//
// 操作流程：
//   1. 压力变送器的校对（8 步）
// 故障设置：已按需求删除
// ═══════════════════════════════════════════════════════════════

import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

import { AirBottle } from '../components/AirBottle.js';
import { StopValve } from '../components/StopValve.js';
import { PressRegulator } from '../components/PressRegulator.js';
import { ThreeWayChangeoverValve } from '../components/ThreeWayChangeoverValve.js';
import { PressureCalibrationBench } from '../components/PressureCalibrationBench.js';
import { PressTransmitter } from '../components/PressTransmitter.js';

// ═══════════════════════════════════════════════════════════════
// 故障设置（已按需求删除，保留空对象）
// ═══════════════════════════════════════════════════════════════

export const FAULT_CONFIGS = {};

// ═══════════════════════════════════════════════════════════════
// 通用辅助
// ═══════════════════════════════════════════════════════════════

/** 兼容「this = Workflow / WorkflowManager / ControlSystem / 无」几种调用姿势取 sys */
const _sysOf = (ctx) => (ctx && ctx.sys) ? ctx.sys : window.sys;

const _sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** 无向判断两端口是否已连线 */
function _hasConn(sys, a, b) {
    return !!(sys && sys.conns) && sys.conns.some(c =>
        (c.from === a && c.to === b) || (c.from === b && c.to === a));
}

/** 条件轮询等待（不写死 sleep 猜时间） */
async function _waitFor(sys, cond, timeout = 8000, interval = 120) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
        try { if (cond(sys)) return true; } catch (e) { /* ignore */ }
        await _sleep(interval);
    }
    try { return !!cond(sys); } catch (e) { return false; }
}

// ═══════════════════════════════════════════════════════════════
// 气路 / 电气接线表
// ═══════════════════════════════════════════════════════════════

const PIPE_CONNS = [
    // 气源 → 截止阀 → 调压阀 → 三通转换阀（a 调压阀侧，默认导通）→ 压力变送器
    { from: 'cab_pipe_o', to: 'stopv_pipe_i', type: 'pipe' },
    { from: 'stopv_pipe_o', to: 'preg_pipe_i', type: 'pipe' },
    { from: 'preg_pipe_o', to: 'v3_pipe_a', type: 'pipe' },
    { from: 'v3_pipe_c', to: 'ptrans_pipe_i', type: 'pipe' },
    // 压力校验台（被检表接口①）→ 三通转换阀（b 校验台侧）
    { from: 'bench_pipe_o1', to: 'v3_pipe_b', type: 'pipe' },
];

const WIRE_CONNS = [
    // 过程校验仪 MEASURE-V·mA LOOP(+) → 压力变送器 P(+)；COM → N(-)
    { from: 'cali_wire_meas_ma', to: 'ptrans_wire_p', type: 'wire' },
    { from: 'cali_wire_meas_com', to: 'ptrans_wire_n', type: 'wire' },
];

/** 瞬时接通全部气路与校验仪连线（工具栏「自动接线」/「起动系统」） */
function _autoWire(sys) {
    if (!sys || !sys.connMgr) return;
    sys.conns.length = 0;
    [...PIPE_CONNS, ...WIRE_CONNS].forEach(c =>
        sys.connMgr.addConn({ from: c.from, to: c.to, type: c.type }));
    if (sys.redrawAll) sys.redrawAll();
}

/** 演示前的工位复位（内部初始化，不作为教学动作） */
function _resetRig(sys) {
    if (!sys) return;
    const cab = sys.comps['cab'];
    if (cab) {
        cab.isConsuming = false;
        cab.pressure = Math.min(5, cab.maxPressure || 20);
        if (cab.update) cab.update();
    }
    const sv = sys.comps['stopv'];
    if (sv) {
        if (typeof sv.setValue === 'function') sv.setValue(false);
        else { sv.isOpen = false; if (sv.update) sv.update(); }
    }
    const v3 = sys.comps['v3'];
    if (v3 && typeof v3.setSelected === 'function') v3.setSelected('a');
    const bench = sys.comps['bench'];
    if (bench && typeof bench.resetBench === 'function') bench.resetBench();
    if (sys.redrawAll) sys.redrawAll();
}

// ═══════════════════════════════════════════════════════════════
// 工作流辅助（模拟真实点击 + 参数走配置界面）
// ═══════════════════════════════════════════════════════════════

/** 通过可点击部件命中节点模拟真实点击（取不到节点时用公开方法兜底） */
async function _clickPart(sys, compId, partId, fallback) {
    const comp = sys && sys.comps[compId];
    if (!comp) return false;
    const node = (typeof comp.getClickablePartNode === 'function') ? comp.getClickablePartNode(partId) : null;
    if (node && typeof node.fire === 'function') {
        node.fire('click');
        await _sleep(180);
        return true;
    }
    if (typeof fallback === 'function') {
        fallback(comp);
        await _sleep(180);
        return true;
    }
    return false;
}

/** 反复点击某部件直到条件满足（限次） */
async function _clickPartUntil(sys, compId, partId, cond, maxClick = 5, fallback) {
    for (let i = 0; i < maxClick; i++) {
        try { if (cond(sys)) return true; } catch (e) { /* ignore */ }
        await _clickPart(sys, compId, partId, fallback);
        await _sleep(220);
    }
    try { return !!cond(sys); } catch (e) { return false; }
}

/** 截止阀：点击阀柄切到目标开/关状态 */
function _ensureStopValve(sys, open) {
    const sv = sys && sys.comps['stopv'];
    if (!sv) return;
    if (!!sv.isOpen === !!open) return;
    if (sv.handleGroup && typeof sv.handleGroup.fire === 'function') sv.handleGroup.fire('click');
    else if (typeof sv.toggle === 'function') sv.toggle();
    else sv.isOpen = !!open;
}

/** 三通转换阀：点击阀体切到目标选位（'a' 调压阀侧 / 'b' 校验台侧） */
function _ensureChangeover(sys, sel) {
    const v3 = sys && sys.comps['v3'];
    if (!v3 || v3.sel === sel) return;
    const node = (typeof v3.getClickablePartNode === 'function') ? v3.getClickablePartNode('valve') : null;
    if (node && typeof node.fire === 'function') node.fire('click');
    else if (typeof v3.setSelected === 'function') v3.setSelected(sel);
}

/** 校验仪上加的回路电流读数（mA，取上排 MEASURE LOOP 的支路电流） */
function _loopMa(sys) {
    const c = sys && sys.comps['cali'];
    if (!c) return 0;
    return Math.abs(c.upCurrent || 0) * 1000;
}

/** 确保校验仪处于开机 + MEASURE 面板 */
async function _ensureCalPanel(sys) {
    const c = sys && sys.comps['cali'];
    if (!c) return;
    if (!c.isPowered) await _clickPart(sys, 'cali', 'power', comp => comp._handleButtonAction('POWER'));
    for (let i = 0; i < 3 && c.activePanel !== 'MEASURE'; i++) {
        await _clickPart(sys, 'cali', 'meas-source', comp => comp._handleButtonAction('MEAS_SOURCE'));
    }
}

/** 压力校验台手压杆：点击加压到目标压力（MPa）；泄压阀开着先关掉 */
async function _pumpTo(sys, target) {
    const b = sys && sys.comps['bench'];
    if (!b) return;
    if (b.reliefOpen) {
        await _clickPart(sys, 'bench', 'relief', comp => comp.toggleRelief());
        await _sleep(220);
    }
    let guard = 0;
    while (b.pressure < target - 0.002 && guard++ < 40) {
        await _clickPart(sys, 'bench', 'pump', comp => comp.pump());
        await _sleep(60);
    }
    guard = 0;
    while (b.pressure > target + 0.005 && guard++ < 30) {
        await _clickPart(sys, 'bench', 'fine-dec', comp => comp.fineAdjust(-1));
        await _sleep(60);
    }
    await _waitFor(sys, s => Math.abs((s.comps['bench'].pressure || 0) - target) < 0.02, 1500, 80);
}

/**
 * 通过参数配置界面修改组件参数（弹框前同步实时属性 → 填值 → 箭头指向保存并点击）
 */
async function _demoSetConfig(wf, compId, key, value, tip) {
    const sys = _sysOf(wf);
    const comp = sys && sys.comps[compId];
    if (!comp || typeof comp.showConfigDialog !== 'function') return;

    (comp.getConfigFields ? comp.getConfigFields() : []).forEach(f => {
        if (f.get) return;
        try { const live = comp[f.key]; if (live !== undefined) comp.config[f.key] = live; } catch (e) { /* 只读属性忽略 */ }
    });

    comp.showConfigDialog();
    await _sleep(700);

    const input = document.getElementById('diag_' + key);
    if (input) {
        if (wf && typeof wf._flashDomElement === 'function') {
            await wf._flashDomElement(input, tip || `把该参数改为 ${value}`, 2200);
        }
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const saveBtns = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === '保存');
    const saveBtn = saveBtns[saveBtns.length - 1];
    if (saveBtn) {
        if (wf && typeof wf._flashDomElement === 'function') {
            await wf._flashDomElement(saveBtn, '点击「保存」确认参数修改', 1800);
        }
        saveBtn.click();
        await _sleep(600);
    }

    if (input && document.body.contains(input)) {
        const cancelBtns = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === '取消');
        const cb = cancelBtns[cancelBtns.length - 1];
        if (cb) cb.click();
    }
    await _sleep(300);
}

/** 调压阀设定压力设为 value MPa（走参数配置界面；已是该值时跳过） */
async function _ensureRegSetpoint(wf, value) {
    const sys = _sysOf(wf);
    const preg = sys && sys.comps['preg'];
    if (!preg) return;
    if (Math.abs((preg.setPressure || 0) - value) < 1e-6) { await _sleep(300); return; }
    await _demoSetConfig(wf, 'preg', 'setPressure', value, `把调节阀「设定压力」改为 ${value} MPa`);
}

/** 第 2 步：逐根动画接线的 op 列表（先清空旧线，再逐根 addConnectionAnimated，约 3s/根） */
function _wiringOps() {
    const list = [...PIPE_CONNS, ...WIRE_CONNS];
    const tips = {
        'cab_pipe_o|stopv_pipe_i': '接气①：空气瓶出口 → 截止阀入口',
        'stopv_pipe_o|preg_pipe_i': '接气②：截止阀出口 → 调压阀入口',
        'preg_pipe_o|v3_pipe_a': '接气③：调压阀出口 → 三通转换阀（调压阀侧）',
        'v3_pipe_c|ptrans_pipe_i': '接气④：三通转换阀公共口 → 压力变送器气压口',
        'bench_pipe_o1|v3_pipe_b': '接气⑤：压力校验台被检表接口① → 三通转换阀（校验台侧）',
        'cali_wire_meas_ma|ptrans_wire_p': '接线①：校验仪 V·mA LOOP(+) → 压力变送器 P(+)',
        'cali_wire_meas_com|ptrans_wire_n': '接线②：校验仪 COM(−) → 压力变送器 N(−)',
    };
    return list.map((c) => ({
        type: 'wire',
        ports: [c.from, c.to],
        msg: tips[`${c.from}|${c.to}`] || `接线：${c.from} → ${c.to}`,
        async act() {
            const sys = this.sys;
            if (!this._projFlag) this._projFlag = {};
            if (!this._projFlag.s2Cleared) {
                sys.conns.length = 0;
                this._projFlag.s2Cleared = true;
                if (sys.redrawAll) sys.redrawAll();
                await _sleep(150);
            }
            await sys.connMgr.addConnectionAnimated({ from: c.from, to: c.to, type: c.type });
            await _sleep(250);
        },
    }));
}

/** 压力校验台加压到目标值并观察校验仪回路电流的步骤 */
function _pressureStep(stepNo, target, expectedMa) {
    return {
        msg: `第 ${stepNo} 步：将压力上升到 ${target}MPa，观察变送器输出电流。`,
        mode: 'check',
        op: [
            {
                type: 'btn', target: 'bench', part: 'pump',
                msg: `点击手压杆，把校验台压力升到 ${target} MPa`,
                async act() {
                    const sys = this.sys;
                    await _pumpTo(sys, target);
                    await _sleep(300);
                },
            },
            {
                type: 'observe', target: 'cali', part: 'lcd',
                msg: `观察校验仪显示 ${expectedMa.toFixed(0)} mA LOOP（变送器输出电流）`,
                async act() {
                    const sys = this.sys;
                    await _waitFor(sys, s => Math.abs(_loopMa(s) - expectedMa) < 0.3, 4000, 100);
                    await _sleep(900);
                },
            },
        ],
        check() {
            const sys = _sysOf(this);
            if (!sys) return false;
            const b = sys.comps['bench'], c = sys.comps['cali'], pt = sys.comps['ptrans'];
            if (!b || !c || !pt) return false;
            if (!c.isPowered || c.upMode !== 'MEAS_LOOP') return false;
            if (Math.abs((b.pressure || 0) - target) > 0.015) return false;
            if (Math.abs((pt.press || 0) - target) > 0.02) return false;
            return Math.abs(_loopMa(sys) - expectedMa) < 0.4;
        },
    };
}

// ═══════════════════════════════════════════════════════════════
// 操作流程
// ═══════════════════════════════════════════════════════════════

export const PROJECT_WORKFLOWS = {
    'pt-calibration': {
        id: 'pt-calibration',
        name: '1. 压力变送器的校对',
        steps: [
            // ── 第 1 步 ──
            {
                msg: '第 1 步：调出过程校验仪，切换到 MEASURE-mA LOOP 功能位。',
                mode: 'check',
                op: [
                    {
                        type: 'instrument', instrument: 'cali',
                        msg: '点击工具栏「选择仪表」，调出过程校验仪',
                        async act() {
                            // 复位工位（内部初始化，非教学动作）
                            _resetRig(this.sys);
                            this._projFlag = {};
                            await _sleep(300);
                        },
                    },
                    {
                        type: 'btn', target: 'cali', part: 'vma-loop',
                        msg: '点击「V mA LOOP」键，把上排切到 MEASURE LOOP 档',
                        async act() {
                            const sys = this.sys;
                            await _ensureCalPanel(sys);
                            await _clickPartUntil(sys, 'cali', 'vma-loop',
                                s => s.comps['cali'].upMode === 'MEAS_LOOP', 4,
                                comp => comp._handleButtonAction('V_MA_LOOP'));
                        },
                    },
                    {
                        type: 'btn', target: 'cali', part: 'vma',
                        msg: '点击「V mA」键，把下排切到 mA LOOP 档',
                        async act() {
                            const sys = this.sys;
                            await _clickPartUntil(sys, 'cali', 'vma',
                                s => s.comps['cali'].measureMode === 'MEAS_LOOP', 4,
                                comp => comp._handleButtonAction('V_MA'));
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = sys && sys.comps['cali'];
                    return !!(c && c.group && c.group.visible() && c.isPowered
                        && c.activePanel === 'MEASURE'
                        && c.upMode === 'MEAS_LOOP' && c.measureMode === 'MEAS_LOOP');
                },
            },

            // ── 第 2 步（动画接线，逐根连接）──
            {
                msg: '第 2 步：接好线路（包括校验仪的连线也要接好）。',
                mode: 'check',
                op: _wiringOps(),
                check() {
                    const sys = _sysOf(this);
                    if (!sys) return false;
                    return [...PIPE_CONNS, ...WIRE_CONNS].every(c => _hasConn(sys, c.from, c.to));
                },
            },

            // ── 第 3 步 ──
            {
                msg: '第 3 步：打开截止阀，将压力调节到 0.5MPa，观察压力变送器的显示；将三通转换阀转换到校验台侧。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'stopv', part: 'handle',
                        msg: '点击截止阀手柄，打开截止阀送出气源',
                        async act() {
                            _ensureStopValve(this.sys, true);
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'knob', target: 'preg', part: 'wheel',
                        msg: '把调压阀设定压力调到 0.5 MPa',
                        async act() {
                            await _ensureRegSetpoint(this, 0.5);
                        },
                    },
                    {
                        type: 'observe', target: 'ptrans', part: 'lcd',
                        msg: '观察压力变送器显示（应为 0.500 MPa）',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, s => Math.abs((s.comps['ptrans'].press || 0) - 0.5) < 0.02, 4000, 120);
                            await _sleep(900);
                        },
                    },
                    {
                        type: 'switch', target: 'v3', part: 'valve',
                        msg: '点击三通转换阀，转到校验台侧',
                        async act() {
                            _ensureChangeover(this.sys, 'b');
                            await _sleep(500);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    if (!sys) return false;
                    const sv = sys.comps['stopv'], preg = sys.comps['preg'], v3 = sys.comps['v3'];
                    return !!(sv && sv.isOpen
                        && preg && Math.abs((preg.setPressure || 0) - 0.5) < 0.02
                        && v3 && v3.sel === 'b');
                },
            },

            // ── 第 4 步（演练模式必须检测到泄压阀打开的动作）──
            {
                msg: '第 4 步：点击泄压阀，确保初始压力为 0，确认校验仪显示 4mA。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'bench', part: 'relief',
                        msg: '点击泄压阀，使校验台初始压力为 0',
                        async act() {
                            const sys = this.sys;
                            const b = sys.comps['bench'];
                            if (b && !b.reliefOpen) {
                                await _clickPart(sys, 'bench', 'relief', comp => comp.toggleRelief());
                            }
                            await _waitFor(sys, s => (s.comps['bench'].pressure || 0) < 0.005, 4000, 100);
                            this._projFlag = this._projFlag || {};
                            this._projFlag.s4ReliefOpened = true;
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'observe', target: 'cali', part: 'lcd',
                        msg: '观察校验仪读数：初始压力 0 时回路电流应为 4 mA',
                        async act() {
                            const sys = this.sys;
                            await _waitFor(sys, s => Math.abs(_loopMa(s) - 4) < 0.3, 4000, 100);
                            await _sleep(900);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    if (!sys) return false;
                    const b = sys.comps['bench'], c = sys.comps['cali'], pt = sys.comps['ptrans'];
                    if (!b || !c || !pt) return false;
                    // 必须检测到「泄压阀已打开」这一动作（上课/演练时须真的点开泄压阀）
                    if (!b.reliefOpen) return false;
                    if ((b.pressure || 0) >= 0.01) return false;
                    if (!c.isPowered || c.upMode !== 'MEAS_LOOP') return false;
                    if (Math.abs(pt.press || 0) >= 0.02) return false;
                    return Math.abs(_loopMa(sys) - 4) < 0.35;
                },
            },

            // ── 第 5~8 步：校准点 0.25 / 0.5 / 0.75 / 1.0 MPa → 8 / 12 / 16 / 20 mA ──
            _pressureStep(5, 0.25, 8),
            _pressureStep(6, 0.5, 12),
            _pressureStep(7, 0.75, 16),
            _pressureStep(8, 1.0, 20),
        ],
    },
};

// ═══════════════════════════════════════════════════════════════
// 组件配置（1920 × 1080 基准坐标）
// ═══════════════════════════════════════════════════════════════

export const componentConfigs = [
    // ── 气路：空气瓶 → 截止阀 → 调压阀 → 三通转换阀 → 压力变送器 ──
    { Class: AirBottle, id: 'cab', x: 1160, y: 334, initialPressure: 5, volume: 50, unit: 'MPa', consumptionRate: 0.02, visible: true },
    { Class: StopValve, id: 'stopv', x: 960, y: 266.5, scale: 1, isOpen: false, reverse: false, visible: true },
    { Class: PressRegulator, id: 'preg', x: 736, y: 250, setPressure: 0.5, unit: 'MPa', visible: true },
    { Class: ThreeWayChangeoverValve, id: 'v3', x: 700, y: 360, rotation: 90, sel: 'a', visible: true },

    // ── 压力校验台（手压杆 / 微调手柄 / 泄压阀 / 标准压力表 / 两个被检表接口）──
    { Class: PressureCalibrationBench, id: 'bench', x: 390, y: 580, max: 1.0, pressure: 0, visible: true },

    // ── 压力变送器 ──
    { Class: PressTransmitter, id: 'ptrans', x: 510, y: 110, min: 0, max: 1.0, unit: 'MPa', visible: true },

    // ── 7 种标准仪表（默认隐藏，按需通过「选择仪表」调出）──
    { Class: Multimeter, id: 'multimeter', x: 1180, y: 150, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1050, y: 150, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 0, y: 100, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 100, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 50, y: 50, visible: false },
];

// ═══════════════════════════════════════════════════════════════
// 工具栏快捷操作
// ═══════════════════════════════════════════════════════════════

export function initSlider(_sys) {
    // 自动演示时只保留箭头指示，不闪亮整个组件
    if (_sys) _sys._noBlinkHighlight = true;
}

/** 自动接线：初始化阶段不预接线，点击「自动接线」时接通气路与校验仪连线 */
export function applyAllPresets(opts) {
    if (opts && opts.init) return;
    const sys = _sysOf(this);
    if (!sys) return;
    _autoWire(sys);
}

/** 起动系统：复位工位 → 接通气路与校验仪连线 → 打开截止阀送出气源 */
export async function applyStartSystem() {
    const sys = _sysOf(this);
    if (!sys) return;
    _resetRig(sys);
    _autoWire(sys);
    const sv = sys.comps['stopv'];
    if (sv) {
        if (typeof sv.setValue === 'function') sv.setValue(true);
        else { sv.isOpen = true; if (sv.update) sv.update(); }
    }
    if (sys.redrawAll) sys.redrawAll();
}

/**
 * 5 点步进：把调压阀设定压力依次切换为 0.25 / 0.5 / 0.75 / 1.0 / 0 倍量程，
 * 便于快速观察 8 / 12 / 16 / 20 / 4 mA 五个输出点。
 */
export function fiveStep() {
    const sys = _sysOf(this);
    if (!sys) return;
    const pt = sys.comps['ptrans'];
    const preg = sys.comps['preg'];
    if (!pt || !preg) return;

    const ratios = [0.25, 0.5, 0.75, 1.0, 0];
    if (sys._ptStep === undefined || sys._ptStep >= ratios.length) sys._ptStep = 0;
    const target = +(ratios[sys._ptStep] * pt.max).toFixed(3);

    if (typeof preg.onConfigUpdate === 'function') {
        preg.onConfigUpdate({ id: preg.id, unit: preg.displayUnit || 'MPa', setPressure: target });
    } else {
        preg.setPressure = target;
        if (preg.update) preg.update();
    }

    sys._ptStep = (sys._ptStep + 1) % ratios.length;
    if (sys.redrawAll) sys.redrawAll();
}
