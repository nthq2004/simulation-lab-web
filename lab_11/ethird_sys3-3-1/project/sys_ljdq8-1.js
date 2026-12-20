/**
 * ═══════════════════════════════════════════════════════════════
 *  多页工程（2 页）：
 *    页 1「报警系统主界面」 kchief   操作站（ROS）Home 菜单：
 *        窗体标题栏 / 工具栏（ROS 节点、时钟、Command control、值班状态框、
 *        未确认报警计数、报警图标、ACK 确认、消音、蜂鸣器、打印）
 *        + 左列 Dock 报警组计数器 + 船舶剪影
 *        + 表格视图（当前报警 / 报警历史 / 标签一览 / 事件历史 / 被越控标签 /
 *          日志 / 被闭锁标签 / 计数器列表 / 标签恢复初值）
 *        + 工艺流程图入口（主机概览）/ 趋势 / 自定义视图
 *        点击表格中的测点行 → 打开该测点的报警参数设置界面
 *        （报警方向、设定值、延时、死区、优先级、报警组、闭锁）
 *    页 2「延伸报警单元」 extunit  6 块值班面板（驾驶室 / 轮机长 / 大管轮 /
 *        二管轮 / 三管轮 / 电机员）：On Watch 值班位置（BRIDGE / ECR）、
 *        Duty 值班交接、延伸报警就地确认、Call All / Call Duty Engineer
 *
 *  报警模型：tools/KChiefSolver.js（sys.kchief）
 *    · 报警状态机：未确认（闪+鸣）→ 已确认（常亮）→ 恢复正常（未确认时显黄色）
 *    · 越限须持续超过「报警延时」才报警；「死区/回差」防止设定值附近抖动反复报警
 *    · 报警组 ME / AUX / BILGE 的报警延伸到驾驶室与当班轮机员值班面板
 *
 *  流程：1. 主机安全保护装置的使用操作
 *        （驾控台 Safety System → Shut Down 页：逐项越控（J.C.F.W. 低压）、总 Cancel SHD 全越控、
 *         取消越控与消音复位 → Slow Down 页：逐项越控（滑油进口温度高）、总 Cancel SLD 全越控、取消与复位）
 *        2. 主机超速保护实验
 *        （车钟拉回 STOP → 气动页确认主起动阀关闭 → 滑油系统确认泵运行 → 集控台 Safety System →
 *         RPM Detector：模拟转速 65 / 试验值 78、两开关 ON → 模拟转速调 85 触发超速停车 →
 *         驾控台消音 ACK → 集控台模拟转速调回 65，超速报警复位后再消音 ACK）
 *        3. 主机滑油低压保护模拟实验
 *        （压力开关取压转手摇泵 → 0.14 MPa 压力开关闭合 → 驾控台自动停车与消音应答
 *         → 升到 0.21 MPa 开关复位 → 车钟拉回 STOP 复位停车）
 *        附：K-Chief 报警系统流程（模拟量参数的修改 / 开关量参数的修改）见下方说明
 *        （报警组 M/E LO SYSTEM → 双击 ME-LO-P 参数界面 → 下限改 0.22 MPa、回差改 0.06 MPa
 *         并保存 → MIMIC 图把 PT-101 测量管路转手摇泵 → 压力 0.21 MPa 触发低压报警
 *         → 压力回 0.29 MPa 越过下限＋回差，报警返回 → 按确认 ACK 复位）
 *        开关量参数的修改
 *        （双击 ME-LO-PR-SW → 报警延时改 10 s → MIMIC 图右键压力继电器看下限／上限
 *         → 拧螺钉：下限 0.18 MPa、幅差 0.03 MPa（上限 0.21）→ 压力开关测量管路转手摇泵
 *         → 压力 0.17 MPa 延时 10 s 报警 → 压力 0.22 MPa 报警返回 → 确认 ACK 复位）
 * ═══════════════════════════════════════════════════════════════
 */

import { KChiefConsole } from '../components/KChiefConsole.js';
import { ExtensionAlarmUnit } from '../components/ExtensionAlarmUnit.js';
import { FieldbusTopology } from '../components/FieldbusTopology.js';
import { DeadmanPanel } from '../components/DeadmanPanel.js';
import { MainEngineLubeOilMimic } from '../components/MainEngineLubeOilMimic.js';
import { CoolingWaterMimic } from '../components/CoolingWaterMimic.js';
import { CoolingWaterPID } from '../components/CoolingWaterPID.js';
import { PressRelay } from '../components/PressRelay.js';
import { Ac600ConsolePanel } from '../components/Ac600ConsolePanel.js';
// AC 20 操作面板（驾驶台 / 集控台，替代原 AC 600 面板）
import { Ac20ConsolePanel } from '../components/Ac20ConsolePanel.js';
import { Ac600LocalPanel } from '../components/Ac600LocalPanel.js';
// AC 20 机旁面板（删除冲车/调速旋钮，新增机旁应急操纵台）
import { Ac20LocalPanel } from '../components/Ac20LocalPanel.js';
import { Ac600PneumaticSystem } from '../components/Ac600PneumaticSystem.js';
// AC 20（MC 主机）气动操纵系统（简化版：只保留主起动阀 / 慢转起动阀等必要器件）
import { Ac20PneumaticSystem } from '../components/Ac20PneumaticSystem.js';
import { PneumaticScan } from '../components/PneumaticScan.js';
import { Ac600Mimic } from '../components/Ac600Mimic.js';

import { Multimeter } from '../components/Multimeter.js';
import { MF47Multimeter } from '../components/MF47Multimeter.js';
import { Oscilloscope_tri } from '../components/Osc_tri.js';
import { SignalGenerator } from '../components/SignalGenerator.js';
import { ProcessCalibrator } from '../components/ProcessCalibrator.js';
import { ElecMeter } from '../components/ElecMeter.js';
import { RealMegohmMeter } from '../components/RealMegohmMeter.js';

// ═══════════════════════════════════════════════════════════════
// 通用辅助
// ═══════════════════════════════════════════════════════════════

const _sleep = (ms) => new Promise(r => setTimeout(r, ms));
const _sysOf = (ctx) => (ctx && ctx.sys) ? ctx.sys : window.sys;
const _comp = (sys, id) => (sys && sys.comps) ? sys.comps[id] : null;
/** 报警模型 */
const _M = (sys) => (sys && sys.kchief) ? sys.kchief : null;
const _kc = (sys) => _comp(sys, 'kchief');
const _ext = (sys) => _comp(sys, 'extunit');

/** 模拟真实点击部件（触发组件自身的点击处理逻辑） */
function _firePartClick(comp, partId) {
    if (!comp) return false;
    try {
        const node = comp.getClickablePartNode && comp.getClickablePartNode(partId);
        if (node && typeof node.fire === 'function') { node.fire('click'); return true; }
    } catch (e) { /* ignore */ }
    return false;
}

async function _click(sys, compId, partId, times = 1) {
    const c = _comp(sys, compId);
    for (let i = 0; i < times; i++) {
        _firePartClick(c, partId);
        await _sleep(280);
    }
}

/** 确保操作站处于 Home 页：若当前在列表页 / 参数界面，先点工具栏「主页」返回 */
async function _ensureHome(sys) {
    const c = _comp(sys, 'kchief');
    if (!c) return false;
    if (c._watchCallOpen) { c.closeWatchCall(); await _sleep(300); }   // 关闭值班呼叫对话框
    if (c.overlayKind !== null) {
        _firePartClick(c, 'tb-home');
        await _sleep(600);
        return true;
    }
    await _sleep(300);
    return false;
}

/** 模拟双击部件（列表条目双击打开报警参数界面） */
function _dblclick(sys, compId, partId) {
    const c = _comp(sys, compId);
    if (!c) return false;
    try {
        const node = c.getClickablePartNode && c.getClickablePartNode(partId);
        if (node && typeof node.fire === 'function') { node.fire('dblclick'); return true; }
    } catch (e) { /* ignore */ }
    return false;
}

/**
 * 报警参数界面里改数值：双击数值单元格 → 输入框出现 → 填值 → 回车。
 * （与真实操作一致：双击文本进入编辑状态）
 */
async function _setParamNumber(sys, key, value) {
    _dblclick(sys, 'kchief', `param-${key}`);
    await _sleep(450);
    const inp = document.getElementById(`kchief_param_${key}`);
    if (inp) {
        inp.value = String(value);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await _sleep(400);
        return true;
    }
    return false;
}

/**
 * 在报警列表 / 报警组页里按测点 id 找到对应行，双击打开该测点的参数设置界面
 * （与真实操作一致：双击行 → 打开 K-Chief Tag properties 界面）
 */
async function _openParamByTag(sys, tagId) {
    const c = _kc(sys);
    if (!c) return false;
    let idx = -1;
    try {
        const spec = c._tableSpec ? c._tableSpec() : null;
        if (spec && Array.isArray(spec.rows)) {
            idx = spec.rows.findIndex(r => (r.cells || []).some(cl => cl && String(cl.text || '').trim() === tagId));
        }
    } catch (e) { /* ignore */ }
    const off = c._rowOffset || 0;
    const local = idx - off;
    if (local >= 0 && local < 21) {
        _dblclick(sys, 'kchief', 'row-' + local);
        await _sleep(800);
        if (c.overlayKind === 'param') return true;
    }
    if (c.openParam) { c.openParam(tagId); await _sleep(600); }   // 兜底：公开方法
    return c.overlayKind === 'param';
}

/** 条件轮询等待（不写死 sleep 猜时间） */
async function _waitFor(sys, cond, timeoutMs = 15000, intervalMs = 150) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
        try { if (cond(sys)) return true; } catch (e) { /* ignore */ }
        await _sleep(intervalMs);
    }
    try { return !!cond(sys); } catch (e2) { return false; }
}

/**
 * 「启动系统」工况：把主机直接置为**海上全速运行**状态（不经起动过程）。
 *   ① 气动操纵系统：主起动阀回工作位、空气分配器回工作位、控制空气导通；
 *   ② 遥控侧：控制权在驾驶台，三处车钟 / 机旁调速手柄全部 NAV FULL，主机稳定全速运行；
 *   ③ 高温淡水（缸套冷却水）与滑油系统恢复正常运行。
 */
