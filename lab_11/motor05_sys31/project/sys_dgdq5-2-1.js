/**
 * 船舶柴油发电机组（副机）— 功能测试仿真项目配置（两页工程）
 * ═══════════════════════════════════════════════════════════════════════════
 *  页 0 索引（PageManager 浮层卡片）
 *
 *  页 1 副机起动和调速系统的功能测试（GensetStartMimic，1590 × 840）：
 *      ├ 左上 柴油发电机组机旁控制面板（ENGINE CONTROL UNIT，与页 2 完全一致）
 *      ├ 右上 发电机遥控操作模块（起动 / 停止 / 调速 / 合闸 / 分闸 / 负荷测试 MCCB）
 *      ├ 左中 柴油发电机组模型（柴油机 + 发电机 + 盘车机构 + 起动空气，与页 2 完全一致）
 *      ├ 右中 起动时序与监控模块（9 个互斥时序灯 + 燃油量趋势 + 转速趋势，各 3 min）
 *      ├ 左下 起动联锁和执行模块（8 输入与门 + 电磁阀 → 主起动阀 → 空气分配器 → 各缸）
 *      └ 右下 燃油和调速系统（日用柜 / 燃油泵 / 速闭阀 / 高压油泵 / 刺破阀 / 调速器）
 *
 *  页 2 副机安全保护系统的功能测试（GensetSafetyMimic，1590 × 840）：
 *      ├ 左上 机旁控制面板        ├ 右上 安保测试工具箱（泵压 / 频率 / 电阻 / 校验炉）
 *      ├ 左中 柴油发电机组模型    ├ 右中 安全保护模块（超速 / 滑油低压 / 水温高）
 *      ├ 左下 滑油系统            └ 右下 高温淡水冷却系统
 *
 *  两页各由独立求解器驱动：sys.gensetStartSolver（起动与调速）/ sys.gensetSolver（安全保护）
 * ═══════════════════════════════════════════════════════════════════════════
 */
import { GensetSafetyMimic } from '../components/GensetSafetyMimic.js';
import { GensetStartMimic } from '../components/GensetStartMimic.js';

import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

const _sysOf = (ctx) => (ctx && ctx.sys) ? ctx.sys : window.sys;
const _sleep = (ms) => new Promise(r => setTimeout(r, ms));
const _comp = (sys, id) => (sys && sys.comps) ? sys.comps[id] : null;
const _solver = (sys) => (sys && sys.gensetSolver) ? sys.gensetSolver : null;
const _m = (sys) => { const s = _solver(sys); return s ? s.m : null; };

/** 页 1（起动和调速）的求解器 */
const _startSolver = (sys) => (sys && sys.gensetStartSolver) ? sys.gensetStartSolver : null;
/** 起动和调速页组件 / 模型 */
const _sc = (sys) => _comp(sys, 'startmimic');
const _sm = (sys) => { const s = _startSolver(sys); return s ? s.m : null; };

/** 工具栏操作作用于"当前页"对应的求解器（页 1 起动调速 / 页 2 安全保护） */
const _curSolver = (sys) => {
    const pg = (sys && sys.pageMgr) ? sys.pageMgr.currentPage : 1;
    if (pg === 2) return _solver(sys) || _startSolver(sys);
    return _startSolver(sys) || _solver(sys);
};

// ═══════════════════════════════════════════════════════════════
// 组件配置（1920 × 1080 基准坐标，单页同屏）
// ═══════════════════════════════════════════════════════════════

export const componentConfigs = [
    // 页 1：起动和调速系统（本页在最前）
    { Class: GensetStartMimic, id: 'startmimic', x: -160, y: 20, width: 1590, height: 840, visible: true, page: 1 },

    // 页 2：安全保护系统
    { Class: GensetSafetyMimic, id: 'mimic', x: -160, y: 20, width: 1590, height: 840, visible: true, page: 2 },

    { Class: Multimeter, id: 'multimeter', x: 1120, y: 200, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1050, y: 150, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 50, y: 50, visible: false },
];

// ═══════════════════════════════════════════════════════════════
// 工具栏快捷操作
// ═══════════════════════════════════════════════════════════════

export function initSlider(sys) {
    if (!sys) return;
    sys._noBlinkHighlight = true;
}

