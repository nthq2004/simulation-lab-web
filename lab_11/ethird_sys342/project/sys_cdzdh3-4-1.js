// ═══════════════════════════════════════════════════════════════
// 项目 7.1.1 —— 温度传感器的校对（干式电阻炉 + 标准铂电阻温度计 + 过程校验仪）
//
// 组成（单页工程，全部元件同屏）：
//   furnace    干式电阻炉（温度校准炉）：电源开关、设定输入框（回车生效）、
//              设定 + / - 按钮（每次 ±1℃）、炉膛温度 LCD、两个插槽
//   pt         实物 PT100 铂电阻（三线制：L 红 / T 蓝 / R 蓝，T-R 端内短接）；
//              本工程启用随机测量误差：阻值随机叠加 0.1%~0.3% 的误差
//   stdpt      标准铂电阻温度计（探头与 PT100 相同，上部 3 根线接数字液晶显示屏，
//              精确显示炉温，用作校对基准）
//   cali       过程校验仪（打 MEASURE 面板的 RTD 档，测 PT100 的阻值并换算成温度）
//   ttrans / multimeter 等其它元件保留在画面中（默认隐藏/不使用）
//
// 校对流程（唯一流程，4 个校准点：40 / 60 / 80 / 100 ℃）：
//   pt100-calibration「1. 用标准铂电阻温度计校对 PT100」
//     ① 取出探头、PT100 插入插槽 1、标准铂电阻温度计插入插槽 2
//     ② 调出过程校验仪，打到 RTD（Pt100）测量档
//     ③ PT100 的 L 接校验仪 V·Ω·RTD 端，R 接 COM 端
//     ④ 40℃ 点：输入 40 回车生效、通电，校验仪读数与标准温度计比对
//     ⑤ 60℃ 点  ⑥ 80℃ 点  ⑦ 100℃ 点
//     ⑧ quiz：校对结论（PT100 示值略高于标准值，存在 +0.1%~0.3% 测量误差）
//
// 自动演示范式（见全局 AGENTS.md「最新范式」）：
//   · 每个 op 自带 act()：箭头指向目标 → 立即执行 → 停留观察
//   · 接线箭头指向端口（op.ports），操作箭头指向子部件（op.part）
//   · 接线 ≤8 根一律动画接线（addConnectionAnimated），逐根 await
//   · 仪表一律走「选择仪表」界面（type:'instrument'）
//   · 按钮/开关一律模拟真实点击（getClickablePartNode().fire('click')）
//   · 等待一律条件轮询 _waitFor，不写死 sleep 猜时间
//   · 单页工程：不导出 PROJECT_PAGES，工作流不写 page op
// ═══════════════════════════════════════════════════════════════

import { DryResistanceFurnace } from '../components/DryResistanceFurnace.js';
import { RealPT100 } from '../components/RealPT100.js';
import { StdPlatinumThermometer } from '../components/StdPlatinumThermometer.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { TempTransmitter } from '../components/TempTransmitter.js';
import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

// ═══════════════════════════════════════════════════════════════
// 一、故障设置（按需求已删除，保留空对象）
// ═══════════════════════════════════════════════════════════════

export const FAULT_CONFIGS = {};

// ═══════════════════════════════════════════════════════════════
// 二、通用辅助（模拟真实交互 + 条件轮询，不直改内部字段）
// ═══════════════════════════════════════════════════════════════

const _sleep = (ms) => new Promise(r => setTimeout(r, ms));
const _sysOf = (ctx) => (ctx && ctx.sys) ? ctx.sys : window.sys;
const _comp = (sys, id) => (sys && sys.comps) ? sys.comps[id] : null;

const _furnace = (ctx) => _comp(_sysOf(ctx), 'furnace');
const _pt = (ctx) => _comp(_sysOf(ctx), 'pt');
const _std = (ctx) => _comp(_sysOf(ctx), 'stdpt');
const _cali = (ctx) => _comp(_sysOf(ctx), 'cali');