async function _startEngineRig(sys) {
    if (!sys) return;
    const p = _pneu(sys);
    const M = _ac600(sys);
    // ① 气动操纵系统逐项回工作位（效果与点击「工作」按钮、拨动阀手柄完全一致）
    if (p) {
        if (typeof p.setTwoWay === 'function') p.setTwoWay('mv2a', false);    // 空气分配器：回工作位
        if (typeof p.setThreeWay === 'function') p.setThreeWay('b', false);   // 控制气源阀：回下位（导通）
        if (typeof p.setBlock === 'function') p.setBlock(false);              // 主起动阀：回工作位
        // 100 号阀 → 遥控（下位）、80 号阀 → 驾控（下位）⇒ 操纵地点＝驾驶台
        if (typeof p.setSelector === 'function') {
            p.setSelector('V5B', false);
            p.setSelector('V80', false);
        }
        if (typeof p._syncStartBlock === 'function') p._syncStartBlock();
    }
    // ② 遥控侧：控制权驾驶台 + 三处车钟全速 + 主机稳定全速运行
    if (M && typeof M.setLocalChangeover === 'function') M.setLocalChangeover('NORMAL');   // 机旁应急操纵台复位
    if (M && typeof M.startSystem === 'function') M.startSystem();
    // ③ 高温淡水（缸套冷却水）系统恢复默认自动运行工况
    if (sys.coolingSolver && typeof sys.coolingSolver.reset === 'function') sys.coolingSolver.reset();
    await _sleep(400);
}

/** 复位：清故障、清报警、参数恢复初值、关闭浮层、MIMIC 恢复初始工况 */
async function _resetRig(sys) {
    if (!sys) return;
    const M = _M(sys);
    if (M) M.reset();
    const c = _kc(sys);
    if (c && c.closeWatchCall) c.closeWatchCall();
    if (c && c._closeOverlay) c._closeOverlay();
    // 主机滑油系统 MIMIC：三通阀回「测管路」位、手摇泵压力回初值、1# 泵运行
    const mim = _comp(sys, 'lomimic');
    if (mim && mim.m) {
        const m = mim.m;
        m.sw3 = 'line'; m.sw3b = 'line';
        m.handP = 0.3; m.handP2 = 0.2;
        m.valves.v1 = true; m.valves.v2 = true;
        m.pumps.p1.on = true; m.pumps.p1.overload = false;
        m.pumps.p2.on = false; m.pumps.p2.overload = false;
        m.engOn = true; m.shdTrip = false;
        m.pswClosed = true;
        mim._pumpFaultK = null;
        mim._shdCnt = 0;          // 安保停车计数（不重置会让下一次演示不再触发停车）
    }
    // 压力继电器（YT1226）：给定值 30 %（下限 0.15 MPa）、幅差 30 %（上限 0.20 MPa）
    const psw = _comp(sys, 'psw1');
    if (psw && typeof psw.update === 'function') {
        psw.setPoint = 30;
        psw.differential = 30;
        psw.update(psw.pressure);
    }
    await _sleep(300);
    if (sys.redrawAll) sys.redrawAll();
}

// ═══════════════════════════════════════════════════════════════
// 故障配置（走工具栏「故障设置」界面）
// ═══════════════════════════════════════════════════════════════

/**
 * 故障设置（走工具栏「故障设置」界面）
 * ⚠ `name` 不带序号前缀（界面会自动编号）
 */
export const FAULT_CONFIGS = {
    /** 滑油滤器脏堵：10 s 后滑油低压自动停车（127 号阀得电，停车故障复位后失电） */
    'lo-filter-clog': {
        id: 'lo-filter-clog',
        name: '滑油滤器脏堵',
        system: '主机滑油系统',
        alarm: 'SHUTDN',
        check() { const M = _ac600(window.sys); return !!(M && M.loFilterClog); },
        trigger() { const M = _ac600(window.sys); if (M && M.setLoFilterClog) M.setLoFilterClog(true); },
        repair() { const M = _ac600(window.sys); if (M && M.setLoFilterClog) M.setLoFilterClog(false); },
    },
};

/** 确保「值班呼叫 Watch calling」对话框已打开（关闭时先点顶部「ECR watch」打开） */
async function _ensureWatchCall(sys) {
    const c = _kc(sys);
    if (!c) return false;
    if (!c._watchCallOpen) {
        _firePartClick(c, 'watch-box');
        await _waitFor(sys, s => { const k = _kc(s); return !!(k && k._watchCallOpen); }, 3000);
        await _sleep(350);
    }
    return !!c._watchCallOpen;
}

/**
 * 演示「失职报警延时」修改（走配置界面：右键 → 参数设置 → 填值 → 点保存）
 * ⚠ 必须在 _resetRig() 之后调用（reset 会把 repeatDelay 恢复成默认 180 s = 3 min）
 */
async function _demoSetRepeatDelay(wf, value) {
    const sys = _sysOf(wf);
    const c = _kc(sys);
    if (!c) return false;
    const target = Number(value);
    await _resetRig(sys);      // 演示从干净状态开始（复位会把延时恢复 180 s，随后改为目标值）

    // ① 在报警系统面板上点右键（与真实操作一致：fire contextmenu 调出上下文菜单）
    const stage = c.group.getStage && c.group.getStage();
    const rect = (stage && stage.container) ? stage.container().getBoundingClientRect() : { left: 0, top: 0 };
    const box = c.group.getClientRect ? c.group.getClientRect() : { x: 0, y: 0 };
    c.group.fire('contextmenu', {
        evt: {
            clientX: rect.left + box.x + 80,
            clientY: rect.top + box.y + 16,
            preventDefault() { },
        },
    });
    await _sleep(600);

    // ② 点上下文菜单里的「参数设置」
    const menu = document.getElementById('comp-context-menu');
    let item = null;
    if (menu) item = Array.prototype.filter.call(menu.children, el => String(el.textContent).trim() === '参数设置')[0] || null;
    if (item) {
        await wf._flashDomElement(item, '选择「参数设置」，打开配置界面', 1800);
        item.click();
    } else {
        c.showConfigDialog();          // 兜底：上下文菜单未出现时直接弹配置界面
    }
    await _sleep(800);

    // ③ 高亮「失职报警延时 Repeat delay」输入框并填入新值
    const input = document.getElementById('diag_repeatDelay');
    if (input) {
        await wf._flashDomElement(input, `把失职报警延时由 ${c.model.repeatDelay} s（3 min）改为 ${target} s`, 2600);
        input.value = String(target);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await _sleep(400);
    }

    // ④ 指向并真正按下「保存」
    const btns = Array.prototype.filter.call(document.querySelectorAll('button'),
        b => String(b.textContent).trim() === '保存');
    const saveBtn = btns[btns.length - 1];
    if (saveBtn) {
        await wf._flashDomElement(saveBtn, '点「保存」确认修改失职报警延时', 1800);
        saveBtn.click();
    }
    await _sleep(700);

    // ⑤ 生效兜底（保存未生效时补写，保证演示不中断）
    if (Number(c.model.repeatDelay) !== target) c.onConfigUpdate({ id: c.id, repeatDelay: target });
    return Number(c.model.repeatDelay) === target;
}

/** 轮机员安全系统（Dead Man）面板 */
const _dm = (sys) => _comp(sys, 'deadman');

/** 点部件（click 事件） */
async function _pressClick(sys, compId, partId) {
    _firePartClick(_comp(sys, compId), partId);
    await _sleep(350);
}

/**
 * 按住轮机员安全系统的自复位旋钮某一半（mousedown）→ 松开（stage mouseup 使指针回中位）。
 * 旋钮只响应 mousedown，所以不能用 fire('click')。
 */
async function _pressDeadmanSwitch(sys, partId) {
    const dm = _dm(sys);
    if (!dm) return false;
    const node = dm.getClickablePartNode && dm.getClickablePartNode(partId);
    if (!node) return false;
    node.fire('mousedown', { evt: {} });
    await _sleep(150);
    if (sys.stage) sys.stage.fire('mouseup', { evt: {} });   // 松手：自复位旋钮回中位
    await _sleep(250);
    return true;
}

/** 打开（或关闭）轮机员安全系统的「时间设置」对话框 */
async function _ensureTimeDialog(sys, open = true) {
    const el = () => document.getElementById('deadman_time_dlg');
    const visible = () => { const d = el(); return !!(d && d.style.display !== 'none'); };
    if (open) {
        if (!visible()) await _pressClick(sys, 'deadman', 'ecr-time');
        await _waitFor(sys, visible, 4000);
    } else if (visible()) {
        const btn = document.getElementById('dm-close');
        if (btn) btn.click();                 // 非模态对话框：点右上角 × 关闭
        await _sleep(350);
    }
    return visible();
}

/** 在时间设置对话框里设定 预警时间 / 报警时间（单位 min） */
async function _setDeadmanTimes(wf, sys, preMin, alarmMin) {
    const dm = _dm(sys);
    if (!dm) return false;
    await _ensureTimeDialog(sys, true);
    const setOne = async (id, val, tip) => {
        const el = document.getElementById(id);
        if (!el) return false;
        await wf._flashDomElement(el, tip, 2200);
        el.value = String(val);
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await _sleep(300);
        return true;
    };
    await setOne('dm-pre', preMin, `预警时间改为 ${preMin} min`);
    await setOne('dm-alarm', alarmMin, `报警时间改为 ${alarmMin} min（${Math.round(alarmMin * 60)} s）`);
    return Number(dm.dead.preWarn) === Number(preMin) && Number(dm.dead.alarmTime) === Number(alarmMin);
}

/**
 * 报警模型查询小工具
 *   _activeAlarm：该测点当前是否有活动报警（当前报警 / 报警组页里能看到）
 *   _histAlarm  ：该测点是否已进入报警历史（报警消失后才进历史）
 */
const _activeAlarm = (sys, tagId) => { const M = _M(sys); return !!(M && M.alarms.some(a => a.tagId === tagId)); };
const _histAlarm = (sys, tagId) => { const M = _M(sys); return !!(M && M.history.some(h => h.tagId === tagId)); };

/**
 * 当前列表页 / 报警组页里某测点所占的行部件 id（row-N），供自动演示箭头精确定位。
 * 行顺序随报警排序变化，因此每帧按表格数据实时反查，不写死行号。
 */
function _rowPartOfTag(sys, tagId) {
    const c = _kc(sys);
    if (c) {
        try {
            const spec = c._tableSpec ? c._tableSpec() : null;
            if (spec && Array.isArray(spec.rows)) {
                const idx = spec.rows.findIndex(r => (r.cells || []).some(cl => cl && String(cl.text || '').trim() === tagId));
                const local = idx - (c._rowOffset || 0);
                if (local >= 0 && local < 21) return 'row-' + local;
            }
        } catch (e) { /* ignore */ }
    }
    return 'row-0';
}

