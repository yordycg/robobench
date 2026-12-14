import { describe, expect, it } from 'vitest';
import {
  cloneProject,
  createHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from '../src/lib/history';
import { createProject } from '../src/lib/project2';

describe('history', () => {
  it('supports push, undo, redo, and clears redo on new push', () => {
    let history = createHistory(5);
    const p0 = createProject();
    p0.name = 'Base';

    const p1 = cloneProject(p0);
    p1.joints.push({
      id: 'j1',
      name: 'MCP',
      partId: 'part-1',
      parentId: null,
      pivot: [0, 0, 0],
      axis: 'y',
      min: 0,
      max: 90,
      value: 0,
    });

    history = pushHistory(history, { label: 'Joint creado', project: p0, selected: null });
    expect(history.past).toHaveLength(1);
    expect(history.future).toHaveLength(0);

    const undone = undoHistory(history, {
      label: 'current',
      project: p1,
      selected: { type: 'joint', id: 'j1' },
    });
    expect(undone).not.toBeNull();
    expect(undone!.entry.project.joints).toHaveLength(0);
    expect(undone!.entry.selected).toBeNull();
    expect(undone!.history.past).toHaveLength(0);
    expect(undone!.history.future).toHaveLength(1);

    const redone = redoHistory(undone!.history, {
      label: 'current',
      project: undone!.entry.project,
      selected: undone!.entry.selected,
    });
    expect(redone).not.toBeNull();
    expect(redone!.entry.project.joints).toHaveLength(1);
    expect(redone!.entry.selected).toEqual({ type: 'joint', id: 'j1' });

    const undone2 = undoHistory(redone!.history, {
      label: 'current',
      project: redone!.entry.project,
      selected: redone!.entry.selected,
    })!;
    const pushedAgain = pushHistory(undone2.history, {
      label: 'Otro cambio',
      project: undone2.entry.project,
      selected: null,
    });
    expect(pushedAgain.future).toHaveLength(0);
  });

  it('respects the maximum stack limit', () => {
    let history = createHistory(2);
    const base = createProject();
    for (let i = 0; i < 4; i++) {
      const p = cloneProject(base);
      p.name = `P${i}`;
      history = pushHistory(history, { label: `edit-${i}`, project: p, selected: null });
    }
    expect(history.past).toHaveLength(2);
    expect(history.past[0].label).toBe('edit-2');
    expect(history.past[1].label).toBe('edit-3');
  });
});