/** 条件轮询等待（不写死 sleep 猜时间） */
async function _waitFor(sys, cond, timeout = 10000, interval = 120) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
        try { if (cond(sys)) return true; } catch (e) { /* ignore */ }
        await _sleep(interval);
    }
    try { return !!cond(sys); } catch (e) { return false; }
}

/** 等炉膛温度满足条件 */
async function _waitFurnaceTemp(ctx, cond, timeout = 30000) {
    const sys = _sysOf(ctx);
    return _waitFor(sys, s => {
        const f = _comp(s, 'furnace');
        return !!f && cond(f.currentTemp, f);
    }, timeout, 200);
}

/** 触发部件命中节点的真实事件（执行组件自身的点击处理逻辑） */
function _firePart(comp, partId, evt = 'click') {
    if (!comp || typeof comp.getClickablePartNode !== 'function') return false;
    const node = comp.getClickablePartNode(partId);
    if (!node) return false;
    try { node.fire(evt, { evt: { cancelBubble: false } }); } catch (e) { return false; }
    return true;
}

/** 无向判断两端口是否已接线 */
function _wired(sys, a, b) {
    return !!(sys && Array.isArray(sys.conns) && sys.conns.some(c =>
        c && c.type === 'wire' && ((c.from === a && c.to === b) || (c.from === b && c.to === a))));
}

/** 动画接一根导线（≤8 根一律逐根动画，约 3s/根；已接则跳过） */
async function _wire(ctx, from, to) {
    const sys = _sysOf(ctx);
    if (!sys || _wired(sys, from, to)) return true;
    await sys.connMgr.addConnectionAnimated({ from, to, type: 'wire' });
    await _sleep(200);
    return true;
}

/** 拆掉一根导线（就地删除，保持 conns 引用不变） */
function _unwire(ctx, from, to) {
    const sys = _sysOf(ctx);
    if (!sys || !Array.isArray(sys.conns)) return;
    for (let i = sys.conns.length - 1; i >= 0; i--) {
        const c = sys.conns[i];
        if (!c || c.type !== 'wire') continue;
        if ((c.from === from && c.to === to) || (c.from === to && c.to === from)) sys.conns.splice(i, 1);
    }
    if (sys.redrawAll) sys.redrawAll();
}

/** 逐帧把组件移动到目标位置（模拟"拿起探头 → 插入插槽"的拖动过程） */
async function _animMoveTo(sys, comp, tx, ty, steps = 22, delay = 28) {
    const x0 = comp.group.x(), y0 = comp.group.y();
    if (Math.abs(tx - x0) < 1 && Math.abs(ty - y0) < 1) return;
    for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        comp.group.position({ x: x0 + (tx - x0) * k, y: y0 + (ty - y0) * k });
        if (sys && sys.redrawAll) sys.redrawAll();
        await _sleep(delay);
    }
}

/** 探头是否插在电阻炉任一插槽内 */
function _probeInSlot(sys, compId) {
    const c = _comp(sys, compId), f = _comp(sys, 'furnace');
    if (!c || !f || !c.probe || typeof f.getSlotRects !== 'function') return false;
    const p = c.probe.getClientRect();
    return f.getSlotRects().some(r => !(
        p.x > r.x + r.width || p.x + p.width < r.x ||
        p.y > r.y + r.height || p.y + p.height < r.y
    ));
}

/** 探头是否插在指定编号的插槽（0=插槽1，1=插槽2） */
function _probeInSlotIndex(sys, compId, idx) {
    const c = _comp(sys, compId), f = _comp(sys, 'furnace');
    if (!c || !f || !c.probe || typeof f.getSlotRects !== 'function') return false;
    const r = f.getSlotRects()[idx];
    if (!r) return false;
    const p = c.probe.getClientRect();
    return !(p.x > r.x + r.width || p.x + p.width < r.x || p.y > r.y + r.height || p.y + p.height < r.y);
}