/**
 * 用 MIMIC 上的手摇泵加压 / 减压按钮把压力调到目标值（每点一次 ±0.01 MPa）。
 * 与真实操作一致：反复点击 hp-up / hp-dn，直到压力表指到目标值。
 * which：'pt' = PT-101 侧手摇泵（hp-up / hp-dn，压力 m.handP）
 *        'psw' = 压力继电器侧手摇泵（hp2-up / hp2-dn，压力 m.handP2）
 */
async function _setHandPressure(sys, target, which = 'pt') {
    const mim = _comp(sys, 'lomimic');
    if (!mim || !mim.m) return false;
    const m = mim.m;
    const isPsw = which === 'psw';
    const key = isPsw ? 'handP2' : 'handP';
    const up = isPsw ? 'hp2-up' : 'hp-up';
    const dn = isPsw ? 'hp2-dn' : 'hp-dn';
    let guard = 0;
    while (Math.abs(m[key] - target) > 0.004 && guard++ < 60) {
        _firePartClick(mim, m[key] > target ? dn : up);
        await _sleep(140);
    }
    await _sleep(300);
    return Math.abs(m[key] - target) <= 0.004;
}

/**
 * 转动压力继电器（YT1226）的调节螺钉：
 *   which='set' → 给定值螺钉（每格 2 %），dir=+1 升 / -1 降
 *   which='diff' → 幅差螺钉（每格 2 %），dir=+1 升 / -1 降
 * 组件为螺钉提供了 turnSetScrew() / turnDiffScrew() 程序化接口（供自动演示）。
 */
async function _turnScrew(sys, which, dir, times) {
    const psw = _comp(sys, 'psw1');
    if (!psw) return false;
    for (let i = 0; i < times; i++) {
        if (which === 'set') psw.turnSetScrew(dir);
        else psw.turnDiffScrew(dir);
        await _sleep(160);
    }
    await _sleep(200);
    return true;
}

/**
 * 组件右键菜单 →「参数设置」：与真实操作一致（fire contextmenu 弹菜单，再点菜单项）。
 * 返回配置对话框是否已打开（以压力继电器的 diag_lowSet 字段为判据）。
 */
async function _openCompConfig(wf, sys, compId) {
    const comp = _comp(sys, compId);
    if (!comp) return false;
    const stage = comp.group.getStage && comp.group.getStage();
    const rect = (stage && stage.container) ? stage.container().getBoundingClientRect() : { left: 0, top: 0 };
    const box = comp.group.getClientRect ? comp.group.getClientRect() : { x: 0, y: 0 };
    comp.group.fire('contextmenu', {
        evt: {
            clientX: rect.left + box.x + box.width / 2,
            clientY: rect.top + box.y + box.height / 2,
            preventDefault() { },
        },
    });
    await _sleep(500);
    const menu = document.getElementById('comp-context-menu');
    const item = menu
        ? Array.prototype.filter.call(menu.children, el => String(el.textContent).trim() === '参数设置')[0] || null
        : null;
    if (item) {
        if (wf && wf._flashDomElement) await wf._flashDomElement(item, '选择「参数设置」，打开参数界面', 1600);
        item.click();
    } else {
        comp.showConfigDialog();       // 兜底：上下文菜单未出现时直接弹配置界面
    }
    await _sleep(700);
    return !!document.getElementById('diag_lowSet');
}

// ═══════════════════════════════════════════════════════════════
// 工作流
// ═══════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════
// 操作流程（多页工程：跨页操作一律先写 { type:'page', page:n }）
// ═══════════════════════════════════════════════════════════════

const _lo = (sys) => _comp(sys, 'lomimic');
const _bridge = (sys) => _comp(sys, 'ac600-bridge');
const _ac600 = (sys) => (sys && sys.ac600) || null;

/** 演示前复位：TIC-101 回自动（SV 45 ℃ / OUT 55 % / 温度 45 ℃）、清减速与报警、车钟回 NAV FULL */
function _resetAlarmDemo(sys) {
    const M = _ac600(sys);
    if (M) {
        M.cancelSLD = false;
        M.sldCancelled = false;
        M.sldPre = null;
        M.slowDown = false;
        M.sldAwaitReset = false;
        M.sldCauses = {};
        M.messages = [];
        M.alarm = false;
        M.alarmText = '';
        M.acked = true;
        M.silenced = false;
        try { M.setLeverById('nav-full', M.controlPos); } catch (e) { /* ignore */ }
    }
    const lo = _lo(sys);
    if (lo && lo.m) {
        const m = lo.m;
        m.pid.auto = true;
        m.pid.sv = 45;
        m.pid.out = 55;
        m.temp = 45;
        m.pid.pv = 45;
        lo._loSld = false;
        lo._loSldT = 0;
        lo._loPre = false;
    }
    const p = _bridge(sys);
    if (p) { p._menuPage = null; p._subPage = null; p._histRows = []; }
}

/**
 * 真实拖动驾控台车钟手柄到指定档位（用鼠标事件：mousedown → mousemove… → mouseup）
 * @param {number} idx 档位索引（TELEGRAPH：0 = NAV FULL … 3 = SLOW … 5 = STOP）
 */
async function _dragTelegraphTo(sys, compId, idx) {
    const c = _comp(sys, compId);
    const stage = sys && sys.stage;
    if (!c || !stage) return false;
    const cv = stage.container().querySelector('canvas');
    const part = c._parts && c._parts.telegraph;
    if (!cv || !part) return false;
    const rect = cv.getBoundingClientRect();
    const minY = c._telMinY, maxY = c._telMaxY;
    const startY = (c._telSlider && typeof c._telSlider.y === 'function') ? c._telSlider.y() : minY;
    const targetY = minY + (idx / 10) * (maxY - minY);
    const lx = part.x + part.w / 2;
    const toScreen = (ly) => {
        const abs = c.group.getAbsoluteTransform().point({ x: lx, y: ly });
        // Konva 的指针坐标是 CSS 像素（getAbsoluteTransform 同样是 CSS 像素空间），
        // 不能再乘 canvas 的像素比，否则派发点会偏（实测 dpr=1.5 时拖不动）
        return { x: rect.left + abs.x * (rect.width / stage.width()), y: rect.top + abs.y * (rect.height / stage.height()) };
    };
    const send = (type, ly) => {
        const p = toScreen(ly);
        cv.dispatchEvent(new MouseEvent(type, {
            bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 0,
        }));
    };
    send('mousemove', startY);
    send('mousedown', startY);
    await _sleep(120);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
        send('mousemove', startY + (targetY - startY) * (i / steps));
        await _sleep(70);
    }
    send('mouseup', targetY);
    await _sleep(500);
    return true;
}

/**
 * 真实拖动「机旁调速手柄」大表盘到指定转速（鼠标事件；起拖点必须落在手柄上）
 * @param {number} rpm 目标转速（正车 0~68 / 倒车 0~−55）
 */
async function _dragLocalDialTo(sys, compId, rpm) {
    const c = _comp(sys, compId);
    const stage = sys && sys.stage;
    if (!c || !stage) return false;
    const cv = stage.container().querySelector('canvas');
    const part = c._parts && c._parts['local-dial'];
    if (!cv || !part) return false;
    const rect = cv.getBoundingClientRect();
    const cx = part.x + part.w / 2, cy = part.y + part.h / 2;   // 表盘圆心
    const MAXD = 135;
    const degOf = (v) => (v >= 0 ? (Math.min(68, v) / 68) * MAXD : (Math.max(-55, v) / 55) * MAXD);
    const cur = (c.model && typeof c.model.localSpeed === 'number') ? c.model.localSpeed : 0;
    const a0 = degOf(cur) * Math.PI / 180;
    const a1 = degOf(rpm) * Math.PI / 180;
    const R = 50;                                                // 手柄指示条半径（按在手柄上）
    const toScreen = (a) => {
        const abs = c.group.getAbsoluteTransform().point({ x: cx + Math.sin(a) * R, y: cy - Math.cos(a) * R });
        return { x: rect.left + abs.x * (rect.width / stage.width()), y: rect.top + abs.y * (rect.height / stage.height()) };
    };
    const send = (type, a) => {
        const p = toScreen(a);
        cv.dispatchEvent(new MouseEvent(type, {
            bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 0,
        }));
    };
    send('mousemove', a0);
    send('mousedown', a0);
    await _sleep(120);
    for (let i = 1; i <= 12; i++) {
        send('mousemove', a0 + (a1 - a0) * (i / 12));
        await _sleep(60);
    }
    send('mouseup', a1);
    await _sleep(400);
    return true;
}


// ── 主机起动功能测试（新流程 1）操作辅助 ─────────────────────────

/** 点击部件直到条件成立（已成立则不点，避免把开关点过头） */
async function _clickUntil(sys, compId, partId, cond, maxN = 4) {
    const c = _comp(sys, compId);
    for (let i = 0; i < maxN; i++) {
        let ok = false;
        try { ok = !!cond(sys); } catch (e) { ok = false; }
        if (ok) return true;
        _firePartClick(c, partId);
        await _sleep(350);
    }
    try { return !!cond(sys); } catch (e2) { return false; }
}

/**
 * 在部件范围内的左/右半区派发**真实鼠标点击**（带坐标）——
 * 三档旋钮类部件靠指针位置判断顺/逆时针，合成 `fire('click')` 没有指针会一律按顺时针。
 */
async function _clickPartAt(sys, compId, partId, side = 'right') {
    const c = _comp(sys, compId);
    const stage = sys && sys.stage;
    if (!c || !stage) return false;
    const cv = stage.container().querySelector('canvas');
    const p = c._parts && c._parts[partId];
    if (!cv || !p) return false;
    const rect = cv.getBoundingClientRect();
    const lx = p.x + (side === 'left' ? p.w * 0.25 : p.w * 0.75);
    const ly = p.y + p.h / 2;
    const abs = c.group.getAbsoluteTransform().point({ x: lx, y: ly });
    const x = rect.left + abs.x * (rect.width / stage.width()), y = rect.top + abs.y * (rect.height / stage.height());
    ['mousedown', 'mouseup', 'click'].forEach((t) => cv.dispatchEvent(new MouseEvent(t, {
        bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0,
    })));
    await _sleep(260);
    return true;
}

/** 把三档起动旋钮（BLOW / AUTO / SLOW）转到指定档：按左右半区点到位，连点无效再兜底置位 */
async function _clickKnobTo(sys, compId, partId, target) {
    const M = _ac600(sys);
    if (!M) return false;
    const order = ['BLOW', 'AUTO', 'SLOW'];
    for (let i = 0; i < 4 && M.startKnob !== target; i++) {
        const cur = order.indexOf(String(M.startKnob || 'AUTO'));
        const want = order.indexOf(target);
        await _clickPartAt(sys, compId, partId, want < cur ? 'left' : 'right');
        await _sleep(220);
    }
    if (M.startKnob !== target) M.setStartKnob(target, 'LOCAL');   // 兜底（合成点击转不过去时）
    return M.startKnob === target;
}

