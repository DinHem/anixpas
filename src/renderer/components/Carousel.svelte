<script>
  /**
   * Горизонтальная карусель: стрелки по краям вместо слайдбара.
   *
   * Листает на ширину трека (как видно), стрелки прячутся, когда листать некуда.
   * Содержимое передаётся как children — карточки, кадры, любые элементы.
   */
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';

  /** @type {{ children: any, trackClass?: string }} */
  let { children, trackClass = '' } = $props();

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
    // Ширина может появиться только после раскладки — проверяем ещё раз.
    requestAnimationFrame(updateArrows);
    const late = setTimeout(updateArrows, 150);

    const observer = new ResizeObserver(updateArrows);
    if (scroller) observer.observe(scroller);
    return () => {
      clearTimeout(late);
      observer.disconnect();
    };
  });
</script>

<div class="carousel">
  <div class="carousel-track {trackClass}" bind:this={scroller} onscroll={updateArrows}>
    {@render children()}
  </div>

  {#if canLeft}
    <button type="button" class="carousel-arrow left" title="Назад" onclick={() => page(-1)}>
      <Icon name="chevron-right" size={20} />
    </button>
  {/if}

  {#if canRight}
    <button type="button" class="carousel-arrow right" title="Вперёд" onclick={() => page(1)}>
      <Icon name="chevron-right" size={20} />
    </button>
  {/if}
</div>
