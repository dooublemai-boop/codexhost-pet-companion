const messages = {
  unknownAgent: ["Agent", "Agent"],
  sessions: ["Recent sessions", "最近会话"],
  summary: ["{running} running · {waiting} waiting", "{running} 个任务运行中 · {waiting} 个待处理"],
  statusBubble: ["Companion status", "宠物状态"],
  delegatedAgents: ["{count} dispatched agents", "已派发的 {count} 个 Agent"],
  empty: ["All quiet for now", "现在很安静"],
  emptyHint: [
    "Sessions appear here when tasks change on this Host.",
    "此宿主的任务有变化时，会话会显示在这里。",
  ],
  more: [
    "Up to 32 parent task cards, with dispatched Agents attached.",
    "最多显示 32 张父会话卡片，并附上已派发的 Agent。",
  ],
  openSession: ["Open session", "打开会话"],
  opened: ["Opening the CodexHost window…", "正在打开 CodexHost 窗口…"],
  preferencesHint: ["Make a little room for your companion.", "让陪伴适合你的工作方式。"],
  hoverHint: ["See parent task cards and dispatched Agents", "查看父会话卡片和已派发 Agent"],
  completionPopupHint: ["Pop up a task card when an Agent finishes", "Agent 完成任务时弹出通知卡片"],
  taskComplete: ["Task completed", "任务完成"],
  completedTaskCount: ["{count} completed tasks", "{count} 项任务已完成"],
  dismissCompletion: ["Dismiss task completion", "关闭完成提醒"],
  bubbleHint: ["Task updates at a glance", "不展开也能看到任务状态"],
  lockHint: ["Prevent accidental moves", "固定在这里，避免误拖动"],
  back: ["Back to task cards", "返回会话卡片"],
  size: ["Pet size", "宠物大小"],
  hover: ["Expand on hover", "悬停时展开"],
  completionPopup: ["Pop up completed task", "任务完成时弹出卡片"],
  bubble: ["Show status bubble", "显示状态气泡"],
  lock: ["Lock position", "锁定位置"],
  hide: ["Hide pet", "隐藏宠物"],
  hideHint: ["Show it again from Pet Companion preferences.", "可在宠物伙伴的偏好设置中重新显示。"],
  pet: ["Show task cards; right-click for preferences; drag to move", "查看会话卡片；右键打开设置；按住拖动可移动"],
  lockedPet: ["Show task cards; right-click for preferences; position locked", "查看会话卡片；右键打开设置；位置已锁定"],
  untitled: ["Untitled session", "未命名会话"],
  idle: ["Here with you", "陪你工作"],
  working: ["Working on it", "正在努力"],
  waiting: ["Needs your attention", "需要你来看看"],
  success: ["A task is complete", "任务完成啦"],
  error: ["A task needs a look", "任务遇到问题"],
  stateIdle: ["Idle", "空闲"],
  stateRunning: ["Running", "运行中"],
  stateWaiting: ["Waiting for you", "等你处理"],
  stateCompleted: ["Completed", "已完成"],
  stateFailed: ["Failed", "遇到问题"],
  reconnecting: ["Reconnecting…", "正在重连…"],
  failed: ["Could not complete the action. Try again.", "操作未完成，请重试。"],
  otterName: ["CodexHost Otter", "CodexHost 水獭"],
};

export const translate = (locale, key, values = {}) => {
  let text = messages[key]?.[locale.toLowerCase().startsWith("zh") ? 1 : 0] ?? key;
  for (const [name, value] of Object.entries(values))
    text = text.replaceAll(`{${name}}`, String(value));
  return text;
};
