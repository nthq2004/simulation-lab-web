// ═══════════════════════════════════════════════════════════════
// 项目 7.3 —— 气动差压变送器的使用与测试（单杠杆式气动差压变送器）
//
// 组成（单页工程，全部元件同屏；仪表默认隐藏，由「选择仪表」调出）：
//   pdt        气动差压变送器（单杠杆式）：气源 P、正压室 H、负压室 L、输出 O
//              差压 0~0.5 MPa → 输出气压 0.02~0.1 MPa；调零旋钮、量程滑块
//   3valve     三阀组（高压阀 vH、低压阀 vL、平衡阀 vE）
//   pressreg   高压侧调压阀（输出 = min(输入, 设定压力)）
//   pressreg2  低压侧调压阀
//   tee        工艺三通（右口进气，上口→高压支路，下口→低压支路）
//   tee2       气源分配三通（截止阀后，分一路经定值器供变送器气源）
//   stopvalve  截止阀（点击手柄通断气源）
//   cab        气瓶（气源 2 MPa，与电动差压测试回路相同）
//   setter     气动定值器（输出 0.14 MPa 可调标准气源，供变送器气源 P）
//   gauge      气压表（0~0.2 MPa，测量变送器输出气压 O）
//
// 两条流程：
//   ① diff-connect（6 步）：气瓶→截止阀→分配三通→两路调压→三阀组→变送器 H/L；
//      分配三通→气动定值器→变送器气源 P；变送器输出 O→气压表。
//   ② diff-calibrate（12 步）：连线检查 → 开截止阀看零差压输出 0.020 MPa →
//      三阀组投运 → 引入 0.1 MPa 差压 → 调零至 0.020 MPa → 升到 0.5 MPa →
//      调量程至 0.100 MPa → 回 0.1 MPa 重新调零 → 回 0.5 MPa 再次调量程。
//
// 自动演示范式（见全局 AGENTS.md「最新范式」）：
//   · 每个 op 自带 act()：箭头指向目标 → 立即执行 → 停留观察
//   · 接线箭头指向端口（op.ports），操作箭头指向子部件（op.part）
//   · 接线 ≤8 根一律动画接线（addConnectionAnimated），逐根 await
//   · 调压阀/气动定值器设定压力一律走「参数配置界面」（弹框 → 填值 → 点保存）
//   · 调零 / 调量程一律「按住」对应旋钮/滑块（mousedown → 等气压表读数到位 → mouseup）
//   · 等待一律条件轮询 _waitFor，不写死 sleep 猜时间
//   · 单页工程：不导出 PROJECT_PAGES，工作流不写 page op
// ═══════════════════════════════════════════════════════════════

import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

import { PneumaticDiffTransmitter } from '../components/PneumaticDiffTransmitter.js';
import { PneumaticSetter } from '../components/PneumaticSetter.js';
import { ThreeValve } from '../components/ThreeValve.js';
import { PressRegulator } from '../components/PressRegulator.js';
import { TeeConnector } from '../components/TeeConnector.js';
import { StopValve } from '../components/StopValve.js';
import { AirBottle } from '../components/AirBottle.js';
import { PressMeter } from '../components/PressMeter.js';

// ═══════════════════════════════════════════════════════════════
// 一、故障（本项目不设故障，界面为空）
// ═══════════════════════════════════════════════════════════════

export const FAULT_CONFIGS = {};

// ═══════════════════════════════════════════════════════════════
// 二、通用辅助（模拟真实交互 + 条件轮询，不直改内部字段）
// ═══════════════════════════════════════════════════════════════

const _sleep = (ms) => new Promise(r => setTimeout(r, ms));
const _sysOf = (ctx) => (ctx && ctx.sys) ? ctx.sys : window.sys;
const _comp = (sys, id) => (sys && sys.comps) ? sys.comps[id] : null;

/** 气压表当前读数（MPa） */
const _gaugeVal = (sys) => {
    const g = _comp(sys, 'gauge');
    if (!g) return 0;
    return (typeof g.getValue === 'function') ? (g.getValue() || 0) : (g.pressure || 0);
};

/** 条件轮询等待（不写死 sleep 猜时间） */
async function _waitFor(sys, cond, timeout = 10000, interval = 120) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
        try { if (cond(sys)) return true; } catch (e) { /* ignore */ }
        await _sleep(interval);
    }
    try { return !!cond(sys); } catch (e) { return false; }
}

/** 无向判断两端口是否已接线 */
function _wired(sys, a, b) {
    return !!(sys && Array.isArray(sys.conns) && sys.conns.some(c =>
        c && ((c.from === a && c.to === b) || (c.from === b && c.to === a))));
}

/** 动画接一根管（≤8 根一律逐根动画，约 3s/根；已接则跳过） */
async function _wire(ctx, from, to, type = 'pipe') {
    const sys = _sysOf(ctx);
    if (!sys || _wired(sys, from, to)) return true;
    await sys.connMgr.addConnectionAnimated({ from, to, type });
    await _sleep(200);
    return true;
}

/** 一根管路的接线 op：箭头指向两端端口，动作为动画接气 */
function _opPipe(from, to, msg) {
    return {
        type: 'observe', ports: [from, to], msg,
        async act() { await _wire(this, from, to, 'pipe'); },
    };
}