/** 工具栏「自动投用」：机组备用，辅助泵与预润滑泵投入 */
export function applyAllPresets(opts) {
    if (opts && opts.init) return;
    const sys = _sysOf(this);
    const s = _curSolver(sys);
    if (!s) return;
    if (s.m && s.m.faults && 'filterClog' in s.m.faults) {
        // 页 2：安全保护系统
        const m = s.m;
        m.mode = 'LOCAL';
        m.turningGear = false;
        m.blockHandle = false;
        m.ht.pump1 = true;
        m.lo.pumpAtt = true;
        m.lo.primMode = 'AUT';   // 预润滑泵默认自动：停机状态自动建立滑油压力
        s.clearTestTools();
    } else {
        // 页 1：起动和调速系统 → 冷态备用（8 个起动条件全部满足）
        s.resetAll();
        s.m.mode = 'LOCAL';
        s.m.turningGear = false;
        s.m.blockHandle = false;
        s.m.safetyReset = true;
    }
    if (sys.redrawAll) sys.redrawAll();
}

/** 工具栏「起动系统」：一键起动至稳定运行（页 1）/ 60 % 负荷（页 2） */
export async function applyStartSystem() {
    const sys = _sysOf(this);
    const s = _curSolver(sys);
    if (!s) return;
    if (s.m && s.m.faults && 'filterClog' in s.m.faults) {
        const keepFaults = { ...s.m.faults };
        s.resetAll();
        Object.assign(s.m.faults, keepFaults);
        s.quickStart();
    } else {
        // 页 1：复位联锁 → 起动 → 稳定运行 → 合闸
        s.quickStart();
        s.closeBreaker();
    }
    await _sleep(500);
    if (sys.redrawAll) sys.redrawAll();
}

/** 工具栏「5 点步进」：复位 → 辅助泵 → 预润滑 → 起动 → 带负荷（页 2）
 *  页 1：复位 → 起动 → 稳定运行 → 合闸 → 带负荷 */
export function fiveStep() {
    const sys = _sysOf(this);
    const s = _curSolver(sys);
    if (!s) return;
    if (sys._fiveStepIdx === undefined) sys._fiveStepIdx = 0;
    const idx = sys._fiveStepIdx % 5;
    sys._fiveStepIdx = idx + 1;
    s.fiveStep(idx);
    if (sys.redrawAll) sys.redrawAll();
}

// ═══════════════════════════════════════════════════════════════
// 故障配置（走「故障设置」界面）
// ═══════════════════════════════════════════════════════════════

function _faults(sys) {
    const s = _solver(sys || window.sys);
    return s ? s.m.faults : null;
}

function _mkFault(id, name, system, key) {
    return {
        id, name, system,
        check() { const f = _faults(); return !!(f && f[key]); },
        trigger() { const s = _solver(window.sys); if (s) s.setFault(key, true); },
        repair() { const s = _solver(window.sys); if (s) s.repairFault(key); },
    };
}

export const FAULT_CONFIGS = {
    'filter-clog': _mkFault('filter-clog', '滑油滤器堵塞（30 s 后油压低于 1.5 bar）', '滑油系统', 'filterClog'),
    'lo-leak': _mkFault('lo-leak', '滑油管路泄漏（60 s 后油压低于 1.5 bar）', '滑油系统', 'loLeak'),
    'ht-valve-stuck': _mkFault('ht-valve-stuck', '高温淡水调温三通阀卡涩（约 30 s 后出口水温高）', '高温淡水系统', 'htValveStuck'),
    'cooler-foul': _mkFault('cooler-foul', '中央冷却器结垢严重（约 60 s 后出口水温高）', '冷却系统', 'coolerFoul'),
    'gov-stuck': _mkFault('gov-stuck', '调速器执行机构卡涩（约 10 s 后超速）', '调速系统', 'govStuck'),
};

// ═══════════════════════════════════════════════════════════════
// 工作流辅助
// ═══════════════════════════════════════════════════════════════

function _mimic(sys) { return _comp(sys, 'mimic'); }

/** 演示：打开组件右键菜单并点击「参数设置」 */
async function _openCompConfig(sys, comp) {
    if (!comp) return false;
    try {
        const rect = sys.container.getBoundingClientRect();
        const abs = comp.group.getAbsolutePosition();
        comp.showContextMenu({
            clientX: rect.left + abs.x + 140, clientY: rect.top + abs.y + 90,
            preventDefault() { },
        });
        await _sleep(350);
        const menu = document.getElementById('comp-context-menu');
        const item = menu ? [...menu.children].find(el => el.textContent.trim() === '参数设置') : null;
        if (item) item.click();
        await _sleep(500);
    } catch (e) { /* ignore */ }
    if (!document.getElementById('diag_overspeed') && comp.showConfigDialog) {
        comp.showConfigDialog();
        await _sleep(400);
    }
    return true;
}