/** 演示前复位到「冷态待命」：清停机 / 报警 / 超速 / 慢降锁存，并把主机停稳（不动气动侧，留给第 2 步演示） */
async function _resetStartDemo(sys) {
    const M = _ac600(sys);
    if (!M) return;
    M.shutDown = false; M.overspeedTripped = false; M._osLevelTrip = null;
    M.slowDown = false; M.sldCauses = {}; M.sldAwaitReset = false; M.sldPre = null; M.sldCancelled = false;
    M.loLowLowShd = false; M.jcwLowShd = false;
    M.emStopped = false; M.emStopLatched = false; M.emStopBy = null;
    M.cancelSHD = false; M.cancelSLD = false; M.cancelLimits = false;
    M.cancelSHDBy = { BRIDGE: false, ECR: false, LOCAL: false };
    M.cancelSLDBy = { BRIDGE: false, ECR: false, LOCAL: false };
    M.cancelLimBy = { BRIDGE: false, ECR: false, LOCAL: false };
    M.shdResetArmed = false; M._shdStopAck = false;
    M.alarm = false; M.alarmText = ''; M.messages = []; M.acked = true; M.silenced = false;
    await _ensureEngineStopped(sys);
    // 默认工况：副车钟回 FWE（备车要由驾驶台 / 集控台两步切换），控制权在机旁
    M.engineMode = 'FWE';
    M.modeReq = null;
    if (M.controlPos !== 'LOCAL') { try { M.setControlPos('LOCAL'); } catch (e) { M.controlPos = 'LOCAL'; } }
}

/** 把主机停稳：控制权回驾驶台、车钟回 STOP，等转速降到 0 */
async function _ensureEngineStopped(sys) {
    const M = _ac600(sys);
    if (!M) return false;
    if (M.isStopped) return true;
    try { M.setControlPos('BRIDGE'); } catch (e) { M.controlPos = 'BRIDGE'; }
    await _dragTelegraphTo(sys, 'ac600-bridge', 5);       // 5 = STOP
    await _waitEngineStopped(sys, 60000);
    return !!M.isStopped;
}


// ── 主机调速功能测试（流程 2）操作辅助 ─────────────────────────

/** 演示前复位：清停机/报警/超速锁存，三处车钟回 STOP，主机停稳，控制权放回机旁，副车钟回 FWE */
async function _resetSpeedDemo(sys) {
    const M = _ac600(sys);
    if (!M) return;
    M.shutDown = false; M.overspeedTripped = false; M._osLevelTrip = null;
    M.slowDown = false; M.sldCauses = {}; M.sldAwaitReset = false; M.sldPre = null; M.sldCancelled = false;
    M.loLowLowShd = false; M.jcwLowShd = false;
    M.emStopped = false; M.emStopLatched = false; M.emStopBy = null;
    M.cancelSHD = false; M.cancelSLD = false; M.cancelLimits = false;
    M.alarm = false; M.alarmText = ''; M.messages = []; M.acked = true; M.silenced = false;
    M.modeReq = null; M.transferReq = null;
    await _ensureEngineStopped(sys);                 // 会先把控制权给驾驶台，再拉车钟回 STOP
    M.leverRpm = { BRIDGE: 0, ECR: 0, LOCAL: 0 };    // 三处车钟都回 STOP（控制权转移要求车钟一致）
    M.localSpeed = 0;
    M.engineMode = 'FWE';
    if (M.controlPos !== 'LOCAL') { try { M.setControlPos('LOCAL'); } catch (e) { M.controlPos = 'LOCAL'; } }
}

/** 把驾驶台车钟拖到指定档位索引（TELEGRAPH：0=NAV FULL、3=SLOW、5=STOP、1=FULL） */
async function _bridgeLeverTo(sys, idx) {
    await _dragTelegraphTo(sys, 'ac600-bridge', idx);
    await _sleep(500);
    return _ac600(sys).rpmCmd;
}

/** 手动把冷却口开度（OUT）按 ▼ 一路减小，直到小于 limit（每按一次 5 %，最多 30 次） */
async function _lowerCoolingOut(sys, limit = 5) {
    const c = _lo(sys);
    if (!c || !c.m) return false;
    for (let i = 0; i < 30; i++) {
        if (c.m.pid.out < limit) break;
        _firePartClick(c, 'pid-sv-dn');
        await _sleep(300);
    }
    return c.m.pid.out < limit;
}

// ── 主机安全保护装置（Safety System）操作辅助 ─────────────────────────

/** Shut Down 页带 Cancelled 灯（可越控）的条目 key */
const _SHD_CANCEL_KEYS = ['thrust', 'tc', 'jcw', 'eicu-a-c', 'eicu-b-c'];
/** Slow Down 页带 Cancelled 灯（可越控）的条目 key（全部 23 项都可越控） */
const _SLD_CANCEL_KEYS = ['sld', 'lo-p', 'lo-t', 'pco-nf', 'pco-t', 'thrust', 'mbrg', 'hps', 'jcw-p',
    'jcw-t', 'scav', 'exh-t', 'exh-d', 'vib', 'mist', 'wear', 'eicu-a', 'eicu-b', 'cyl', 'stern', 'thr-r',
    'jcw-l', 'jcw-c'];

/** 某行是否已选中 */
const _safSelIs = (c, page, key) => !!(c && c._safSel && c._safSel.page === page && c._safSel.key === key);

/** 某项是否已被逐项越控（Cancelled 灯变红） */
const _safIsCancelled = (c, page, key) => !!(c && typeof c._safIsCancelled === 'function' && c._safIsCancelled(page, key));

/** 该页所有可越控项是否全部越控 */
const _allSafCancelled = (c, page, keys) => keys.every((k) => _safIsCancelled(c, page, k));

/** 演示前复位：驾控台回主界面、清逐项越控、清三个 Cancel 与报警 */
function _resetSafetyDemo(sys) {
    const c = _bridge(sys);
    const M = _ac600(sys);
    if (c) {
        c._menuPage = null;
        c._subPage = null;
        c._directPage = null;
        c._safSel = null;
        c._safCancelled = {};
        c._safPrevShd = false;
        c._safPrevSld = false;
        c._safAutoShd = false;
        c._safAutoSld = false;
        c._safetyViewMode = 'all';
        c._listOffset = 0;
        c._cancel = { shd: false, sld: false, lim: false };
        c._menuNextRefresh = 0;
        try { c._renderBand(); c._renderMenu(); c._redraw(); } catch (e) { /* ignore */ }
    }
    if (M) {
        M.cancelSHDBy = { BRIDGE: false, ECR: false, LOCAL: false };
        M.cancelSLDBy = { BRIDGE: false, ECR: false, LOCAL: false };
        M.cancelLimBy = { BRIDGE: false, ECR: false, LOCAL: false };
        M.cancelSHD = false;
        M.cancelSLD = false;
        M.cancelLimits = false;
        M.sldCancelled = false;
        M.autoCancelLimits = false;
        M.cancelAlarmOn = { shd: false, sld: false, lim: false };
        M.messages = [];
        M.alarm = false;
        M.alarmText = '';
        M.acked = false;
        M.silenced = false;
    }
}

/** 点一个部件并等条件成立 */
async function _clickAwait(sys, compId, partId, cond, timeout = 6000) {
    await _click(sys, compId, partId);
    if (cond) await _waitFor(sys, cond, timeout, 120);
    await _sleep(400);
}

// ── 主机超速保护实验（RPM Detector）操作辅助 ─────────────────────────

const _ecr = (sys) => _comp(sys, 'ac600-ecr');
const _pneu = (sys) => _comp(sys, 'ac600-pneumatic');

/** 集控室换向车钟逐档打到指定档位（'ASTERN' | 'STOP' | 'AHEAD'），等价于点击手柄左/右半区 */
function _setEcRev(sys, pos) {
    const c = _pneu(sys);
    if (!c) return null;
    const ORDER = ['ASTERN', 'STOP', 'AHEAD'];
    const ti = ORDER.indexOf(pos);
    let guard = 0;
    while (c.getEcRev() !== pos && guard++ < 4) {
        const i = ORDER.indexOf(c.getEcRev());
        c.stepEcRev(ti > i ? 1 : -1);
    }
    return c.getEcRev();
}

/**
 * 等主机按降速程序停到 0（车钟已拉回 STOP）。
 * 68 → 57 rpm 走 Load Down 程序（2 min），57 → 0 走减速度限制（3 rpm/s），共约 2.5 min。
 * 每 15 s 用演示提示报一次当前转速，避免学员以为卡住。
 */
async function _waitEngineStopped(sys, maxMs = 260000) {
    const t0 = Date.now();
    let nextTip = 0;
    const wf = sys && sys.workflowComp;
    while (Date.now() - t0 < maxMs) {
        const M = _ac600(sys);
        if (!M || M.isStopped) return true;
        const el = Date.now() - t0;
        if (el >= nextTip) {
            nextTip = el + 15000;
            try {
                if (wf && typeof wf._tipWorkflow === 'function') {
                    wf._tipWorkflow(`主机降速中：当前 ${Number(M.rpm).toFixed(1)} rpm`
                        + '（Load Down 程序 68→57 rpm 约 2 min，之后按 3 rpm/s 减到停）', 7000);
                }
            } catch (e) { /* ignore */ }
        }
        await _sleep(500);
    }
    const M = _ac600(sys);
    return !!(M && M.isStopped);
}

/** RPM Detector 页当前的编辑输入框（_beginDetEdit 追加到 body，无 id，取最后一个） */
function _detInputEl() {
    const list = document.querySelectorAll('body > input');
    return list.length ? list[list.length - 1] : null;
}

/**
 * 双击 RPM Detector 页的白底数值框 → 填值 → 回车确认。
 * 组件用「450 ms 内两次 click」判定双击（不响应 dblclick），因此这里连点两次。
 */
async function _setDetValue(sys, field, value) {
    const c = _ecr(sys);
    if (!c) return false;
    const id = `det-edit-${field}`;
    const fire = () => {
        const n = c.getClickablePartNode(id);
        if (n && typeof n.fire === 'function') { n.fire('click'); return true; }
        return false;
    };
    for (let i = 0; i < 4; i++) {
        c._detLastClick = null;
        fire();
        await _sleep(90);
        fire();
        await _sleep(320);
        const inp = _detInputEl();
        if (inp) {
            inp.value = String(value);
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
            await _sleep(350);
            return true;
        }
        await _sleep(200);
    }
    return false;
}

