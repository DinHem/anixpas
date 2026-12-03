<script>
  /**
   * Кнопка «наверх» для длинных экранов.
   *
   * Прокручивается `.main` — общий контейнер контента. Экран может жить
   * в keepalive, поэтому активность передаётся пропсом: иначе кнопка висела бы
   * поверх скрытого экрана и реагировала на чужую прокрутку.
   */
  import Icon from './Icon.svelte';

  /** @type {{ active?: boolean, threshold?: number }} */
  let { active = true, threshold = 900 } = $props();

  let show = $state(false);

  function toTop() {
    const scroller = document.querySelector('.main');
    if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $effect(() => {
    if (!active) {
      show = false;
      return;
    }

    const scroller = document.querySelector('.main');
    if (!scroller) return;

    const onScroll = () => {
      show = scroller.scrollTop > threshold;
    };

    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  });
</script>

{#if active && show}
  <button class="scroll-up" title="Наверх" aria-label="Наверх" onclick={toTop}>
    <Icon name="chevron-down" size={18} stroke={2} class="scroll-up-icon" />
  </button>
{/if}