/**
 * 通过参数配置界面动态演示参数修改（调压阀 / 气动定值器设定压力统一走这里）：
 *   ① 弹框前把组件实时属性同步进 config 副本（否则「保存」会把旧值一并回写）
 *   ② comp.showConfigDialog() 弹出参数设置界面
 *   ③ 取 #diag_<key> 输入框 → 闪烁箭头高亮 + 填入新值
 *   ④ 取最后打开的对话框的「保存」按钮 → 闪烁箭头高亮 + 真正 click() 按下
 *   ⑤ 确认对话框已关闭（未关闭则点「取消/关闭」）
 *   ⑥ 生效兜底：保存后仍未生效则调 onConfigUpdate
 */
async function _demoSetCfg(wf, compId, key, value, tip) {
    const sys = _sysOf(wf);
    const comp = _comp(sys, compId);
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
            await wf._flashDomElement(input, tip || `请把该参数改为 ${value}`, 2400);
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

    const stillInput = document.getElementById('diag_' + key);
    if (stillInput && stillInput.offsetParent !== null) {
        const closeBtn = [...document.querySelectorAll('button')].find(b => /^(关闭|取消)$/.test(b.textContent.trim()));
        if (closeBtn) {
            if (wf && typeof wf._flashDomElement === 'function') await wf._flashDomElement(closeBtn, '关闭参数对话框', 1500);
            closeBtn.click();
            await _sleep(400);
        }
    }

    // 生效兜底：保存未生效时直接走公开接口，保证演示不中断
    const now = parseFloat(comp[key]);
    if (Math.abs(now - parseFloat(value)) > 1e-4) {
        if (typeof comp.onConfigUpdate === 'function') {
            comp.onConfigUpdate({ id: comp.id, unit: comp.displayUnit || 'MPa', [key]: value });
            console.warn('[演示] 参数界面保存未生效，已用公开接口兜底：', compId, key, value);
        }
    }
    if (sys && sys.redrawAll) sys.redrawAll();
}

/** 把某只调压阀的设定压力调到 target（走参数配置界面） */
async function _setReg(wf, compId, target, tip) {
    await _demoSetCfg(wf, compId, 'setPressure', target,
        tip || `把「设定压力」改为 ${target} MPa`);
}

/** 把气动定值器输出设定压力调到 target（走参数配置界面） */
async function _setSetter(wf, target, tip) {
    await _demoSetCfg(wf, 'setter', 'setPressure', target,
        tip || `把气动定值器「设定压力」改为 ${target} MPa`);
}

/** 扳动截止阀手柄（组件自身的 click 处理即 toggle） */
async function _setStopValve(sys, open) {
    const sv = _comp(sys, 'stopvalve');
    if (!sv) return false;
    if (!!sv.isOpen === !!open) return true;
    const node = sv.handleGroup || (sv.getClickablePartNode && sv.getClickablePartNode('handle'));
    if (node && typeof node.fire === 'function') node.fire('click', { evt: { cancelBubble: false } });
    else if (typeof sv.setValue === 'function') sv.setValue(!!open);
    await _sleep(400);
    if (!!sv.isOpen !== !!open && typeof sv.setValue === 'function') sv.setValue(!!open);   // 兜底
    if (sys && sys.redrawAll) sys.redrawAll();
    return !!sv.isOpen === !!open;
}

/** 扳动三阀组的某只手柄（模拟真实点击：fire 该部件命中节点的 click） */
async function _setValve3(sys, key, want) {
    const tv = _comp(sys, '3valve');
    if (!tv) return false;
    if (!!tv[key] === !!want) return true;
    const node = tv.getClickablePartNode && tv.getClickablePartNode(key);
    if (node) node.fire('click', { evt: { cancelBubble: false } });
    else tv.setValve(key, want);
    await _sleep(450);
    if (!!tv[key] !== !!want) tv.setValve(key, want);   // 兜底
    if (sys && sys.redrawAll) sys.redrawAll();
    return !!tv[key] === !!want;
}

/**
 * 按住调零旋钮 / 量程滑块，把气压表读数调到 target（MPa）：
 *   · 调零：输出偏低 → 按住 `zero-inc`（上），偏高 → `zero-dec`（下）
 *   · 量程：输出偏低 → 按住 `range-down`（量程减小，输出增大），
 *           输出偏高 → `range-up`（量程增大，输出减小）
 *   阶段 1：长按快速接近（到较大容差内）；阶段 2：短按点动微调直至进入容差。
 *   全程用真实事件驱动组件自身的按住调节逻辑，不直接改 zeroAdj / rangeAdj。
 */
