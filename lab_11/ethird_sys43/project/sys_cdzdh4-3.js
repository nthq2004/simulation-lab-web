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
 *        （点击起动系统 → 驾控、海上航行 → 滑油系统两台泵方式改手动 → 停运行泵 →
 *         滑油低压保护动作、主机自动停车 → 驾控台消音应答 →
 *         恢复：先起动 1# 滑油泵，再把两台泵打回自动 → 车钟拉回 STOP 复位停车）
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
import reduceValvePrinciple from '../images/reduce-valve-principle.png';
import solenoidValveAppearance from '../images/solenoid-valve-appearance.png';
import solenoidValvePrinciple from '../images/solenoid-valve-principle.png';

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
        m.pumps.p1.on = true; m.pumps.p1.overload = false; m.pumps.p1.auto = true;
        m.pumps.p2.on = false; m.pumps.p2.overload = false; m.pumps.p2.auto = true;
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

/** 集控台 AC 20 面板的默认限制参数（与 Ac600ConsolePanel._limState() 初始值一致） */
const _AC20_LIM_DEFAULTS = {
    scav: { p1: 0, f1: 50, p2: 1.15, f2: 80, p3: 2.3, f3: 100 },
    torque: { r1: 0, f1: 50, r2: 65, f2: 90, r3: 72, f3: 110 },
    fuelIndex: { level: 105 },
    slowDown: { level: 40 },
    steady: { rpm: 21 },
    chiefRpm: { ahead: 68, astern: 55 },
    accel: { rpm: 57, rate: 2 },
    decel: { rpm: 57, rate: -3 },
    loadUp: { from: 57, to: 68, time: 3 },
    loadDown: { from: 57, to: 68, time: 2 },
    slowTurn: { stopMin: 20, durS: 10 },
    critical: { lo: 30, hi: 37 },
};

/**
 * 演示前复位集控台面板：回到主菜单、限制参数恢复默认值，
 * 保证「Set Limiter 改参数」能真实演示从默认值改到目标值的过程。
 */
function _resetParamPanelDemo(sys) {
    const c = _ecr(sys);
    if (c) {
        c._menuPage = null;
        c._subPage = null;
        c._directPage = null;
        c._misc2Active = false;
        c._limLastClick = null;
        c._lim = {};
        Object.keys(_AC20_LIM_DEFAULTS).forEach((k) => { c._lim[k] = { ..._AC20_LIM_DEFAULTS[k] }; });
        c._limEdit = {};
        Object.keys(_AC20_LIM_DEFAULTS).forEach((k) => { c._limEdit[k] = { ..._AC20_LIM_DEFAULTS[k] }; });
        c._limEditing = false;
        if (typeof c._renderBand === 'function') c._renderBand();
        if (typeof c._renderMenu === 'function') c._renderMenu();
    }
    const M = _ac600(sys);
    if (M) {
        M.limits = M.limits || {};
        Object.assign(M.limits, {
            accelRate: 2, decelRate: 3,
            loadUpFrom: 57, loadUpTo: 68, loadUpTime: 3,
            loadDownFrom: 57, loadDownTo: 68, loadDownTime: 2,
            critLo: 30, critHi: 37, critRiseSp: 37, critFallSp: 50,
            maxAhead: 68, maxAstern: 55, steadyMin: 21,
        });
    }
}

/** Set Limiters 页：双击文本框 → DOM 输入框出现 → 填值 → 回车提交（与真实操作一致） */
async function _editLimiterValue(sys, key, field, value) {
    const c = _ecr(sys);
    if (!c) return false;
    const partId = `lim-${key}-${field}`;
    if (!c.getClickablePartNode || !c.getClickablePartNode(partId)) return false;
    _firePartClick(c, partId);
    await _sleep(140);
    _firePartClick(c, partId);            // 450 ms 内第二次点击 = 双击 → 进入编辑
    await _sleep(420);
    const inp = document.getElementById(`ac600_lim_${key}_${field}`);
    if (!inp) return false;
    inp.focus();
    inp.value = String(value);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await _sleep(420);
    return true;
}

/** Set Limiters 页：点击某行的 SAVE 按钮保存（行未修改时按钮不存在） */
async function _saveLimiterRow(sys, key) {
    const c = _ecr(sys);
    if (!c) return false;
    const ok = _firePartClick(c, `lim-save-${key}`);
    await _sleep(500);
    return ok;
}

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

