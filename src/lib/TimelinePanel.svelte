<script lang="ts">
  import Icon from './Icon.svelte';
  import type { Joint, Keyframe } from './model';

  interface Props {
    joints: Joint[];
    sequence: Keyframe[];
    pose: Record<string, number>;
    selectedJointId: string | null;
    time: number;
    duration: number;
    playing: boolean;
    loop: boolean;
    autoKey: boolean;
    collapsed: boolean;
    onPlayToggle: () => void;
    onLoopToggle: () => void;
    onAutoKeyToggle: () => void;
    onScrub: (t: number) => void;
    onAddKeyframe: (jointId: string, t: number) => void;
    onMoveKeyframe: (id: string, t: number) => void;
    onUpdateKeyframe: (id: string, patch: Partial<Keyframe>) => void;
    onDeleteKeyframe: (id: string) => void;
    onSetJointValue: (jointId: string, value: number) => void;
    onToggleCollapse: () => void;
  }

  let {
    joints,
    sequence,
    pose,
    selectedJointId,
    time,
    duration,
    playing,
    loop,
    autoKey,
    collapsed,
    onPlayToggle,
    onLoopToggle,
    onAutoKeyToggle,
    onScrub,
    onAddKeyframe,
    onMoveKeyframe,
    onUpdateKeyframe,
    onDeleteKeyframe,
    onSetJointValue,
    onToggleCollapse,
  }: Props = $props();

  let view = $state<'timeline' | 'table'>('timeline');
  let selectedKeyId = $state<string | null>(null);
  let draggingKeyId = $state<string | null>(null);
  let scrubbing = $state(false);
  let activeTrackEl: HTMLElement | null = null;

  let trackDuration = $derived(Math.max(2, duration, time));
  let activeJointId = $derived(selectedJointId ?? joints[0]?.id ?? null);
  let sortedSequence = $derived([...sequence].sort((a, b) => a.time - b.time));

  function timeFromClientX(el: HTMLElement, clientX: number): number {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(ratio * trackDuration * 20) / 20;
  }

  function startScrub(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('.kf-dot')) return;
    const el = e.currentTarget as HTMLElement;
    activeTrackEl = el;
    scrubbing = true;
    el.setPointerCapture(e.pointerId);
    onScrub(timeFromClientX(el, e.clientX));
  }

  function movePointer(e: PointerEvent) {
    if (!activeTrackEl) return;
    if (draggingKeyId) {
      const nextT = timeFromClientX(activeTrackEl, e.clientX);
      onMoveKeyframe(draggingKeyId, nextT);
      return;
    }
    if (scrubbing) {
      onScrub(timeFromClientX(activeTrackEl, e.clientX));
    }
  }

  function endPointer(e: PointerEvent) {
    if (activeTrackEl && activeTrackEl.hasPointerCapture(e.pointerId)) {
      activeTrackEl.releasePointerCapture(e.pointerId);
    }
    draggingKeyId = null;
    scrubbing = false;
    activeTrackEl = null;
  }

  function startDragKey(e: PointerEvent, frame: Keyframe) {
    e.stopPropagation();
    const track = (e.currentTarget as HTMLElement).closest('.tl-track') as HTMLElement | null;
    if (!track) return;
    selectedKeyId = frame.id;
    draggingKeyId = frame.id;
    activeTrackEl = track;
    track.setPointerCapture(e.pointerId);
    onScrub(frame.time);
  }

  function addKeyAtPlayhead() {
    if (!activeJointId) return;
    onAddKeyframe(activeJointId, time);
  }
</script>