async function _trimToOut(ctx, comp, kind, target, tol = 0.0008, timeout = 30000) {
    const sys = _sysOf(ctx);
    if (!comp || !_comp(sys, 'gauge')) return false;

    const gNow = () => _gaugeVal(sys);
    // “让输出增大”的部件 id：调零向上 / 量程向下（量程减小 → 同一差压输出变大）
    const partOf = (increase) => {
        if (kind === 'zero') return increase ? 'zero-inc' : 'zero-dec';
        return increase ? 'range-down' : 'range-up';
    };
    const nodeOf = (increase) => (comp.getClickablePartNode ? comp.getClickablePartNode(partOf(increase)) : null);

    // ── 阶段 1：长按快速接近 ──
    const first = nodeOf(gNow() < target);
    if (!first) {
        // 取不到命中节点：退回组件公开接口逐格调节（仅兜底）
        const fn = (kind === 'zero') ? 'adjustZero' : 'adjustRange';
        let guard = 0;
        while (Math.abs(gNow() - target) > tol && guard++ < 800) {
            const needIncrease = gNow() < target;
            // 调零：increase → dir=+1；量程：increase → dir=-1（量程减小）
            const dir = (kind === 'zero') ? (needIncrease ? 1 : -1) : (needIncrease ? -1 : 1);
            comp[fn](dir, 1);
            await _sleep(40);
        }
        return Math.abs(gNow() - target) <= tol;
    }

    const nearTol = Math.max(tol * 4, 0.003);
    first.fire('mousedown', { evt: {} });
    await _waitFor(sys, () => Math.abs(gNow() - target) <= nearTol, timeout, 60);
    first.fire('mouseup', { evt: {} });
    await _sleep(320);

    // ── 阶段 2：点动微调 ──
    for (let i = 0; i < 80; i++) {
        const cur = gNow();
        if (Math.abs(cur - target) <= tol) break;
        const node = nodeOf(cur < target);
        if (!node) break;
        node.fire('mousedown', { evt: {} });
        await _sleep(40);
        node.fire('mouseup', { evt: {} });
        await _sleep(170);
    }
    if (sys && sys.redrawAll) sys.redrawAll();
    return Math.abs(gNow() - target) <= tol;
}

/** 等气压表读数稳定到 target（MPa） */
async function _waitOut(ctx, target, tol = 0.0015, timeout = 12000) {
    const sys = _sysOf(ctx);
    await _waitFor(sys, () => Math.abs(_gaugeVal(sys) - target) <= tol, timeout, 100);
    await _sleep(300);
}

/** 等差压变送器测得的差压稳定到 target（MPa） */
async function _waitDiff(ctx, target, tol = 0.005, timeout = 12000) {
    const sys = _sysOf(ctx);
    await _waitFor(sys, s => {
        const d = _comp(s, 'pdt');
        return !!d && Math.abs((d.press || 0) - target) <= tol;
    }, timeout, 100);
    await _sleep(300);
}

/** 等调压阀输出压力稳定到 target（MPa） */
async function _waitRegOut(ctx, compId, target, tol = 0.006, timeout = 12000) {
    const sys = _sysOf(ctx);
    await _waitFor(sys, s => {
        const r = _comp(s, compId);
        return !!r && Math.abs((r.outputPressure || 0) - target) <= tol;
    }, timeout, 100);
    await _sleep(300);
}

/** 演示前的工位复位（内部初始化，不作为教学动作） */
function _resetRig(sys) {
    if (!sys) return;
    // 清空全部连线
    if (Array.isArray(sys.conns)) sys.conns.length = 0;

    const sv = _comp(sys, 'stopvalve');
    if (sv) { sv.isOpen = false; sv.update && sv.update(); }

    ['pressreg', 'pressreg2'].forEach(id => {
        const reg = _comp(sys, id);
        if (!reg) return;
        if (typeof reg.onConfigUpdate === 'function') {
            reg.onConfigUpdate({ id: reg.id, unit: reg.displayUnit || 'MPa', setPressure: 0 });
        } else { reg.setPressure = 0; reg.update && reg.update(); }
    });

    const setter = _comp(sys, 'setter');
    if (setter && typeof setter.onConfigUpdate === 'function') {
        setter.onConfigUpdate({ id: setter.id, setPressure: 0.14 });
    }

    const tv = _comp(sys, '3valve');
    if (tv) {
        tv.vE = false; tv.vH = false; tv.vL = false;
        tv.updateUI && tv.updateUI();
    }

    const pdt = _comp(sys, 'pdt');
    if (pdt) {
        pdt.resetTrim && pdt.resetTrim();
        pdt.syncPressures && pdt.syncPressures({ pSupply: 0, pH: 0, pL: 0, pOut: 0 });
    }

    const gauge = _comp(sys, 'gauge');
    if (gauge && gauge.update) gauge.update(0);

    const cab = _comp(sys, 'cab');
    if (cab) {
        cab.isConsuming = false;
        if (typeof cab.setPressure === 'function') cab.setPressure(2);
        else { cab.pressure = 2; cab.update && cab.update(); }
    }

    if (sys.redrawAll) sys.redrawAll();
}

// ═══════════════════════════════════════════════════════════════
// 三、接线表（气路：气瓶 → 截止阀 → 分配三通 → 工艺三通 → 两路调压 → 三阀组 → 变送器）
// ═══════════════════════════════════════════════════════════════

