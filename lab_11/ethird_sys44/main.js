import Konva from 'konva'
import { ControlSystem } from './consys.js';

// 初始化时可传入 { gateway: true } 开启硬件网关功能
window.sys = new ControlSystem({ gateway: false });

// ── 硬件网关面板（可选功能）──
function initGatewayUI() {
    const panel = document.getElementById('gatewayPanel');
    const panelBody = document.getElementById('gatewayPanelBody');
    const btnGateway = document.getElementById('btnGateway');

    if (!panel || !panelBody || !btnGateway) return;

    // 首次打开时初始化面板内容
    let initialized = false;

    btnGateway.onclick = () => {
        const isVisible = panel.style.display === 'block';
        panel.style.display = isVisible ? 'none' : 'block';

        if (!isVisible && !initialized) {
            // 填充面板内容
            panelBody.innerHTML = window.sys.gatewayPanelHtml;
            // 绑定事件
            const { GatewayPanel } = window.sys.gatewayPanelModule;
            GatewayPanel.bindEvents(window.sys.gatewayController);
            initialized = true;
        }
    };

    document.getElementById('gatewayPanelClose').onclick = () => {
        panel.style.display = 'none';
    };
}

function initGateway() {
    const btnGateway = document.getElementById('btnGateway');
    const panel = document.getElementById('gatewayPanel');

    if (!window.sys._options.gateway) {
        // 网关功能未启用，隐藏按钮和面板
        const gwGroup = document.getElementById('gatewayGroup');
        if (gwGroup) gwGroup.style.display = 'none';
        else if (btnGateway) btnGateway.style.display = 'none';
        if (panel) panel.style.display = 'none';
        return;
    }

    // 动态导入网关模块（仅在开启时加载）
    import('./gateway/GatewayUI.js').then(mod => {
        window.sys.gatewayPanelModule = mod;
        window.sys.gatewayPanelHtml = mod.GatewayPanel.createPanel();
        // 创建网关控制器（需要 equipmentPool 和 eventBus，已在 consys 中初始化）
        window.sys.gatewayController = new mod.GatewayController(
            window.sys.equipmentPool,
            window.sys.eventBus,
            { baudRate: 115200, wsUrl: 'ws://localhost:8080' }
        );
        initGatewayUI();
    }).catch(err => {
        console.warn('[GatewayUI] 无法加载网关模块:', err);
    });
}



// 1. 定义按钮 ID 与对应操作的映射表
// 本工程为 **多页工程**（页 0 索引 + 12 个装置页，见项目文件 PROJECT_PAGES）：
//   页 1~2 AC 20 驾控台 / 集控台，页 3 AC 20 机旁面板，页 4 主机气动操纵系统（AC 20），
//   页 5 气动操纵系统原图，页 6 现场总线型主机遥控系统，页 7 报警系统主界面，
//   页 8 延伸报警单元，页 9 现场总线型监视报警系统，页 10 轮机员安全系统，
//   页 11 主机滑油系统，页 12 主机缸套冷却水温度控制系统。
//   多页工程保留「主页 / 上一页 / 下一页」导航按钮（PageManager 控制显隐）。
// 缺失的按钮统一判空跳过（不影响其余按钮绑定）。
const actionMap = {
    'btnUndo': () => sys.history.undo(),
    'btnRedo': () => sys.history.redo(),
    'btnAutoWire': () => { sys.applyAllPresets(); },
    'btnStartSys': () => { sys.applyStartSystem(); },
    'btnFiveStep': ()=> sys.fiveStep(),
    'btnReset': () => location.reload(),
    'btnInstrument':()=>sys.showInstrument(),
    'btnHome': () => sys.goHome(),
    'btnBack': () => sys.goBack(),
    'btnForward': () => sys.goForward(),
};
// 统一遍历并绑定事件
Object.entries(actionMap).forEach(([id, action]) => {
    const btn = document.getElementById(id);
    if (btn) btn.onclick = action;
});