<div class="tl-capsule" class:collapsed>
  <div class="tl-bar">
    <div class="tl-group">
      <button
        class="tl-btn pri"
        onclick={onPlayToggle}
        disabled={!joints.length}
        title="Reproducir / Pausar (Espacio)"
      >
        <Icon name={playing ? 'pause' : 'play'} size={12} />
        {playing ? 'Pausa' : 'Play'}
      </button>

      <button
        class="tl-btn"
        class:on={loop}
        onclick={onLoopToggle}
        title="Repetir en bucle"
      >
        ↻ Loop
      </button>

      <button
        class="tl-btn"
        onclick={addKeyAtPlayhead}
        disabled={!activeJointId}
        title="Agregar keyframe en el playhead para el joint activo"
      >
        <Icon name="plus" size={12} /> Keyframe
      </button>

      <button
        class="tl-btn"
        class:on={autoKey}
        onclick={onAutoKeyToggle}
        disabled={!joints.length}
        title="Crear o actualizar keyframe automáticamente al mover un slider"
      >
        ● Auto-key
      </button>

      <span class="tl-clock">{time.toFixed(2)} / {trackDuration.toFixed(2)} s</span>
    </div>

    {#if collapsed}
      <input
        class="tl-mini-scrub"
        type="range"
        min="0"
        max={trackDuration}
        step="0.05"
        value={time}
        oninput={(e) => onScrub(+e.currentTarget.value)}
        aria-label="Línea de tiempo"
      />
    {/if}

    <div class="tl-group">
      {#if !collapsed && selectedKeyId}
        <button
          class="tl-btn danger-btn"
          onclick={() => {
            if (selectedKeyId) onDeleteKeyframe(selectedKeyId);
            selectedKeyId = null;
          }}
          title="Eliminar keyframe seleccionado"
        >
          <Icon name="trash" size={12} /> Clave
        </button>
      {/if}

      {#if !collapsed}
        <button
          class="tl-btn"
          class:on={view === 'table'}
          onclick={() => (view = view === 'timeline' ? 'table' : 'timeline')}
          title="Alternar entre Timeline visual y Tabla de datos"
        >
          {view === 'timeline' ? 'Tabla' : 'Timeline'}
        </button>
      {/if}

      <button
        class="tl-btn icon-only"
        onclick={onToggleCollapse}
        aria-label={collapsed ? 'Expandir timeline' : 'Colapsar timeline'}
        title={collapsed ? 'Expandir timeline' : 'Colapsar timeline'}
      >
        {collapsed ? '▴' : '▾'}
      </button>
    </div>
  </div>

  {#if !collapsed}
    {#if !joints.length}
      <div class="tl-empty">
        Sin joints todavía: selecciona una pieza en el panel izquierdo y haz clic en <b>+ Crear joint</b>.
      </div>
    {:else if view === 'timeline'}
      <div class="tl-lanes">
        {#each joints as joint}
          {@const angle = pose[joint.id] ?? joint.value}
          {@const frames = sequence.filter((k) => k.jointId === joint.id)}
          <div class="tl-lane" class:active={joint.id === activeJointId}>
            <div class="tl-joint-ctl">
              <span class="tl-jname" title={joint.name}>{joint.name}</span>
              <input
                type="range"
                min={joint.min}
                max={joint.max}
                step="1"
                value={angle}
                oninput={(e) => onSetJointValue(joint.id, +e.currentTarget.value)}
                aria-label={`Ángulo de ${joint.name}`}
              />
              <b class="tl-deg">{angle.toFixed(0)}°</b>
            </div>

            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
              class="tl-track"
              onpointerdown={startScrub}
              onpointermove={movePointer}
              onpointerup={endPointer}
              onpointercancel={endPointer}
            >
              <div class="tl-ticks" aria-hidden="true">
                {#each [0, 0.25, 0.5, 0.75, 1] as frac}
                  <span style={`left:${frac * 100}%`}></span>
                {/each}
              </div>

              {#each frames as frame (frame.id)}
                <button
                  type="button"
                  class="kf-dot"
                  class:selected={selectedKeyId === frame.id}
                  style={`left:${Math.min(100, (frame.time / trackDuration) * 100)}%`}
                  title={`${joint.name} @ ${frame.time.toFixed(2)}s = ${frame.value}° (arrastra para mover, doble clic para borrar)`}
                  onpointerdown={(e) => startDragKey(e, frame)}
                  ondblclick={(e) => {
                    e.stopPropagation();
                    onDeleteKeyframe(frame.id);
                    if (selectedKeyId === frame.id) selectedKeyId = null;
                  }}
                ></button>
              {/each}

              <div
                class="tl-playhead"
                style={`left:${Math.min(100, (time / trackDuration) * 100)}%`}
              ></div>
            </div>
          </div>
        {/each}
      </div>
    {:else}
      <div class="tl-table-wrap">
        <table class="tl-table">
          <thead>
            <tr>
              <th>t (s)</th>
              <th>Joint</th>
              <th>Ángulo (°)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each sortedSequence as frame (frame.id)}
              <tr>
                <td>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    value={frame.time}
                    onchange={(e) => onUpdateKeyframe(frame.id, { time: Math.max(0, +e.currentTarget.value) })}
                  />
                </td>
                <td>
                  <select
                    value={frame.jointId}
                    onchange={(e) => onUpdateKeyframe(frame.id, { jointId: e.currentTarget.value })}
                  >
                    {#each joints as joint}
                      <option value={joint.id}>{joint.name}</option>
                    {/each}
                  </select>
                </td>
                <td>
                  <input
                    type="number"
                    step="1"
                    value={frame.value}
                    onchange={(e) => onUpdateKeyframe(frame.id, { value: +e.currentTarget.value })}
                  />
                </td>
                <td>
                  <button
                    class="tl-btn icon-only"
                    onclick={() => onDeleteKeyframe(frame.id)}
                    aria-label="Eliminar keyframe"
                  >
                    <Icon name="trash" size={12} />
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#if !sortedSequence.length}
          <div class="tl-empty">Sin keyframes. Mueve el playhead y pulsa <b>+ Keyframe</b>.</div>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .tl-capsule {
    display: flex;
    flex-direction: column;
    gap: 6px;
    background: var(--panel-float);
    border: 1px solid var(--rule-strong);
    border-radius: 7px;
    padding: 7px 10px;
    backdrop-filter: blur(8px);
  }
  .tl-capsule.collapsed {
    padding: 5px 9px;
  }
  .tl-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .tl-group {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .tl-btn {
    height: 24px;
    padding: 0 8px;
    border: 1px solid var(--rule-strong);
    background: var(--surface);
    color: var(--ink);
    border-radius: 4px;
    font-size: 11px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    white-space: nowrap;
  }
  .tl-btn:hover:not(:disabled) {
    border-color: var(--teal);
    background: var(--hover);
  }
  .tl-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .tl-btn.pri {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    font-weight: 600;
  }
  .tl-btn.pri:hover:not(:disabled) {
    background: var(--accent-2);
    border-color: var(--accent-2);
  }
  .tl-btn.on {
    border-color: var(--teal);
    color: var(--teal);
    font-weight: 600;
  }
  .tl-btn.danger-btn {
    border-color: var(--bad);
    color: var(--bad);
  }
  .tl-btn.icon-only {
    width: 24px;
    padding: 0;
    justify-content: center;
  }
  .tl-clock {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--ink);
    background: var(--input-bg);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    padding: 2px 7px;
    white-space: nowrap;
  }
  .tl-mini-scrub {
    flex: 1;
    min-width: 110px;
    accent-color: var(--accent);
  }
  .tl-empty {
    font-size: 11px;
    color: var(--muted);
    padding: 4px 2px;
  }
  .tl-lanes {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 116px;
    overflow-y: auto;
    padding-right: 2px;
  }
  .tl-lane {
    display: grid;
    grid-template-columns: 204px 1fr;
    align-items: center;
    gap: 8px;
  }
  .tl-joint-ctl {
    display: grid;
    grid-template-columns: 74px 1fr 32px;
    align-items: center;
    gap: 6px;
  }
  .tl-jname {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tl-lane.active .tl-jname {
    color: var(--ink);
    font-weight: 600;
  }
  .tl-joint-ctl input[type='range'] {
    width: 100%;
    accent-color: var(--accent);
    margin: 0;
  }
  .tl-deg {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--teal);
    text-align: right;
  }
  .tl-track {
    position: relative;
    height: 22px;
    background: var(--input-bg);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    cursor: pointer;
    touch-action: none;
  }
  .tl-ticks {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .tl-ticks span {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--rule);
    opacity: 0.45;
  }
  .kf-dot {
    position: absolute;
    top: 50%;
    width: 10px;
    height: 10px;
    padding: 0;
    background: var(--accent);
    border: 1.5px solid var(--panel);
    border-radius: 1px;
    transform: translate(-50%, -50%) rotate(45deg);
    cursor: ew-resize;
    z-index: 3;
  }
  .kf-dot.selected {
    background: var(--teal);
    box-shadow: 0 0 0 2px var(--teal);
  }
  .tl-playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--accent);
    pointer-events: none;
    z-index: 2;
  }
  .tl-table-wrap {
    max-height: 118px;
    overflow: auto;
  }
  .tl-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
  }
  .tl-table th,
  .tl-table td {
    text-align: left;
    padding: 3px 5px;
    border-bottom: 1px solid var(--rule);
  }
  .tl-table th {
    color: var(--muted);
    font-weight: 500;
    font-size: 10px;
    text-transform: uppercase;
  }
  .tl-table input,
  .tl-table select {
    width: 100%;
    height: 23px;
    background-color: var(--input-bg);
    color: var(--input-text);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    padding: 0 5px;
    font-family: var(--mono);
    font-size: 10.5px;
  }
  .tl-table select option {
    background-color: var(--panel);
    color: var(--ink);
  }

  @media (max-width: 780px) {
    .tl-lane {
      grid-template-columns: 1fr;
      gap: 3px;
    }
  }
</style>