const PIPE_CONNS = [
    // 主气源
    { from: 'cab_pipe_o',       to: 'stopvalve_pipe_i', type: 'pipe' },
    { from: 'stopvalve_pipe_o', to: 'tee2_pipe_r',      type: 'pipe' },
    { from: 'tee2_pipe_l',      to: 'tee_pipe_u',       type: 'pipe' },
    // 低压支路：工艺三通下口 → 调压阀2 → 三阀组 inl
    { from: 'tee_pipe_r',       to: 'pressreg2_pipe_i', type: 'pipe' },
    { from: 'pressreg2_pipe_o', to: '3valve_pipe_inl',  type: 'pipe' },
    // 高压支路：工艺三通上口 → 调压阀1 → 三阀组 inh
    { from: 'tee_pipe_l',       to: 'pressreg_pipe_i',  type: 'pipe' },
    { from: 'pressreg_pipe_o',  to: '3valve_pipe_inh',  type: 'pipe' },
    // 三阀组 → 变送器负压室 L / 正压室 H
    { from: '3valve_pipe_outl', to: 'pdt_pipe_l',       type: 'pipe' },
    { from: '3valve_pipe_outh', to: 'pdt_pipe_h',       type: 'pipe' },
    // 气动定值器：分配三通上口 → 定值器进气；定值器出气 → 变送器气源输入 P
    { from: 'tee2_pipe_u',      to: 'setter_pipe_i',    type: 'pipe' },
    { from: 'setter_pipe_o',    to: 'pdt_pipe_s',       type: 'pipe' },
    // 变送器输出 O → 气压表
    { from: 'pdt_pipe_o',       to: 'gauge_pipe_i',     type: 'pipe' },
];

const ALL_CONNS = [...PIPE_CONNS];

/** 全部连线是否已接好 */
function _allWired(sys) {
    return ALL_CONNS.every(c => _wired(sys, c.from, c.to));
}

// ═══════════════════════════════════════════════════════════════
// 四、工作流
// ═══════════════════════════════════════════════════════════════

