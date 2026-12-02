<script>
  /**
   * Закладки пользователя.
   *
   * Слева — пять списков статусов, справа — остальные разделы (коллекции,
   * история, оценки, избранное): так же сгруппировано в оригинале.
   *
   * Над сеткой — панель: поиск по текущему списку, сортировка, фильтр анонсов
   * и «случайный тайтл». Всё это клиентское: API не принимает ни поиск, ни
   * сортировку для списков (проверено ?sort=1..3 — порядок не меняется).
   */
  import { onMount } from 'svelte';
  import { bridge } from '../lib/bridge.js';
  import { collectFresh } from '../lib/collect.js';
  import { LISTS, listLabel, listClass } from '../lib/lists.js';
  import { plural } from '../lib/format.js';
  import VirtualGrid from '../components/VirtualGrid.svelte';
  import ReleaseCard from '../components/ReleaseCard.svelte';
  import ReleaseMenu from '../components/ReleaseMenu.svelte';
  import Icon from '../components/Icon.svelte';

  /** @type {{ auth: any, onOpen: (id: number) => void, onLogin: () => void }} */
  let { auth, onOpen, onLogin } = $props();

  /** Раздел экрана: список статуса или избранное. */
  let section = $state('list');
  let status = $state(1);

  /** @type {any[]} */
  let items = $state([]);
  let page = $state(0);
  let total = $state(0);
  let loading = $state(false);
  let exhausted = $state(false);
  let error = $state('');
  /** @type {HTMLElement|null} */
  let sentinel = $state(null);
  /** Релиз, для которого открыто меню списков. */
  /** @type {any|null} */
  let menuItem = $state(null);

  let query = $state('');
  let sortKey = $state('added-desc');
  let filterKey = $state('all');

  /** Меню «…» в шапке. */
  let menuOpen = $state(false);
  let notice = $state('');

  /**
   * Поколение загрузки: защита от гонки. Если пользователь переключил вкладку,
   * пока не доехала предыдущая страница, ответ старой загрузки не должен ни
   * дописывать карточки, ни менять счётчик.
   */
  let generation = 0;

  const SORTS = [
    { key: 'added-desc', label: 'По добавлению · новые' },
    { key: 'added-asc', label: 'По добавлению · старые' },
    { key: 'year-desc', label: 'По году · новые' },
    { key: 'year-asc', label: 'По году · старые' },
    { key: 'title-asc', label: 'По названию · А–Я' },
    { key: 'title-desc', label: 'По названию · Я–А' },
    { key: 'grade-desc', label: 'По рейтингу · высокий' },
    { key: 'grade-asc', label: 'По рейтингу · низкий' },
  ];

  const FILTERS = [
    { key: 'all', label: 'Все тайтлы' },
    { key: 'announced', label: 'Только анонсы' },
    { key: 'released', label: 'Без анонсов' },
  ];

  /** Заголовок текущего раздела. */
  let sectionLabel = $derived(section === 'favorite' ? 'Избранное' : listLabel(status));

  /** Что искать — подсказка в поле. */
  let searchHint = $derived(`Поиск в «${sectionLabel}»`);

  /** Подпись под заголовком: «DiHa2 · Просмотрено · 7 тайтлов». */
  let subtitle = $derived.by(() => {
    const login = auth?.profile?.login || '';
    const count = total ? ` · ${total} ${plural(total, ['тайтл', 'тайтла', 'тайтлов'])}` : '';
    return `${login}${count}`;
  });

  /** Отфильтрованный и отсортированный список — то, что видно на экране. */
  let visible = $derived.by(() => {
    let list = items;

    const q = query.trim().toLowerCase();
    if (q) list = list.filter((i) => i.title.toLowerCase().includes(q));

    if (filterKey === 'announced') list = list.filter((i) => i.statusId === 3);
    else if (filterKey === 'released') list = list.filter((i) => i.statusId !== 3);

    const sorted = [...list];
    switch (sortKey) {
      case 'added-asc':
        // Даты добавления API не отдаёт: «старые» = обратный серверный порядок.
        sorted.reverse();
        break;
      case 'year-desc':
        sorted.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
        break;
      case 'year-asc':
        sorted.sort((a, b) => (Number(a.year) || 0) - (Number(b.year) || 0));
        break;
      case 'title-asc':
        sorted.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
        break;
      case 'title-desc':
        sorted.sort((a, b) => b.title.localeCompare(a.title, 'ru'));
        break;
      case 'grade-desc':
        sorted.sort((a, b) => (b.grade || 0) - (a.grade || 0));
        break;
      case 'grade-asc':
        sorted.sort((a, b) => (a.grade || 0) - (b.grade || 0));
        break;
      default:
        break;
    }

    return sorted;
  });

  async function load() {
    if (loading || exhausted) return;
    loading = true;
    error = '';
    const gen = generation;
    let fetchedTotal = total;

    try {
      const result = await collectFresh({
        page,
        knownIds: new Set(items.map((i) => i.id)),
        fetchPage: async (p) => {
          // Избранное — отдельный путь API.
          const res =
            section === 'favorite' ? await bridge.favorites(p) : await bridge.bookmarks(status, p);
          fetchedTotal = res.total;
          return res.items;
        },
      });

      // Пока ждали ответ, список переключили — данные уже не наши.
      if (gen !== generation) return;

      if (result.fresh.length > 0) items = [...items, ...result.fresh];
      total = fetchedTotal;
      page = result.page;
      exhausted = result.exhausted;
    } catch (err) {
      if (gen === generation) {
        error =
          err && err.code === 'unauthorized'
            ? 'Нужен вход в аккаунт'
            : err && err.message
              ? err.message
              : String(err);
      }
    } finally {
      if (gen === generation) loading = false;
    }

    // Экран не заполнен — наблюдатель не выстрелит, догружаем сами.
    if (gen === generation && !exhausted && needsMore()) setTimeout(() => load(), 200);
  }

  /** Низ списка в пределах экрана. */
  function needsMore() {
    if (!sentinel) return false;
    return sentinel.getBoundingClientRect().top < window.innerHeight + 400;
  }

  /** Сброс и загрузка заново — при смене раздела, сортировки не трогаем. */
  async function reload() {
    // Новое поколение: ответы прежних запросов больше не применяются.
    generation += 1;
    loading = false;
    items = [];
    page = 0;
    total = 0;
    exhausted = false;
    error = '';
    notice = '';
    await load();
  }

  /** @param {number} next */
  async function switchList(next) {
    if (section === 'list' && next === status) return;
    section = 'list';
    status = next;
    query = '';
    await reload();
  }

  async function switchFavorite() {
    if (section === 'favorite') return;
    section = 'favorite';
    query = '';
    await reload();
  }

  /**
   * После смены списка карточка может уйти из текущей вкладки:
   * сняли со списка или перевели в другой. Убираем её сразу, без перезагрузки.
   */
  /** @param {number|null} next @param {boolean} favorite */
  function applyMenuChange(next, favorite) {
    const id = menuItem.id;
    menuItem = null;

    const stays =
      section === 'favorite' ? favorite : next === status;
    if (!stays) {
      items = items.filter((i) => i.id !== id);
      total = Math.max(0, total - 1);
      return;
    }

    const entry = items.find((i) => i.id === id);
    if (entry) {
      entry.listStatus = next;
      entry.isFavorite = favorite;
    }
  }

  /** Случайный тайтл из текущего списка. */
  function openRandom() {
    const pool = visible.length ? visible : items;
    if (!pool.length) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    onOpen(pick.id);
  }

  /** «…» → обновить список. */
  async function refresh() {
    menuOpen = false;
    await reload();
    notice = 'Список обновлён';
    setTimeout(() => (notice = ''), 2500);
  }

  /** «…» → сбросить кэш (пригодится, если статусы залипли). */
  async function clearCache() {
    menuOpen = false;
    try {
      await bridge.cacheClear();
      await reload();
      notice = 'Кэш сброшен';
    } catch {
      notice = 'Не удалось сбросить кэш';
    }
    setTimeout(() => (notice = ''), 2500);
  }

  onMount(() => {
    if (auth?.authorized) load();
  });

  // Перезагрузка, если вошли уже находясь в разделе.
  $effect(() => {
    if (auth?.authorized && items.length === 0 && !loading && !error) load();
  });

  // Подгрузка при подходе к низу.
  $effect(() => {
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) load();
      },
      { rootMargin: '400px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  // Страховка для окна, в котором наблюдатель не сработал: обычный скролл.
  $effect(() => {
    const scroller = document.querySelector('.main');
    if (!scroller) return;

    const onScroll = () => {
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 600) load();
    };

    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  });
