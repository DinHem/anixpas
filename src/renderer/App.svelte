<script>
  import { onMount, tick } from 'svelte';
  import Sidebar from './components/Sidebar.svelte';
  import Catalog from './views/Catalog.svelte';
  import Release from './views/Release.svelte';
  import Search from './views/Search.svelte';
  import Watch from './views/Watch.svelte';
  import Status from './views/Status.svelte';
  import AuthModal from './components/AuthModal.svelte';
  import Bookmarks from './views/Bookmarks.svelte';
  import Profile from './views/Profile.svelte';
  import Votes from './views/Votes.svelte';
  import Collections from './views/Collections.svelte';
  import Collection from './views/Collection.svelte';
  import UpdateBanner from './components/UpdateBanner.svelte';
  import { checkForUpdates } from './lib/updates.svelte.js';
  import { bridge } from './lib/bridge.js';

  /** @type {'catalog'|'search'|'bookmarks'|'profile'|'status'|'release'|'watch'} */
  let view = $state('catalog');
  let releaseId = $state(0);
  /** Открытая коллекция. */
  let collectionId = $state(0);
  /** Отладочный автозапуск первой серии (#player:id). */
  let autoPlay = $state(false);
  /** Откуда пришли в карточку — чтобы «назад» вернул туда же. */
  let previousView = $state('catalog');
  /** История открытых карточек: «назад» возвращает к предыдущему тайтлу. */
  /** @type {number[]} */
  let releaseStack = $state([]);

  /** Сохранённые позиции прокрутки для экранов, которые остаются в памяти. */
  let catalogScroll = 0;
  let searchScroll = 0;
  let collectionsScroll = 0;
  let collectionScroll = 0;
  let releaseScroll = 0;

  /**
   * Витрина коллекций монтируется при первом заходе и дальше живёт в DOM:
   * иначе возврат из коллекции убивал бы поиск вместе с результатами.
   */
  let collectionsMounted = $state(false);

  /**
   * Карточка коллекции тоже остаётся в DOM: иначе возврат из тайтла
   * пересоздавал её, терял прокрутку и заново грузил релизы.
   */
  let collectionMounted = $state(false);

  /** @type {HTMLElement|null} */
  let mainEl = null;

  /** Состояние аккаунта: { authorized, profile }. */
  let auth = $state({ authorized: false, profile: null });
  let showAuth = $state(false);
  /** Счётчик принудительного обновления каталога при возврате. */
  let catalogRefresh = $state(0);
  /** Поиск, открытый из карточки тайтла: какие фильтры применить. */
  /** @type {{ genres?: string[], studio?: string, source?: string, startYear?: number, endYear?: number, seq?: number }|null} */
  let searchPreset = $state(null);
  /** Показывать ли в поиске кнопку «назад» — только если пришли из карточки. */
  let searchFromRelease = $state(false);

  /** Последнее изменение списка из карточки: его подхватывают keepalive-экраны. */
  /** @type {{id:number, listStatus:number|null, isFavorite:boolean, seq:number}|null} */
  let listPatch = $state(null);

  /** @param {HTMLElement|null} el */
  function rememberScroll(el) {
    if (!el) return;
    if (view === 'catalog') catalogScroll = el.scrollTop;
    else if (view === 'search') searchScroll = el.scrollTop;
    else if (view === 'collections') collectionsScroll = el.scrollTop;
    else if (view === 'collection') collectionScroll = el.scrollTop;
    else if (view === 'release') releaseScroll = el.scrollTop;
  }

  /**
   * Восстанавливает прокрутку после перерисовки.
   *
   * Виртуализированные сетки в keepalive-экранах пересчитывают высоту
   * асинхронно (ResizeObserver после снятия display:none), поэтому одной
   * установки scrollTop мало — повторяем в следующем кадре и через 180 мс.
   */
  async function restoreScroll() {
    await tick();
    if (!mainEl) return;

    const targetView = view;
    const target =
      targetView === 'catalog'
        ? catalogScroll
        : targetView === 'search'
          ? searchScroll
          : targetView === 'collections'
            ? collectionsScroll
            : targetView === 'collection'
              ? collectionScroll
              : targetView === 'release'
                ? releaseScroll
                : 0;

    mainEl.scrollTop = target;
    if (!target) return;

    const repeat = () => {
      if (view !== targetView || !mainEl) return;
      if (Math.abs(mainEl.scrollTop - target) > 4) mainEl.scrollTop = target;
    };

    requestAnimationFrame(repeat);
    setTimeout(repeat, 180);
  }

  /** @param {string} next */
  async function navigate(next) {
    rememberScroll(mainEl);
    if (next === 'catalog' && view !== 'catalog') catalogRefresh += 1;
    if (next === 'collections') collectionsMounted = true;
    if (next === 'search') searchFromRelease = false;
    view = next;
    await restoreScroll();
  }

  /** @param {number} id @param {number|null} status @param {boolean} favorite */
  function applyListChange(id, status, favorite) {
    listPatch = { id, listStatus: status, isFavorite: favorite, seq: (listPatch ? listPatch.seq : 0) + 1 };
  }

  /**
   * Переход в поиск с готовым фильтром из карточки (жанр, студия, год…).
   * @param {{ genres?: string[], studio?: string, source?: string, startYear?: number, endYear?: number }} preset
   */
  async function openSearchWith(preset) {
    rememberScroll(mainEl);
    searchFromRelease = true;
    searchPreset = {
      ...preset,
      seq: (searchPreset && searchPreset.seq ? searchPreset.seq : 0) + 1,
    };
    view = 'search';
    if (mainEl) mainEl.scrollTop = 0;
  }

  /** Возврат из такого поиска — обратно в карточку. */
  async function backFromSearch() {
    searchFromRelease = false;
    view = 'release';
    await restoreScroll();
  }

  /** @param {number} id */
  async function openCollection(id) {
    rememberScroll(mainEl);
    previousView = view === 'collection' ? previousView : 'collections';
    collectionsMounted = true;
    // Другая коллекция — своя прокрутка с начала.
    if (collectionId !== id) collectionScroll = 0;
    collectionId = id;
    collectionMounted = true;
    view = 'collection';
    await restoreScroll();
  }

  /** @param {number} id */
  async function openRelease(id) {
    rememberScroll(mainEl);

    if (view === 'release') {
      // Переход по связанному тайтлу: запоминаем, откуда ушли.
      if (releaseId && releaseId !== id) releaseStack = [...releaseStack, releaseId];
    } else {
      // Вход в карточку из списка — стек начинается заново.
      previousView = view;
      releaseStack = [];
    }

    releaseId = id;
    releaseScroll = 0;
    view = 'release';
    await restoreScroll();
  }

  async function goBack() {
    // Сначала возвращаемся по цепочке карточек, как в браузере.
    if (view === 'release' && releaseStack.length) {
      releaseId = releaseStack[releaseStack.length - 1];
      releaseStack = releaseStack.slice(0, -1);
      await restoreScroll();
      return;
    }

    // В карточке прокрутка своя — возвращаемся к сохранённой позиции списка.
    view = previousView;
    if (view === 'catalog') catalogRefresh += 1;
    await restoreScroll();
  }

  /** Открыть сразу выбор серий (плашка «Продолжить просмотр»). */
  /** @param {number} id */
  async function openWatch(id) {
    rememberScroll(mainEl);
    releaseId = id;
    previousView = 'catalog';
    view = 'watch';
    await restoreScroll();
  }

  // Отладочный вход по hash: index.html#watch:1000, #release:609, #search, #profile.
  // Нужен для съёмки экранов и проверок без прокликивания каталога.
  onMount(() => {
    bridge.auth
      .status()
      .then((value) => (auth = value))
      .catch(() => {});
    const hash = (location.hash || '').replace(/^#/, '');
    const match = /^(watch|release|player):(\d+)$/.exec(hash);
    if (match) {
      releaseId = Number(match[2]);
      view = match[1] === 'release' ? 'release' : 'watch';
      autoPlay = match[1] === 'player';
    } else if (hash === 'auth') {
      showAuth = true;
    } else if (hash === 'collections') {
      collectionsMounted = true;
      view = 'collections';
    } else if (/^collection:\d+$/.test(hash)) {
      collectionsMounted = true;
      collectionId = Number(hash.split(':')[1]);
      collectionMounted = true;
      view = 'collection';
    } else if (['search', 'profile', 'bookmarks', 'status'].includes(hash)) {
      view = hash;
    }

    // Обновления проверяем фоном: через 3 с после запуска и дальше раз в 6 часов.
    setTimeout(() => checkForUpdates(true), 3000);
    const timer = setInterval(() => checkForUpdates(true), 6 * 60 * 60 * 1000);

    /**
     * Esc = «назад» там, где есть кнопка «назад».
     * Если сверху открыта модалка — не мешаем ей.
     */
    const onEscape = (event) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented) return;
      if (showAuth) return;

      const modal = document.querySelector(
        '.modal-backdrop, .list-menu, .video-modal-backdrop, .update-modal-backdrop, .shot-backdrop'
      );
      if (modal) return;

      if (view === 'release') {
        event.preventDefault();
        goBack();
      } else if (view === 'watch') {
        event.preventDefault();
        view = 'release';
        restoreScroll();
      } else if (view === 'votes') {
        event.preventDefault();
        navigate('profile');
      } else if (view === 'collection') {
        event.preventDefault();
        navigate('collections');
      } else if (view === 'status') {
        event.preventDefault();
        navigate('catalog');
      } else if (view === 'search' && searchFromRelease) {
        event.preventDefault();
        backFromSearch();
      }
    };

    // Отладка: location.hash = 'auth' открывает экран входа.
    const onHash = () => {
      if (location.hash === '#auth') showAuth = true;
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('keydown', onEscape);

    return () => {
      clearInterval(timer);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('keydown', onEscape);
    };
  });
  /** @param {any} profile */
  function handleLogin(profile) {
    auth = { authorized: true, profile };
    showAuth = false;
  }

  async function handleLogout() {
    try {
      await bridge.auth.logout();
    } catch {
      /* всё равно сбрасываем локально */
    }
    auth = { authorized: false, profile: null };
  }
