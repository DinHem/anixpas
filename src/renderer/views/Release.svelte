<script>
  /**
   * Страница тайтла. Двухколоночная раскладка:
   * слева — постер, кнопка «Смотреть», метрики, жанры, подробности;
   * справа — название, описание, кадры.
   */
  import { onMount } from 'svelte';
  import { bridge } from '../lib/bridge.js';
  import Comments from '../components/Comments.svelte';
  import ReleaseMenu from '../components/ReleaseMenu.svelte';
  import VideoModal from '../components/VideoModal.svelte';
  import ShotLightbox from '../components/ShotLightbox.svelte';
  import Carousel from '../components/Carousel.svelte';
  import Icon from '../components/Icon.svelte';
  import { LISTS, listLabel, listClass } from '../lib/lists.js';
  import { formatGrade, formatCount, formatDuration, formatBytes, plural, formatAgeRating } from '../lib/format.js';

  /** @type {{ id: number, onBack: () => void, onWatch: (id: number) => void, onOpen: (id: number) => void }} */
  let {
    id,
    onBack,
    onWatch,
    onOpen,
    onListChange = null,
    auth = { authorized: false, profile: null },
    onLogin = () => {},
    onSearch = null,
  } = $props();

  /** @type {any|null} */
  let release = $state(null);
  let loading = $state(true);
  let error = $state('');
  let expanded = $state(false);
  /** Индекс открытого кадра в лайтбоксе, -1 — закрыт. */
  let shotIndex = $state(-1);
  /** Постер открыт в том же просмотрщике. */
  let posterOpen = $state(false);

  /** Меню «…»: копирование метаданных. */
  let metaMenu = $state(false);
  /** Выпадающий список статусов в шапке. */
  let statusMenu = $state(false);
  let copied = $state('');
  /** @type {ReturnType<typeof setTimeout>|null} */
  let copyTimer = null;

  /** Анонс: вместо «Смотреть» показываем дату премьеры. */
  let isAnnounce = $derived(release ? release.status === 'Анонс' : false);

  /** @param {string} text @param {string} label */
  async function copyMeta(text, label) {
    if (!text) return;
    metaMenu = false;
    try {
      await bridge.copyText(text);
      copied = label;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = ''), 2200);
    } catch {
      /* не скопировалось — молча */
    }
  }

  /** @param {number|string} next */
  async function changeStatus(next) {
    if (!release) return;
    const value = Number(next) || 0;
    try {
      await bridge.setListStatus(release.id, value);
      release.listStatus = value || null;
      if (onListChange) onListChange(release.id, value || null, Boolean(release.isFavorite));
    } catch {
      /* не изменилось — молча */
    }
  }

  async function toggleFavorite() {
    if (!release) return;
    const next = !release.isFavorite;
    try {
      await bridge.setFavorite(release.id, next);
      release.isFavorite = next;
      if (onListChange) onListChange(release.id, release.listStatus ?? null, next);
    } catch {
      /* не изменилось — молча */
    }
  }

  /** Кнопка комментариев: прыжок к блоку. */
  function scrollToComments() {
    const block = document.querySelector('.comments-block');
    if (block) block.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }


  /** @type {{ libriaId: number, torrents: any[] } | null} */
  let torrents = $state(null);
  let torrentsLoading = $state(true);
  let torrentsError = $state('');
  let saving = $state('');
  let notice = $state('');
  let showListMenu = $state(false);

  /** Видео релиза: категории с обложками + общее число. */
  /** @type {any[]} */
  let videoBanners = $state([]);
  let videoTotal = $state(0);
  /** Модалка со всеми видео: null — закрыта, число — начальная категория. */
  let videoModal = $state(null);
  /** Франшиза: связанные тайтлы. */
  /** @type {any[]} */
  let relatedItems = $state([]);
  let relatedTotal = $state(0);
  let relatedOpen = $state(false);
  let relatedLoading = $state(false);

  /** Сезоны Anixart: 1 зима, 2 весна, 3 лето, 4 осень (сверено по датам выхода). */
  const SEASONS = { 1: 'зима', 2: 'весна', 3: 'лето', 4: 'осень' };

  /** @param {number} season @param {string} year */
  function seasonLabel(season, year) {
    const name = SEASONS[season];
    if (!name) return year || '';
    return year ? `${name} ${year}` : name;
  }

  /** С заглавной — для блока «Подробности». */
  /** @param {number} season @param {string} year */
  function seasonCap(season, year) {
    const text = seasonLabel(season, year);
    return text ? text[0].toUpperCase() + text.slice(1) : '';
  }

  onMount(async () => {
    loading = true;
    error = '';
    // Торренты грузим параллельно и не блокируем карточку.
    bridge.torrents
      .list(id)
      .then((value) => (torrents = value))
      .catch((err) => (torrentsError = err && err.message ? err.message : String(err)))
      .finally(() => (torrentsLoading = false));

    try {
      release = await bridge.release(id);
    } catch (err) {
      error = err && err.message ? err.message : String(err);
    } finally {
      loading = false;
    }

    // Видео и франшиза не блокируют карточку: грузим после релиза.
    loadVideos();
    loadRelatedPreview();
  });

  async function loadVideos() {
    // Обложки категорий уже пришли в карточке; берём только их и общее число.
    videoBanners = release?.videoBanners || [];
    try {
      const res = await bridge.videos(id, 0);
      videoTotal = res.total;
      // Если баннеров нет — собираем категории из самих роликов.
      if (videoBanners.length === 0 && res.items.length) {
        const seen = new Map();
        for (const video of res.items) {
          if (!seen.has(video.categoryId)) {
            seen.set(video.categoryId, {
              id: video.categoryId,
              name: video.category,
              image: video.image,
            });
          }
        }
        videoBanners = [...seen.values()];
      }
    } catch {
      /* нет видео — не ошибка */
    }
  }

  async function loadRelatedPreview() {
    // /related/ принимает id группы («франшизы»), а не id релиза.
    const groupId = release?.related?.id;
    if (!groupId) return;

    try {
      const res = await bridge.related(groupId, 0);
      relatedItems = res.items;
      relatedTotal = res.total;
    } catch {
      /* франшизы может не быть */
    }
  }

  /** «Все N»: догружаем остальные страницы франшизы. */
  async function toggleRelated() {
    if (relatedOpen) {
      relatedOpen = false;
      return;
    }

    relatedOpen = true;
    if (relatedItems.length >= relatedTotal || relatedLoading) return;

    const groupId = release?.related?.id;
    if (!groupId) return;

    relatedLoading = true;
    try {
      let page = 1;
      while (relatedItems.length < relatedTotal && page < 6) {
        const res = await bridge.related(groupId, page);
        if (!res.items.length) break;

        const known = new Set(relatedItems.map((i) => i.id));
        relatedItems = [...relatedItems, ...res.items.filter((i) => !known.has(i.id))];
        page += 1;
      }
    } catch {
      /* показываем то, что есть */
    } finally {
      relatedLoading = false;
    }
  }

  /** @param {number|null} categoryId */
  function openVideoModal(categoryId) {
    videoModal = categoryId ?? 0;
  }

  /** «Вы здесь» и окно из трёх частей вокруг текущего тайтла. */
  const franchiseWindow = $derived.by(() => {
    if (relatedItems.length <= 3) return relatedItems;

    const index = relatedItems.findIndex((item) => item.id === release?.id);
    if (index === -1) return relatedItems.slice(0, 3);

    const start = Math.min(Math.max(index - 1, 0), relatedItems.length - 3);
    return relatedItems.slice(start, start + 3);
  });

  const COVER_LIMIT = 320;

  /** Процент от общего числа. */
  /** @param {number} value @param {number} total */
  function share(value, total) {
    if (!total) return 0;
    return Math.round((value / total) * 100);
  }

  /** Сумма голосов по всем оценкам. */
  let votesTotal = $derived(
    release ? release.voteHistogram.reduce((sum, n) => sum + n, 0) : 0
  );

  /** Сумма по всем спискам. */
  let listsTotal = $derived(
    release
      ? release.lists.watching +
        release.lists.planned +
        release.lists.holdOn +
        release.lists.dropped +
        release.lists.completed
      : 0
  );

  /** @param {any} torrent */
  async function saveTorrent(torrent) {
    saving = torrent.hash;
    torrentsError = '';
    try {
      const res = await bridge.torrents.save(torrent.hash, torrent.filename);
      if (res && res.saved) {
        notice = `Сохранено: ${res.path}`;
        setTimeout(() => (notice = ''), 6000);
      }
    } catch (err) {
      torrentsError = err && err.message ? err.message : String(err);
    } finally {
      saving = '';
    }
  }