/** 演示：在参数设置对话框里改某个定值并点击「保存」 */
async function _setSafetySp(sys, key, value) {
    const el = document.getElementById('diag_' + key);
    if (!el) return false;
    el.value = String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await _sleep(250);
    const btn = [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === '保存').pop();
    if (btn) btn.click();
    await _sleep(450);
    const sv = _solver(sys);
    return !!(sv && Math.abs(sv.m.sp[key] - value) < 0.6);
}

function _firePartClick(comp, partId) {
    if (!comp) return false;
    try {
        const node = comp.getClickablePartNode && comp.getClickablePartNode(partId);
        if (node && typeof node.fire === 'function') { node.fire('click'); return true; }
    } catch (e) { /* ignore */ }
    return false;
}

async function _waitFor(sys, cond, timeoutMs = 60000, intervalMs = 250) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
        try { if (cond(sys)) return true; } catch (e) { /* ignore */ }
        await _sleep(intervalMs);
    }
    try { return !!cond(sys); } catch (e) { return false; }
}

/** 点击部件直到条件满足（最多 max 次） */
async function _ensurePart(sys, part, cond, max = 3, gap = 420) {
    const comp = _mimic(sys);
    for (let i = 0; i < max && !cond(_m(sys)); i++) {
        _firePartClick(comp, part);
        await _sleep(gap);
    }
    return cond(_m(sys));
}

/** 连点某部件直到条件满足（用于 +/− 调节） */
async function _clickUntil(sys, part, cond, max = 40, gap = 110) {
    const comp = _mimic(sys);
    for (let i = 0; i < max && !cond(_m(sys)); i++) {
        _firePartClick(comp, part);
        await _sleep(gap);
    }
    return cond(_m(sys));
}

/** 控制方式旋钮打到指定档（BLOCK → LOCAL → REMOTE） */
async function _setMode(sys, mode) {
    const comp = _mimic(sys);
    const order = ['BLOCK', 'LOCAL', 'REMOTE'];
    for (let i = 0; i < 5; i++) {
        const cur = _m(sys).mode;
        if (cur === mode) return true;
        const right = order.indexOf(mode) > order.indexOf(cur);
        _firePartClick(comp, right ? 'mode-knob' : 'mode-knob-ccw');
        await _sleep(360);
    }
    return _m(sys).mode === mode;
}

/** 起动主机（点 ENG. START） */
async function _startEngine(sys) {
    const comp = _mimic(sys);
    if (_m(sys).engine.running) return true;
    _firePartClick(comp, 'eng-start');
    await _sleep(400);
    return _waitFor(sys, x => _m(x).engine.running, 15000, 250);
}

/** 保护复位（点面板 RESET） */
async function _resetProtection(sys) {
    const comp = _mimic(sys);
    for (let i = 0; i < 3 && _anyTrip(_m(sys)); i++) {
        _firePartClick(comp, 'reset');
        await _sleep(500);
    }
    return !_anyTrip(_m(sys));
}

function _anyTrip(m) {
    if (!m) return false;
    const t = m.trips;
    return !!(t.overspeed || t.loPress || t.htTemp || t.estop);
}

/** 试验工具接入 / 切除 */
async function _setTool(sys, key, on) {
    const t = _m(sys).test;
    const cur = key === 'pump' ? t.pumpOn : key === 'freq' ? t.freqOn : key === 'res' ? t.resOn : t.ovenOn;
    if (cur === !!on) return true;
    _firePartClick(_mimic(sys), 'tb-' + key + '-on');
    await _sleep(420);
    const now = _m(sys).test;
    return (key === 'pump' ? now.pumpOn : key === 'freq' ? now.freqOn : key === 'res' ? now.resOn : now.ovenOn) === !!on;
}

/** 手动泵压模块输出调到指定 bar（点 +/− 按钮，0.5 bar 一档） */
async function _setPumpPress(sys, bar) {
    const comp = _mimic(sys);
    for (let i = 0; i < 40 && Math.abs(_m(sys).test.pumpPress - bar) > 0.01; i++) {
        _firePartClick(comp, _m(sys).test.pumpPress < bar ? 'tb-pump-inc' : 'tb-pump-dec');
        await _sleep(130);
    }
    return Math.abs(_m(sys).test.pumpPress - bar) <= 0.01;
}