</script>

<div class="app">
  <Sidebar
    {view}
    {auth}
    onNavigate={navigate}
    onLogin={() => (showAuth = true)}
    onLogout={handleLogout}
    onProfile={() => navigate('profile')}
  />

  {#if showAuth}
    <AuthModal onClose={() => (showAuth = false)} onSuccess={handleLogin} />
  {/if}

  <main
    class="main"
    class:full={view === 'watch'}
    class:narrow={view === 'release' || view === 'profile'}
    class:wide={view === 'collections' || view === 'collection'}
    bind:this={mainEl}
  >
    <!--
      Каталог и поиск остаются в DOM всегда: иначе при возврате из карточки
      компонент создаётся заново, теряет загруженные данные и прокрутку.
    -->
    <div class="keepalive" class:inactive={view !== 'catalog'}>
      <Catalog
        onOpen={openRelease}
        onContinue={openWatch}
        refreshKey={catalogRefresh}
        patch={listPatch}
      />
    </div>

    <div class="keepalive" class:inactive={view !== 'search'}>
      <Search
        onOpen={openRelease}
        patch={listPatch}
        preset={searchPreset}
        onBack={searchFromRelease ? backFromSearch : null}
      />
    </div>

    {#if collectionsMounted}
      <div class="keepalive" class:inactive={view !== 'collections'}>
        <Collections onOpen={openCollection} active={view === 'collections'} />
      </div>
    {/if}

    {#if collectionMounted}
      <div class="keepalive" class:inactive={view !== 'collection'}>
        {#key collectionId}
          <Collection
            id={collectionId}
            onBack={() => navigate('collections')}
            onOpenRelease={openRelease}
            onListChange={applyListChange}
            active={view === 'collection'}
          />
        {/key}
      </div>
    {/if}

    {#if view === 'profile'}
      <Profile
        {auth}
        onLogin={() => (showAuth = true)}
        onOpenLists={() => navigate('bookmarks')}
        onOpenVotes={() => navigate('votes')}
        onOpenRelease={openRelease}
      />
    {:else if view === 'votes'}
      <Votes
        {auth}
        onBack={() => navigate('profile')}
        onOpen={openRelease}
        onLogin={() => (showAuth = true)}
      />
    {:else if view === 'bookmarks'}
      <Bookmarks
        {auth}
        onOpen={openRelease}
        onOpenCollection={openCollection}
        onOpenCollections={() => navigate('collections')}
        onLogin={() => (showAuth = true)}
      />
    {:else if view === 'status'}
      <Status onBack={() => navigate('catalog')} />
    {:else if view === 'release'}
      <!--
        key: переход из карточки в карточку (рекомендации, франшиза) меняет только id,
        без пересоздания компонент оставался на старом тайтле.
      -->
      {#key releaseId}
        <Release
          id={releaseId}
          onBack={goBack}
          onWatch={() => navigate('watch')}
          onOpen={openRelease}
          onListChange={applyListChange}
          onSearch={openSearchWith}
          {auth}
          onLogin={() => (showAuth = true)}
        />
      {/key}
    {:else if view === 'watch'}
      <Watch
        releaseId={releaseId}
        autoPlay={autoPlay}
        onBack={() => {
          // «К описанию» всегда ведёт в карточку тайтла, а не в список.
          view = 'release';
          restoreScroll();
        }}
      />
    {/if}
  </main>

  <UpdateBanner />
</div>
