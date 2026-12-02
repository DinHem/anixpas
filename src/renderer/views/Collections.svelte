<script>
  /**
   * Коллекции: витрина.
   *
   * Три секции, как в оригинале: «Популярные за неделю», «Созданные вами»,
   * «Под ваш вкус». Всё приходит из /collection/hub. Создание коллекций — отдельный
   * этап, поэтому кнопки «Новая» здесь пока нет.
   */
  import { onMount } from 'svelte';
  import { bridge } from '../lib/bridge.js';
  import Icon from '../components/Icon.svelte';
  import CollectionCard from '../components/CollectionCard.svelte';

  /**
   * @type {{
   *   onOpen: (id: number) => void,
   *   onOpenRelease: (id: number) => void,
   * }}
   */
  let { onOpen, onOpenRelease } = $props();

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

  onMount(loadHub);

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
</script>

<div class="catalog-head">
  <h2>Коллекции</h2>

  <div class="coll-search">
    <Icon name="search" size={16} />
    <input
      type="text"
      placeholder="Поиск коллекций"
      bind:value={query}
      oninput={(e) => scheduleSearch(e.currentTarget.value)}
    />
  </div>
</div>

{#if error}
  <p class="err">Не удалось загрузить коллекции: {error}</p>
{/if}

{#if searched}
  <section class="coll-section">
    <h3>Найденные коллекции</h3>
    {#if searching}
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
{:else if loading}
  <p class="meta dim">Загружаю коллекции…</p>
{:else}
  {#if hub.weekly.length}
    <section class="coll-section">
      <h3>Популярные за неделю</h3>
      <div class="coll-row">
        {#each hub.weekly as item (item.id)}
          <CollectionCard collection={item} onOpen={onOpen} wide />
        {/each}
      </div>
    </section>
  {/if}

  {#if hub.my.length}
    <section class="coll-section">
      <h3>Созданные вами</h3>
      <div class="coll-row">
        {#each hub.my as item (item.id)}
          <CollectionCard collection={item} onOpen={onOpen} wide />
        {/each}
      </div>
    </section>
  {/if}

  {#if hub.recommended.length}
    <section class="coll-section">
      <h3>Под ваш вкус</h3>
      <div class="coll-row">
        {#each hub.recommended as item (item.id)}
          <CollectionCard collection={item} onOpen={onOpen} wide />
        {/each}
      </div>
    </section>
  {/if}

  {#if !hub.weekly.length && !hub.my.length && !hub.recommended.length}
    <p class="meta dim">Пока пусто</p>
  {/if}
{/if}