/** 干式温度校验炉炉温调到指定 ℃（点 +/− 按钮，5 ℃ 一档） */
async function _setOven(sys, temp) {
    const comp = _mimic(sys);
    for (let i = 0; i < 50 && Math.abs(_m(sys).test.oven - temp) > 0.01; i++) {
        _firePartClick(comp, _m(sys).test.oven < temp ? 'tb-oven-inc' : 'tb-oven-dec');
        await _sleep(120);
    }
    return Math.abs(_m(sys).test.oven - temp) <= 0.01;
}

/** 频率发生器输出调到指定 Hz（点 +/− 按钮，50 Hz 一档） */
async function _setFreq(sys, hz) {
    const comp = _mimic(sys);
    for (let i = 0; i < 24 && _m(sys).test.freq !== hz; i++) {
        _firePartClick(comp, _m(sys).test.freq < hz ? 'tb-freq-inc' : 'tb-freq-dec');
        await _sleep(170);
    }
    return _m(sys).test.freq === hz;
}

/** 恢复到"运行 + 保护已复位 + 工具已切除"的试验前状态 */
async function _readyToRun(sys) {
    const s = _solver(sys);
    if (!s) return false;
    s.clearTestTools();
    await _resetProtection(sys);
    const comp = _mimic(sys);
    if (!_m(sys).lo.pumpPrim) { _firePartClick(comp, 'lo-priming-pump'); await _sleep(350); }
    if (!_m(sys).lo.pumpAtt) { _firePartClick(comp, 'lo-att-pump'); await _sleep(350); }
    if (_m(sys).turningGear) { _firePartClick(comp, 'turning-gear'); await _sleep(350); }
    if (_m(sys).blockHandle) { _firePartClick(comp, 'block-handle'); await _sleep(350); }
    await _waitFor(sys, x => _m(x).lo.press > 1.2, 8000, 200);
    return _startEngine(sys);
}

/** 跳闸后收尾：切除工具 → 复位 → 重新起动 */
async function _restoreAfterTrip(sys, toolKey) {
    await _setTool(sys, toolKey, false);
    await _resetProtection(sys);
    return _startEngine(sys);
}

// ═══════════════════════════════════════════════════════════════
// 工作流
// ═══════════════════════════════════════════════════════════════