// 2. 故障设置，统一 UI 交互逻辑
// 故障清单由 lib/WorkflowManager.initFault() 依项目 FAULT_CONFIGS 动态生成（本工程 2 项：
// 接触器线圈 A1 端子接触不良、辅助常开 COM 端子接触不良）；
// 此处只负责弹窗开合、勾选状态同步与「应用设置」下发。
const faultUI = {
    modal: document.getElementById('faultModal'),
    form:  document.getElementById('faultForm'),

    // 打开/关闭 弹窗
    toggle: (visible) => {
        if (!faultUI.modal) return;
        if (visible) faultUI.sync();
        faultUI.modal.style.display = visible ? 'flex' : 'none';
    },

    // 同步系统状态到 UI
    sync: () => {
        if (!faultUI.form) return;
        faultUI.form.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            const cfg = sys.FAULT_CONFIG[cb.value];
            if (cfg) cb.checked = cfg.check( );
        });
    },

    // 应用 UI 勾选到系统
    apply: () => {
        if (!faultUI.form) return;
        faultUI.form.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            const code = cb.value;
            const cfg = sys.FAULT_CONFIG[code];
            if (!cfg) return;

            cb.checked ? cfg.trigger() : cfg.repair( );
        });
        faultUI.toggle(false);
        if (sys && typeof sys.requestRedraw === 'function') sys.requestRedraw();
    }
};

// 简洁的事件绑定（按钮/弹窗不存在时跳过）
const _faultBtn = document.getElementById('faultBtn');
if (_faultBtn) _faultBtn.onclick = () => faultUI.toggle(true);
const _faultCancelBtn = document.getElementById('cancelBtn');
if (_faultCancelBtn) _faultCancelBtn.onclick = () => faultUI.toggle(false);
const _faultApplyBtn = document.getElementById('applyBtn');
if (_faultApplyBtn) _faultApplyBtn.onclick = () => faultUI.apply();

// 仪表菜单关闭按钮
const _instrumentCancelBtn = document.getElementById('instrumentCancelBtn');
if (_instrumentCancelBtn) {
    _instrumentCancelBtn.onclick = () => {
        document.getElementById('instrumentModal').style.display = 'none';
    };
}



// 3. 后面4个按钮的显示和操作逻辑
window.addEventListener('DOMContentLoaded', (event) => {
    // 调用你的初始化逻辑
    initControlLogic();
    initGateway();
});
//（1）选择框，不管是自动演示、单步演示、演练、评估，先在这里选择项目
function initControlLogic() {
    const taskSelect = document.getElementById('taskSelect');
    const buttons = [
        document.getElementById('btnShow'),
        document.getElementById('btnStep'),
        document.getElementById('btnTrain'),
        document.getElementById('btnEval')
    ];
    // 定义一个内部函数，用于根据下拉框的值刷新按钮状态
    const refreshUI = () => {
        const isSelected = taskSelect.value !== "";

        buttons.forEach(btn => {
            if (btn) {
                btn.disabled = !isSelected;
                // 视觉反馈
                btn.style.cursor = isSelected ? 'pointer' : 'not-allowed';
                btn.style.opacity = isSelected ? '1' : '0.5';
            }
        });
    };
    // 文档加载/初始化时立即执行一次逻辑
    refreshUI();
    // 监听后续的手动变化
    taskSelect.addEventListener('change', () => {
        refreshUI();
        sys.switchWorkflow(taskSelect.value);
        resetWorkflowRunRecords();          // 换流程时同样清掉上一轮的点击/故障记录
    });
}

// （2）定义映射配置：ID -> 模式
const workflowMap = {
    'btnShow': 'show',
    'btnStep': 'step',
    'btnTrain': 'train',
    'btnEval': 'eval'
};
// 统一遍历绑定
Object.entries(workflowMap).forEach(([id, mode]) => {
    const btn = document.getElementById(id);
    if (btn) {
        btn.onclick = () => {
            // 每次进入演示 / 演练 / 评估都清掉上一次的部件点击记录与故障/失败时刻，
            // 避免旧的记录让"定位""按下按钮"类判据在演练模式下被跳过
            resetWorkflowRunRecords();
            sys.openWorkflowPanel(mode);
        };
    }
});

/** 清掉各组件/求解器记录的本轮点击与故障/失败时刻（流程重新开始时调用） */
function resetWorkflowRunRecords() {
    try {
        Object.values(sys.comps || {}).forEach(c => {
            if (c && typeof c.resetSessionRecords === 'function') c.resetSessionRecords();
        });
        const st = sys.gensetStartSolver;
        if (st && st.m) { st.m.faultAt = -1; st.m.failAt = -1; }
    } catch (e) { /* ignore */ }
}

// 4. 监听窗口大小变化，调整舞台尺寸
window.addEventListener('resize', () => {
    sys.stage.width(sys.container.offsetWidth);
    sys.stage.height(sys.container.offsetHeight);
    sys.redrawAll();
});