export const PROJECT_WORKFLOWS = {
    'diff-connect': {
        id: 'diff-connect',
        name: '1. 气动差压变送器的气路连接',
        steps: [
            // ── 第 1 步：主气源：气瓶 → 截止阀 → 分配三通 → 工艺三通 ──
            {
                msg: '第 1 步：气瓶 → 截止阀 → 分配三通 → 工艺三通。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', ports: ['cab_pipe_o', 'stopvalve_pipe_i'],
                        msg: '接气①：气瓶出气口 → 截止阀进气端',
                        async act() {
                            const sys = _sysOf(this);
                            _resetRig(sys);          // 内部复位（清空旧接线、关阀、调压阀归零）
                            await _sleep(400);
                            await _wire(sys, 'cab_pipe_o', 'stopvalve_pipe_i', 'pipe');
                        },
                    },
                    _opPipe('stopvalve_pipe_o', 'tee2_pipe_r', '接气②：截止阀出口 → 分配三通右口'),
                    _opPipe('tee2_pipe_l', 'tee_pipe_u', '接气③：分配三通左口 → 工艺三通右口'),
                ],
                check() {
                    const sys = _sysOf(this);
                    return _wired(sys, 'cab_pipe_o', 'stopvalve_pipe_i')
                        && _wired(sys, 'stopvalve_pipe_o', 'tee2_pipe_r')
                        && _wired(sys, 'tee2_pipe_l', 'tee_pipe_u');
                },
            },

            // ── 第 2 步：低压气路：三通下端 → 调压阀2 → 三阀组 inl ──
            {
                msg: '第 2 步：工艺三通下端 → 调压阀2 → 三阀组低压端。',
                mode: 'check',
                op: [
                    _opPipe('tee_pipe_r', 'pressreg2_pipe_i', '接气④：三通下口 → 调压阀2 入口'),
                    _opPipe('pressreg2_pipe_o', '3valve_pipe_inl', '接气⑤：调压阀2 出口 → 三阀组 inl'),
                ],
                check() {
                    const sys = _sysOf(this);
                    return _wired(sys, 'tee_pipe_r', 'pressreg2_pipe_i')
                        && _wired(sys, 'pressreg2_pipe_o', '3valve_pipe_inl');
                },
            },

            // ── 第 3 步：高压气路：三通上端 → 调压阀1 → 三阀组 inh ──
            {
                msg: '第 3 步：工艺三通上端 → 调压阀1 → 三阀组高压端。',
                mode: 'check',
                op: [
                    _opPipe('tee_pipe_l', 'pressreg_pipe_i', '接气⑥：三通上口 → 调压阀1 入口'),
                    _opPipe('pressreg_pipe_o', '3valve_pipe_inh', '接气⑦：调压阀1 出口 → 三阀组 inh'),
                ],
                check() {
                    const sys = _sysOf(this);
                    return _wired(sys, 'tee_pipe_l', 'pressreg_pipe_i')
                        && _wired(sys, 'pressreg_pipe_o', '3valve_pipe_inh');
                },
            },

            // ── 第 4 步：三阀组输出 → 变送器 L / H 接口 ──
            {
                msg: '第 4 步：三阀组输出端 → 变送器负压室 L、正压室 H。',
                mode: 'check',
                op: [
                    _opPipe('3valve_pipe_outl', 'pdt_pipe_l', '接气⑧：三阀组 outl → 变送器负压室 L'),
                    _opPipe('3valve_pipe_outh', 'pdt_pipe_h', '接气⑨：三阀组 outh → 变送器正压室 H'),
                ],
                check() {
                    const sys = _sysOf(this);
                    return _wired(sys, '3valve_pipe_outl', 'pdt_pipe_l')
                        && _wired(sys, '3valve_pipe_outh', 'pdt_pipe_h');
                },
            },

            // ── 第 5 步：气动定值器供气：分配三通上口 → 定值器 → 变送器气源 P ──
            {
                msg: '第 5 步：分配三通上口 → 气动定值器 → 变送器气源接口 P。',
                mode: 'check',
                op: [
                    _opPipe('tee2_pipe_u', 'setter_pipe_i', '接气⑩：分配三通上口 → 气动定值器进气口'),
                    _opPipe('setter_pipe_o', 'pdt_pipe_s', '接气⑪：气动定值器出气口 → 变送器气源输入 P'),
                ],
                check() {
                    const sys = _sysOf(this);
                    return _wired(sys, 'tee2_pipe_u', 'setter_pipe_i')
                        && _wired(sys, 'setter_pipe_o', 'pdt_pipe_s');
                },
            },

            // ── 第 6 步：变送器输出 → 气压表 ──
            {
                msg: '第 6 步：变送器输出气压接口 O → 气压表。',
                mode: 'check',
                op: [
                    _opPipe('pdt_pipe_o', 'gauge_pipe_i', '接气⑫：变送器输出 O → 气压表进气口'),
                ],
                check() {
                    const sys = _sysOf(this);
                    return _wired(sys, 'pdt_pipe_o', 'gauge_pipe_i');
                },
            },
        ],
    },

    'diff-calibrate': {
        id: 'diff-calibrate',
        name: '2. 气动差压变送器的零点和量程调整',
        steps: [
            // ── 第 1 步：连线并检查 ──
            {
                msg: '第 1 步：自动接线并检查气路应全部接好。',
                mode: 'check',
                op: [
                    {
                        type: 'wire', button: 'btnAutoWire',
                        msg: '点「自动接线」，一次接好全部气路',
                        async act() {
                            const sys = _sysOf(this);
                            _resetRig(sys);
                            await _sleep(300);
                            applyAllPresets.call(this);
                            await _sleep(600);
                        },
                    },
                    {
                        type: 'observe', ports: ['cab_pipe_o', 'stopvalve_pipe_i'],
                        msg: '气路：气瓶 → 截止阀 → 分配三通 → 两路调压 → 三阀组 → 变送器 H/L',
                        async act() { await _sleep(1500); },
                    },
                    {
                        type: 'observe', ports: ['tee2_pipe_u', 'setter_pipe_i'],
                        msg: '气源：分配三通 → 气动定值器 → 变送器气源输入 P',
                        async act() { await _sleep(1500); },
                    },
                ],
                check() {
                    return _allWired(_sysOf(this));
                },
            },

            // ── 第 2 步：打开截止阀，观察零差压输出 0.020 MPa ──
            {
                msg: '第 2 步：打开截止阀，气动定值器输出 0.14 MPa，零差压时输出 0.020 MPa。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'stopvalve', part: 'handle',
                        msg: '扳动手柄，打开截止阀',
                        async act() { await _setStopValve(_sysOf(this), true); },
                    },
                    {
                        type: 'observe', target: 'setter', part: 'knob',
                        msg: '气动定值器输出 0.140 MPa 气源',
                        async act() {
                            await _waitFor(_sysOf(this), s => {
                                const st = _comp(s, 'setter');
                                return !!st && Math.abs((st.outputPressure || 0) - 0.14) < 0.006;
                            }, 8000, 120);
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'capsule',
                        msg: '正、负压室均未受压，差压为 0',
                        async act() { await _waitDiff(this, 0, 0.004); },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '气压表读数 0.020 MPa（零差压输出）',
                        async act() { await _waitOut(this, 0.02, 0.0015); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const sv = _comp(sys, 'stopvalve');
                    const st = _comp(sys, 'setter');
                    return !!(sv && sv.isOpen && st
                        && Math.abs(_gaugeVal(sys) - 0.02) < 0.003);
                },
            },

            // ── 第 3 步：开平衡阀，确认高低压阀关闭 ──
            {
                msg: '第 3 步：开平衡阀 vE，确认 vH、vL 关闭。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: '3valve', part: 'vE',
                        msg: '扳动平衡阀手柄，vE 开启',
                        async act() { await _setValve3(_sysOf(this), 'vE', true); },
                    },
                    {
                        type: 'observe', target: '3valve', part: 'vH',
                        msg: '高压阀 vH 保持关闭',
                        async act() {
                            await _setValve3(_sysOf(this), 'vH', false);
                            await _sleep(500);
                        },
                    },
                    {
                        type: 'observe', target: '3valve', part: 'vL',
                        msg: '低压阀 vL 保持关闭',
                        async act() {
                            await _setValve3(_sysOf(this), 'vL', false);
                            await _sleep(500);
                        },
                    },
                ],
                check() {
                    const tv = _comp(_sysOf(this), '3valve');
                    return !!(tv && tv.vE === true && tv.vH === false && tv.vL === false);
                },
            },

            // ── 第 4 步：开高、低压阀，关平衡阀，投入运行 ──
            {
                msg: '第 4 步：开高压阀、低压阀，再关平衡阀投运。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: '3valve', part: 'vH',
                        msg: '扳动高压阀手柄，vH 开启',
                        async act() { await _setValve3(_sysOf(this), 'vH', true); },
                    },
                    {
                        type: 'switch', target: '3valve', part: 'vL',
                        msg: '扳动低压阀手柄，vL 开启',
                        async act() { await _setValve3(_sysOf(this), 'vL', true); },
                    },
                    {
                        type: 'switch', target: '3valve', part: 'vE',
                        msg: '关平衡阀 vE，系统投入工作',
                        async act() {
                            await _setValve3(_sysOf(this), 'vE', false);
                            await _sleep(700);
                        },
                    },
                ],
                check() {
                    const tv = _comp(_sysOf(this), '3valve');
                    return !!(tv && tv.vH === true && tv.vL === true && tv.vE === false);
                },
            },

            // ── 第 5 步：设定 0.1 MPa 差压（H 0.4 / L 0.3）──
            {
                msg: '第 5 步：高压侧 0.4MPa、低压侧 0.3MPa，差压 0.1MPa，输出约 0.036MPa。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pressreg', part: 'wheel',
                        msg: '右键调压阀1 →「参数设置」，设定压力 0.400MPa',
                        async act() { await _setReg(this, 'pressreg', 0.4); },
                    },
                    {
                        type: 'observe', target: 'pressreg', part: 'o',
                        msg: '高压侧输出 0.400MPa',
                        async act() { await _waitRegOut(this, 'pressreg', 0.4); },
                    },
                    {
                        type: 'knob', target: 'pressreg2', part: 'wheel',
                        msg: '右键调压阀2 →「参数设置」，设定压力 0.300MPa',
                        async act() { await _setReg(this, 'pressreg2', 0.3); },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'capsule',
                        msg: '差压 0.400−0.300 = 0.100MPa',
                        async act() { await _waitDiff(this, 0.1, 0.006); },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '零点未调，输出约 0.036MPa（不是 0.020MPa）',
                        async act() { await _waitOut(this, 0.036, 0.004); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const r1 = _comp(sys, 'pressreg');
                    const r2 = _comp(sys, 'pressreg2');
                    const d = _comp(sys, 'pdt');
                    return !!(r1 && r2 && d
                        && Math.abs(r1.setPressure - 0.4) < 0.02
                        && Math.abs(r2.setPressure - 0.3) < 0.02
                        && Math.abs(d.press - 0.1) < 0.01);
                },
            },

            // ── 第 6 步：调零，使输出回到 0.020 MPa ──
            {
                msg: '第 6 步：按住调零旋钮，使输出气压回到 0.020MPa。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pdt', part: 'zero',
                        msg: '按住调零旋钮下沿，减小零点',
                        async act() {
                            const d = _comp(_sysOf(this), 'pdt');
                            await _trimToOut(this, d, 'zero', 0.02, 0.0008);
                        },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '气压表读数回到 0.020MPa',
                        async act() { await _waitOut(this, 0.02, 0.0015); },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'readout',
                        msg: '差压仍为 0.100MPa（只是把输出零点移到新位置）',
                        async act() { await _waitDiff(this, 0.1, 0.006); },
                    },
                ],
                check() {
                    return Math.abs(_gaugeVal(_sysOf(this)) - 0.02) < 0.0015;
                },
            },

            // ── 第 7 步：升到差压上限 0.5MPa（H 0.8 / L 0.3）──
            {
                msg: '第 7 步：高压侧 0.8MPa、低压侧 0.3MPa，差压 0.5MPa，输出约 0.084MPa。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pressreg', part: 'wheel',
                        msg: '右键调压阀1 →「参数设置」，设定压力 0.800MPa',
                        async act() { await _setReg(this, 'pressreg', 0.8); },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'capsule',
                        msg: '差压 0.800−0.300 = 0.500MPa',
                        async act() { await _waitDiff(this, 0.5, 0.008); },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '输出约 0.084MPa，未到 0.100MPa',
                        async act() { await _waitOut(this, 0.084, 0.004); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const r1 = _comp(sys, 'pressreg');
                    const r2 = _comp(sys, 'pressreg2');
                    const d = _comp(sys, 'pdt');
                    return !!(r1 && r2 && d
                        && Math.abs(r1.setPressure - 0.8) < 0.02
                        && Math.abs(r2.setPressure - 0.3) < 0.02
                        && Math.abs(d.press - 0.5) < 0.012);
                },
            },

            // ── 第 8 步：调量程，使输出回到 0.100 MPa ──
            {
                msg: '第 8 步：量程滑块下移（量程减小），使输出回到 0.100MPa。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pdt', part: 'range',
                        msg: '按住量程滑块向下移动，减小量程',
                        async act() {
                            const d = _comp(_sysOf(this), 'pdt');
                            await _trimToOut(this, d, 'range', 0.1, 0.0008);
                        },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '气压表读数回到 0.100MPa',
                        async act() { await _waitOut(this, 0.1, 0.0015); },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'readout',
                        msg: '差压 0.500MPa 对应满量程输出 0.100MPa',
                        async act() { await _waitDiff(this, 0.5, 0.008); },
                    },
                ],
                check() {
                    return Math.abs(_gaugeVal(_sysOf(this)) - 0.1) < 0.0015;
                },
            },

            // ── 第 9 步：量程改变后零点改变，回到 0.1MPa 差压 ──
            {
                msg: '第 9 步：回到 0.1MPa 差压（H 0.4 / L 0.3）。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pressreg', part: 'wheel',
                        msg: '高压侧设定压力改回 0.400MPa',
                        async act() { await _setReg(this, 'pressreg', 0.4); },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'capsule',
                        msg: '差压回到 0.100MPa',
                        async act() { await _waitDiff(this, 0.1, 0.006); },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '此时输出不是 0.020MPa（量程改动影响了零点）',
                        async act() { await _sleep(1500); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const r1 = _comp(sys, 'pressreg');
                    const r2 = _comp(sys, 'pressreg2');
                    const d = _comp(sys, 'pdt');
                    return !!(r1 && r2 && d
                        && Math.abs(r1.setPressure - 0.4) < 0.02
                        && Math.abs(r2.setPressure - 0.3) < 0.02
                        && Math.abs(d.press - 0.1) < 0.01);
                },
            },

            // ── 第 10 步：重新调零 ──
            {
                msg: '第 10 步：重新调零，使输出回到 0.020MPa。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pdt', part: 'zero',
                        msg: '按住调零旋钮，再次微调零点',
                        async act() {
                            const d = _comp(_sysOf(this), 'pdt');
                            await _trimToOut(this, d, 'zero', 0.02, 0.0008);
                        },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '气压表读数回到 0.020MPa',
                        async act() { await _waitOut(this, 0.02, 0.0015); },
                    },
                ],
                check() {
                    return Math.abs(_gaugeVal(_sysOf(this)) - 0.02) < 0.0015;
                },
            },

            // ── 第 11 步：回到 0.5MPa 差压上限 ──
            {
                msg: '第 11 步：回到 0.5MPa 差压（H 0.8 / L 0.3）。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pressreg', part: 'wheel',
                        msg: '高压侧设定压力改为 0.800MPa',
                        async act() { await _setReg(this, 'pressreg', 0.8); },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'capsule',
                        msg: '差压回到 0.500MPa',
                        async act() { await _waitDiff(this, 0.5, 0.008); },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '输出略低于 0.100MPa，需再调量程',
                        async act() { await _sleep(1500); },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const r1 = _comp(sys, 'pressreg');
                    const r2 = _comp(sys, 'pressreg2');
                    const d = _comp(sys, 'pdt');
                    return !!(r1 && r2 && d
                        && Math.abs(r1.setPressure - 0.8) < 0.02
                        && Math.abs(r2.setPressure - 0.3) < 0.02
                        && Math.abs(d.press - 0.5) < 0.012);
                },
            },

            // ── 第 12 步：再次调量程至 0.100 MPa ──
            {
                msg: '第 12 步：再次调量程，使输出回到 0.100MPa。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'pdt', part: 'range',
                        msg: '按住量程滑块，微调到 0.100MPa',
                        async act() {
                            const d = _comp(_sysOf(this), 'pdt');
                            await _trimToOut(this, d, 'range', 0.1, 0.0008);
                        },
                    },
                    {
                        type: 'observe', target: 'gauge', part: 'lcd',
                        msg: '输出气压 0.100MPa，量程整定完成',
                        async act() { await _waitOut(this, 0.1, 0.0015); },
                    },
                    {
                        type: 'observe', target: 'pdt', part: 'readout',
                        msg: '0.1MPa ↔ 0.020MPa、0.5MPa ↔ 0.100MPa 全部对应',
                        async act() { await _sleep(1500); },
                    },
                ],
                check() {
                    return Math.abs(_gaugeVal(_sysOf(this)) - 0.1) < 0.0015;
                },
            },
        ],
    },
};

