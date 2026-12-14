import type { Project, Selection } from './model';

export interface HistoryEntry {
  label: string;
  project: Project;
  selected: Selection;
}

export interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
  limit: number;
}

/**
 * Deep-clones project structure while reusing immutable stlBase64 string references
 * so undo/redo stays fast and memory-light even with large STL meshes.
 */
export function cloneProject(project: Project): Project {
  return {
    ...project,
    parts: project.parts.map((p) => ({
      ...p,
      color: [...p.color],
      transform: {
        position: [...p.transform.position],
        rotation: [...p.transform.rotation],
        scale: [...p.transform.scale],
      },
      metrics: {
        ...p.metrics,
        bboxMin: [...p.metrics.bboxMin],
        bboxMax: [...p.metrics.bboxMax],
        comMm: [...p.metrics.comMm],
      },
    })),
    joints: project.joints.map((j) => ({
      ...j,
      pivot: [...j.pivot],
    })),
    components: project.components.map((c) => ({
      ...c,
      color: [...c.color],
      transform: {
        position: [...c.transform.position],
        rotation: [...c.transform.rotation],
        scale: [...c.transform.scale],
      },
      pins: c.pins.map((pin) => ({ ...pin, local: [...pin.local] })),
      props: { ...c.props },
    })),
    wires: project.wires.map((w) => ({ ...w })),
    sequence: project.sequence.map((k) => ({ ...k })),
  };
}

export function cloneSelection(selected: Selection): Selection {
  return selected ? { ...selected } : null;
}

export function createHistory(limit = 30): HistoryState {
  return { past: [], future: [], limit };
}

export function pushHistory(
  history: HistoryState,
  current: HistoryEntry,
): HistoryState {
  const entry: HistoryEntry = {
    label: current.label,
    project: cloneProject(current.project),
    selected: cloneSelection(current.selected),
  };
  const past = [...history.past, entry];
  if (past.length > history.limit) past.shift();
  return { ...history, past, future: [] };
}

export function undoHistory(
  history: HistoryState,
  current: HistoryEntry,
): { history: HistoryState; entry: HistoryEntry } | null {
  if (!history.past.length) return null;
  const previous = history.past[history.past.length - 1];
  const past = history.past.slice(0, -1);
  const futureEntry: HistoryEntry = {
    label: previous.label,
    project: cloneProject(current.project),
    selected: cloneSelection(current.selected),
  };
  return {
    history: { ...history, past, future: [...history.future, futureEntry] },
    entry: {
      label: previous.label,
      project: cloneProject(previous.project),
      selected: cloneSelection(previous.selected),
    },
  };
}

export function redoHistory(
  history: HistoryState,
  current: HistoryEntry,
): { history: HistoryState; entry: HistoryEntry } | null {
  if (!history.future.length) return null;
  const next = history.future[history.future.length - 1];
  const future = history.future.slice(0, -1);
  const pastEntry: HistoryEntry = {
    label: next.label,
    project: cloneProject(current.project),
    selected: cloneSelection(current.selected),
  };
  return {
    history: { ...history, past: [...history.past, pastEntry], future },
    entry: {
      label: next.label,
      project: cloneProject(next.project),
      selected: cloneSelection(next.selected),
    },
  };
}
