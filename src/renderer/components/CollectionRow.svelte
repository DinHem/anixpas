<script>
  /**
   * Горизонтальная карусель коллекций.
   *
   * Листается кнопками по видимой части — ровно столько плиток, сколько влезло
   * (на десктопе это 5). Стрелки прячутся, когда листать некуда.
   */
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import CollectionCard from './CollectionCard.svelte';

  /**
   * @type {{
   *   items: any[],
   *   onOpen: (id: number) => void,
   * }}
   */
  let { items, onOpen } = $props();

  /** @type {HTMLElement|null} */
  let scroller = $state(null);
  let canLeft = $state(false);
  let canRight = $state(false);

  function updateArrows() {
    if (!scroller) return;
    canLeft = scroller.scrollLeft > 8;
    canRight = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 8;
  }

  /** @param {number} direction */
  function page(direction) {
    if (!scroller) return;
    scroller.scrollBy({ left: direction * scroller.clientWidth, behavior: 'smooth' });
  }

  onMount(() => {
    updateArrows();
    const observer = new ResizeObserver(updateArrows);
    if (scroller) observer.observe(scroller);
    return () => observer.disconnect();
  });
</script>

<div class="coll-carousel">
  <div class="coll-row" bind:this={scroller} onscroll={updateArrows}>
    {#each items as item (item.id)}
      <CollectionCard collection={item} onOpen={onOpen} wide />
    {/each}
  </div>

  {#if canLeft}
    <button class="coll-arrow left" title="Назад" onclick={() => page(-1)}>
      <Icon name="chevron-right" size={20} />
    </button>
  {/if}

  {#if canRight}
    <button class="coll-arrow right" title="Вперёд" onclick={() => page(1)}>
      <Icon name="chevron-right" size={20} />
    </button>
  {/if}
</div>
