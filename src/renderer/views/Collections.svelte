<script>
  /**
   * Коллекции: витрина.
   *
   * Сверху три карусели из /collection/hub, ниже — лента всех коллекций
   * с категориями. Экран живёт в DOM (keepalive в App), поэтому поиск
   * и прокрутка переживают заход в коллекцию и возврат.
   */
  import { onMount } from 'svelte';
  import { bridge } from '../lib/bridge.js';
  import Icon from '../components/Icon.svelte';
  import CollectionCard from '../components/CollectionCard.svelte';
  import CollectionRow from '../components/CollectionRow.svelte';
  import ScrollTop from '../components/ScrollTop.svelte';

  /**
   * @type {{
   *   onOpen: (id: number) => void,
   *   active?: boolean,
   * }}
   */
  let { onOpen, active = true } = $props();

  /** @type {{weekly: any[], my: any[], recommended: any[], myCount: number}} */
  let hub = $state({ weekly: [], my: [], recommended: [], myCount: 0 });
  let loading = $state(true);
  let error = $state('');

  /** Поиск коллекций по названию. */
  let query = $state('');
  /** @type {any[]} */
  let results = $state([]);
  let searching = $state(false);
  let searched = $state(false);
  let resultPage = $state(0);
  let resultTotal = $state(0);

  /**
   * Лента всех коллекций. `sort` — категория, а не сортировка:
   * 3 — за неделю, 2 — популярные, 4 — новые.
   */
  const CATEGORIES = [
    { id: 3, label: 'Популярные за неделю' },
    { id: 2, label: 'Популярные' },
    { id: 4, label: 'Новые' },
  ];

  let category = $state(3);
  /** Категория, для которой лента уже загружена: сам `category` меняется bind-ом раньше события. */
  let loadedCategory = 3;
  /** @type {any[]} */
  let feed = $state([]);
  let feedPage = $state(0);
  let feedTotal = $state(0);
  let feedLoading = $state(false);
  let feedDone = $state(false);

  /** @type {HTMLElement|null} */
  let sentinel = $state(null);

  let searchTimer = null;

  async function loadHub() {
    loading = true;
    error = '';

    try {
      hub = await bridge.collectionHub();
    } catch (err) {
      error = err && err.message ? err.message : String(err);
    } finally {
      loading = false;
    }
  }

  async function loadFeed(reset = false) {
    if (feedLoading) return;
    if (!reset && feedDone) return;

    feedLoading = true;

    try {
      const page = reset ? 0 : feedPage;
      const data = await bridge.collectionsAll(category, page);
      feedTotal = data.total;

      if (reset) {
        feed = data.items;
      } else {
        // Страницы иногда пересекаются — дедупликация по id.
        const seen = new Set(feed.map((item) => item.id));
        feed = [...feed, ...data.items.filter((item) => !seen.has(item.id))];
      }

      feedPage = page + 1;
      feedDone = data.items.length === 0 || feed.length >= data.total;
    } catch {
      feedDone = true;
    } finally {
      feedLoading = false;
    }
  }

  /** @param {number} id */
  function switchCategory(id) {
    if (loadedCategory === id) return;
    loadedCategory = id;
    category = id;
    feed = [];
    feedPage = 0;
    feedTotal = 0;
    feedDone = false;
    loadFeed(true);
  }

  onMount(() => {
    loadHub();
    loadFeed(true);
  });

  // Подгрузка ленты при подходе к низу.
  $effect(() => {
    if (!sentinel || searched) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadFeed();
      },
      { rootMargin: '500px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  /** @param {string} value */
  function scheduleSearch(value) {
    if (searchTimer) clearTimeout(searchTimer);

    const text = value.trim();
    if (text.length < 3) {
      searched = false;
      results = [];
      return;
    }

    searchTimer = setTimeout(async () => {
      searching = true;
      try {
        const data = await bridge.collectionsSearch(text, 0);
        results = data.items;
        resultPage = 0;
        resultTotal = data.total;
        searched = true;
      } catch {
        results = [];
      } finally {
        searching = false;
      }
    }, 450);
  }

  /** Сброс поиска: возвращает витрину и ленту. */
  function resetSearch() {
    if (searchTimer) clearTimeout(searchTimer);
    query = '';
    searched = false;
    results = [];
    resultPage = 0;
    resultTotal = 0;
  }

  async function loadMoreResults() {
    if (searching) return;

    searching = true;
    try {
      const data = await bridge.collectionsSearch(query.trim(), resultPage + 1);
      const seen = new Set(results.map((item) => item.id));
      results = [...results, ...data.items.filter((item) => !seen.has(item.id))];
      resultPage += 1;
      resultTotal = data.total;
    } catch {
      /* оставляем как есть */
    } finally {
      searching = false;
    }
  }

  /** Счётчик ленты: «2 494 всего». */
  const feedTotalLabel = $derived(
    feedTotal ? `${feedTotal.toLocaleString('ru-RU')} всего` : ''
  );
</script>

<div class="catalog-head">
  <h2>Коллекции</h2>

  <div class="coll-search">
    <Icon name="search" size={16} />
    <input
      type="text"
      placeholder="Поиск коллекций"
      bind:value={query}
      oninput={(event) => scheduleSearch(event.currentTarget.value)}
    />
    {#if query}
      <button class="coll-search-clear" onclick={resetSearch} aria-label="Сбросить поиск" title="Сбросить поиск">
        <Icon name="close" size={14} />
      </button>
    {/if}
  </div>
</div>

{#if error}
  <p class="err">Не удалось загрузить коллекции: {error}</p>
{/if}

{#if searched}
  <section class="coll-section">
    <h3>Найденные коллекции</h3>
    {#if searching && results.length === 0}
      <p class="meta dim">Ищу…</p>
    {:else if results.length === 0}
      <p class="meta dim">Ничего не нашлось</p>
    {:else}
      <div class="coll-grid">
        {#each results as item (item.id)}
          <CollectionCard collection={item} onOpen={onOpen} />
        {/each}
      </div>

      {#if results.length < resultTotal}
        <button class="more-btn" onclick={loadMoreResults} disabled={searching}>
          {searching ? 'Загружаю…' : `Показать ещё (${results.length} из ${resultTotal})`}
        </button>
      {/if}
    {/if}
  </section>
{:else}
  {#if loading}
    <p class="meta dim">Загружаю коллекции…</p>
  {:else}
    {#if hub.my.length}
      <section class="coll-section">
        <h3>Созданные вами</h3>
        <CollectionRow items={hub.my} onOpen={onOpen} />
      </section>
    {/if}

    {#if hub.weekly.length}
      <section class="coll-section">
        <h3>Популярные за неделю</h3>
        <CollectionRow items={hub.weekly} onOpen={onOpen} />
      </section>
    {/if}

    {#if hub.recommended.length}
      <section class="coll-section">
        <h3>Под ваш вкус</h3>
        <CollectionRow items={hub.recommended} onOpen={onOpen} />
      </section>
    {/if}

    <section class="coll-section">
      <div class="coll-feed-head">
        <span class="coll-feed-total">{feedTotalLabel}</span>

        <label class="coll-select">
          <select bind:value={category} onchange={() => switchCategory(category)}>
            {#each CATEGORIES as item (item.id)}
              <option value={item.id}>{item.label}</option>
            {/each}
          </select>
          <Icon name="chevron-down" size={14} />
        </label>
      </div>

      <div class="coll-grid">
        {#each feed as item (item.id)}
          <CollectionCard collection={item} onOpen={onOpen} />
        {/each}
      </div>

      {#if feedLoading}
        <p class="meta dim">Загружаю…</p>
      {/if}

      <div class="coll-sentinel" bind:this={sentinel}></div>

      <ScrollTop {active} />
    </section>
  {/if}
{/if}