</script>

{#if !auth?.authorized}
  <div class="catalog-head">
    <h2>Закладки</h2>
  </div>

  <div class="empty-state">
    <p>Закладки хранятся в аккаунте Anixart.</p>
    <button class="primary" onclick={onLogin}>Войти в аккаунт</button>
  </div>
{:else}
  <div class="bm-head">
    <div class="bm-identity">
      <div class="bm-avatar">
        {#if auth?.profile?.avatar}
          <img src={auth.profile.avatar} alt="" referrerpolicy="no-referrer" />
        {:else}
          <Icon name="user" size={20} />
        {/if}
      </div>

      <div class="bm-head-text">
        <h2>Закладки</h2>
        <p class="meta dim">{subtitle}</p>
      </div>
    </div>

    <button class="icon-btn" onclick={() => (menuOpen = true)} aria-label="Ещё" title="Ещё">
      <Icon name="more" size={18} />
    </button>
  </div>

  <div class="bm-tabs">
    {#each LISTS as list (list.status)}
      <button
        class="subtab"
        class:active={section === 'list' && status === list.status}
        onclick={() => switchList(list.status)}
      >
        {list.label}
      </button>
    {/each}

    <span class="bm-sep" aria-hidden="true"></span>

    <button class="subtab" class:active={section === 'favorite'} onclick={switchFavorite}>
      Избранное
    </button>
  </div>

  <div class="bm-toolbar">
    <label class="bm-search">
      <Icon name="search" size={16} />
      <input bind:value={query} placeholder={searchHint} aria-label={searchHint} />
      {#if query}
        <button class="bm-clear" onclick={() => (query = '')} aria-label="Очистить">
          <Icon name="close" size={14} />
        </button>
      {/if}
    </label>

    <div class="bm-select">
      <select bind:value={sortKey} aria-label="Сортировка">
        {#each SORTS as sort (sort.key)}
          <option value={sort.key}>{sort.label}</option>
        {/each}
      </select>
      <span class="icon"><Icon name="chevron-down" size={15} /></span>
    </div>

    <div class="bm-select">
      <select bind:value={filterKey} aria-label="Фильтр">
        {#each FILTERS as filter (filter.key)}
          <option value={filter.key}>{filter.label}</option>
        {/each}
      </select>
      <span class="icon"><Icon name="chevron-down" size={15} /></span>
    </div>

    <button class="icon-btn" onclick={openRandom} title="Случайный тайтл" aria-label="Случайный тайтл">
      <Icon name="shuffle" size={17} />
    </button>
  </div>

  {#if notice}
    <p class="meta dim bm-notice">{notice}</p>
  {/if}


  {#if error}
    <p class="err">{error}</p>
  {/if}

  {#if !loading && visible.length === 0 && !error}
    <div class="empty-state">
      <p>
        {#if query || filterKey !== 'all'}
          Ничего не найдено по текущему фильтру.
        {:else if section === 'favorite'}
          В избранном пока пусто.
        {:else}
          В списке «{sectionLabel}» пока пусто.
        {/if}
      </p>
    </div>
  {/if}

  {#if loading && items.length === 0}
    <div class="grid">
      {#each Array.from({ length: 12 }) as _, i (i)}
        <div class="skeleton-card" aria-hidden="true">
          <div class="skeleton skeleton-poster"></div>
          <div class="skeleton skeleton-line"></div>
          <div class="skeleton skeleton-line short"></div>
        </div>
      {/each}
    </div>
  {:else}
    <VirtualGrid items={visible}>
      {#snippet item(entry)}
        <ReleaseCard
          item={entry}
          onOpen={onOpen}
          onMenu={() => (menuItem = entry)}
          badge={section === 'favorite'
            ? entry.listStatus
              ? { label: listLabel(entry.listStatus), cls: listClass(entry.listStatus) }
              : { label: 'Избранное', cls: 'favorite-badge' }
            : { label: listLabel(status), cls: listClass(status) }}
        />
      {/snippet}
    </VirtualGrid>
  {/if}

  {#if menuItem}
    <ReleaseMenu
      releaseId={menuItem.id}
      current={menuItem.listStatus ?? null}
      isFavorite={Boolean(menuItem.isFavorite)}
      onChange={(next, favorite) => applyMenuChange(next, favorite)}
      onClose={() => (menuItem = null)}
    />
  {/if}

  {#if menuOpen}
    <div class="menu-backdrop" role="presentation" onclick={() => (menuOpen = false)}>
      <div class="list-menu bm-menu" role="dialog" onclick={(e) => e.stopPropagation()}>
        <button class="menu-item" onclick={refresh}>
          <span class="menu-icon"><Icon name="clock" size={16} /></span>
          Обновить список
        </button>
        <button class="menu-item" onclick={clearCache}>
          <span class="menu-icon"><Icon name="close" size={16} /></span>
          Сбросить кэш
        </button>
      </div>
    </div>
  {/if}

  <div class="foot" bind:this={sentinel}>
    {#if loading}
      <span class="meta dim">Загрузка…</span>
    {:else if items.length > 0}
      <span class="meta dim">
        показано {visible.length} из {items.length}
      </span>
    {/if}
  </div>
{/if}