/** 把探头插入电阻炉指定插槽（按探头当前画面中心 → 插槽中心平移） */
async function _insertProbe(ctx, compId, slotIdx = 0) {
    const sys = _sysOf(ctx);
    const c = _comp(sys, compId), f = _comp(sys, 'furnace');
    if (!c || !f || !c.probe || typeof f.getSlotCenter !== 'function') return false;
    if (_probeInSlotIndex(sys, compId, slotIdx)) return true;
    if (c._homeX === undefined) { c._homeX = c.group.x(); c._homeY = c.group.y(); }
    const pr = c.probe.getClientRect();
    const target = f.getSlotCenter(slotIdx);
    const dx = target.x - (pr.x + pr.width / 2);
    const dy = target.y - (pr.y + pr.height / 2);
    await _animMoveTo(sys, c, c.group.x() + dx, c.group.y() + dy);
    return _probeInSlotIndex(sys, compId, slotIdx);
}

/** 把探头移回原位（取出插槽） */
async function _probeHome(ctx, compId) {
    const sys = _sysOf(ctx);
    const c = _comp(sys, compId);
    if (!c || c._homeX === undefined) return;
    await _animMoveTo(sys, c, c._homeX, c._homeY);
}

/** 通过「设定输入框」设置温度：点击输入框 → 键入数值 → 回车生效 */
async function _setTargetViaInput(ctx, want) {
    const f = _furnace(ctx);
    if (!f) return false;
    _firePart(f, 'set-input');
    await _sleep(300);
    const inp = document.getElementById('furnace_set_input');
    if (inp) {
        inp.value = String(want);
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
        await _sleep(300);
    }
    if (Math.abs(f.targetTemp - want) > 0.05 && typeof f.setTargetTemp === 'function') {
        console.warn('[设定温度] 输入框回车未生效，回退公开方法 setTargetTemp');
        f.setTargetTemp(want);
        await _sleep(150);
    }
    return Math.abs(f.targetTemp - want) < 0.05;
}

/** 打开电阻炉电源开关 */
async function _powerOn(ctx) {
    const f = _furnace(ctx);
    if (!f) return false;
    for (let i = 0; i < 3 && !f.isOn; i++) {
        _firePart(f, 'power');
        await _sleep(300);
    }
    return !!f.isOn;
}

/** 关闭电阻炉电源开关 */
async function _powerOff(ctx) {
    const f = _furnace(ctx);
    if (!f || !f.isOn) return;
    _firePart(f, 'power');
    await _sleep(250);
}

/** 调出过程校验仪并打到测量面板的 RTD 档（模拟按下 MEAS/SOURCE、RTD 按键） */
async function _caliToRTD(ctx) {
    const sys = _sysOf(ctx), c = _cali(ctx);
    if (!c) return false;
    if (!(c.group && c.group.visible()) && sys.toggleInstrumentVisibility) {
        sys.toggleInstrumentVisibility('cali', true);
        await _sleep(300);
    }
    for (let i = 0; i < 3 && c.activePanel !== 'MEASURE'; i++) {
        _firePart(c, 'meas-source');
        await _sleep(300);
    }
    for (let i = 0; i < 3 && c.measureMode !== 'MEAS_RTD'; i++) {
        _firePart(c, 'rtd');
        await _sleep(350);
    }
    if (c.measureMode !== 'MEAS_RTD') {
        console.warn('[过程校验仪] RTD 按键未生效，回退内部方法');
        c._handleButtonAction('RTD');
        await _sleep(200);
    }
    return c.activePanel === 'MEASURE' && c.measureMode === 'MEAS_RTD';
}

/** 流程开始前复位：探头取出、电阻炉断电回到 20℃、拆掉校验仪接线、重新随机误差 */
async function _resetRig(ctx) {
    await _probeHome(ctx, 'pt');
    await _probeHome(ctx, 'stdpt');
    const f = _furnace(ctx);
    if (f) {
        if (f.closeSetInput) f.closeSetInput();
        if (typeof f.setPower === 'function') f.setPower(false);
        if (typeof f.setTargetTemp === 'function') f.setTargetTemp(20);
        if (typeof f.setCurrentTemp === 'function') f.setCurrentTemp(20);
    }
    const pt = _pt(ctx);
    if (pt && typeof pt.rerollError === 'function') pt.rerollError();
    _unwire(ctx, 'pt_wire_l', 'cali_wire_src_v');
    _unwire(ctx, 'pt_wire_r', 'cali_wire_src_com');
    await _sleep(300);
}