// ═══════════════════════════════════════════════════════════════
// 五、元件布局（单页 1920×1080）
//   左：气动差压变送器 + 三阀组；中：气压表 + 两只调压阀 + 气动定值器；
//   右：分配三通 + 工艺三通 + 截止阀 + 气瓶
// ═══════════════════════════════════════════════════════════════

export const componentConfigs = [
    // ── 被检对象：单杠杆式气动差压变送器（0~0.5 MPa → 0.02~0.1 MPa）──
    { Class: PneumaticDiffTransmitter, id: 'pdt', x: 120, y: 80, width: 360, height: 460,
      min: 0, max: 0.5, outMin: 0.02, outMax: 0.1, unit: 'MPa', visible: true },

    // ── 三阀组：outl/outh → 变送器 L/H；inl/inh ← 两路调压阀 ──
    { Class: ThreeValve, id: '3valve', x: 205, y: 615, visible: true },

    // ── 气压表：测量变送器输出气压（0~0.2 MPa）──
    { Class: PressMeter, id: 'gauge', x: 680, y: 330, radius: 80, min: 0, max: 0.2,
      title: '输出气压表 MPa', visible: true },

    // ── 高压侧调压阀（上）与低压侧调压阀（下）──
    { Class: PressRegulator, id: 'pressreg', x: 560, y: 565, setPressure: 0, unit: 'MPa', visible: true },
    { Class: PressRegulator, id: 'pressreg2', x: 560, y: 785, setPressure: 0, unit: 'MPa', visible: true },

    // ── 气动定值器：气源来自分配三通，输出 0.14 MPa 供变送器气源 P ──
    { Class: PneumaticSetter, id: 'setter', x: 820, y: 50, setPressure: 0.14, unit: 'MPa', visible: true },

    // ── 工艺三通：右口进气，上口 → 高压支路，下口 → 低压支路 ──
    { Class: TeeConnector, id: 'tee', x: 800, y: 720, direction: 'right', visible: true },

    // ── 分配三通：右口接截止阀出口，左口去工艺三通，上口去气动定值器 ──
    { Class: TeeConnector, id: 'tee2', x: 960, y: 512, direction: 'up', visible: true },

    // ── 截止阀：点击手柄通断气源 ──
    { Class: StopValve, id: 'stopvalve', x: 1150, y: 500, isOpen: false, visible: true },

    // ── 气瓶（气源 2MPa，与电动差压测试回路相同）──
    { Class: AirBottle, id: 'cab', x: 1250, y: 285, initialPressure: 2, volume: 50, unit: 'MPa',
      isConsuming: false, consumptionRate: 0.002, visible: true },

    // ── 7 种标准仪表（默认隐藏，由工具栏「选择仪表」调出）──
    { Class: Multimeter, id: 'multimeter', x: 700, y: 10, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 600, y: 100, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 510, y: 300, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 510, y: 300, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 1400, y: 100, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 1400, y: 620, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 1700, y: 300, visible: false },
];