/** 演示前复位：清超速试验开关与超速停车，两块面板回主界面、关掉报警 */
function _resetOverspeedDemo(sys) {
    const M = _ac600(sys);
    if (M) {
        M.overspeedTripped = false;
        M._osTestArmed = true;
        M.shutDown = false;
        M.shdResetArmed = false;
        M._shdStopAck = false;
        M.cancelSHD = false;
        M.cancelSLD = false;
        M.loLowLowShd = false;
        M.jcwLowShd = false;
        M.emStopped = false;
        M.emStopLatched = false;
        M.engineReady = true;
        M.startBlocked = false;
        M.alarm = false;
        M.alarmText = '';
        M.messages = [];
        M.acked = true;
        M.silenced = false;
        M.cancelAlarmOn = { shd: false, sld: false, lim: false };
        M.overspeedTest = {
            simOn: false, simRpm: 65.0, osTestOn: false, osTestRpm: 78.0, osLevel: 78.0,
            msg: '', msgUntil: 0,
        };
    }
    // 气动侧回到工作位（主起动阀工作 / 空气分配器工作 / 控制空气导通），
    // 否则主机永远"未备车"，超速试验复位后 engineReady 也不会恢复
    const p = _pneu(sys);
    if (p) {
        if (typeof p.setTwoWay === 'function') p.setTwoWay('mv2a', false);
        if (typeof p.setThreeWay === 'function') p.setThreeWay('b', false);
        if (typeof p.setBlock === 'function') p.setBlock(false);
        if (typeof p._syncStartBlock === 'function') p._syncStartBlock();
    }
    ['ac600-bridge', 'ac600-ecr'].forEach((cid) => {
        const c = _comp(sys, cid);
        if (!c) return;
        c._menuPage = null;
        c._subPage = null;
        c._directPage = null;
        c._listOffset = 0;
        c._safSel = null;
        c._safCancelled = {};
        c._cancel = { shd: false, sld: false, lim: false };
        c._detLastClick = null;
        c._detEditing = false;
        c._menuNextRefresh = 0;
        try { c._renderBand(); c._renderMenu(); c._redraw(); } catch (e) { /* ignore */ }
    });
}

