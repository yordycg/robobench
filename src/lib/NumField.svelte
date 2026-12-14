<script lang="ts">
  interface Props {
    label: string;
    value: number;
    step?: number;
    unit?: string;
    onchange: (value: number) => void;
  }
  let { label, value, step = 1, unit = '', onchange }: Props = $props();
</script>

<label class="num">
  <span>{label}</span>
  <input
    type="number"
    {step}
    {value}
    oninput={(e) => {
      const n = Number(e.currentTarget.value);
      if (Number.isFinite(n)) onchange(n);
    }}
  />
  {#if unit}<em>{unit}</em>{/if}
</label>

<style>
  .num {
    display: grid;
    grid-template-columns: 18px 1fr auto;
    align-items: center;
    gap: 4px;
    font-size: 10.5px;
    color: var(--muted);
  }
  .num span {
    font-family: var(--mono);
    text-transform: uppercase;
  }
  .num input {
    min-width: 0;
    width: 100%;
    font: inherit;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--input-text);
    background-color: var(--input-bg);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    padding: 3px 5px;
  }
  .num input:focus {
    outline: none;
    border-color: var(--teal);
    box-shadow: 0 0 0 1px var(--teal);
  }
  .num em {
    font-style: normal;
    font-family: var(--mono);
    font-size: 9.5px;
  }
</style>