/** AC 20：把控制地点复位为集控台（由气动页 100 / 80 号阀决定：100 遥控、80 集控） */
function _resetControlToEcr(sys) {
    const p = _pneu(sys);
    if (p && typeof p.setSelector === 'function') {
        p.setSelector('V5B', false);    // 100 号阀 → 遥控
        p.setSelector('V80', true);     // 80 号阀 → 集控（控制地点＝集控台 ECR）
    }
    const M = _ac600(sys);
    if (M && typeof M.setControlFromValve === 'function') {
        try { M.setControlFromValve('ECR'); } catch (e) { /* ignore */ }
    }
}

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
    _resetControlToEcr(sys);   // 控制地点复位为集控台（AC 20：100 / 80 号阀决定）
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
    //  1. 气动阀件的识别（AC 20 气动操纵系统，第 4 页）
    // ═══════════════════════════════════════════════════════
    'pneu-valve-identify': {
        id: 'pneu-valve-identify',
        name: '1. 气动阀件的识别',
        steps: [
            {
                msg: '第 1 步：识别阀29。',
                mode: 'find',
                target: 'ac600-pneumatic',
                subTarget: 'v29',
            },
            {
                msg: '第 2 步：填空——阀门29的类型是？',
                mode: 'fill',
                target: 'ac600-pneumatic',
                part: 'v29',
                fields: [
                    { label: '类型', answer: ['双座止回阀', '或门阀'], placeholder: '输入阀门类型' },
                ],
            },
            {
                msg: '第 3 步：识别阀32。',
                mode: 'find',
                target: 'ac600-pneumatic',
                subTarget: 'v32',
            },
            {
                msg: '第 4 步：填空——阀门32的类型是？',
                mode: 'fill',
                target: 'ac600-pneumatic',
                part: 'v32',
                fields: [
                    { label: '类型', answer: '单向节流阀', placeholder: '输入阀门类型' },
                ],
            },
            {
                msg: '第 5 步：识别阀59。',
                mode: 'find',
                target: 'ac600-pneumatic',
                subTarget: 'v59',
            },
            {
                msg: '第 6 步：填空——阀59的类型是？',
                mode: 'fill',
                target: 'ac600-pneumatic',
                fields: [
                    { label: '类型', answer: '减压阀', placeholder: '输入阀门类型' },
                ],
            },
            {
                msg: '第 7 步：识别阀80。',
                mode: 'find',
                target: 'ac600-pneumatic',
                subTarget: 'v80',
            },
            {
                msg: '第 8 步：填空——阀80的类型是？',
                mode: 'fill',
                target: 'ac600-pneumatic',
                part: 'v80',
                fields: [
                    { label: '类型', answer: '两位五通阀', placeholder: '输入阀门类型' },
                ],
            },
            {
                msg: '第 9 步：识别阀84。',
                mode: 'find',
                target: 'ac600-pneumatic',
                subTarget: 'v84',
            },
            {
                msg: '第 10 步：填空——阀84的类型是？',
                mode: 'fill',
                target: 'ac600-pneumatic',
                part: 'v84',
                fields: [
                    { label: '类型', answer: ['电磁两位三通阀', '两位三通阀'], placeholder: '输入阀门类型' },
                ],
            },
            {
                msg: '第 11 步：识别阀10。',
                mode: 'find',
                target: 'ac600-pneumatic',
                subTarget: 'v10',
            },
            {
                msg: '第 12 步：填空——阀10的类型是？',
                mode: 'fill',
                target: 'ac600-pneumatic',
                part: 'v10',
                fields: [
                    { label: '类型', answer: ['气控两位三通阀', '两位三通阀'], placeholder: '输入阀门类型' },
                ],
            },
            {
                msg: '第 13 步：识别阀118。',
                mode: 'find',
                target: 'ac600-pneumatic',
                subTarget: 'air-distributor',
            },
            {
                msg: '第 14 步：填空——阀118的类型是？',
                mode: 'fill',
                target: 'ac600-pneumatic',
                part: 'air-distributor',
                fields: [
                    { label: '类型', answer: ['手动两位两通阀', '两位两通阀'], placeholder: '输入阀门类型' },
                ],
            },
        ],
    },

    // ═══════════════════════════════════════════════════════
    //  2. 减压阀的维护和拆装（测试题）
    // ═══════════════════════════════════════════════════════
    'reduce-valve-maintenance': {
        id: 'reduce-valve-maintenance',
        name: '2. 减压阀的维护和拆装',
        steps: [
            {
                msg: '第 1 步：测试题——主机遥控系统的气动操纵部分，减压阀的主要作用。',
                mode: 'quiz',
                quizConfig: {
                    question: '主机遥控系统的气动操纵部分，减压阀的主要作用是？',
                    options: [
                        '将较高的输入气压（如起动空气 3.0 MPa）减压并稳定为 0.7 MPa 控制空气，出口压力基本不随进口压力和流量变化而波动',
                        '只过滤空气中的水分和杂质，不改变空气压力',
                        '把 0.7 MPa 的控制空气增压为 3.0 MPa 的起动空气',
                        '只负责接通或切断气路，不能调节输出压力',
                    ],
                    answer: 0,
                    analysis: '减压阀（调压阀）将来自起动空气系统的高压空气减压到设定值（本系统约 0.7 MPa），并在进口压力或负载流量变化时，靠膜片/活塞与调整弹簧的反馈自动保持出口压力稳定，为遥控系统的控制气路提供稳定气源。',
                },
            },
            {
                msg: '第 2 步：测试题——减压阀的工作原理（原理图见图 1）。',
                mode: 'quiz',
                quizConfig: {
                    question: '减压阀的工作原理是？（原理图见图 1）',
                    image: reduceValvePrinciple,
                    imageCaption: '图 1 减压阀原理图',
                    options: [
                        '高压空气从进口进入，经阀芯与阀座节流减压；出口压力经先导孔引到膜片（活塞）下方，与调整弹簧力比较，自动改变阀芯开度，使出口压力保持稳定',
                        '高压空气只经滤网过滤后直接输出，出口压力完全由进口压力决定',
                        '靠单向阀芯阻止气流反向流动，压力越高阀口关得越紧',
                        '由电磁线圈直接驱动阀口开闭，出口压力只有 0 和 0.7 MPa 两种状态',
                    ],
                    answer: 0,
                    analysis: '见图 1：旋紧调节旋钮压缩调整弹簧，弹簧力经膜片/活塞作用在阀芯上；出口压力经先导孔反馈到膜片下方，与弹簧力平衡。出口压力偏高时阀芯关小、偏低时阀芯开大，从而自动稳定出口压力；膜片上方的泄漏气经排气孔排出。',
                },
            },
            {
                msg: '第 3 步：测试题——负载流量增大导致输出压力降低时，膜片和活塞如何移动？',
                mode: 'quiz',
                quizConfig: {
                    question: '如果负载流量增大，导致输出压力降低，膜片和活塞如何移动？',
                    image: reduceValvePrinciple,
                    imageCaption: '图 1 减压阀原理图',
                    options: [
                        '出口压力降低 → 膜片（活塞）下方反馈气压减小 → 调整弹簧推动膜片、活塞下移 → 阀芯开度增大 → 流量增大、出口压力回升',
                        '出口压力降低 → 膜片、活塞向上移动 → 阀芯开度减小 → 出口压力继续降低',
                        '膜片和活塞保持不动，出口压力由管路自行恢复',
                        '膜片、活塞向下移动 → 阀芯开度减小 → 出口压力进一步降低',
                    ],
                    answer: 0,
                    analysis: '当负载流量增大时输出压力下降，经先导孔作用在膜片/活塞下方的反馈力减小，调整弹簧力占优，推动膜片、活塞连同阀芯下移，阀口开度增大，允许更多压缩空气流过，出口压力回升至设定值。',
                },
            },
            {
                msg: '第 4 步：测试题——在减压阀拆卸前，特别要注意什么？',
                mode: 'quiz',
                quizConfig: {
                    question: '在减压阀拆卸前，特别要注意什么？',
                    options: [
                        '只要关闭减压阀进口阀即可拆卸，管路内的余压不必泄放',
                        '必须切断气源，并将阀门及其前后管路中的压缩空气完全泄放，确认压力表指示为零，不能带压拆卸',
                        '拆卸前应先向管路充气，便于吹净阀内的杂质',
                        '先把调整弹簧旋紧到最大，再直接拆开上盖',
                    ],
                    answer: 1,
                    analysis: '带压拆卸会使压缩空气瞬间将上盖、弹簧、膜片等零件冲出，造成人身伤害；因此必须先切断气源，将阀门及其前后管路中的压缩空气完全泄放，确认压力表指示为零后再拆卸。',
                },
            },
            {
                msg: '第 5 步：测试题——减压阀的拆卸顺序。',
                mode: 'quiz',
                quizConfig: {
                    question: '减压阀的正确拆卸顺序是？',
                    options: [
                        '准备扳手、螺丝刀、清洁布、软毛刷、检修包及零件盘 → 切断气源并泄压至零 → 标记进/出气管位置，拆连接管路或接头、封堵接口，取下减压阀 → 依次拆上盖、调节弹簧、膜片组件、阀杆和阀芯、阀座、O 形密封圈及其他密封元件',
                        '切断电源 → 直接拆下上盖 → 先取出膜片组件 → 再拆连接管路和接头 → 最后拆阀座',
                        '标记进/出气管位置 → 不等泄压就拆开连接管路 → 取下减压阀 → 先拆 O 形密封圈 → 再拆阀芯和阀座',
                        '先拆阀座和 O 形密封圈 → 再拆阀杆、阀芯 → 取下膜片组件 → 拆调节弹簧和上盖 → 最后拆除连接管路',
                    ],
                    answer: 0,
                    analysis: '拆卸应遵循先准备后作业、先泄压后拆管、先外部后内部的原则：准备好工具与零件盘；切断气源并泄压到压力表为零；标记并拆除管路接头、封堵接口后取下减压阀；再按上盖→调节弹簧→膜片组件→阀杆和阀芯→阀座→O 形密封圈及其它密封元件的顺序解体。',
                },
            },
            {
                msg: '第 6 步：测试题——减压阀出口压力持续缓慢升高的可能原因。',
                mode: 'quiz',
                quizConfig: {
                    question: '减压阀出口压力持续缓慢升高的可能原因是？',
                    options: [
                        '调整弹簧断裂或弹力完全消失',
                        '阀芯与阀座密封不严',
                        '进口空气压力过低',
                        '调节旋钮未旋紧',
                    ],
                    answer: 1,
                    analysis: '阀芯与阀座密封不严时，即使阀芯已处于关闭位置，进口的高压空气仍会从密封面间隙缓慢泄漏到出口侧，使出口压力持续缓慢升高；应解体检查阀芯、阀座的密封面并修复或更换。',
                },
            },
        ],
    },

    // ═══════════════════════════════════════════════════════
    //  3. 电磁阀的维护和拆装（测试题）
    // ═══════════════════════════════════════════════════════
    'solenoid-valve-maintenance': {
        id: 'solenoid-valve-maintenance',
        name: '3. 电磁阀的维护和拆装',
        steps: [
            {
                msg: '第 1 步：测试题——电磁阀在主机遥控系统中的主要作用。',
                mode: 'quiz',
                quizConfig: {
                    question: '电磁阀在主机遥控系统中的主要作用是？（电磁阀外观见图 1）',
                    image: solenoidValveAppearance,
                    imageCaption: '图 1 电磁阀外观图',
                    options: [
                        '接受遥控系统或安全系统的电信号，通断控制空气，驱动气动阀件和执行元件，实现主机起动、换向、调速、停车等远距离自动控制',
                        '把机械能转换成气压能，为系统提供起动空气',
                        '只用于降低控制空气的压力，不能切换气路通断',
                        '只检测主机转速和压力，不参与气路控制',
                    ],
                    answer: 0,
                    analysis: '电磁阀是主机遥控气动操纵系统中的电—气转换元件：线圈得电或失电时，阀芯换位，接通或切断控制空气，进而驱动两位三通/两位五通阀、主起动阀、慢转阀及安保断油阀等，实现主机的远距离起动、换向、调速、停车和安全保护。',
                },
            },
            {
                msg: '第 2 步：测试题——两位三通电磁阀的工作原理。',
                mode: 'quiz',
                quizConfig: {
                    question: '两位三通电磁阀的工作原理是？（原理见图 2）',
                    image: solenoidValvePrinciple,
                    imageCaption: '图 2 两位三通电磁阀工作原理图',
                    options: [
                        '通电时电磁线圈产生吸力，吸引动铁芯经推杆带动阀芯移动换位，使压缩空气由 P 口流向 A 口；断电后复位弹簧把阀芯推回原位，切断 P 口并使 A 口与 R 口相通排气',
                        '电磁线圈只把阀芯吸住不动，气路的通断由外部单向阀决定',
                        '通电时复位弹簧把阀芯推向下端，压缩空气从 A 口流向 P 口',
                        '两位三通阀只有 P、R 两个气口，通电时 P 与 R 直接相通',
                    ],
                    answer: 0,
                    analysis: '图 2 左图为断电状态：复位弹簧使阀芯保持在下位，进气口 P（1）被封闭，工作气口 A（2）与排气口 R（3）相通，工作气路排气；右图为通电状态：线圈得电产生电磁力，吸引动铁芯经推杆带动阀芯上移换位，P 口接通节流孔（Orifice）向 A 口供气，R 口被封闭。',
                },
            },
            {
                msg: '第 3 步：测试题——单电控弹簧复位常闭型电磁阀通电时的状态。',
                mode: 'quiz',
                quizConfig: {
                    question: '二位三通电磁阀有三个气口：P 为压缩空气进口，A 为工作气口（连接气动执行元件或下游控制回路），R 为排气口。对于单电控、弹簧复位、常闭型电磁阀，通电时的状态是？（原理见图 2）',
                    image: solenoidValvePrinciple,
                    imageCaption: '图 2 两位三通电磁阀工作原理图',
                    options: [
                        'P 与 A 相通，R 关闭，压缩空气进入工作气路',
                        'P 与 A 关闭，A 与 R 相通，工作气路排气',
                        'P、A、R 三个气口互相连通，压缩空气从 A 口排入大气',
                        '只有 R 与 A 相通，P 口保持常通状态',
                    ],
                    answer: 0,
                    analysis: '单电控、弹簧复位、常闭型电磁阀断电时在复位弹簧作用下 P 口关闭、A 与 R 相通，工作气路排气（常闭）；通电时电磁力克服弹簧使阀芯换位，P 与 A 相通、R 关闭，压缩空气进入工作气路推动执行元件；一旦失电，弹簧使阀复位，工作气路重新排气，实现失效安全。',
                },
            },
            {
                msg: '第 4 步：测试题——电磁阀拆卸前应特别注意什么？',
                mode: 'quiz',
                quizConfig: {
                    question: '在电磁阀拆卸前，特别要注意什么？',
                    options: [
                        '只要关闭控制空气截止阀即可拆卸，电源不必断开',
                        '切断电磁阀控制电源，并确认无电；关闭相关控制空气截止阀，确认管路无气压后再拆卸',
                        '拆卸前先给线圈通电，确认电磁阀动作后再带压拆卸',
                        '只需用手按下手动操作按钮，就可不必切断电源和关闭控制空气',
                    ],
                    answer: 1,
                    analysis: '拆卸前必须先切断电磁阀控制电源并验电确认无电，防止拆线时触电或线圈误动作；同时关闭相关控制空气截止阀并确认管路无气压（必要时泄放余压），避免带压拆卸造成零件冲出和气路漏气。',
                },
            },
            {
                msg: '第 5 步：测试题——电磁阀的拆卸顺序。',
                mode: 'quiz',
                quizConfig: {
                    question: '电磁阀的正确拆卸顺序是？',
                    options: [
                        '准备工具与零件盘 → 切断控制电源并验电、关闭控制空气截止阀并确认无气压 → 标记电源线和气管，拆线、拆气管接头并封堵管口，取下电磁阀 → 依次拆线圈（电磁头）及固定件、阀芯、复位弹簧和密封件',
                        '先给线圈通电试验 → 直接拆线圈和阀芯 → 再关闭控制空气截止阀 → 最后拆电源线和气管',
                        '只关闭控制空气截止阀，不断开控制电源 → 先拆线圈、阀芯 → 再拆气管 → 最后拆电源线',
                        '先拆阀芯和复位弹簧 → 再拆线圈 → 然后切断控制电源 → 最后拆气管接头',
                    ],
                    answer: 0,
                    analysis: '电磁阀拆卸应先准备后作业、先断电后拆线、先断气后拆管：准备好工具和零件盘；切断控制电源并验电确认无电，关闭控制空气截止阀并确认无气压；标记电源线与气管后拆线、拆管并封堵管口，取下电磁阀；再依次拆线圈及固定件、阀芯、复位弹簧和密封件（复装顺序相反，装后通电通气试验）。',
                },
            },
            {
                msg: '第 6 步：测试题——电磁阀的典型故障。',
                mode: 'quiz',
                quizConfig: {
                    question: '下列属于电磁阀典型故障及原因的是？',
                    options: [
                        '通电后电磁阀不动作：线圈烧毁或断路、接线松动，或阀芯被杂质、水污卡滞；密封圈老化会造成内外泄漏或串气；复位弹簧疲劳会使断电后不能复位',
                        '电磁阀通电后不动作，一定是控制空气压力过高造成的',
                        '电磁阀排气口漏气只能更换整个阀体，与密封圈和阀芯无关',
                        '线圈发热说明线圈已损坏，与电压、通电时间及散热条件无关',
                    ],
                    answer: 0,
                    analysis: '电磁阀的典型故障有：线圈烧毁/断路或接线松动导致通电不动作；控制空气带水、带油、含杂质使阀芯卡滞或动作迟缓；O 形密封圈老化、磨损造成泄漏或串气；复位弹簧疲劳导致断电不复位；先导孔或节流孔堵塞。日常应保持控制空气清洁干燥、电源电压符合铭牌要求，并定期检查阀芯与密封件。',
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