/** 一根导线的交接 op：箭头指向两端端口，动作为动画接线 */
function _opWire(from, to, msg) {
    return {
        type: 'observe', ports: [from, to], msg,
        async act() { await _wire(this, from, to); },
    };
}

/** 某温度校准点的 check() 公共判据 */
function _pointCheck(ctx, T) {
    const sys = _sysOf(ctx), f = _furnace(ctx), c = _cali(ctx), sd = _std(ctx), pt = _pt(ctx);
    if (!pt || !sd || !c || !f) return false;
    const cv = Number(c.getMeasureValue ? c.getMeasureValue() : NaN);
    return _probeInSlot(sys, 'pt') && _probeInSlot(sys, 'stdpt')
        && f.isOn && Math.abs(f.targetTemp - T) < 0.1 && Math.abs(f.currentTemp - T) < 0.6
        && Math.abs(sd.temp - T) < 0.5
        && c.group && c.group.visible()
        && c.activePanel === 'MEASURE' && c.measureMode === 'MEAS_RTD'
        && Number.isFinite(cv) && Math.abs(cv - pt.getMeasuredTemp()) < 0.5
        && Math.abs(cv - T) > 0.15;   // 存在随机测量误差：读数偏离标准值
}

/** 某一温度校准点的步骤（40/60/80/100 ℃） */
function _pointStep(idx, T, firstPoint) {
    const ops = [];
    if (firstPoint) {
        ops.push({
            type: 'switch', target: 'furnace', part: 'power',
            msg: '确认电阻炉电源已打开',
            async act() { if (!_furnace(this).isOn) await _powerOn(this); },
        });
    }
    ops.push(
        {
            type: 'btn', target: 'furnace', part: 'set-input',
            msg: `设定输入框输入 ${T}，回车生效`,
            async act() { await _setTargetViaInput(this, T); },
        },
        {
            type: 'observe', target: 'furnace', part: 'lcd',
            msg: `炉膛温度升到 ${T}℃`,
            async act() { await _waitFurnaceTemp(this, t => Math.abs(t - T) < 0.6, 30000); },
        },
        {
            type: 'observe', target: 'stdpt', part: 'display',
            msg: `标准铂电阻温度计显示 ${T}.00℃`,
            async act() {
                await _waitFor(_sysOf(this), s => !!_std(s) && Math.abs(_std(s).temp - T) < 0.3, 8000, 200);
                await _sleep(500);
            },
        },
        {
            type: 'observe', target: 'cali', part: 'lcd',
            msg: `读校验仪 RTD 示值，与标准值 ${T}℃ 比较（存在测量误差）`,
            async act() {
                const sys = _sysOf(this);
                await _waitFor(sys, s => {
                    const c = _comp(s, 'cali'), pt = _comp(s, 'pt');
                    if (!c || !pt) return false;
                    const cv = Number(c.getMeasureValue ? c.getMeasureValue() : NaN);
                    return Number.isFinite(cv) && Math.abs(cv - pt.getMeasuredTemp()) < 0.5;
                }, 8000, 200);
                await _sleep(1200);
            },
        },
    );
    return {
        msg: `第 ${idx} 步：校对 ${T}℃ 点——输入 ${T} 回车生效，比较校验仪与标准温度计。`,
        mode: 'check',
        op: ops,
        check() { return _pointCheck(this, T); },
    };
}

// ═══════════════════════════════════════════════════════════════
// 三、工作流（只保留校对流程：40 / 60 / 80 / 100 四个校准点）
// ═══════════════════════════════════════════════════════════════

