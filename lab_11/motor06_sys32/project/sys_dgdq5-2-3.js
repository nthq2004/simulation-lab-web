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
 *
 *  故障设置（FAULT_CONFIGS，4 项，均作用于页 1 起动和调速系统）：
 *    ① 燃油滤器脏堵：燃油入口压力降到约 3.6 bar（< 6 bar）
 *       → 联锁「燃油压力正常」不满足（不能起动）；起动中压力掉下来 → 判「燃油压力不足，不能发火」
 *    ② 起动电磁阀回路断线：电磁阀不得电 → 主起动阀打不开、曲轴不转 → 直接启动失败（不重起）
 *    ③ 主起动阀阀后管路泄漏：曲轴只到约 95 r/min（停留在「曲轴转动」）→ 起动超时 → 直接起动失败（不重起）
 *    ④ 调速器故障：发火后喷油量失控、转速回落 → 自动重起，连续起动 3 次后输出起动失败信号
 *  「起动次数 n/3」与「失败原因」显示在「起动时序与监控」模块标题行右侧。
 *
 *  操作流程（PROJECT_WORKFLOWS，均针对页 1）：
 *    1. gs-interlock     起动联锁条件不满足引起无法起动的判断（燃油滤器脏堵 → 联锁挡住，按起动无反应）
 *    2. gs-start-solenoid 起动电磁阀回路断线引起无法起动的判断（指令已发、空气系统不动作）
 *    3. gs-air-leak      主起动阀阀后管路泄漏引起无法起动的判断（停在曲轴转速、起动超时，只起动 1 次）
 *    4. gs-governor      调速器故障引起起动失败的判断（发火后转速回落，连续起动 3 次后失败）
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

/** 模拟真实点击组件的可点击部件（触发组件自身的点击处理逻辑） */
function _firePartClick(comp, partId) {
    if (!comp) return false;
    try {
        const node = comp.getClickablePartNode && comp.getClickablePartNode(partId);
        if (node && typeof node.fire === 'function') { node.fire('click'); return true; }
    } catch (e) { /* ignore */ }
    return false;
}

/** 条件轮询等待（不写死 sleep 猜时间） */
async function _waitFor(sys, cond, timeoutMs = 60000, intervalMs = 250) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
        try { if (cond(sys)) return true; } catch (e) { /* ignore */ }
        await _sleep(intervalMs);
    }
    try { return !!cond(sys); } catch (e) { return false; }
}

/** 页 1 复位到冷态备用：停在停车状态、控制方式机旁、8 个联锁条件全部满足、清除全部故障 */
function _resetStartRig(sys) {
    const s = _startSolver(sys);
    if (!s) return;
    s.resetAll();                                   // 冷态（保留故障设置）
    Object.keys(s.m.faults).forEach(k => { s.m.faults[k] = false; });   // 清掉残留故障
    s.m.gov.fault = false;
    s.m.mode = 'LOCAL';
    s.m.turningGear = false;
    s.m.blockHandle = false;
    s.m.safetyReset = true;
    s.m.air.press = s.m.air.max;
    s.m.fuel.pump = true;
    s.m.fuel.quickClose = false;
    s.m.fuel.punctureAir = false;
    s.m.fuel.press = s.m.fuel.pressSet;
    s.m.engine.speed = 0;
    s.m.engine.running = false;
    s.m.engine.cranking = false;
    s.m.engine.startFail = false;
    s.m.retryPending = false;
    s.m.failMsg = '';
    s.m.failShort = '';
}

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
// 故障配置（走「故障设置」界面，均作用于页 1 起动和调速系统）
// ═══════════════════════════════════════════════════════════════

/** 页 1（起动和调速）的故障：注入 / 修复都作用在 sys.gensetStartSolver */
function _mkStartFault(id, name, system, key) {
    return {
        id, name, system,
        check() { const s = _startSolver(window.sys); return !!(s && s.m.faults[key]); },
        trigger() { const s = _startSolver(window.sys); if (s) s.setFault(key, true); },
        repair() { const s = _startSolver(window.sys); if (s) s.setFault(key, false); },
    };
}

