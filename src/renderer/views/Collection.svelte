<script>
  /**
   * Коллекция: обложка, метрики, описание и сетка релизов.
   *
   * Релизы приходят полной моделью (рейтинг, серии, статус списка), поэтому
   * используются те же карточки, что в каталоге.
   */
  import { onMount } from 'svelte';
  import { bridge } from '../lib/bridge.js';
  import Icon from '../components/Icon.svelte';
  import ReleaseCard from '../components/ReleaseCard.svelte';
  import ReleaseMenu from '../components/ReleaseMenu.svelte';
  import VirtualGrid from '../components/VirtualGrid.svelte';
  import ScrollTop from '../components/ScrollTop.svelte';
  import { listLabel, listClass } from '../lib/lists.js';

  /**
   * @type {{
   *   id: number,
   *   onBack: () => void,
   *   onOpenRelease: (id: number) => void,
   *   onListChange?: ((id: number, status: number|null, favorite: boolean) => void)|null,
   *   active?: boolean,
   * }}
   */
  let { id, onBack, onOpenRelease, onListChange = null, active = true } = $props();

  /** @type {any|null} */
  let collection = $state(null);
  /** Релиз, для которого открыто меню списков. */
  /** @type {any|null} */
  let menuItem = $state(null);
  /** @type {any[]} */
  let items = $state([]);
  let total = $state(0);
  let loading = $state(true);
  let error = $state('');

  /** Сколько страниц максимум подтягиваем (25 релизов на страницу). */
  const MAX_PAGES = 4;

  async function load() {
    loading = true;
    error = '';

    try {
      const info = await bridge.collection(id);
      collection = info;

      // Релизы: до 100 штук, чтобы посчитать «в ваших списках» по всей коллекции.
      const collected = [];
      let page = 0;

      for (; page < MAX_PAGES; page += 1) {
        const part = await bridge.collectionReleases(id, page);
        total = part.total;
        collected.push(...part.items);

        if (collected.length >= part.total || part.items.length === 0) break;
      }

      items = collected;
    } catch (err) {
      error = err && err.message ? err.message : String(err);
    } finally {
      loading = false;
    }
  }

  onMount(load);

  /** @param {number} seconds */
  function dateLabel(seconds) {
    const n = Number(seconds) || 0;
    if (!n) return '—';
    return new Date(n * 1000).toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  /** Раскладка релизов по статусам списка — как «В ваших списках» в оригинале. */
  const lists = $derived.by(() => {
    const plan = items.filter((i) => i.listStatus === 2).length;
    const watched = items.filter((i) => i.listStatus === 3).length;
    const watching = items.filter((i) => i.listStatus === 1).length;
    const other = items.filter((i) => i.listStatus === 4 || i.listStatus === 5).length;
    const none = items.length - plan - watched - watching - other;

    return { plan, watched, watching, other, none, all: items.length };
  });

  function pickRandom() {
    if (!items.length) return;
    const item = items[Math.floor(Math.random() * items.length)];
    onOpenRelease(item.id);
  }
</script>

<div class="foot">
  <button class="back-link" onclick={onBack}>
    <Icon name="back" size={17} />
    к коллекциям
  </button>
</div>

{#if error}
  <p class="err">Не удалось открыть коллекцию: {error}</p>
{:else if loading}
  <p class="meta dim">Загружаю коллекцию…</p>
{:else if collection}
  <article class="coll-page">
    <div class="coll-hero">
      {#if collection.image}
        <img src={collection.image} alt="" referrerpolicy="no-referrer" />
      {:else if collection.preview.length}
        <div class="coll-hero-collage">
          {#each collection.preview.slice(0, 4) as poster (poster)}
            <img src={poster} alt="" loading="lazy" referrerpolicy="no-referrer" />
          {/each}
        </div>
      {:else}
        <div class="coll-hero-empty"><Icon name="layers" size={34} /></div>
      {/if}
    </div>

    <h1 class="coll-name">{collection.title}</h1>

    {#if collection.creator}
      <button class="coll-creator" onclick={() => {}} disabled>
        {#if collection.creator.avatar}
          <img src={collection.creator.avatar} alt="" referrerpolicy="no-referrer" />
        {:else}
          <span class="coll-author-empty"><Icon name="user" size={12} /></span>
        {/if}
        {collection.creator.login}
      </button>
    {/if}

    <div class="coll-facts">
      <div>
        <b>{collection.releaseCount}</b>
        <span>релизов</span>
      </div>
      <div>
        <b>{dateLabel(collection.updated)}</b>
        <span>обновлена</span>
      </div>
      <div>
        <b>{new Date(collection.created * 1000).getFullYear() || '—'}</b>
        <span>создана</span>
      </div>
    </div>

    <div class="coll-actions">
      <button class="coll-random" onclick={pickRandom} disabled={!items.length}>
        <Icon name="external" size={16} />
        Случайный релиз
      </button>
      <span class="coll-counts">
        <span><Icon name="bookmark" size={14} /> {collection.favoritesCount}</span>
        <span><Icon name="comment" size={14} /> {collection.commentCount}</span>
      </span>
    </div>

    {#if items.length}
      <div class="coll-lists">
        <div class="coll-lists-head">
          <span>В ваших списках</span>
          <span class="meta dim">{lists.all - lists.none} из {lists.all}</span>
        </div>

        <div class="coll-bar">
          {#if lists.plan}
            <span class="seg plan" style="flex:{lists.plan}"></span>
          {/if}
          {#if lists.watched}
            <span class="seg watched" style="flex:{lists.watched}"></span>
          {/if}
          {#if lists.watching}
            <span class="seg watching" style="flex:{lists.watching}"></span>
          {/if}
          {#if lists.other}
            <span class="seg other" style="flex:{lists.other}"></span>
          {/if}
          {#if lists.none}
            <span class="seg none" style="flex:{lists.none}"></span>
          {/if}
        </div>

        <div class="coll-legend">
          {#if lists.plan}<span><i class="dot plan"></i>В планах {lists.plan}</span>{/if}
          {#if lists.watched}<span><i class="dot watched"></i>Просмотрено {lists.watched}</span>{/if}
          {#if lists.watching}<span><i class="dot watching"></i>Смотрю {lists.watching}</span>{/if}
          {#if lists.other}<span><i class="dot other"></i>Отложено / брошено {lists.other}</span>{/if}
          <span><i class="dot none"></i>Не в списках {lists.none}</span>
        </div>
      </div>
    {/if}

    {#if collection.description}
      <p class="coll-desc">{collection.description}</p>
    {/if}

    <h2 class="coll-releases-head">
      Релизы <span class="coll-badge">{items.length}</span>
    </h2>

    <VirtualGrid {items}>
      {#snippet item(entry)}
        <ReleaseCard
          item={entry}
          onOpen={onOpenRelease}
          onMenu={() => (menuItem = entry)}
          badge={entry.listStatus
            ? { label: listLabel(entry.listStatus), cls: listClass(entry.listStatus) }
            : null}
        />
      {/snippet}
    </VirtualGrid>

    <ScrollTop {active} />

    {#if menuItem}
      <ReleaseMenu
        releaseId={menuItem.id}
        current={menuItem.listStatus ?? null}
        isFavorite={Boolean(menuItem.isFavorite)}
        onChange={(next, favorite) => {
          menuItem.listStatus = next;
          menuItem.isFavorite = favorite;
          if (onListChange) onListChange(menuItem.id, next, favorite);
          menuItem = null;
        }}
        onClose={() => (menuItem = null)}
      />
    {/if}
  </article>
{/if}