</script>

<div class="release-head">
  <button class="back-link" onclick={onBack}>
    <Icon name="back" size={17} />
    назад
  </button>
</div>

{#if error}
  <p class="err">{error}</p>
{/if}

{#if showListMenu}
  <ReleaseMenu
    releaseId={release.id}
    current={release.listStatus ?? null}
    isFavorite={Boolean(release.isFavorite)}
    onChange={(status, favorite) => {
      release.listStatus = status;
      release.isFavorite = favorite;
      showListMenu = false;
      // Списки на других экранах должны узнать об изменении, они живут в DOM.
      if (onListChange) onListChange(release.id, status, favorite);
    }}
    onClose={() => (showListMenu = false)}
  />
{/if}

{#if loading}
  <p class="meta dim">Загрузка…</p>
{:else if release}
  <article class="release-page">
    <div class="release-hero">
      <div class="hero-poster">
        {#if release.poster}
          <button class="poster-open" onclick={() => (posterOpen = true)} title="Открыть постер">
            <img src={release.poster} alt="" referrerpolicy="no-referrer" />
          </button>
        {/if}

        {#if isAnnounce}
          <div class="hero-premiere">
            <span class="hero-premiere-date">
              {release.releaseDate || seasonCap(release.season, release.year) || 'дата не объявлена'}
            </span>
            <span class="hero-premiere-hint">премьера</span>
          </div>
        {:else}
          <button class="btn-watch" onclick={() => onWatch(release.id)}>
            <Icon name="play" size={18} />
            Смотреть
          </button>
        {/if}
      </div>

      <div class="hero-main">
        <h1 class="hero-title">
          {release.title}
          {#if formatAgeRating(release.ageRating)}
            <span class="age">{formatAgeRating(release.ageRating)}</span>
          {/if}
        </h1>

        {#if release.titleOriginal}
          <div class="hero-original">{release.titleOriginal}</div>
        {/if}

        <div class="hero-actions">
          <div class="hero-status">
            <button
              type="button"
              class="status-btn"
              onclick={() => (statusMenu = !statusMenu)}
              aria-haspopup="listbox"
              aria-expanded={statusMenu}
            >
              {release.listStatus ? listLabel(release.listStatus) : 'Не в списке'}
              <Icon name="chevron-down" size={15} />
            </button>

            {#if statusMenu}
              <div class="status-backdrop" role="presentation" onclick={() => (statusMenu = false)}></div>
              <div class="status-menu" role="listbox">
                <button
                  class="menu-item"
                  class:active={!release.listStatus}
                  onclick={() => {
                    changeStatus(0);
                    statusMenu = false;
                  }}
                >
                  <span class="menu-icon">
                    {#if !release.listStatus}<Icon name="check" size={15} />{/if}
                  </span>
                  Не в списке
                </button>

                {#each LISTS as list (list.status)}
                  <button
                    class="menu-item"
                    class:active={release.listStatus === list.status}
                    onclick={() => {
                      changeStatus(list.status);
                      statusMenu = false;
                    }}
                  >
                    <span class="menu-icon">
                      {#if release.listStatus === list.status}<Icon name="check" size={15} />{/if}
                    </span>
                    {list.label}
                  </button>
                {/each}
              </div>
            {/if}
          </div>

          <button
            class="hero-btn"
            class:active={release.isFavorite}
            onclick={toggleFavorite}
            title={release.isFavorite ? 'Убрать из избранного' : 'Добавить в избранное'}
          >
            <Icon name={release.isFavorite ? 'star-filled' : 'star'} size={16} />
            {release.isFavorite ? 'В избранном' : 'В избранное'}
          </button>

          {#if release.commentCount > 0}
            <button class="hero-btn icon-only" onclick={scrollToComments} title="К комментариям">
              <Icon name="comment" size={17} />
            </button>
          {/if}

          <button
            class="hero-btn icon-only"
            onclick={() => (metaMenu = !metaMenu)}
            title="Скопировать данные"
          >
            <Icon name="more" size={17} />
          </button>
        </div>

        <ul class="hero-facts">
          <li>
            <Icon name="globe" size={15} />
            <span>
            <span>
              {#if release.country}{release.country}{/if}{#if release.country && (release.season || release.year)},{/if}
              {#if release.season || release.year}{seasonCap(release.season, release.year)}{/if}
            </span>
          </li>

          <li>
            <Icon name="list" size={15} />
            <span>
              {#if release.episodesReleased || release.episodesTotal}
                {release.episodesReleased || release.episodesTotal}{#if release.episodesTotal && release.episodesReleased && release.episodesTotal !== release.episodesReleased}{` из ${release.episodesTotal}`}{/if} эп
                {#if release.duration} · {/if}
              {/if}
              {#if release.duration}~{release.duration} мин{/if}
              {#if release.duration}· ~{release.duration} мин{/if}
            </span>
          </li>

          <li>
            <Icon name="calendar" size={15} />
            <span>
              {release.category || 'Тайтл'}{#if release.status}, {release.status}{/if}
              {#if release.releaseDate} · {release.releaseDate}{/if}
            </span>
          </li>

          {#if release.studio || release.director || release.author}
            <li>
              <Icon name="user" size={15} />
              <span>
                {#if release.studio}
                  Студия:
                  <button class="info-link" onclick={() => onSearch && onSearch({ studio: release.studio })}>
                    {release.studio}
                  </button>
                {/if}
                {#if release.director}
                  {release.studio ? ' · ' : ''}Режиссёр: {release.director}
                {/if}
                {#if release.author}
                  {release.studio || release.director ? ' · ' : ''}Автор оригинала: {release.author}
                {/if}
              </span>
            </li>
          {/if}

          {#if release.source}
            <li>
              <Icon name="book" size={15} />
              <span>Источник: </span>
              <button class="info-link" onclick={() => onSearch && onSearch({ source: release.source })}>
                {release.source}
              </button>
            </li>
          {/if}

          {#if release.genres.length}
            <li>
              <Icon name="tag" size={15} />
              <span class="hero-genres">
                {#each release.genres as genre, i (genre)}
                  {#if i > 0}<span class="dim">{' · '}</span>{/if}
                  <button class="info-link" onclick={() => onSearch && onSearch({ genres: [genre] })}>
                    {genre}
                  </button>
                {/each}
              </span>
            </li>
          {/if}
        </ul>

        {#if release.description}
          <p class="hero-desc" class:clamped={!expanded}>
            {release.description}
          </p>
          {#if release.description.length > COVER_LIMIT}
            <button class="linkbtn" onclick={() => (expanded = !expanded)}>
              {expanded ? 'Свернуть' : 'Читать дальше'}
            </button>
          {/if}
        {/if}
      </div>
    </div>


      {#if release.screenshots.length}
        <div class="section-block">
          <h3>Кадры <span class="meta dim">{release.screenshots.length}</span></h3>
          <Carousel trackClass="covers-track">
            {#each release.screenshots as shot, index (shot)}
              <button class="cover-btn" onclick={() => (shotIndex = index)} title="Открыть кадр">
                <img src={shot} alt="" loading="lazy" referrerpolicy="no-referrer" />
              </button>
            {/each}
          </Carousel>
        </div>
      {/if}

      {#if videoBanners.length}
        <div class="section-block">
          <div class="section-head">
            <h3>Видео <span class="meta dim">{videoTotal || ''}</span></h3>
            <button class="linkbtn" onclick={() => openVideoModal(null)}>Показать все</button>
          </div>

          <div class="video-tiles">
            {#each videoBanners as banner (banner.id)}
              <button
                class="video-tile"
                onclick={() => openVideoModal(banner.id)}
                title={`Все: ${banner.name}`}
              >
                {#if banner.image}
                  <img
                    src={banner.image}
                    alt=""
                    loading="lazy"
                    referrerpolicy="no-referrer"
                    onerror={(e) => (e.currentTarget.style.display = 'none')}
                  />
                {/if}
                <span class="video-tile-veil"></span>
                <span class="video-tile-play"><Icon name="play" size={14} /></span>
                <span class="video-tile-name">{banner.name}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}

      {#if relatedItems.length}
        <div class="section-block">
          <div class="section-head">
            <h3>
              Франшиза
              <span class="franchise-count">{relatedTotal}</span>
            </h3>
          </div>

          <div class="franchise-panel">
            <ul class="franchise-list">
              {#each (relatedOpen ? relatedItems : franchiseWindow) as item (item.id)}
                {@const here = item.id === release.id}
                <li class="franchise-item" class:current={here}>
                  <span class="franchise-dot"></span>
                  <button class="franchise-row" onclick={() => onOpen(item.id)}>
                    <span class="franchise-poster">
                      {#if item.poster}
                        <img src={item.poster} alt="" loading="lazy" referrerpolicy="no-referrer" />
                      {/if}
                    </span>
                    <span class="franchise-body">
                      <span class="franchise-title">{item.title}</span>
                      <span class="franchise-meta">
                        {item.category || 'Тайтл'}{#if item.year}{' · '}{item.year}{/if}{#if here}{' · Вы здесь'}{/if}
                      </span>
                    </span>
                    <Icon name="chevron-right" size={16} class="franchise-chevron" />
                  </button>
                </li>
              {/each}
            </ul>

            {#if relatedTotal > 3}
              <button class="franchise-more" onclick={toggleRelated} disabled={relatedLoading}>
                <span>
                  {relatedOpen
                    ? 'Свернуть'
                    : relatedLoading
                      ? 'Загрузка…'
                      : `Все ${relatedTotal} частей`}
                </span>
                <Icon
                  name={relatedOpen ? 'chevron-down' : 'chevron-right'}
                  size={16}
                  stroke={1.8}
                />
              </button>
            {/if}
          </div>
        </div>
      {/if}

      {#if votesTotal > 0}
        <div class="section-block">
          <h3>Оценки и списки</h3>

          <div class="ratings">
            <div class="rating-big">
              <div class="rating-value">{formatGrade(release.grade)}</div>
              <div class="meta dim">{formatCount(release.votes)} оценок</div>
            </div>

            <div class="histogram">
              {#each [5, 4, 3, 2, 1] as star (star)}
                {@const count = release.voteHistogram[star - 1]}
                <div class="hist-row">
                  <span class="hist-star">{star}</span>
                  <div class="hist-track">
                    <div class="hist-fill" style="width:{share(count, votesTotal)}%"></div>
                  </div>
                  <span class="hist-count meta dim">{share(count, votesTotal)}%</span>
                </div>
              {/each}
            </div>
          </div>

          <div class="your-vote">
            <div class="your-vote-text">
              <span class="your-vote-title">Ваша оценка</span>
              <span class="your-vote-value" class:empty={!release.yourVote}>
                {release.yourVote ? `${release.yourVote} из 5` : 'не поставлена'}
              </span>
            </div>

            <div class="stars">
              {#each [1, 2, 3, 4, 5] as star (star)}
                <button
                  class="star"
                  class:on={release.yourVote >= star}
                  title={release.yourVote === star ? 'Снять оценку' : `Оценить на ${star}`}
                  onclick={async () => {
                    const next = release.yourVote === star ? 0 : star;
                    try {
                      await bridge.setVote(release.id, next);
                      release.yourVote = next || null;
                    } catch {
                      /* оценка не поставилась — молча */
                    }
                  }}
                >
                  <Icon name={release.yourVote >= star ? 'star-filled' : 'star'} size={26} />
                </button>
              {/each}
            </div>

            {#if release.yourVote}
              <button
                class="linkbtn small"
                onclick={async () => {
                  try {
                    await bridge.setVote(release.id, 0);
                    release.yourVote = null;
                  } catch {
                    /* не снялась — молча */
                  }
                }}
              >
                Сбросить
              </button>
            {/if}
          </div>

        </div>
      {/if}

      {#if listsTotal > 0}
        <div class="lists">
          <div class="lists-head">
            <span>В списках у людей</span>
            <span class="meta dim">{formatCount(listsTotal)}</span>
          </div>

          <div class="lists-bar">
            <span class="seg watching" style="width:{share(release.lists.watching, listsTotal)}%"></span>
            <span class="seg planned" style="width:{share(release.lists.planned, listsTotal)}%"></span>
            <span class="seg completed" style="width:{share(release.lists.completed, listsTotal)}%"></span>
            <span class="seg hold" style="width:{share(release.lists.holdOn, listsTotal)}%"></span>
            <span class="seg dropped" style="width:{share(release.lists.dropped, listsTotal)}%"></span>
          </div>

          <div class="lists-legend">
            {#if release.lists.watching > 0}
              <span><i class="dot watching"></i>Смотрю {formatCount(release.lists.watching)}</span>
            {/if}
            {#if release.lists.planned > 0}
              <span><i class="dot planned"></i>В планах {formatCount(release.lists.planned)}</span>
            {/if}
            {#if release.lists.completed > 0}
              <span><i class="dot completed"></i>Просмотрено {formatCount(release.lists.completed)}</span>
            {/if}
            {#if release.lists.holdOn > 0}
              <span><i class="dot hold"></i>Отложено {formatCount(release.lists.holdOn)}</span>
            {/if}
            {#if release.lists.dropped > 0}
              <span><i class="dot dropped"></i>Брошено {formatCount(release.lists.dropped)}</span>
            {/if}
          </div>
        </div>
      {/if}

      {#if release.recommendations.length > 0}
        <div class="section-block">
          <h3>Рекомендуем также</h3>
          <Carousel trackClass="reco-track">
            {#each release.recommendations as rec (rec.id)}
              <button class="reco-card" onclick={() => onOpen(rec.id)}>
                <div class="reco-poster">
                  {#if rec.poster}
                    <img src={rec.poster} alt="" loading="lazy" referrerpolicy="no-referrer" />
                  {/if}
                </div>
                <div class="reco-title">{rec.title}</div>
                <div class="reco-meta">
                  {#if rec.grade}★ {formatGrade(rec.grade)}{/if}
                  {#if rec.category}· {rec.category}{/if}
                </div>
              </button>
            {/each}
          </Carousel>
        </div>
      {/if}

      {#if release.commentCount > 0}
        <Comments releaseId={release.id} initialCount={release.commentCount} {auth} {onLogin} />
      {/if}
  </article>

  {#if metaMenu && release}
    <div class="menu-backdrop" role="presentation" onclick={() => (metaMenu = false)}>
      <div class="list-menu meta-menu" role="dialog" onclick={(e) => e.stopPropagation()}>
        <button class="menu-item" onclick={() => copyMeta(release.title, 'Название')}>
          <span class="menu-icon"><Icon name="copy" size={16} /></span>
          Копировать название
        </button>
        {#if release.titleOriginal}
          <button class="menu-item" onclick={() => copyMeta(release.titleOriginal, 'Оригинальное название')}>
            <span class="menu-icon"><Icon name="copy" size={16} /></span>
            Копировать оригинальное
          </button>
        {/if}
        {#if release.titleAlt}
          <button class="menu-item" onclick={() => copyMeta(release.titleAlt, 'Альтернативные названия')}>
            <span class="menu-icon"><Icon name="copy" size={16} /></span>
            Копировать альтернативные
          </button>
        {/if}
        <div class="menu-sep"></div>
        <button class="menu-item" onclick={() => copyMeta(String(release.id), 'ID')}>
          <span class="menu-icon"><Icon name="tag" size={16} /></span>
          Копировать ID · {release.id}
        </button>
        <button
          class="menu-item"
          onclick={() => copyMeta(`https://anixart-app.com/release/${release.id}`, 'Ссылка')}
        >
          <span class="menu-icon"><Icon name="link" size={16} /></span>
          Поделиться (копировать ссылку)
        </button>
      </div>
    </div>
  {/if}

  {#if copied}
    <div class="copy-toast">Скопировано: {copied}</div>
  {/if}
{/if}

{#if posterOpen && release && release.poster}
  <ShotLightbox shots={[release.poster]} start={0} onClose={() => (posterOpen = false)} />
{/if}

{#if shotIndex >= 0 && release}
  <ShotLightbox
    shots={release.screenshots}
    start={shotIndex}
    onClose={() => (shotIndex = -1)}
  />
{/if}

{#if videoModal !== null && release}
  <VideoModal
    releaseId={release.id}
    releaseTitle={release.title}
    banners={videoBanners}
    initialCategory={videoModal === 0 ? null : videoModal}
    onClose={() => (videoModal = null)}
  />
{/if}