export const FAULT_CONFIGS = {
    // ── 页 1：起动和调速系统的功能测试 ──
    'fuel-filter-clog': _mkStartFault('fuel-filter-clog',
        '燃油滤器脏堵（燃油入口压力不足，压力降到约 3.6 bar）', '燃油系统', 'fuelFilter'),
    'start-solenoid-open': _mkStartFault('start-solenoid-open',
        '起动电磁阀回路断线（起动空气不投入，曲轴不转动）', '起动系统', 'solenoidOpen'),
    'main-valve-leak': _mkStartFault('main-valve-leak',
        '主起动阀阀后管路泄漏（转速达不到发火转速，起动超时直接失败）', '起动系统', 'airLeak'),
    'governor-fault': _mkStartFault('governor-fault',
        '调速器故障（发火后转速回落，连续起动 3 次后失败）', '调速系统', 'gov'),
};

// ═══════════════════════════════════════════════════════════════
// 工作流
// ═══════════════════════════════════════════════════════════════

export const PROJECT_WORKFLOWS = {

    'gs-interlock': {
        id: 'gs-interlock', name: '1. 起动联锁条件不满足引起无法起动的判断',
        steps: [
            {
                msg: '第 1 步：设置故障——燃油滤器脏堵。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '复位机组到冷态备用（机旁控制、联锁全满足）',
                        async act() { const s = _sysOf(this); _resetStartRig(s); await _sleep(600); },
                    },
                    {
                        type: 'fault', fault: 'fuel-filter-clog', msg: '勾选「燃油滤器脏堵」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'fuel-press', msg: '燃油入口压力下降（约 0.36 MPa）',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => _sm(x) && _sm(x).fuel.press < 4.0, 20000, 200);
                        },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    // 本轮必须真正注入过故障（faultAt 在本轮流程开始后被置位），避免沿用上一轮的状态
                    return !!(m && m.faults.fuelFilter && m.fuel.press < 4.0 && m.faultAt >= 0);
                },
            },
            {
                msg: '第 2 步：准备起动灯不亮，按「起动」无反应。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'led-ready', msg: '观察机旁「准备起动」灯不亮',
                        async act() { await _sleep(1200); },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'eng-start');
                            await _sleep(900);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'seq-monitor', msg: '机组无反应：不进入起动流程',
                        async act() { await _sleep(1200); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    // 联锁未满足 → 按下起动被闭锁：不起动、不进流程、**无起动失败信号**；
                    // 必须在本轮（注入故障之后）真的按过起动按钮，否则演练/评估模式不能算完成
                    const pressed = m.faultAt >= 0 && comp.partClickedAt('eng-start') >= m.faultAt;
                    return !m.condOk && !m.engine.cranking && !m.engine.running && !m.engine.startFail
                        && m.blockedTries >= 1 && pressed;
                },
            },
            {
                msg: '第 3 步：逐项检查联锁条件，确认燃油压力低。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'cond-turningGear', msg: '盘车机构：脱开，满足',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'cond-turningGear'); await _sleep(700); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'cond-blockHandle', msg: '停机手柄：WORK 位，满足',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'cond-blockHandle'); await _sleep(700); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'cond-safety', msg: '安保已复位，满足',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'cond-safety'); await _sleep(700); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'cond-airPress', msg: '起动空气压力正常，满足',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'cond-airPress'); await _sleep(700); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'cond-loPress', msg: '滑油压力正常，满足',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'cond-loPress'); await _sleep(700); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'cond-fuelPress', msg: '燃油压力：红灯不满足（最后确认）',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'cond-fuelPress'); await _sleep(900); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'fuel-press', msg: '点击燃油压力标签：0.36 MPa < 0.60 MPa',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'fuel-press'); await _sleep(900); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    const conds = s.conditions();
                    const fuel = conds.find(c => c.key === 'fuelPress');
                    const othersOk = conds.every(c => c.key === 'fuelPress' || c.ok);
                    // 确认压力低必须在"注入燃油滤器脏堵之后"点过「燃油压力标签」（不是燃油日用柜），
                    // 用点击时刻判定，避免上一次的点击残留让本步被跳过
                    const looked = m.faultAt >= 0 && comp.partClickedAt('fuel-press') >= m.faultAt;
                    return !!(fuel && !fuel.ok && othersOk && looked);
                },
            },
            {
                msg: '第 4 步：复位燃油滤器脏堵，起动机组。',
                mode: 'check',
                op: [
                    {
                        type: 'fault', fault: 'fuel-filter-clog', repair: true, msg: '取消勾选「燃油滤器脏堵」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'led-ready', msg: '燃油压力恢复，「准备起动」灯亮',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && mm.fuel.press >= mm.fuel.minPress && _startSolver(x).readyForStart();
                            }, 20000, 200);
                        },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'eng-start'); await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '观察机组起动并升至 1500 r/min',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && mm.engine.running && mm.engine.speed > 1450;
                            }, 80000, 250);
                        },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    return !!(m && !m.faults.fuelFilter && m.engine.running && m.engine.speed > 1450);
                },
            },
        ],
    },

    'gs-start-solenoid': {
        id: 'gs-start-solenoid', name: '2. 起动电磁阀回路断线引起无法起动的判断',
        steps: [
            {
                msg: '第 1 步：设置故障——起动电磁阀回路断线。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '复位机组到冷态备用（机旁控制、联锁全满足）',
                        async act() { const s = _sysOf(this); _resetStartRig(s); await _sleep(600); },
                    },
                    {
                        type: 'fault', fault: 'start-solenoid-open', msg: '勾选「起动电磁阀回路断线」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'cond-fuelPress', msg: '联锁条件不受影响（8 项仍全部满足）',
                        async act() { await _sleep(1000); },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    return !!(m && m.faults.solenoidOpen && m.condOk && m.faultAt >= 0);
                },
            },
            {
                msg: '第 2 步：准备起动灯亮，按「起动」后起动失败。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'led-ready', msg: '观察机旁「准备起动」灯亮（联锁满足）',
                        async act() { await _sleep(1200); },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'eng-start');
                            await _sleep(700);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'led-start-fail', msg: '观察「起动失败」灯亮、机组没有正常起动',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => _sm(x) && _sm(x).engine.startFail, 15000, 200);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    // 本轮的起动按压必须在注入故障之后，且失败发生在这次按压之后
                    const pressAt = comp.partClickedAt('eng-start');
                    return !!(m.faults.solenoidOpen && m.engine.startFail && !m.engine.running
                        && m.startAttempt === 1 && /起动电磁阀回路断线/.test(m.failMsg || '')
                        && m.faultAt >= 0 && pressAt >= m.faultAt && m.failAt >= pressAt);
                },
            },
            {
                msg: '第 3 步：定位到起动电磁阀——指令已发、空气系统不动作。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '再按一次「起动」，盯住执行链',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'eng-start');
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'start-cmd', msg: '起动指令已发出（指令灯亮）',
                        async act() { await _sleep(800); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'air-bottle', msg: '起动空气瓶压力正常，气源没问题',
                        async act() { await _sleep(900); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'exec-main-valve', msg: '主起动阀不动作，压缩空气没进来',
                        async act() { await _sleep(1000); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'exec-solenoid', msg: '定位到起动电磁阀：灯变红（回路断线）',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'exec-solenoid');
                            await _sleep(900);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    // 联锁全满足（不是联锁问题）+ 起动流程已进入并失败 + 电磁阀/主起动阀都不动作
                    // 定位动作必须发生在"输出起动失败之后"（用点击时刻判定，防止被跳过）
                    const located = m.failAt >= 0 && comp.partClickedAt('exec-solenoid') >= m.failAt;
                    return !!(m.condOk && m.engine.startFail && !m.engine.running
                        && m.startAttempt === 1
                        && /起动电磁阀回路断线/.test(m.failMsg || '')
                        && !m.exec.solenoid && !m.exec.mainValve
                        && located);
                },
            },
            {
                msg: '第 4 步：复位起动电磁阀回路断线，起动机组。',
                mode: 'check',
                op: [
                    {
                        type: 'fault', fault: 'start-solenoid-open', repair: true, msg: '取消勾选「起动电磁阀回路断线」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'reset', msg: '按「复位」清除起动失败',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'reset');
                            await _sleep(700);
                        },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'eng-start'); await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '观察机组起动并升至 1500 r/min',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && mm.engine.running && mm.engine.speed > 1450;
                            }, 80000, 250);
                        },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    return !!(m && !m.faults.solenoidOpen && !m.engine.startFail
                        && m.engine.running && m.engine.speed > 1450);
                },
            },
        ],
    },

    'gs-air-leak': {
        id: 'gs-air-leak', name: '3. 主起动阀阀后管路泄漏引起无法起动的判断',
        steps: [
            {
                msg: '第 1 步：设置故障——主起动阀阀后管路泄漏。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '复位机组到冷态备用（机旁控制、联锁全满足）',
                        async act() { const s = _sysOf(this); _resetStartRig(s); await _sleep(600); },
                    },
                    {
                        type: 'fault', fault: 'main-valve-leak', msg: '勾选「主起动阀阀后管路泄漏」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'led-ready', msg: '联锁条件不受影响，「准备起动」灯亮',
                        async act() { await _sleep(1000); },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    return !!(m && m.faults.airLeak && m.condOk && m.faultAt >= 0);
                },
            },
            {
                msg: '第 2 步：点击起动按钮，能转车，但只到曲轴转速、不上发火转速。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'led-ready', msg: '「准备起动」灯亮，按起动条件已具备',
                        async act() { await _sleep(1000); },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'eng-start');
                            await _sleep(600);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'seq-monitor', msg: '「曲轴转动」灯亮，转速停在约 95 r/min',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && mm.engine.cranking && mm.engine.speed > 60;
                            }, 20000, 200);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'speed-gear', msg: '转速低于发火转速 120，「燃油投入」不动作',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && mm.seq === 'CRANK' && mm.fuelPhase === 0;
                            }, 12000, 200);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    const pressAt = comp.partClickedAt('eng-start');
                    const pressedNow = m.faultAt >= 0 && pressAt >= m.faultAt;   // 本轮注入故障后按过起动
                    const live = pressedNow && m.engine.cranking && m.seq === 'CRANK'
                        && m.engine.speed > 30 && m.fuelPhase === 0;
                    const done = pressedNow && m.engine.startFail && m.failAt >= pressAt
                        && /阀后管路泄漏/.test(m.failMsg || '');
                    return !!(m.faults.airLeak && (live || done));
                },
            },
            {
                msg: '第 3 步：定位到主起动阀——执行链正常但起动空气流失。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '再按一次「起动」，盯住执行链',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'eng-start');
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'exec-solenoid', msg: '起动电磁阀得电：第 1 级正常',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'exec-solenoid'); await _sleep(800); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'exec-main-valve', msg: '主起动阀已打开：第 2 级正常',
                        async act() { await _sleep(900); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'exec-distributor', msg: '空气分配器已投入：第 3 级正常',
                        async act() { await _sleep(900); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '曲轴只到约 95 r/min：起动空气大量流失',
                        async act() { await _sleep(900); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'seq-monitor', msg: '起动超时：只起动 1 次即输出起动失败',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => _sm(x) && _sm(x).engine.startFail, 30000, 200);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'exec-main-valve', msg: '定位：主起动阀之后泄漏（起动时已打开）',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'exec-main-valve'); await _sleep(900); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    // 定位必须在「起动联锁和执行」模块的主起动阀上、且在"输出起动失败之后"确认
                    const located = m.failAt >= 0 && comp.partClickedAt('exec-main-valve') >= m.failAt;
                    return !!(m.faults.airLeak && m.condOk && m.engine.startFail && !m.engine.running
                        && m.startAttempt === 1                        // 阀后泄漏不产生 3 次起动
                        && /阀后管路泄漏/.test(m.failMsg || '')
                        && located);
                },
            },
            {
                msg: '第 4 步：复位主起动阀阀后管路泄漏，起动机组。',
                mode: 'check',
                op: [
                    {
                        type: 'fault', fault: 'main-valve-leak', repair: true, msg: '取消勾选「主起动阀阀后管路泄漏」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'reset', msg: '按「复位」清除起动失败',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'reset');
                            await _sleep(700);
                        },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'eng-start'); await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '观察机组起动并升至 1500 r/min',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && mm.engine.running && mm.engine.speed > 1450;
                            }, 80000, 250);
                        },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    return !!(m && !m.faults.airLeak && !m.engine.startFail
                        && m.engine.running && m.engine.speed > 1450);
                },
            },
        ],
    },

    'gs-governor': {
        id: 'gs-governor', name: '4. 调速器故障引起起动失败的判断',
        steps: [
            {
                msg: '第 1 步：设置故障——调速器故障。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '复位机组到冷态备用（机旁控制、联锁全满足）',
                        async act() { const s = _sysOf(this); _resetStartRig(s); await _sleep(600); },
                    },
                    {
                        type: 'fault', fault: 'governor-fault', msg: '勾选「调速器故障」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'led-ready', msg: '联锁条件不受影响，「准备起动」灯亮',
                        async act() { await _sleep(1000); },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    return !!(m && m.faults.gov && m.gov.fault && m.condOk && m.faultAt >= 0);
                },
            },
            {
                msg: '第 2 步：点击起动按钮，柴油机发火后喷油量上不去，转速又回落。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'led-ready', msg: '「准备起动」灯亮，按起动条件已具备',
                        async act() { await _sleep(1000); },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'eng-start');
                            await _sleep(600);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'seq-monitor', msg: '转速升到发火转速，「燃油投入」灯亮',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => _sm(x) && _sm(x).fuelPhase >= 1, 25000, 200);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'fuel-bar', msg: '喷油量回到 0 %，转速跟着回落',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => _sm(x) && _sm(x).engine.speed < 100, 15000, 200);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'led-start-fail', msg: '起动失败，机组自动重新起动',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && /调速器故障/.test(mm.failMsg || '');
                            }, 25000, 200);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    const pressAt = comp.partClickedAt('eng-start');
                    const pressedNow = m.faultAt >= 0 && pressAt >= m.faultAt;   // 本轮注入故障后按过起动
                    return !!(pressedNow && m.faults.gov && /调速器故障/.test(m.failMsg || '')
                        && (m.retryPending || m.startAttempt >= 2 || m.engine.startFail));
                },
            },
            {
                msg: '第 3 步：等待连续起动 3 次后输出起动失败信号，定位到调速器后的执行器。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'startmimic', part: 'seq-monitor', msg: '观察起动次数由 2/3 到 3/3（连续起动 3 次）',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => _sm(x) && _sm(x).startAttempt >= 3, 60000, 250);
                        },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'fuel-bar', msg: '每次起动喷油量都是 0 %：调速器不供油',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'fuel-bar'); await _sleep(800); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'actuator', msg: '定位：执行器受调速器控制，油门拉杆失控回零',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'actuator'); await _sleep(800); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'led-start-fail', msg: '3 次都失败后「起动失败」灯亮，输出失败信号',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => _sm(x) && _sm(x).engine.startFail, 30000, 200);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const s = _startSolver(sys);
                    const m = s && s.m;
                    const comp = _sc(sys);
                    if (!m || !comp) return false;
                    // 3 次起动都失败后才输出失败信号；定位动作必须在"最后一次起动失败之后"点过执行器
                    const located = m.failAt >= 0 && comp.partClickedAt('actuator') >= m.failAt;
                    return !!(m.faults.gov && m.engine.startFail && !m.engine.running
                        && m.startAttempt === 3
                        && /调速器故障/.test(m.failMsg || '')
                        && located);
                },
            },
            {
                msg: '第 4 步：复位调速器故障，起动机组。',
                mode: 'check',
                op: [
                    {
                        type: 'fault', fault: 'governor-fault', repair: true, msg: '取消勾选「调速器故障」并应用设置',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'reset', msg: '按「复位」清除起动失败',
                        async act() {
                            const s = _sysOf(this);
                            _firePartClick(_sc(s), 'reset');
                            await _sleep(700);
                        },
                    },
                    {
                        type: 'btn', target: 'startmimic', part: 'eng-start', msg: '按「起动」按钮',
                        async act() { const s = _sysOf(this); _firePartClick(_sc(s), 'eng-start'); await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'startmimic', part: 'engine', msg: '观察机组起动并升至 1500 r/min',
                        async act() {
                            const s = _sysOf(this);
                            await _waitFor(s, x => {
                                const mm = _sm(x);
                                return mm && mm.engine.running && mm.engine.speed > 1450;
                            }, 80000, 250);
                        },
                    },
                ],
                check() {
                    const s = _startSolver(_sysOf(this));
                    const m = s && s.m;
                    return !!(m && !m.faults.gov && !m.gov.fault && !m.engine.startFail
                        && m.engine.running && m.engine.speed > 1450);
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