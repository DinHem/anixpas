<script>
  /**
   * Карточка коллекции в витрине: обложка 16:9, название, автор и число релизов.
   *
   * Если обложки нет — коллаж из постеров релизов (`releases_preview`).
   */
  import Icon from './Icon.svelte';

  /**
   * @type {{
   *   collection: any,
   *   onOpen: (id: number) => void,
   *   wide?: boolean,
   * }}
   */
  let { collection, onOpen, wide = false } = $props();

  function countLabel(value) {
    const n = Number(value) || 0;
    if (n >= 1000) return `${(n / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} тыс.`;
    return String(n);
  }
</script>

<button class="coll-card" class:wide onclick={() => onOpen(collection.id)}>
  <div class="coll-cover">
    {#if collection.image}
      <img src={collection.image} alt="" loading="lazy" referrerpolicy="no-referrer" />
    {:else if collection.preview.length}
      <div class="coll-collage">
        {#each collection.preview.slice(0, 4) as poster (poster)}
          <img src={poster} alt="" loading="lazy" referrerpolicy="no-referrer" />
        {/each}
      </div>
    {:else}
      <div class="coll-cover-empty"><Icon name="layers" size={26} /></div>
    {/if}

    <div class="coll-stats">
      <span title="В избранном"><Icon name="bookmark" size={13} /> {countLabel(collection.favoritesCount)}</span>
      <span title="Комментарии"><Icon name="comment" size={13} /> {countLabel(collection.commentCount)}</span>
    </div>

    {#if collection.isPrivate}
      <span class="coll-private" title="Приватная коллекция">только я</span>
    {/if}
  </div>

  <div class="coll-title">{collection.title}</div>

  <div class="coll-meta">
    {#if collection.creator}
      <span class="coll-author">
        {#if collection.creator.avatar}
          <img src={collection.creator.avatar} alt="" referrerpolicy="no-referrer" />
        {:else}
          <span class="coll-author-empty"><Icon name="user" size={11} /></span>
        {/if}
        {collection.creator.login}
      </span>
      <span class="coll-dot">·</span>
    {/if}
    <span>{collection.releaseCount} релизов</span>
  </div>
</button>
