<script>
  /**
   * Просмотр кадров тайтла: полноэкранный лайтбокс с перемоткой кнопками.
   *
   * Слайдбар не используем — листаем стрелками по краям и клавишами ←/→.
   * Esc закрывает (в App он отдан модалкам, класс учитывается в обработчике).
   */
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';

  /**
   * @type {{ shots: string[], start?: number, onClose: () => void }}
   */
  let { shots, start = 0, onClose } = $props();

  let current = $state(start);

  /** Размер картинки под экран: блок совпадает с изображением, поэтому скругление видно. */
  let size = $state({ w: 0, h: 0 });

  /** @param {Event & { currentTarget: HTMLImageElement }} event */
  function fitImage(event) {
    const img = event.currentTarget;
    const maxW = window.innerWidth * 0.96;
    const maxH = window.innerHeight * 0.92;
    const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    size = { w: Math.round(img.naturalWidth * scale), h: Math.round(img.naturalHeight * scale) };
  }

  // Смена кадра — пересчитываем размер под новый файл.
  $effect(() => {
    void current;
    size = { w: 0, h: 0 };
  });

  const total = $derived(shots.length);

  /** Листаем по кругу: с последнего кадра — на первый. */
  function next() {
    if (!total) return;
    current = (current + 1) % total;
  }

  function prev() {
    if (!total) return;
    current = (current - 1 + total) % total;
  }

  /** @param {KeyboardEvent} event */
  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      next();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      prev();
    }
  }

  onMount(() => {
    const handler = (event) => onKeydown(event);
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="shot-backdrop" role="dialog" aria-modal="true" aria-label="Кадры" onclick={onClose}>
  <button class="shot-icon shot-close" onclick={onClose} aria-label="Закрыть" title="Закрыть">
    <Icon name="close" size={20} />
  </button>

  <span class="shot-counter">{current + 1} / {total}</span>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="shot-stage" onclick={(e) => e.stopPropagation()}>
    {#if total > 1}
      <button class="shot-nav prev" onclick={prev} aria-label="Предыдущий кадр" title="Назад">
        <Icon name="chevron-right" size={22} />
      </button>
    {/if}

    <img
      class="shot-image"
      src={shots[current]}
      alt=""
      referrerpolicy="no-referrer"
      style={size.w ? `width:${size.w}px;height:${size.h}px` : ''}
      onload={fitImage}
    />

    {#if total > 1}
      <button class="shot-nav next" onclick={next} aria-label="Следующий кадр" title="Вперёд">
        <Icon name="chevron-right" size={22} />
      </button>
    {/if}
  </div>
</div>