export const PROJECT_WORKFLOWS = {

    'gs-load-test': {
        id: 'gs-load-test', name: '1. 发电机突加和突卸负荷测试',
        steps: [
            {
                msg: '第 1 步：控制方式转遥控，按「起动」，等机组起动成功。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'startmimic', part: 'mode-knob', msg: '控制方式旋钮 → 遥控（REMOTE）',
                        async act() {
                            const s = _sysOf(this);
                            for (let i = 0; i < 4 && _sm(s) && _sm(s).mode !== 'REMOTE'; i++) {
                                _firePartClick(_sc(s), 'mode-knob');
                                await _sleep(380);
                            }
                            if (_sm(s) && _sm(s).mode !== 'REMOTE') _startSolver(s).setMode('REMOTE');
                        },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'rc-start', msg: '按遥控面板「起动」按钮',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'rc-start');
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '观察机组起动并升至 1500 r/min',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => { const m = _sm(x); return !!(m && m.engine.running); }, 70000, 250);
                        },
                    },
                ],
                check() {
                    const m = _sm(_sysOf(this));
                    return !!(m && m.mode === 'REMOTE' && m.engine.running);
                },
            },
            {
                msg: '第 2 步：按「合闸」，把发电机主开关合上。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'startmimic', part: 'breaker-close', msg: '按「合闸」按钮',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'breaker-close');
                            await _sleep(600);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'load-mccb', msg: '观察合闸灯亮、机组并网',
                        async act() { await _sleep(800); },
                    },
                ],
                check() {
                    const m = _sm(_sysOf(this));
                    return !!(m && m.breaker.closed);
                },
            },
            {
                msg: '第 3 步：合上负荷测试开关，突加 100 % 负载，观察转速变化。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'startmimic', part: 'load-mccb', msg: '推上有功负载开关（1000 kW，100 %）',
                        async act() {
                            const s = _sysOf(this);
                            const sv = _startSolver(s);
                            if (sv) sv.setLoadKw(1000);
                            _firePartClick(_sc(s), 'load-mccb');
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'speed-chart', msg: '观察转速先大幅下陷，再经两个来回回到稳态',
                        async act() { await _sleep(11000); },
                    },
                ],
                check() {
                    const m = _sm(_sysOf(this));
                    return !!(m && m.loadTest.on && m.gen.kw > 990);
                },
            },
            {
                msg: '第 4 步：填空——突加负荷后的转速最小值与最终稳态值。',
                mode: 'fill',
                target: 'startmimic',
                ready() { const m = _sm(_sysOf(this)); return !!(m && m.loadTest.on); },
                fields: [
                    { label: '突加 100 % 负荷后转速最小值', unit: 'r/min', answer: 1310, tolerance: 0.06, placeholder: '看转速趋势的最低点' },
                    { label: '最终稳态转速', unit: 'r/min', answer: 1425, tolerance: 0.03, placeholder: '待转速稳定后读取' },
                ],
            },
            {
                msg: '第 5 步：断开负荷开关，突卸 100 % 负载，观察转速变化。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'startmimic', part: 'load-mccb', msg: '拉下有功负载开关（卸 1000 kW）',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'load-mccb');
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'speed-chart', msg: '观察转速上冲后回落至 1500 r/min',
                        async act() { await _sleep(11000); },
                    },
                ],
                check() {
                    const m = _sm(_sysOf(this));
                    return !!(m && !m.loadTest.on && m.gen.kw < 10);
                },
            },
        ],
    },

    'gs-overspeed': {
        id: 'gs-overspeed', name: '2. 超速保护的功能测试',
        steps: [
            {
                msg: '第 1 步：切换到柴油发电机组安保系统界面，观察超速保护环节（定值 1725）。',
                mode: 'check',
                op: [
                    {
                        type: 'page', page: 2, msg: '切换到柴油发电机组安保系统界面',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'prot-overspeed', msg: '观察超速保护环节与定值 1725 r/min',
                        async act() { await _sleep(900); },
                    },
                ],
                check() {
                    const s = _sysOf(this);
                    const m = _m(s);
                    return !!(m && s.pageMgr && s.pageMgr.currentPage === 2);
                },
            },
            {
                msg: '第 2 步：观察预润滑泵的状态，确保润滑压力正常，然后起动机组。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'mimic', part: 'lo-priming-pump', msg: '预润滑泵已自动投入（AUT），观察其运行状态',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => !!_m(x).lo.pumpPrim, 8000, 200);
                            this._gs3 = this._gs3 || {}; this._gs3.prim = true;
                        },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'pt-lo', msg: '确保滑油压力正常（> 2.0 bar）',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).lo.press > 2.0, 12000, 200); },
                    },
                    {
                        type: 'btn', target: 'mimic', part: 'eng-start', msg: '按「ENG. START」起动机组',
                        async act() { const s = _sysOf(this); await _startEngine(s); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'engine', msg: '观察转速升至 1500 r/min',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).engine.speed > 1450, 20000, 250); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && m.lo.press > 2.0 && m.engine.running && m.engine.speed > 1450);
                },
            },
            {
                msg: '第 3 步：右键参数设置，把超速定值改到 1400，观察超速保护跳闸停机。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'mimic', part: 'prot-overspeed', msg: '在安保系统上右键 →「参数设置」',
                        async act() { const s = _sysOf(this); await _openCompConfig(s, _mimic(s)); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'prot-overspeed', msg: '超速设定值改为 1400 r/min（低于运行转速 1500）',
                        async act() {
                            const s = _sysOf(this);
                            await _setSafetySp(s, 'overspeed', 1400);
                            this._gs3 = this._gs3 || {}; this._gs3.sp = _m(s).sp.overspeed;
                        },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'led-overspeed', msg: '「OVER SPEED TRIP」灯立即点亮',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).trips.overspeed, 12000, 200); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'fuel-rack', msg: '停机链动作：燃油切断，机组停车',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).shutdown.fuelCut && !_m(x).engine.running, 15000, 250); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && m.sp.overspeed <= 1450 && m.trips.overspeed && !m.engine.running);
                },
            },
            {
                msg: '第 4 步：右键参数设置把定值恢复 1725，再按「RESET」复位。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'mimic', part: 'prot-overspeed', msg: '右键 →「参数设置」',
                        async act() { const s = _sysOf(this); await _openCompConfig(s, _mimic(s)); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'prot-overspeed', msg: '超速设定值恢复 1725 r/min',
                        async act() { const s = _sysOf(this); await _setSafetySp(s, 'overspeed', 1725); },
                    },
                    {
                        type: 'btn', target: 'mimic', part: 'reset', msg: '按「RESET」复位跳闸锁存',
                        async act() { const s = _sysOf(this); await _resetProtection(s); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'led-overspeed', msg: '观察超速跳闸灯熄灭',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => !_m(x).trips.overspeed, 8000, 200); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && m.sp.overspeed >= 1700 && !m.trips.overspeed);
                },
            },
            {
                msg: '第 5 步：测试题——降低定值法做超速保护试验的原理。',
                mode: 'quiz',
                quizConfig: {
                    question: '不用频率发生器，改用「把超速保护设定值调低」的方法做超速保护试验，正确的做法是？',
                    options: [
                        '机组在 1500 r/min 稳定运行后，右键安保系统打开「参数设置」，把超速保护设定值改到低于 1500（如 1400 r/min）并保存：保护单元立即判定超速（无确认延时）→ 停机继电器 → 停机电磁阀 → 燃油切断停车；试验后把定值恢复 1725 r/min，再按 RESET 复位',
                        '把超速定值改高到 1800 r/min，机组自然超速后跳闸',
                        '不需要改定值，直接按 ENG. START 就会超速跳闸',
                        '改定值后机组会自动升速到定值以上，然后再跳闸',
                    ],
                    answer: 0,
                    analysis: '超速保护只比较「转速信号与设定值」。把定值调到低于机组实际转速，即可在不升速的情况下验证保护动作；超速保护无确认延时，动作后必须先把定值恢复、再按 RESET 复位锁存，机组才能重新起动。',
                },
            },
        ],
    },

    'gs-lo-press': {
        id: 'gs-lo-press', name: '3. 滑油压力低保护的功能测试',
        steps: [
            {
                msg: '第 1 步：切换到柴油发电机组安保系统界面，把手动泵的管路接入滑油压力传感器。',
                mode: 'check',
                op: [
                    {
                        type: 'page', page: 2, msg: '切换到柴油发电机组安保系统界面',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'pt-lo', msg: '手动泵出口管路接到滑油压力传感器',
                        async act() { await _sleep(900); },
                    },
                    {
                        type: 'switch', target: 'mimic', part: 'tb-pump-on', msg: '泵压模块接入，向滑油压力传感器送压力',
                        async act() { const s = _sysOf(this); await _setTool(s, 'pump', true); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'tool-pump', msg: '观察「接入」灯亮，输出 5.00 bar',
                        async act() { await _sleep(900); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && m.test.pumpOn && m.test.pumpPress > 4);
                },
            },
            {
                msg: '第 2 步：观察预润滑泵的状态，确保润滑压力正常，然后起动机组。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'mimic', part: 'lo-priming-pump', msg: '预润滑泵已自动投入（AUT），观察其运行状态',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => !!_m(x).lo.pumpPrim, 8000, 200);
                        },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'pt-lo', msg: '确保滑油压力正常（> 2.0 bar）',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).lo.press > 2.0, 12000, 200); },
                    },
                    {
                        type: 'btn', target: 'mimic', part: 'eng-start', msg: '按「ENG. START」起动机组',
                        async act() { const s = _sysOf(this); await _startEngine(s); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'engine', msg: '观察转速升至 1500 r/min',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).engine.speed > 1450, 20000, 250); },
                    },
                ],
                check() {
                    // 预润滑泵为自动方式：以「滑油压力正常 + 机组已运行」作为验收点
                    const m = _m(_sysOf(this));
                    return !!(m && m.lo.press > 2.0 && m.engine.running && m.engine.speed > 1450);
                },
            },
            {
                msg: '第 3 步：缓慢泄压到 1.5 bar 以下，观察 4 s 后低压保护停机。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'mimic', part: 'tb-pump-dec', msg: '泵压模块泄压至 1.00 bar',
                        async act() { const s = _sysOf(this); await _setPumpPress(s, 1.0); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'prot-lo-press', msg: '观察压力信号 1.00 bar 低于定值 1.5 bar',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).pressSig < 1.5, 6000, 200); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'led-lo-lp-trip', msg: '约 4 s 后「LO. LP TRIP」灯亮',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).trips.loPress, 14000, 200); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'fuel-rack', msg: '停机链动作：燃油切断，机组停车',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).shutdown.fuelCut && !_m(x).engine.running, 15000, 250); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && m.trips.loPress && m.shutdown.fuelCut && !m.engine.running && m.test.pumpPress < 1.5);
                },
            },
            {
                msg: '第 4 步：泵压恢复 5 bar，拆下手动泵管路并复位。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'mimic', part: 'tb-pump-inc', msg: '泵压模块升回 5.00 bar',
                        async act() { const s = _sysOf(this); await _setPumpPress(s, 5.0); },
                    },
                    {
                        type: 'switch', target: 'mimic', part: 'tb-pump-on', msg: '拆下手动泵管路，恢复传感器原取压',
                        async act() { const s = _sysOf(this); await _setTool(s, 'pump', false); },
                    },
                    {
                        type: 'btn', target: 'mimic', part: 'reset', msg: '按「RESET」复位跳闸锁存',
                        async act() { const s = _sysOf(this); await _resetProtection(s); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'led-lo-lp-trip', msg: '观察低压跳闸灯熄灭',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => !_m(x).trips.loPress, 8000, 200); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && !m.test.pumpOn && !_anyTrip(m));
                },
            },
            {
                msg: '第 5 步：测试题——滑油低压保护功能测试的工作原理。',
                mode: 'quiz',
                quizConfig: {
                    question: '用手动泵压模块代替滑油压力传感器做低压保护试验，其原理与操作要点是？',
                    options: [
                        '把手动泵的管路接到滑油压力传感器，由泵压模块向保护单元送入模拟压力信号；机组运行中把信号由 5 bar 缓慢泄到 1.5 bar 以下并保持，保护单元经 4 s 确认后输出停机命令；试验后拆下手动泵管路、恢复传感器原取压并 RESET 复位',
                        '泵压模块直接给滑油泵加压，使真实油压降到 1.5 bar 以下，靠机械低压开关停车',
                        '只要泵压低于 1.5 bar 就立即跳闸，不需要确认延时，也不需要复位',
                        '把泵压模块接到发电机电压回路，用电压下降模拟油压降低，动作后自动复位',
                    ],
                    answer: 0,
                    analysis: '保护单元只认压力信号，不认真实油压。把手动泵管路接到滑油压力传感器、送入模拟压力，即可在机组不停机的情况下验证低压保护；信号低于定值 1.5 bar 并经 4 s 确认延时后，停机继电器 → 停机电磁阀 → 燃油切断停车。试验结束必须拆下手动泵管路、恢复传感器原取压并 RESET 复位锁存。',
                },
            },
        ],
    },

    'gs-ht-temp': {
        id: 'gs-ht-temp', name: '4. 冷却水温高保护的功能测试',
        steps: [
            {
                msg: '第 1 步：切换到柴油发电机组安保系统界面，把 PT100 取出放入干式温度校验炉。',
                mode: 'check',
                op: [
                    {
                        type: 'page', page: 2, msg: '切换到柴油发电机组安保系统界面',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'tt-ht', msg: '从冷却水管路中取出 PT100',
                        async act() { await _sleep(900); },
                    },
                    {
                        type: 'switch', target: 'mimic', part: 'tb-oven-on', msg: 'PT100 放入校验炉炉膛，代替温度信号',
                        async act() { const s = _sysOf(this); await _setTool(s, 'oven', true); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'tool-oven', msg: '观察「接入」灯亮，炉温 25 ℃',
                        async act() { await _sleep(900); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && m.test.ovenOn);
                },
            },
            {
                msg: '第 2 步：观察预润滑泵的状态，确保润滑压力正常，然后起动机组。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'mimic', part: 'lo-priming-pump', msg: '预润滑泵已自动投入（AUT），观察其运行状态',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => !!_m(x).lo.pumpPrim, 8000, 200);
                        },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'pt-lo', msg: '确保滑油压力正常（> 2.0 bar）',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).lo.press > 2.0, 12000, 200); },
                    },
                    {
                        type: 'btn', target: 'mimic', part: 'eng-start', msg: '按「ENG. START」起动机组',
                        async act() { const s = _sysOf(this); await _startEngine(s); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'engine', msg: '观察转速升至 1500 r/min',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).engine.speed > 1450, 20000, 250); },
                    },
                ],
                check() {
                    // 预润滑泵为自动方式：以「滑油压力正常 + 机组已运行」作为验收点
                    const m = _m(_sysOf(this));
                    return !!(m && m.lo.press > 2.0 && m.engine.running && m.engine.speed > 1450);
                },
            },
            {
                msg: '第 3 步：炉温升到 100 ℃，观察 6 s 后高温保护停机。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'mimic', part: 'tb-oven-inc', msg: '校验炉升温至 100 ℃',
                        async act() { const s = _sysOf(this); await _setOven(s, 100); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'prot-ht-temp', msg: '观察温度信号 100 ℃ 高于定值 95 ℃',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).htSig > 95, 6000, 200); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'led-htfw-trip', msg: '约 6 s 后「HTFW WT TRIP」灯亮',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).trips.htTemp, 16000, 200); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'fuel-rack', msg: '停机链动作：燃油切断，机组停车',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => _m(x).shutdown.fuelCut && !_m(x).engine.running, 15000, 250); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && m.trips.htTemp && m.shutdown.fuelCut && !m.engine.running && m.test.oven >= 100);
                },
            },
            {
                msg: '第 4 步：炉温降回 45 ℃，把 PT100 装回管路并复位。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'mimic', part: 'tb-oven-dec', msg: '校验炉降温至 45 ℃',
                        async act() { const s = _sysOf(this); await _setOven(s, 45); },
                    },
                    {
                        type: 'switch', target: 'mimic', part: 'tb-oven-on', msg: '把 PT100 装回冷却水管路',
                        async act() { const s = _sysOf(this); await _setTool(s, 'oven', false); },
                    },
                    {
                        type: 'btn', target: 'mimic', part: 'reset', msg: '按「RESET」复位跳闸锁存',
                        async act() { const s = _sysOf(this); await _resetProtection(s); },
                    },
                    {
                        type: 'observe', target: 'mimic', part: 'led-htfw-trip', msg: '观察高温跳闸灯熄灭',
                        async act() { const s = _sysOf(this); await _waitFor(s, x => !_m(x).trips.htTemp, 8000, 200); },
                    },
                ],
                check() {
                    const m = _m(_sysOf(this));
                    return !!(m && !m.test.ovenOn && !_anyTrip(m));
                },
            },
            {
                msg: '第 5 步：测试题——冷却水高温保护功能测试的工作原理。',
                mode: 'quiz',
                quizConfig: {
                    question: '把 PT100 放入干式温度校验炉（或改接电阻箱）做冷却水高温保护试验，正确的是？',
                    options: [
                        '把 PT100 从冷却水管路中取出、放入干式温度校验炉（或改接电阻箱），使保护单元收到模拟温度信号；机组运行中把信号升到 95 ℃ 以上并保持，保护单元经 6 s 确认后输出停机命令；试验后降温、把 PT100 装回管路并 RESET 复位',
                        '校验炉直接加热冷却水，使真实水温升到 95 ℃ 以上，靠温度开关停车',
                        '只要温度超过 95 ℃ 就立即跳闸，无确认延时，且动作后自动复位',
                        '把校验炉接到高温淡水泵电源上，用泵过载模拟水温高，动作后无需复位',
                    ],
                    answer: 0,
                    analysis: '保护单元只认 PT100 的电阻（温度）信号，不认真实水温。把 PT100 从管路中取出、放入校验炉送入模拟温度，即可在机组不升温的情况下验证高温保护；信号高于定值 95 ℃ 并经 6 s 确认延时后，停机继电器 → 停机电磁阀 → 燃油切断停车。试验结束必须降温、把 PT100 装回冷却水管路并 RESET 复位锁存。',
                },
            },
        ],
    },
};

export const PROJECT_PAGES = [
    { id: 0, name: '索引', type: 'index' },
    {
        id: 1, name: '副机起动和调速系统的功能测试', comps: ['startmimic'],
        desc: '机旁控制面板 + 发电机遥控操作 + 机组模型 / 起动联锁（8 输入与门）/ 起动时序与趋势 / 燃油与调速系统。'
            + '验证 8 个起动条件、起动执行链（电磁阀→主起动阀→空气分配器→各缸）、起动时序 9 个阶段与电子调速器。',
    },
    {
        id: 2, name: '副机安全保护系统的功能测试', comps: ['mimic'],
        desc: '机旁控制面板 + 安保测试工具箱 + 机组模型 / 安全保护模块（超速、滑油低压、冷却水高温）/ 滑油系统 / 高温淡水系统。'
            + '用频率发生器、手动泵压模块、电阻箱、校验炉验证三路保护定值与停机链。',
    },
];