export const PROJECT_WORKFLOWS = {
    // ═══════════════════════════════════════════════════════
    //  1. 集控室停车气路分析（第 4 页：气动操纵系统）
    // ═══════════════════════════════════════════════════════
    'ecr-stop-air': {
        id: 'ecr-stop-air', name: '1. 集控室停车气路分析',
        steps: [
            {
                msg: '第 1 步：识别盘车机连锁阀 115。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v115',
            },
            {
                msg: '第 2 步：测试题——盘车机连锁阀的作用。',
                mode: 'quiz',
                quizConfig: {
                    question: '盘车机连锁阀（115）的作用是什么？',
                    options: [
                        '盘车机合上盘车时切断控制气路，使主机无法起动，防止带着盘车机起车',
                        '盘车时向主机提供起动空气，帮助盘车机带转主机',
                        '只在驾驶台操纵时起作用，集控室操纵时不起作用',
                        '盘车机脱开后自动把主机加速到慢转转速',
                    ],
                    answer: 0,
                    analysis: '盘车机合上时，机械顶杆把 115 阀推到另一阀位，切断通往起动控制气路的控制空气，起动空气送不到气缸；盘车机脱开后阀复位、控制气恢复，才允许起动主机。',
                },
            },
            {
                msg: '第 3 步：识别集控室起动阀 63。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v63',
            },
            {
                msg: '第 4 步：识别集控室停车阀 64。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v64',
            },
            {
                msg: '第 5 步：测试题——手柄在停车位和起动位时 63、64 的状态。',
                mode: 'quiz',
                quizConfig: {
                    question: '集控室操纵手柄在「停车」位与「起动」位时，63（起动阀）和 64（停车阀）的阀位是？',
                    options: [
                        '停车位：63 在下位、64 在上位；起动位：63 在上位、64 仍在上位（继续断油）',
                        '停车位：63 在上位、64 在下位；起动位：63 在上位、64 在下位',
                        '停车位和起动位两只阀都在下位，只有调速区才动作',
                        '停车位：63、64 都在上位；起动位：63 下位、64 上位',
                    ],
                    answer: 0,
                    analysis: '停车区与起动区（手柄角度 ≤ −40°）64 都在上位，停车信号经 85→38→23→128 送到泵顶泄油阀断油；63 只在起动区（−50°…−40°）上位，把控制气送到 91 号或门阀去开主起动阀。手柄进入调速区后两阀都回下位。',
                },
            },
            {
                msg: '第 6 步：识别正常停车阀 25。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v25',
            },
            {
                msg: '第 7 步：识别安保停车电磁阀 127。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v127',
            },
            {
                msg: '第 8 步：该气动操纵系统停油的原理。',
                mode: 'quiz',
                quizConfig: {
                    question: '该气动操纵系统是怎样实现停油（断油）的？',
                    options: [
                        '停车信号（64 在上位或 84／127 得电）经 85→38→23 送到 128 或门阀，泵顶泄油阀控制口有气，把高压油泵的供油旁通卸掉，实际喷油量为 0',
                        '直接把燃油供给泵停掉，使燃油压力降到 0',
                        '关闭高压油泵前的进油阀，让油泵吸不到油',
                        '把调速器给定置 0，让油泵齿条回到 0 位',
                    ],
                    answer: 0,
                    analysis: '停油是「气动卸油」而不是停泵或关阀：128 输出有气时，高压油泵顶部的泄油阀把柱塞腔与回油接通，泵的供油被旁通；所以油门刻度不为 0，实际喷油量也是 0。停车故障复位（64 回下位、127 失电）后泄油阀失气，才恢复按刻度喷油。',
                },
            },
        ],
    },

    // ═══════════════════════════════════════════════════════
    //  2. 集控室正车换向气路分析（第 4 页：气动操纵系统）
    // ═══════════════════════════════════════════════════════
    'ecr-reverse-air': {
        id: 'ecr-reverse-air', name: '2. 集控室正车换向气路分析',
        steps: [
            {
                msg: '第 1 步：车钟在停车、凸轮轴在正车，识别正车控制阀 10。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'ec-rev', msg: '车钟手柄放在停车位',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            if (c.setSelector) c.setSelector('V80', true);      // 80 号阀 → 集控室操纵
                            _setEcRev(sys, 'STOP');
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) < 8, 30000, 200);
                            // 凸轮若还在倒车，先扳到正车让它回正，再回停车
                            if (c._fpPos > 0.5) {
                                _setEcRev(sys, 'AHEAD');
                                await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._fpPos < 0.1; }, 12000, 100);
                                _setEcRev(sys, 'STOP');
                            }
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v10', msg: '正车控制阀 10',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    if (!c) return false;
                    // 演练 / 评估模式：必须**真的点过「10 号阀」**才算识别完成
                    //   （BaseComponent 每次点击部件都会写 sys.lastClickedId / lastClickedPartId = "组件id/部件id"）
                    const clicked10 = (sys.lastClickedId === 'ac600-pneumatic')
                        && String(sys.lastClickedPartId || '').endsWith('/v10');
                    return clicked10 && c.getEcRev() === 'STOP' && Number(c._fpPos) < 0.15;
                },
            },
            {
                msg: '第 2 步：识别倒车控制阀 11。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v11',
            },
            {
                msg: '第 3 步：车钟转到倒车位，观察阀 11 动作与燃油凸轮换向。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ec-rev', msg: '车钟手柄扳到倒车位',
                        async act() {
                            const sys = _sysOf(this);
                            _setEcRev(sys, 'ASTERN');
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._airTest('v11Out'); }, 8000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v11', msg: '倒车控制阀 11 换向动作',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-cam', msg: '燃油凸轮由正车换到倒车',
                        async act() {
                            const sys = _sysOf(this);
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._fpPos > 0.9; }, 10000, 100);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    return !!c && c.getEcRev() === 'ASTERN' && Number(c._fpPos) > 0.85;
                },
            },
            {
                msg: '第 4 步：识别空气分配器倒车状态指示阀 56。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v56',
            },
            {
                msg: '第 5 步：测试题——换向完成时双座止回阀 50 的状态。',
                mode: 'quiz',
                quizConfig: {
                    question: '换向完成时，双座止回阀（或门）50 的状态是？',
                    options: [
                        '只有空气分配器凸轮位置与车令相同，50 输出有气 —— 作为「凸轮已换向到位」的确认信号',
                        '正车、倒车两路同时有气，50 输出无气',
                        '两路都没有气，50 的输出经泄放口排空',
                        '阀门振动，50 的输出压力脉动',
                    ],
                    answer: 0,
                    analysis: '或门阀（双座止回阀）是「谁有气就输出谁」的逻辑：某一侧进气时，气压把钢球压向另一侧座面，既保证出口有气、又封住另一路。换向到位后只有当前转向的指示阀（55 或 56）有气，50 稳定输出，这个输出就是换向完成的确认信号；换向过程中两路都无气时钢球居中、输出也无气。',
                },
            },
        ],
    },

    // ═══════════════════════════════════════════════════════
    //  3. 集控室正车起动气路分析（第 4 页：气动操纵系统）
    //    起动许可：集控室换向车钟必须在正车（否则起动空气送不到气缸）
    // ═══════════════════════════════════════════════════════
    'ecr-start-air': {
        id: 'ecr-start-air', name: '3. 集控室正车起动气路分析',
        steps: [
            {
                msg: '第 1 步：识别起动指令输出阀 33。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v33',
            },
            {
                msg: '第 2 步：识别起动控制阀 27。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'start-ctrl-valve',
            },
            {
                msg: '第 3 步：识别慢转控制电磁阀 28。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'slow-solenoid',
            },
            {
                msg: '第 4 步：集控室车钟推到正车，手柄推到起动位，看阀 27 与主、辅起动阀动作。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄从停车推到起动位',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            _setEcRev(sys, 'AHEAD');                 // 换向车钟在正车（起动许可）
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._fpPos < 0.1; }, 12000, 100);
                            c.setEctel(-45);                          // 推到起动位
                            await _waitFor(sys, s => {
                                const m = _ac600(s);
                                return !!m && (m.starting || m._cylTurn || Math.abs(m.rpm) > 1);
                            }, 8000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'start-ctrl-valve', msg: '27 号阀换向、控制气进入执行气缸',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'main-valve', msg: '主起动阀活塞动作、通道打开',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'slow-valve', msg: '辅起动阀（慢转起动阀）动作',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'START'
                        && (m.starting || m._cylTurn || m.running || Math.abs(m.rpm) > 1);
                },
            },
            {
                msg: '第 5 步：手柄拉回停车，慢转开关打慢转，看阀 28 动作。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄拉回停车位',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (c) c.setEctel(-55);
                        },
                    },
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'knob-slow', msg: '慢转开关打到「慢转」',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            if (c.getSlowKnob() !== 'SLOW') c.toggleSlowKnob();
                            await _waitFor(sys, s => {
                                const k = _pneu(s);
                                return !!k && !!k._mv3Parts.abc2 && !!k._mv3Parts.abc2.shift;
                            }, 4000, 100);
                            if (c._mv3Parts.abc2 && c._mv3Parts.abc2.shift) this._s5 = true;
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'slow-solenoid', msg: '28 号慢转电磁阀得电、阀位切换',
                        async act() { },
                    },
                ],
                check() {
                    // ⚠ 演练 / 评估模式不会执行 op 的 act()，所以判据不能依赖 act 里设的标记，
                    //    必须用组件真实状态：手柄在停车位 + 慢转开关在「慢转」+ 28 号阀确实动作过
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    if (!c || c.getEctelZone() !== 'STOP' || c.getSlowKnob() !== 'SLOW') return false;
                    const abc2 = c._mv3Parts && c._mv3Parts.abc2;
                    const acted = !!(abc2 && abc2.shift)          // 正在得电（阀位在导通气路的一侧）
                        || !!(c._slowT > 0)                        // 已在 10 s 计时中
                        || !!c._slowDone;                          // 10 s 慢转已完成、失电
                    return acted;
                },
            },
            {
                msg: '第 6 步：再推到起动位，看慢转气路下阀 27 与两只起动阀的动作。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄再推到起动位',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            c.setEctel(-45);
                            await _waitFor(sys, s => {
                                const m = _ac600(s);
                                return !!m && (m.starting || m._cylTurn || Math.abs(m.rpm) > 1);
                            }, 8000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'start-ctrl-valve', msg: '27 号阀再次换向',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'main-valve', msg: '主起动阀动作',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'slow-valve', msg: '辅起动阀动作（慢转时小流量带转）',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'START'
                        && (m.starting || m._cylTurn || m.running || Math.abs(m.rpm) > 1);
                },
            },
            {
                msg: '第 7 步：测试题——慢转起动气路和正常起动气路的区别。',
                mode: 'quiz',
                quizConfig: {
                    question: '慢转起动气路与正常（正车）起动气路的主要区别是？',
                    options: [
                        '慢转时 28 号慢转电磁阀得电，控制气只经辅起动阀（小流量）进气，主机低速转几转；正常起动时 27 号阀换向，控制气同时开主起动阀（大流量）与辅起动阀，起动空气把主机带到发火转速',
                        '慢转与正常起动走完全相同的阀件，只是手柄推的角度不同',
                        '慢转时主起动阀打开、辅起动阀关闭；正常起动时两只阀都关闭',
                        '慢转只在机旁操纵时才有，集控室操纵没有慢转气路',
                    ],
                    answer: 0,
                    analysis: '慢转（盘车后检查）只要小流量：28 号慢转电磁阀得电，控制气经辅起动阀进入气缸，主机低速转几转即可。正常起动要求 27 号阀换向，控制气同时送到主起动阀与辅起动阀的执行气缸，主通道打开后大流量起动空气把主机带过发火转速。',
                },
            },
            {
                msg: '第 8 步：识别空气分配器控制阀 26。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v26',
            },
            {
                msg: '第 9 步：手柄转到调速区，看停油解除、高压油泵开始喷油。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄从起动位转到调速区',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            c.setEctel(-25);
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && Number(k._pumpOut) > 0; }, 8000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-pump', msg: '泄油阀失气、高压油泵按刻度喷油',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    return !!c && c.getEctelZone() === 'RUN' && Number(c._pumpOut) > 0;
                },
            },
            {
                msg: '第 10 步：识别油气并进控制阀 32。',
                mode: 'find', target: 'ac600-pneumatic', subTarget: 'v32',
            },
            {
                msg: '第 11 步：测试题——阀 32 的作用及工作原理。',
                mode: 'quiz',
                quizConfig: {
                    question: '油气并进控制阀 32（单向节流阀）的作用与工作原理是？',
                    options: [
                        '装在 33 号阀的泄放回路上：正向进气时经单向阀自由通过，反向泄放时节流限流，使起动指令延时约 3 s 才消失，起动空气与燃油在时间上部分重叠（油气并进），保证可靠发火',
                        '只允许单向流动、反向完全截止，纯粹当单向阀用，与起动时序无关',
                        '把 0.7 MPa 控制气减压到 0.3 MPa 后再送执行气缸',
                        '超压时向大气泄放，起安全阀作用',
                    ],
                    answer: 0,
                    analysis: '32 是单向节流阀：进气方向阻力很小（单向阀打开），泄放方向只能经小孔节流排出，于是 33 号阀的泄放被拉慢（约 3 s）。这样在起动空气进入气缸的同时，燃油侧也已经建立供油（油气并进），主机不会因断油而起不来。',
                },
            },
        ],
    },

    // ═══════════════════════════════════════════════════════
    //  4. 运行中换向操作（第 4 页：气动操纵系统）
    //    集控室遥控：换向车钟给方向、调速手柄给大小；64 号阀在调速区为下位，
    //    车钟入口无气 ⇒ 车钟先扳到倒车也不会换向，必须把手柄拉回停车/起动区才生效
    // ═══════════════════════════════════════════════════════
    'running-reverse': {
        id: 'running-reverse', name: '4. 运行中换向操作',
        steps: [
            {
                msg: '第 1 步：集控室遥控，车钟正车，手柄推到起动位，转速升到 25 转以上。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'ac600-pneumatic', part: 'v80', msg: '80 号阀切到「集控」',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (c && c.setSelector) c.setSelector('V80', true);
                        },
                    },
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ec-rev', msg: '换向车钟扳到正车',
                        async act() {
                            const sys = _sysOf(this);
                            _setEcRev(sys, 'AHEAD');
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._fpPos < 0.1; }, 12000, 100);
                        },
                    },
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '操纵手柄推到起动位',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            c.setEctel(-45);
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) >= 25, 30000, 100);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'START' && c.getEcRev() === 'AHEAD'
                        && Math.abs(m.rpm) >= 25;
                },
            },
            {
                msg: '第 2 步：手柄推到调速区最大转速，主机转速升到 40 转以上。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄推到调速区最大',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            c.setEctel(45);
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) > 40, 40000, 100);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'RUN' && Math.abs(m.rpm) > 40;
                },
            },
            {
                msg: '第 3 步：车钟拉到倒车——64 在下位、车钟入口无气，不执行换向。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ec-rev', msg: '车钟扳到倒车位（手柄仍在调速区）',
                        async act() {
                            const sys = _sysOf(this);
                            _setEcRev(sys, 'ASTERN');
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v64', msg: '64 号停车阀仍在下位，换向指令送不出去',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    if (!c) return false;
                    const v64up = !!(c._mechSt && c._mechSt.v64 && c._mechSt.v64.up);
                    return c.getEcRev() === 'ASTERN' && !v64up
                        && Number(c._fpPos) < 0.15 && !c._airTest('v64Out');
                },
            },
            {
                msg: '第 4 步：手柄拉到最低转速，转速降到最低稳定转速附近。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄拉到调速区最低',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            c.setEctel(-39);
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) < 30, 60000, 200);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'RUN' && Math.abs(m.rpm) < 30;
                },
            },
            {
                msg: '第 5 步：手柄拉到停车位，管路有气，实施倒车换向，阀 56 到左位。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄拉到停车位（64 转上位）',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            c.setEctel(-55);
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) < 10, 60000, 200);
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._fpPos > 0.9; }, 15000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-cam', msg: '燃油泵换向凸轮由正车换到倒车',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v56', msg: '空气分配器倒车指示阀 56 到左位',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'STOP'
                        && Number(c._fpPos) > 0.85 && c._airTest('v56Out');
                },
            },
            {
                msg: '第 6 步：手柄推到起动位，主机先强制制动、再反向起动。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄推到起动位',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            c.setEctel(-45);
                            await _waitFor(sys, s => { const m = _ac600(s); return !!m && m.rpm < -5; }, 30000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'main-valve', msg: '主起动阀打开，起动空气反向带转',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'START' && m.rpm < -5;
                },
            },
            {
                msg: '第 7 步：转速过发火转速后，手柄推到调速区，倒车稳定运行。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'ectel', msg: '手柄推到调速区',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            await _waitFor(sys, s => { const m = _ac600(s); return !!m && m.rpm < -25; }, 30000, 100);
                            c.setEctel(25);
                            await _waitFor(sys, s => { const m = _ac600(s); return !!m && m.rpm < -30; }, 40000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'gov', msg: '电子调速器按倒车车令闭环，转速稳定',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.getEctelZone() === 'RUN' && m.rpm < -20 && m.rpmCmd < -20;
                },
            },
        ],
    },

    // ═══════════════════════════════════════════════════════
    //  5. 机旁应急操纵气路分析（第 4 页：气动操纵系统）
    //    100 → 机旁：控制权落机旁；锁定臂应急 + P 压紧 ⇒ 油门归调油手轮；
    //    105 选通 29/30 上端（正/倒车），101 按住时 103→128 卸油断油、起动空气带转，松手给油
    // ═══════════════════════════════════════════════════════
    'local-emergency-air': {
        id: 'local-emergency-air', name: '5. 机旁应急操纵气路分析',
        steps: [
            {
                msg: '第 1 步：100 号阀转回机旁，看停车气路与换向气路。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'ac600-pneumatic', part: 'slow-ctrl-valve', msg: '100 号阀转到「机旁」',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            if (!c.isLocal100()) _firePartClick(c, 'slow-ctrl-valve');
                            await _waitFor(sys, s => {
                                const k = _pneu(s); const m = _ac600(s);
                                return !!k && !!m && k.isLocal100() && m.controlPos === 'LOCAL';
                            }, 6000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v102', msg: '停车气路：102 上位 → 103 → 128 卸油',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && c.isLocal100() && m.controlPos === 'LOCAL'
                        && c._airTest('v100UpOut') && c._airTest('v102Out') && c._airTest('v128Out');
                },
            },
            {
                msg: '第 2 步：A 手柄松开、锁定臂打应急、P 压紧，油门改机旁。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'ac600-local', part: 'lc-a', msg: 'A 锁紧手柄松开',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (m && m.setLockHandleA) m.setLockHandleA(false);
                        },
                    },
                    {
                        type: 'switch', target: 'ac600-local', part: 'lc-arm', msg: '锁定臂打到「应急」',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (m && m.setBlockingArm) m.setBlockingArm('EMERGENCY');
                        },
                    },
                    {
                        type: 'knob', target: 'ac600-local', part: 'lc-p', msg: 'P 压紧手轮压紧（油门拉杆接手轮 B）',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (m && m.setImpactAngle) m.setImpactAngle(-135);
                            await _waitFor(sys, s => { const k = _ac600(s); return !!k && k.fuelLinkSource && k.fuelLinkSource() === 'HANDBWHEEL'; }, 6000, 100);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const m = _ac600(sys);
                    return !!m && m.isFuelLocal() && m.fuelLinkSource && m.fuelLinkSource() === 'HANDBWHEEL';
                },
            },
            {
                msg: '第 3 步：机旁换向手柄推到倒车，看倒车换向（30→11→凸轮）。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'ac600-pneumatic', part: 'v105', msg: '105 打到「倒车」',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            const m = _ac600(sys);
                            if (m && m.setReversing105) m.setReversing105('ASTERN');
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._airTest('v30Out') && k._fpPos > 0.9; }, 12000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-cam', msg: '燃油泵换向凸轮换到倒车',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    return !!c && c._v5State && c._v5State.V105 === true
                        && c._airTest('v30Out') && Number(c._fpPos) > 0.85;
                },
            },
            {
                msg: '第 4 步：换向手柄推到正车，看正车换向（29→10→凸轮）。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'ac600-pneumatic', part: 'v105', msg: '105 打到「正车」',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            const m = _ac600(sys);
                            if (m && m.setReversing105) m.setReversing105('AHEAD');
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && k._airTest('v29Out') && k._fpPos < 0.1; }, 12000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-cam', msg: '燃油泵换向凸轮回正车',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    return !!c && c._v5State && c._v5State.V105 === false
                        && c._airTest('v29Out') && Number(c._fpPos) < 0.15;
                },
            },
            {
                msg: '第 5 步：按住 101 起动按钮，看停油气路与起动气路。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'ac600-pneumatic', part: 'v101', msg: '按住 101 起动阀（不松手）',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            const node = c.getClickablePartNode && c.getClickablePartNode('v101');
                            if (node) node.fire('mousedown', { evt: {} });
                            else if (c.model && c.model.pressStartValve101) c.model.pressStartValve101();
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) > 5, 30000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-pump', msg: '101 上位 → 103 → 128 卸油：实际不喷油',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'main-valve', msg: '起动气路：主起动阀打开，起动空气带转',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    return !!c && !!m && !!m.localMan.startHeld && c._airTest('v101Out')
                        && c._airTest('v128Out') && Number(c._pumpOut) < 0.5 && Math.abs(m.rpm) > 5;
                },
            },
            {
                msg: '第 6 步：转速过 25 转后松开按钮，调油手轮转到 50 %，稳定运行。',
                mode: 'check',
                op: [
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-cam', msg: '待转速升到 25 转以上',
                        async act() {
                            const sys = _sysOf(this);
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) > 25, 45000, 100);
                        },
                    },
                    {
                        type: 'btn', target: 'ac600-pneumatic', part: 'v101', msg: '松开 101 起动阀',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            if (!c) return;
                            const node = c.getClickablePartNode && c.getClickablePartNode('v101');
                            if (node) node.fire('mouseup', { evt: {} });
                            else if (c.model && c.model.releaseStartValve101) c.model.releaseStartValve101();
                            await _waitFor(sys, s => { const k = _pneu(s); return !!k && Number(k._pumpOut) > 1; }, 6000, 100);
                        },
                    },
                    {
                        type: 'knob', target: 'ac600-local', part: 'lc-b', msg: '调油手轮转到 50 %',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (m && m.setFuelHandwheel) m.setFuelHandwheel(50);
                            await _waitFor(sys, s => Math.abs((_ac600(s) || {}).rpm || 0) > 20, 30000, 100);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const m = _ac600(sys);
                    return !!m && !m.localMan.startHeld && Number(m.localMan.fuel) >= 45
                        && Math.abs(m.rpm) > 20 && m.running;
                },
            },
        ],
    },

    // ═══════════════════════════════════════════════════════
    //  6. 驾驶台操纵气路分析（第 4 页 + 第 1/2 页副车钟）
    //    80 → 驾控：遥控时序由模型自动操纵 84/86/88/90；
    //    车钟 STOP ⇒ 84 得电断油；非 STOP ⇒ 86/88 按方向得电、90 起动；
    //    转速过发火转速 ⇒ 84/90 同时失电、按调速器油量运行
    // ═══════════════════════════════════════════════════════
    'bridge-air': {
        id: 'bridge-air', name: '6. 驾驶台操纵气路分析',
        steps: [
            {
                msg: '第 1 步：80 号阀转驾控，车钟在停车，看 84/86/88/90 与停油气路。',
                mode: 'check',
                op: [
                    {
                        type: 'switch', target: 'ac600-pneumatic', part: 'v80', msg: '80 号阀转到「驾控」',
                        async act() {
                            const sys = _sysOf(this);
                            const c = _pneu(sys);
                            const m = _ac600(sys);
                            if (!c) return;
                            c.setSelector('V80', false);
                            if (m && m.setLeverAt) m.setLeverAt(0, 'BRIDGE');    // 驾驶台车钟放停车位
                            await _waitFor(sys, s => { const k = _ac600(s); return !!k && k.controlPos === 'BRIDGE'; }, 6000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v84', msg: '84 停车电磁阀得电 → 128 卸油，停油',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v86', msg: '86 正车阀失电',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v88', msg: '88 倒车阀失电',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v90', msg: '90 起动阀失电',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    if (!c || !m) return false;
                    const S = (k) => !!(c._mv3Parts && c._mv3Parts[k] && c._mv3Parts[k].shift);
                    return c._v5State && c._v5State.V80 === false && m.controlPos === 'BRIDGE'
                        && S('v84') && !S('v86') && !S('v88') && !S('v90')
                        && Number(c._pumpOut) < 0.5;
                },
            },
            {
                msg: '第 2 步：驾控台请求 Standby，集控台回令，副车钟进备车。',
                mode: 'check',
                op: [
                    {
                        type: 'btn', target: 'ac600-bridge', part: 'mode-standby', msg: '驾控台按 Standby（请求）',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (m && m.requestEngineMode) m.requestEngineMode('STANDBY', 'BRIDGE');
                            await _sleep(400);
                        },
                    },
                    {
                        type: 'btn', target: 'ac600-ecr', part: 'mode-standby', msg: '集控台按 Standby（回令）',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (m && m.requestEngineMode) m.requestEngineMode('STANDBY', 'ECR');
                            await _waitFor(sys, s => (_ac600(s) || {}).engineMode === 'STANDBY', 6000, 100);
                        },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const m = _ac600(sys);
                    return !!m && m.engineMode === 'STANDBY' && !m.modeReq;
                },
            },
            {
                msg: '第 3 步：回气动页，车钟推到 NAV FULL，看 84/86/90 的时序。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'btel', msg: '驾驶台车钟推到 NAV. FULL',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (!m || !m.setLeverAt) return;
                            m.setLeverAt(68, 'BRIDGE');
                            await _waitFor(sys, s => { const k = _ac600(s); return !!k && k.running && Math.abs(k.rpm) > 40; }, 60000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v86', msg: '86 正车阀保持得电（正车换向）',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v84', msg: '发火后 84 失电：恢复喷油',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v90', msg: '发火后 90 同时失电：起动空气撤除',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    if (!c || !m) return false;
                    const S = (k) => !!(c._mv3Parts && c._mv3Parts[k] && c._mv3Parts[k].shift);
                    return m.running && Math.abs(m.rpm) > 40 && m.leverRpm.BRIDGE > 60
                        && S('v86') && !S('v84') && !S('v90') && m._camDir === 1;
                },
            },
            {
                msg: '第 4 步：车钟拉到 EMCY ASTERN，看停油→换向→反向起动。',
                mode: 'check',
                op: [
                    {
                        type: 'knob', target: 'ac600-pneumatic', part: 'btel', msg: '车钟直接拉到 EMCY ASTERN（应急倒车）',
                        async act() {
                            const sys = _sysOf(this);
                            const m = _ac600(sys);
                            if (!m || !m.setLeverAt) return;
                            m.setLeverAt(-55, 'BRIDGE');
                            await _waitFor(sys, s => { const k = _ac600(s); return !!k && k.rpm < -20; }, 60000, 100);
                        },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'v88', msg: '88 倒车阀得电（倒车换向）',
                        async act() { },
                    },
                    {
                        type: 'observe', target: 'ac600-pneumatic', part: 'fuel-pump', msg: '先断油停车，换向到位后反向起动、恢复喷油',
                        async act() { },
                    },
                ],
                check() {
                    const sys = _sysOf(this);
                    const c = _pneu(sys);
                    const m = _ac600(sys);
                    if (!c || !m) return false;
                    const S = (k) => !!(c._mv3Parts && c._mv3Parts[k] && c._mv3Parts[k].shift);
                    return m.leverRpm.BRIDGE < -50 && m.rpm < -20 && m.running
                        && S('v88') && !S('v86') && m._camDir === -1;
                },
            },
        ],
    },
};

// ═══════════════════════════════════════════════════════════
// 页面定义（多页工程：页 0 索引 + 10 个电路页）
//   页 1~5  主机遥控系统 AC 600（驾控台 / 集控台 / 机旁 / 气动操纵系统 / MIMIC）
//   页 6~10 船舶机舱监视报警系统 K-Chief 600
// ═══════════════════════════════════════════════════════════

export const PROJECT_PAGES = [
    { id: 0, name: '索引', type: 'index' },
    {
        id: 1, name: '主机遥控系统 AC 20 驾控台', comps: ['ac600-bridge'],
        desc: '驾驶台 AC 20 操纵面板：状态条（副车钟 / 特殊模式 / 控制位置 / Eng. Ready / System Ready）、'
            + 'M/E RPM 表、起动空气压力表、FUEL QUANTITY 表、SETP / LEVER 柱状指示、'
            + 'Cancel SHD / SLD / Limits 越控、ACK 确认与消音、右侧 NAVIGATION FULL 车钟与'
            + 'Bridge / ECR / Local 控制位置、At Sea / Stand By / FWE 工况、EM.STOP 应急停车；'
            + '菜单 Alarms / Limiters / Control Pos / Misc Menu / Fine Tuning / '
            + 'Safety System / Engine State / Engine Modes / Seq Diagram / HOME',
    },
    {
        id: 2, name: '主机遥控系统 AC 20 集控台', comps: ['ac600-ecr'],
        desc: '集控室 AC 20 操纵面板：与驾控台同一版式，控制位置默认在 ECR；'
            + '车钟、越控、确认/消音、工况灯与应急停车同驾控台',
    },
    {
        id: 3, name: '主机遥控系统机旁面板（AC 20）', comps: ['ac600-local'],
        desc: 'AC 20 机旁操纵面板：车钟档位（Nav.Full … Emp.Astern）、At Sea / Stand By / FWE、'
            + 'Bridge / ECR / Local 位置灯、Wrong Way / Lamp Test、状态指示矩阵'
            + '（本地/集控室/驾驶台控制、控制权强制获取、减速、停车、辅助鼓风机、'
            + '盘车机脱开、空气分配器、主起动阀、备车未完成、负荷限制、起动阻塞/失败）、'
            + '试灯、EM STOP（试灯右侧，起动失败灯下方）、机旁应急操纵台'
            + '（100 操作部位转换阀、101 起动阀、102 停车阀、105 手动换向阀、'
            + 'B 油门调节手轮、A 锁紧手柄、锁定臂、P 压紧手轮、电动执行器、油门拉杆）、'
            + '盘车机遥控盒与盘车机控制箱、三只机旁仪表',
    },
    {
        id: 4, name: '主机气动操纵系统（AC 20）', comps: ['ac600-pneumatic'],
        desc: 'AC 20（MC 主机）气动操纵系统图（简化版）：起动空气 28.3 bar → 手动截止阀 → 调压阀 → 单向阀 →'
            + '控制空气 7.0 bar；控制气源两位三通阀、盘车机及联锁机械两位三通阀、慢转电磁阀、或门阀、'
            + '起动控制阀 / 慢转控制阀（均为气动两位五通）、主起动阀与慢转起动阀（并联在起动空气主管上）、'
            + '空气分配器、气缸起动阀；含转速与工作/阻塞指示',
    },
    {
        id: 5, name: '气动操纵系统原图（AC 20）', comps: ['ac-pneumatic-scan'],
        desc: 'AC 20 气动操纵系统的完整系统图（扫描原图）：VIT 控制 / VIT 伺服机构、高压燃油泵与卸油阀、'
            + '调速器控制（电动执行器 / 调压阀）、安保断油电磁阀、机旁与集控操纵台、'
            + '盘车机与转速传感器、正倒车换向凸轮、空气分配器、主起动阀与慢转起动阀、'
            + '控制气源供气单元与各压力开关；支持滚轮缩放与拖动查看细节',
    },
    {
        id: 6, name: '现场总线型主机遥控系统', comps: ['ac600-mimic'],
        desc: 'AC 600 系统结构 MIMIC：驾驶台 / 两翼（Bridge Unit、Order Printer、'
            + 'Bridge Wing Manoeuvring Unit）、集控室（Control Room Manoeuvring Unit、'
            + 'Start/Stop Speedset Lever、Indicating Panel Unit）、双 CAN 总线、'
            + '机舱（机旁操纵台、MEI、ESU、RAi16、DGU + Servo Unit、双测速单元、电动执行器）',
    },
    {
        id: 7, name: '报警系统主界面', comps: ['kchief'],
        desc: 'K-Chief 600 操作站 Home 菜单：表格视图（当前报警 / 标签一览 / 被闭锁标签…）、'
            + '工艺流程图入口、Dock 报警组计数、报警确认与测点报警参数设置',
    },
    {
        id: 8, name: '延伸报警单元', comps: ['extunit'],
        desc: '驾驶室 / 轮机长 / 大管轮 / 二管轮 / 三管轮 / 电机员六块值班面板：'
            + 'On Watch 值班位置、Duty 值班交接、延伸报警就地确认、轮机员呼叫',
    },
    {
        id: 9, name: '现场总线型监视报警系统', comps: ['topo'],
        desc: 'K-Chief 600 现场总线型机舱监视与报警系统拓扑：住舱 / 驾驶台（WCU、OS、WBU）、'
            + '集控室（OS/SGW、Printer、UPS、CAN Bus 3 / Ethernet 1·2）、机舱（CAN Bus 1·2、'
            + 'dPSC 分布式处理单元 RDi-32 / RDo-16 / RAi-16 / RAo-8 / RAi-10tc / RIO-C4、LOS、MOS）',
    },
    {
        id: 10, name: '轮机员安全系统', comps: ['deadman'],
        desc: '轮机员安全系统（Dead Man System）三块操作面板：集控室操作面板、机舱左入口面板、'
            + '机舱右入口面板；自复位启停旋钮、任意复位按钮清零、预警/报警时间设置，'
            + '超时触发 DEADMAN 报警并延伸至驾驶室与轮机长值班面板',
    },
    {
        id: 11, name: '主机滑油系统', comps: ['lomimic', 'psw1'],
        desc: '主机滑油系统流程图：柴油机 → 滑油循环柜 → 两台并联滑油泵（截止阀/泵/单向阀）'
            + ' → 旁通与滑油冷却器 → 三通调节阀 → 滤器 → YT1226 压力开关与压力变送器 → 柴油机右下入口；'
            + '含温度传感器与 PID 调节器面板、两台滑油泵控制面板',
    },
    {
        id: 12, name: '主机缸套冷却水温度控制系统', comps: ['cwmimic', 'cwpid'],
        desc: '主机高温冷却水（缸套淡水）系统 MIMIC：主机 → 缸套水加热器 / 造水机 / 旁通 → 高温淡水冷却器、'
            + '两台高温冷却淡水泵、三通调节阀、除气柜与膨胀水柜、TT 温度变送器与温度表；'
            + '右侧 LDCL 温度 PID 调节器面板（AUTO / MANU 切换、SV 设定、P/I/DB 与报警限参数）',
    },
];

// ═══════════════════════════════════════════════════════════
// 组件配置（1920 × 1080 基准坐标）
// ═══════════════════════════════════════════════════════════

export const componentConfigs = [
    // ══ 主机遥控系统（页 1~5）：AC 20 面板 + AC 600 其余装置 ══
    { Class: Ac20ConsolePanel, id: 'ac600-bridge', variant: 'bridge', x: -160, y: 30, page: 1, visible: true },
    { Class: Ac20ConsolePanel, id: 'ac600-ecr', variant: 'ecr', x: -160, y: 30, page: 2, visible: true },
    { Class: Ac20LocalPanel, id: 'ac600-local', x: -160, y: 30, page: 3, visible: true },
    { Class: Ac20PneumaticSystem, id: 'ac600-pneumatic', x: -160, y: 5, page: 4, visible: true },
    { Class: PneumaticScan, id: 'ac-pneumatic-scan', x: -160, y: 5, page: 5, visible: true },
    { Class: Ac600Mimic, id: 'ac600-mimic', x: 260, y: 30, page: 6, visible: true },

    // ══ 船舶机舱监视报警系统 K-Chief 600（页 6~10）══
    { Class: KChiefConsole, id: 'kchief', x: -160, y: 20, page: 7, visible: true },
    { Class: ExtensionAlarmUnit, id: 'extunit', x: -150, y: 20, page: 8, visible: true },
    { Class: FieldbusTopology, id: 'topo', x: -100, y: 5, page: 9, visible: true },
    { Class: DeadmanPanel, id: 'deadman', x: -120, y: 50, page: 10, visible: true },
    { Class: MainEngineLubeOilMimic, id: 'lomimic', x: -120, y: 10, page: 11, visible: true },
    { Class: PressRelay, id: 'psw1', x: 220, y: 30, page: 11, visible: true, lowStart: 0, lowEnd: 0.5, diffStart: 0.02, diffEnd: 0.12, setPoint: 30, differential: 30 },

    // ══ 主机缸套冷却水温度控制系统（页 11）══
    { Class: CoolingWaterMimic, id: 'cwmimic', x: -150, y: 40, page: 12, visible: true },
    { Class: CoolingWaterPID, id: 'cwpid', x: 1280, y: 510, page: 12, visible: true },

    // ══ 7 种标准仪表（默认隐藏，通过「选择仪表」调出）══
    { Class: Multimeter, id: 'multimeter', x: 700, y: 200, page: 7, visible: false },
    { Class: MF47Multimeter, id: 'mf47-panel', x: 700, y: 200, page: 7, visible: false },
    { Class: Oscilloscope_tri, id: 'osc', x: 700, y: 200, page: 7, visible: false },
    { Class: SignalGenerator, id: 'sg', x: 700, y: 200, page: 7, visible: false },
    { Class: ProcessCalibrator, id: 'cali', x: 700, y: 200, page: 7, visible: false },
    { Class: ElecMeter, id: 'elecmeter', x: 700, y: 200, page: 7, visible: false },
    { Class: RealMegohmMeter, id: 'megohm', x: 700, y: 200, page: 7, visible: false },
];

// ═══════════════════════════════════════════════════════════
// 工具栏快捷操作
// ═══════════════════════════════════════════════════════════

export function initSlider(sys) {
    if (!sys) return;
    sys._noBlinkHighlight = true;
}

export function applyAllPresets(opts) {
    // 本工程为纯数据监视系统（无电气/管路端口），无需接线
    if (opts && opts.init) return;
    const sys = _sysOf(this);
    if (!sys) return;
}

export async function applyStartSystem() {
    const sys = _sysOf(this);
    if (!sys) return;
    await _resetRig(sys);            // 冷态干净起点：清报警 / 参数回初值 / 滑油 MIMIC 正常
    await _startEngineRig(sys);      // 起动系统 → 直接进入海上全速运行工况
    if (sys.pageMgr) sys.pageMgr.navigateTo(1);
    sys.redrawAll && sys.redrawAll();
}

/** 5 点步进：依次让每个测点进入报警状态，便于逐点观察（再按一次切换下一个） */
let _step5Idx = 0;
export function fiveStep() {
    const sys = _sysOf(this);
    const M = _M(sys);
    if (!M) return;
    const order = [null, 'ME-LO-P', 'ME-CW-T', 'ME-FO-P', 'AUX-BLR-L', 'BLG-LV'];
    _step5Idx = (_step5Idx + 1) % order.length;
    const cur = order[_step5Idx];
    // 清掉上一次注入
    ['ME-LO-P', 'ME-CW-T', 'ME-FO-P', 'AUX-BLR-L', 'AUX-AC-T', 'BLG-LV'].forEach(id => M.setFault(id, false));
    if (cur) {
        M.setFault(cur, true);
        const tag = M.tag(cur);
    } else {
    }
    if (sys.pageMgr) sys.pageMgr.navigateTo(1);
    sys.redrawAll && sys.redrawAll();
}