// ═══════════════════════════════════════════════════════════════
// 六、快捷操作
// ═══════════════════════════════════════════════════════════════

export function initSlider(_sys) {
    // 自动演示时只保留箭头指示，不闪亮整个组件
    if (_sys) _sys._noBlinkHighlight = true;
}

/** 工具栏「自动接线」：一次性接好全部气路（初始化时不预接线） */
export function applyAllPresets(opts) {
    if (opts && opts.init) return;
    const sys = _sysOf(this);
    if (!sys || !sys.connMgr) return;
    sys.conns.length = 0;
    ALL_CONNS.forEach(c => {
        sys.connMgr.addConn({ from: c.from, to: c.to, type: c.type });
    });
    if (sys.redrawAll) sys.redrawAll();
}

/** 工具栏「起动系统」：复位 → 自动接线 → 开截止阀 → 三阀组投运 → 加 0.1MPa 差压 */
export async function applyStartSystem() {
    const sys = _sysOf(this);
    if (!sys) return;
    try {
        _resetRig(sys);
        await _sleep(300);
        ALL_CONNS.forEach(c => {
            sys.connMgr.addConn({ from: c.from, to: c.to, type: c.type });
        });
        if (sys.redrawAll) sys.redrawAll();
        await _sleep(300);

        await _setStopValve(sys, true);
        await _setValve3(sys, 'vE', true);
        await _setValve3(sys, 'vH', true);
        await _setValve3(sys, 'vL', true);
        await _setValve3(sys, 'vE', false);
        await _sleep(300);

        // 气动定值器 0.14MPa；高压 0.4MPa / 低压 0.3MPa → 差压 0.1MPa
        const setter = _comp(sys, 'setter');
        if (setter && typeof setter.onConfigUpdate === 'function') {
            setter.onConfigUpdate({ id: setter.id, setPressure: 0.14 });
        }
        const r1 = _comp(sys, 'pressreg');
        const r2 = _comp(sys, 'pressreg2');
        if (r1 && typeof r1.onConfigUpdate === 'function') {
            r1.onConfigUpdate({ id: r1.id, unit: r1.displayUnit || 'MPa', setPressure: 0.4 });
        }
        if (r2 && typeof r2.onConfigUpdate === 'function') {
            r2.onConfigUpdate({ id: r2.id, unit: r2.displayUnit || 'MPa', setPressure: 0.3 });
        }
        if (sys.redrawAll) sys.redrawAll();
        await _sleep(800);
    } catch (e) {
        console.warn('[起动系统] 执行异常：', e);
    }
}