export const PROJECT_WORKFLOWS = {
    'pt100-calibration': {
        id: 'pt100-calibration',
        name: '1. 用标准铂电阻温度计校对 PT100',
        steps: [
            {
                msg: '第 1 步：PT100 插入插槽 1，标准铂电阻温度计插入插槽 2。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'furnace', part: 'power',
                        msg: '关闭电源，取出两只探头',
                        async act() { await _resetRig(this); },
                    },
                    {
                        type: 'observe', target: 'pt', part: 'probe',
                        msg: 'PT100 探头插入插槽 1',
                        async act() { await _insertProbe(this, 'pt', 0); },
                    },
                    {
                        type: 'observe', target: 'furnace', part: 'slot-1',
                        msg: 'PT100 已插入插槽 1',
                        async act() { await _sleep(600); },
                    },
                    {
                        type: 'observe', target: 'stdpt', part: 'probe',
                        msg: '标准铂电阻温度计探头插入插槽 2',
                        async act() { await _insertProbe(this, 'stdpt', 1); },
                    },
                    {
                        type: 'observe', target: 'furnace', part: 'slot-2',
                        msg: '标准铂电阻温度计已插入插槽 2',
                        async act() { await _sleep(600); },
                    },
                ],
                check() {
                    const sys = _sysOf(this), f = _furnace(this);
                    return _probeInSlot(sys, 'pt') && _probeInSlot(sys, 'stdpt')
                        && !!f && !f.isOn;
                },
            },
            {
                msg: '第 2 步：调出过程校验仪，打到 RTD（Pt100）测量档。',
                mode: 'check',
                op: [
                    {
                        type: 'instrument', instrument: 'cali',
                        msg: '从「选择仪表」调出过程校验仪',
                        async act() { await _sleep(500); },
                    },
                    {
                        type: 'btn', target: 'cali', part: 'meas-source',
                        msg: '确认在 MEASURE 测量面板',
                        async act() {
                            const c = _cali(this);
                            if (c && c.activePanel !== 'MEASURE') { _firePart(c, 'meas-source'); await _sleep(300); }
                        },
                    },
                    {
                        type: 'btn', target: 'cali', part: 'rtd',
                        msg: '按 RTD 键，切到 RTD（Pt100）测量档',
                        async act() { await _caliToRTD(this); },
                    },
                    {
                        type: 'observe', target: 'cali', part: 'lcd',
                        msg: '屏幕切到 RTD 测量，单位 ℃，Pt100',
                        async act() { await _sleep(1000); },
                    },
                ],
                check() {
                    const c = _cali(this);
                    return !!c && c.group && c.group.visible()
                        && c.activePanel === 'MEASURE' && c.measureMode === 'MEAS_RTD';
                },
            },
            {
                msg: '第 3 步：PT100 的 L 接校验仪 V·Ω·RTD 端，R 接 COM 端。',
                mode: 'check',
                op: [
                    _opWire('pt_wire_l', 'cali_wire_src_v', 'PT100 红色引线 L → 校验仪 V·Ω·RTD 端'),
                    _opWire('pt_wire_r', 'cali_wire_src_com', 'PT100 蓝色引线 R → 校验仪 COM 端'),
                    {
                        type: 'observe', target: 'cali', part: 'lcd',
                        msg: '校验仪测得 PT100 的阻值并换算为温度',
                        async act() { await _sleep(1500); },
                    },
                ],
                check() {
                    const sys = _sysOf(this), c = _cali(this);
                    return _wired(sys, 'pt_wire_l', 'cali_wire_src_v')
                        && _wired(sys, 'pt_wire_r', 'cali_wire_src_com')
                        && !!c && c.activePanel === 'MEASURE' && c.measureMode === 'MEAS_RTD';
                },
            },
            _pointStep(4, 40, true),
            _pointStep(5, 60, false),
            _pointStep(6, 80, false),
            _pointStep(7, 100, false),
            {
                msg: '第 8 步：总结——校对结果说明什么？',
                mode: 'quiz',
                quizConfig: {
                    question: '用标准铂电阻温度计校对 PT100，在 40/60/80/100℃ 四点校验仪读数均略高于标准值，说明？',
                    options: [
                        'PT100 的示值存在正向测量误差（约 0.1%~0.3%），可按各点偏差进行修正/校准',
                        'PT100 一定已经损坏，无法使用',
                        '标准铂电阻温度计读数不准',
                        '干式电阻炉的炉温设定无效',
                    ],
                    answer: 0,
                    analysis: '被测 PT100 叠加了 0.1%~0.3% 的测量误差，各校准点的校验仪示值略高于标准铂电阻温度计的示值；校对就是记录各点偏差，用于修正或判定传感器是否合格。',
                },
            },
        ],
    },
};

