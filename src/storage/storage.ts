import { get, set } from 'idb-keyval';
import type { Project } from '../core/model/project';
import { parseProject, serializeProject } from '../core/model/serialize';

const KEY = 'woodhelper:autosave';
const BACKUP_KEY = 'woodhelper:unreadable';

export interface Saved {
  project: Project;
  /** True when there are changes that have not been written to a file. */
  unexported: boolean;
}

export async function loadAutosave(): Promise<Saved | null> {
  const stored = await get<{ text: string; unexported: boolean }>(KEY);
  if (!stored) return null;
  try {
    return { project: parseProject(stored.text), unexported: stored.unexported };
  } catch (error) {
    // Keep the data before the next autosave overwrites it.
    await set(BACKUP_KEY, stored);
    throw error;
  }
}

export function writeAutosave({ project, unexported }: Saved): Promise<void> {
  return set(KEY, { text: serializeProject(project), unexported });
}

export function downloadProject(project: Project): void {
  const url = URL.createObjectURL(new Blob([serializeProject(project)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${project.name.replace(/[<>:"/\\|?*]+/g, '-').trim() || 'project'}.woodhelper.json`;
  link.click();
  URL.revokeObjectURL(url);
}
