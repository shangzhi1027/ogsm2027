import { create } from 'zustand';

// 知识库里「只看一个 T」的状态。放在单独的小 store 里，页面和抽屉（添加资料、AI 提示词）共用，
// 不影响解码页和执行页的 focus。分享链接上的 ?task= 只在页面打开时读一次。
const initialTask =
  typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('task') || '' : '';

interface CtxTaskState {
  taskId: string;
  setTaskId: (taskId: string) => void;
}

export const useCtxTask = create<CtxTaskState>((set) => ({
  taskId: initialTask,
  setTaskId: (taskId) => set({ taskId }),
}));
