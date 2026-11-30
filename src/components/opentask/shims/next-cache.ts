// Shim de "next/cache": depois de uma ação, recarrega os dados da rota atual (como o revalidatePath do Next).
import { scheduleRefresh } from './router';

export function revalidatePath(_path?: string, _type?: 'page' | 'layout') {
  scheduleRefresh();
}
