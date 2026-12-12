<script lang="ts">
  interface Props {
    label: string;
    value: string;
    testid: string;
    /** flow, pressure, temperature, or none for times and weights */
    tone?: 'flow' | 'pressure' | 'temperature' | 'none';
    /** shows the value alone until it is tapped (the chips on the graph) */
    compact?: boolean;
    onstep: (direction: 1 | -1) => void;
    /** a tap on the value itself: the caller opens the number pad */
    onedit?: () => void;
    /**
     * a compact chip dragged left or right: `dx` pixels since it was pressed. A press that
     * moves less than DRAG_SLOP is still a tap
     */
    ondrag?: (dx: number, event: PointerEvent) => void;
    /** the drag has ended */
    ondrop?: () => void;
    /** a swipe to the right that starts off the ± buttons is the page's: the way back */
    swipes?: boolean;
  }

  let { label, value, testid, tone = 'none', compact = false, onstep, onedit, ondrag, ondrop, swipes = false }: Props = $props();

  /** px; how far a finger may move on a press that is a tap */
  const DRAG_SLOP = 10;
  let press0: { pointer: number; x: number } | null = null;
  let dragging = $state(false);

  let open = $state(false);
  let root: HTMLDivElement | undefined = $state();
  let delay: ReturnType<typeof setTimeout> | undefined;
  let repeat: ReturnType<typeof setInterval> | undefined;

  // One step on the press; holding the button keeps stepping.
  function press(event: PointerEvent, direction: 1 | -1) {
    event.preventDefault();
    release();
    onstep(direction);
    delay = setTimeout(() => {
      repeat = setInterval(() => onstep(direction), 70);
    }, 450);
  }

  function release() {
    clearTimeout(delay);
    clearInterval(repeat);
  }

  function key(event: KeyboardEvent, direction: 1 | -1) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onstep(direction);
    }
  }

  function grab(event: PointerEvent) {
    if (!ondrag) return;
    press0 = { pointer: event.pointerId, x: event.clientX };
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  function slide(event: PointerEvent) {
    if (!press0 || event.pointerId !== press0.pointer) return;
    const dx = event.clientX - press0.x;
    if (!dragging && Math.abs(dx) < DRAG_SLOP) return;
    dragging = true;
    open = false;
    ondrag?.(dx, event);
  }

  function drop(event: PointerEvent) {
    if (!press0 || event.pointerId !== press0.pointer) return;
    press0 = null;
    if (!dragging) return;
    dragging = false;
    ondrop?.();
    // The click that follows the end of a drag is not a tap.
    swallow = true;
    setTimeout(() => (swallow = false));
  }

  let swallow = false;

  function tap() {
    if (!swallow) open = !open;
  }

  function outside(event: PointerEvent) {
    if (open && root && !root.contains(event.target as Node)) open = false;
  }

  $effect(() => release);
</script>

<svelte:window onpointerdown={outside} />

<div
  class="value-chip {tone}"
  class:compact
  class:swipes
  class:open
  class:dragging
  class:glow={compact && (dragging || open)}
  bind:this={root}
  data-testid="chip-{testid}"
>
  {#if !compact || open}
    <button
      type="button"
      class="step"
      data-step="minus"
      aria-label="less {label}"
      onpointerdown={(e) => press(e, -1)}
      onpointerup={release}
      onpointerleave={release}
      onpointercancel={release}
      onkeydown={(e) => key(e, -1)}
    >
      −
    </button>
  {/if}
  {#if compact}
    <button
      type="button"
      class="body"
      aria-expanded={open}
      onpointerdown={grab}
      onpointermove={slide}
      onpointerup={drop}
      onpointercancel={drop}
      onclick={tap}
    >
      <span class="label">{label}</span>
      <span class="value" data-testid="chip-value-{testid}">{value}</span>
    </button>
  {:else if onedit}
    <button type="button" class="body" aria-label="type {label}" data-testid="chip-edit-{testid}" onclick={onedit}>
      <span class="label">{label}</span>
      <span class="value" data-testid="chip-value-{testid}">{value}</span>
    </button>
  {:else}
    <div class="body">
      <span class="label">{label}</span>
      <span class="value" data-testid="chip-value-{testid}">{value}</span>
    </div>
  {/if}
  {#if !compact || open}
    <button
      type="button"
      class="step"
      data-step="plus"
      aria-label="more {label}"
      onpointerdown={(e) => press(e, 1)}
      onpointerup={release}
      onpointerleave={release}
      onpointercancel={release}
      onkeydown={(e) => key(e, 1)}
    >
      +
    </button>
  {/if}
</div>

<style>
  .value-chip {
    --tone: var(--fg);
    --tone-rgb: var(--fg-rgb);
    --glow-rgb: var(--tone-rgb);
    display: flex;
    align-items: stretch;
    background: var(--overlay);
    border: 1px solid var(--edge);
    border-radius: var(--radius);
    overflow: hidden;
    user-select: none;
  }

  /* A held ± repeats until the finger lifts: a move of it must not start the browser's pan,
     which would cancel the press. The chips on the graph are dragged, and a chip not marked
     `swipes` takes the drag whole; a swiping one leaves its body to the page. */
  .value-chip:not(.swipes),
  .step {
    touch-action: none;
  }

  .value-chip.flow {
    --tone: var(--flow);
    --tone-rgb: var(--flow-rgb);
  }
  .value-chip.pressure {
    --tone: var(--pressure);
    --tone-rgb: var(--pressure-rgb);
  }
  .value-chip.temperature {
    --tone: var(--temperature);
    --tone-rgb: var(--temperature-rgb);
  }

  .body {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    padding: 0.4rem 0.6rem;
    background: none;
    border: 0;
    color: inherit;
    font: inherit;
    white-space: nowrap;
  }

  .label {
    font-size: var(--text-label);
    color: var(--dim);
  }

  .value {
    font-size: var(--text-value);
    font-weight: 300;
    color: var(--tone);
    font-variant-numeric: tabular-nums;
  }

  .step {
    width: 4rem;
    min-width: 3rem;
    min-height: var(--control-big);
    background: none;
    border: 0;
    color: var(--fg);
    font: inherit;
    font-size: var(--text-title);
    line-height: 1;
  }

  .step:active {
    background: var(--line);
  }

  /* a chip on the graph is a glass line; dragged or opened it glows in its quantity's colour */
  .compact {
    border-radius: var(--radius-graph);
    background: none;
  }

  .compact .body {
    flex-direction: row;
    gap: var(--space-1);
    min-height: var(--control);
    padding: 0 0.9rem;
  }

  .compact .value {
    font-size: var(--text-body);
  }

  .compact .step {
    width: 3.5rem;
    min-height: var(--control-big);
  }
</style>