/**
 * 工具栏「5 点步进」：差压依次取 0 / 0.125 / 0.25 / 0.375 / 0.5 MPa
 * （低压侧固定 0.3MPa，高压侧 = 0.3 + 差压），
 * 便于快速核对「0%、25%、50%、75%、100% 差压 ↔ 0.02/0.04/0.06/0.08/0.10 MPa」的线性度。
 */
export function fiveStep() {
    const sys = _sysOf(this);
    if (!sys) return;
    const r1 = _comp(sys, 'pressreg');
    const r2 = _comp(sys, 'pressreg2');
    if (!r1 || !r2) return;

    const lPress = 0.3;
    const diffs = [0, 0.125, 0.25, 0.375, 0.5];
    if (sys._diffStepIdx === undefined || sys._diffStepIdx >= diffs.length) sys._diffStepIdx = 0;
    const diff = diffs[sys._diffStepIdx];
    const hPress = +(lPress + diff).toFixed(3);

    if (typeof r1.onConfigUpdate === 'function') {
        r1.onConfigUpdate({ id: r1.id, unit: r1.displayUnit || 'MPa', setPressure: hPress });
    } else { r1.setPressure = hPress; r1.update && r1.update(); }

    if (typeof r2.onConfigUpdate === 'function') {
        r2.onConfigUpdate({ id: r2.id, unit: r2.displayUnit || 'MPa', setPressure: lPress });
    } else { r2.setPressure = lPress; r2.update && r2.update(); }

    sys._diffStepIdx = (sys._diffStepIdx + 1) % diffs.length;
    if (sys.redrawAll) sys.redrawAll();
}