// ═══════════════════════════════════════════════════════════════
// 四、元件布局（单页 1920×1080，全部同屏；仅仪表默认隐藏）
// ═══════════════════════════════════════════════════════════════

export const componentConfigs = [
    // ── 干式电阻炉（温度校准炉）：本地插槽 1 中心 (267,152)、插槽 2 中心 (367,152) ──
    { Class: DryResistanceFurnace, id: 'furnace', x: 520, y: 640, targetTemp: 20, visible: true },

    // ── 被测试的 PT100（探头朝下，位于插槽 1 上方待插入；启用 0.1%~0.3% 随机测量误差）──
    { Class: RealPT100, id: 'pt', x: 787, y: 350, r0: 100, label: 'PT100 铂电阻', scale: 1.2, randomError: true, errMinPct: 0.1, errMaxPct: 0.3, visible: true },

    // ── 标准铂电阻温度计（探头朝下，位于插槽 2 上方待插入）──
    { Class: StdPlatinumThermometer, id: 'stdpt', x: 797, y: 200, visible: true },

    // ── 温度变送器（保留）──
    { Class: TempTransmitter, id: 'ttrans', x: 448, y: 232, min: 0, max: 100, swapLR: true, visible: true },

    // ── 过程校验仪（默认隐藏，由工具栏「选择仪表」调出；校准流程使用）──
    { Class: ProcessCalibrator, id: 'cali', x: 1180, y: 160, visible: false },

    // ── 数字万用表（默认隐藏，保留）──
    { Class: Multimeter, id: 'multimeter', x: 1010, y: 320, width: 240, height: 400, visible: false },

    // ── 其余标准仪表停靠（默认隐藏）──
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1050, y: 150, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 50, y: 50, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 50, y: 50, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 50, y: 50, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 50, y: 50, visible: false },
];

// ═══════════════════════════════════════════════════════════════
// 五、快捷操作
// ═══════════════════════════════════════════════════════════════

export function initSlider(_sys) {
    // 自动演示时只保留箭头指示，不闪亮整个组件
    _sys._noBlinkHighlight = true;
}

/** 自动接线：初始化（opts.init=true）时不预接线；本工程默认无预接线 */
export function applyAllPresets(opts) {
    if (opts && opts.init) return;
    const sys = (this && this.sys) ? this.sys : window.sys;
    if (!sys) return;
    if (sys.redrawAll) sys.redrawAll();
}

/** 起动系统：探头入槽 → 校验仪 RTD 档接线 → 设定 40℃ 通电 */
export async function applyStartSystem() {
    const sys = (this && this.sys) ? this.sys : window.sys;
    if (!sys) return;
    try {
        const ctx = { sys };
        await _resetRig(ctx);
        await _insertProbe(ctx, 'pt', 0);
        await _insertProbe(ctx, 'stdpt', 1);
        if (sys.toggleInstrumentVisibility) sys.toggleInstrumentVisibility('cali', true);
        await _caliToRTD(ctx);
        if (!_wired(sys, 'pt_wire_l', 'cali_wire_src_v')) sys.connMgr.addConn({ from: 'pt_wire_l', to: 'cali_wire_src_v', type: 'wire' });
        if (!_wired(sys, 'pt_wire_r', 'cali_wire_src_com')) sys.connMgr.addConn({ from: 'pt_wire_r', to: 'cali_wire_src_com', type: 'wire' });
        if (sys.redrawAll) sys.redrawAll();
        await _setTargetViaInput(ctx, 40);
        await _powerOn(ctx);
        await _waitFurnaceTemp(ctx, t => Math.abs(t - 40) < 0.6, 30000);
    } catch (e) {
        console.warn('[起动系统] 执行异常：', e);
    }
}

export function fiveStep() {
    // 本工程无 PID 回路，5 点步进不适用
}
