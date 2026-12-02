<script>
  /**
   * Комментарии к релизу: чтение, рейтинг, написание, ответы.
   *
   * Это РЕЙТИНГ, а не лайки: голос вверх/вниз, счётчик уходит в минус
   * (docs/next/api/04-comments.md §19). Повторный голос снимает голос.
   */
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import CommentComposer from './CommentComposer.svelte';
  import { bridge } from '../lib/bridge.js';
  import { timeAgo, formatCount } from '../lib/format.js';

  /**
   * @type {{
   *   releaseId: number,
   *   initialCount?: number,
   *   auth?: { authorized: boolean, profile: any|null },
   *   onLogin?: () => void
   * }}
   */
  let {
    releaseId,
    initialCount = 0,
    auth = { authorized: false, profile: null },
    onLogin = () => {},
  } = $props();

  /** С этого рейтинга комментарий скрыт плашкой. Порог выбран по оригиналу. */
  const HIDE_THRESHOLD = -5;

  /** @type {any[]} */
  let items = $state([]);
  let page = $state(0);
  let total = $state(0);
  /** @type {0|2} */
  let sort = $state(0);
  let loading = $state(false);
  let error = $state('');
  let exhausted = $state(false);
  let expanded = $state(false);

  /** Раскрытые ответы: id → массив. */
  /** @type {Record<number, any[]>} */
  let replies = $state({});
  /** Раскрытые спойлеры. */
  /** @type {Set<number>} */
  let revealed = $state(new Set());
  /** Раскрытые комментарии с низким рейтингом. */
  /** @type {Set<number>} */
  let revealedLow = $state(new Set());

  /** Кому отвечаем. */
  /** @type {{ commentId: number, login: string }|null} */
  let replyTo = $state(null);

  /** Какой комментарий правим. */
  let editingId = $state(0);

  /** Подтверждение удаления: id, для которого ждём второй клик. */
  let confirmDeleteId = $state(0);

  /** Тексты ошибок по кодам из main. */
  const ERRORS = {
    unauthorized: 'Нужно войти в аккаунт',
    comment_short: 'Слишком коротко — минимум 5 символов',
    comment_long: 'Слишком длинно — максимум 720 символов',
    comment_limit: 'Достигнут лимит комментариев, попробуйте позже',
    comment_blocked: 'Вы в блок-листе — комментировать нельзя',
    comment_not_found: 'Комментарий удалён или не найден',
    comment_not_owned: 'Это не ваш комментарий',
    comment_failed: 'Не удалось сохранить комментарий',
    network: 'Нет связи с сервером',
    invalid_args: 'Проверьте текст комментария',
    internal: 'Что-то пошло не так',
  };

  /** @param {unknown} err */
  function errorText(err) {
    const code = err && err.code ? err.code : 'internal';
    return ERRORS[code] || ERRORS.internal;
  }

  /** @param {any} c */
  function isHidden(c) {
    return !c.isOwn && c.voteCount <= HIDE_THRESHOLD;
  }

  async function load() {
    if (loading) return;
    loading = true;
    error = '';

    try {
      // API может вернуть пустую или полностью дублирующую страницу —
      // тогда сразу берём следующую, но не больше трёх попыток подряд.
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await bridge.comments(releaseId, page, sort);
        page += 1;

        // Страницы могут пересекаться — дедупликация обязательна.
        const known = new Set(items.map((c) => c.id));
        const fresh = res.items.filter((c) => !known.has(c.id));

        if (fresh.length > 0) {
          items = [...items, ...fresh];
          total = res.total;
          break;
        }

        exhausted = true;
      }
    } catch (err) {
      error = errorText(err);
    } finally {
      loading = false;
    }
  }

  /** @param {0|2} next */
  async function switchSort(next) {
    if (next === sort) return;
    sort = next;
    items = [];
    page = 0;
    replies = {};
    revealed = new Set();
    revealedLow = new Set();
    exhausted = false;
    await load();
  }

  async function open() {
    expanded = true;
    if (items.length === 0) await load();
  }

  /** @param {number} id */
  async function toggleReplies(id) {
    const next = { ...replies };
    if (next[id]) {
      delete next[id];
      replies = next;
      return;
    }

    try {
      const res = await bridge.replies(id, 0);
      replies = { ...replies, [id]: res.items };
    } catch {
      /* ответы недоступны — молча игнорируем */
    }
  }

  /** @param {number} id */
  function reveal(id) {
    const next = new Set(revealed);
    next.add(id);
    revealed = next;
  }

  /** @param {number} id */
  function revealLow(id) {
    const next = new Set(revealedLow);
    next.add(id);
    revealedLow = next;
  }

  /** «Вес» голоса: +1 плюс, −1 минус, 0 нет голоса. */
  function weight(vote) {
    return vote === 2 ? 1 : vote === 1 ? -1 : 0;
  }

  /**
   * Голос за комментарий: 2 — плюс, 1 — минус.
   * Обновляем сразу, при ошибке откатываем.
   * @param {any} c
   * @param {1|2} value
   */
  async function voteFor(c, value) {
    if (!auth.authorized) {
      onLogin();
      return;
    }

    const prevVote = c.myVote;
    const prevCount = c.voteCount;
    const prevWeight = weight(prevVote);
    const wanted = weight(value);
    const nextWeight = prevWeight === wanted ? 0 : wanted;

    c.myVote = nextWeight === 1 ? 2 : nextWeight === -1 ? 1 : 0;
    c.voteCount = prevCount + (nextWeight - prevWeight);

    try {
      // Снятие голоса — это повтор текущего значения: сервер сам обнулит.
      await bridge.voteComment(c.id, value);
    } catch (err) {
      c.myVote = prevVote;
      c.voteCount = prevCount;
      error = errorText(err);
    }
  }

  /**
   * Новый комментарий.
   * @param {string} text @param {boolean} spoiler
   */
  async function submitNew(text, spoiler) {
    try {
      const created = await bridge.addComment({ releaseId, message: text, spoiler });
      if (created) {
        items = expanded ? [created, ...items] : [created, ...items].slice(0, 3);
        total += 1;
        error = '';
      }
    } catch (err) {
      throw new Error(errorText(err));
    }
  }

  /** @param {any} c */
  function startReply(c) {
    if (!auth.authorized) {
      onLogin();
      return;
    }
    replyTo = replyTo && replyTo.commentId === c.id ? null : { commentId: c.id, login: c.author.login };
    editingId = 0;
  }

  /**
   * Ответ на комментарий. Глубина только 1 — ответ на ответ сервер отвергает.
   * @param {string} text @param {boolean} spoiler
   */
  async function submitReply(text, spoiler) {
    if (!replyTo) return;
    const target = replyTo;

    try {
      const created = await bridge.addComment({
        releaseId,
        message: text,
        spoiler,
        parentCommentId: target.commentId,
      });

      if (created) {
        const known = replies[target.commentId] || [];
        replies = { ...replies, [target.commentId]: [...known, created] };

        const parent = items.find((c) => c.id === target.commentId);
        if (parent) parent.replies += 1;
        total += 1;
      }

      replyTo = null;
    } catch (err) {
      throw new Error(errorText(err));
    }
  }

  /** @param {any} c */
  function startEdit(c) {
    editingId = c.id;
    replyTo = null;
  }

  /**
   * Сохранение правки своего комментария.
   * @param {string} text @param {boolean} spoiler
   */
  async function saveEdit(text, spoiler) {
    const id = editingId;

    try {
      await bridge.editComment({ commentId: id, message: text, spoiler });

      const target = findComment(id);
      if (target) {
        target.message = text;
        target.isSpoiler = spoiler;
        target.isEdited = true;
      }
      editingId = 0;
    } catch (err) {
      throw new Error(errorText(err));
    }
  }

  /** Ищет комментарий и среди ответов. */
  function findComment(id) {
    const top = items.find((c) => c.id === id);
    if (top) return top;
    for (const list of Object.values(replies)) {
      const hit = list.find((c) => c.id === id);
      if (hit) return hit;
    }
    return null;
  }

  /** @param {any} c */
  async function remove(c) {
    if (confirmDeleteId !== c.id) {
      confirmDeleteId = c.id;
      return;
    }

    try {
      await bridge.deleteComment(c.id);
      const top = items.some((x) => x.id === c.id);
      if (top) {
        items = items.filter((x) => x.id !== c.id);
      } else {
        const next = {};
        for (const [key, list] of Object.entries(replies)) {
          next[key] = list.filter((x) => x.id !== c.id);
        }
        replies = next;
      }
      total = Math.max(0, total - 1);
      confirmDeleteId = 0;
    } catch (err) {
      error = errorText(err);
      confirmDeleteId = 0;
    }
  }

  onMount(() => {
    // Превью грузим сразу — 3 комментария, чтобы блок не выглядел пустым.
    if (initialCount > 0) {
      bridge
        .comments(releaseId, 0, 0)
        .then((res) => {
          items = res.items.slice(0, 3);
          total = res.total;
          page = 1;
        })
        .catch(() => {});
    }
  });
</script>

<div class="section-block comments-block">
  <div class="comments-head">
    <h3>
      Комментарии
      {#if total}<span class="meta dim">{formatCount(total)}</span>{/if}
    </h3>

    {#if expanded}
      <div class="segmented">
        <button class:active={sort === 2} onclick={() => switchSort(2)}>Популярные</button>
        <button class:active={sort === 0} onclick={() => switchSort(0)}>Новые</button>
      </div>
    {:else if total > items.length}
      <button class="linkbtn" onclick={open}>Показать все ({total})</button>
    {/if}
  </div>

  {#if auth.authorized}
    <CommentComposer onSubmit={submitNew} />
  {:else}
    <p class="login-hint">
      Чтобы написать комментарий, войдите в аккаунт.
      <button class="linkbtn small" onclick={onLogin}>Войти</button>
    </p>
  {/if}

  {#if error}
    <p class="err">{error}</p>
  {/if}

  {#if items.length === 0 && !loading}
    <p class="meta dim">Комментариев пока нет</p>
  {/if}

  <ul class="comments">
    {#each items as comment (comment.id)}
      <li class="comment" class:own={comment.isOwn}>
        <div class="comment-avatar">
          {#if comment.author.avatar}
            <img src={comment.author.avatar} alt="" loading="lazy" referrerpolicy="no-referrer" />
          {/if}
        </div>

        <div class="comment-body">
          <div class="comment-head">
            <span class="comment-author">{comment.author.login}</span>
            {#if comment.isOwn}
              <span class="tag own-tag">вы</span>
            {/if}
            {#if comment.author.badge}
              <span class="tag">{comment.author.badge}</span>
            {/if}
            <span class="meta dim">{timeAgo(comment.timestamp)}</span>
            {#if comment.episode}
              <span class="meta dim">· на моменте выхода {comment.episode} серии</span>
            {/if}
          </div>

          {#if editingId === comment.id}
            <CommentComposer
              initial={comment.message}
              initialSpoiler={comment.isSpoiler}
              submitLabel="Сохранить"
              placeholder="Текст комментария"
              onCancel={() => (editingId = 0)}
              onSubmit={saveEdit}
            />
          {:else if isHidden(comment) && !revealedLow.has(comment.id)}
            <button class="spoiler low-rating" onclick={() => revealLow(comment.id)}>
              У комментария слишком низкий рейтинг. Нажмите, чтобы прочитать
            </button>
          {:else if comment.isSpoiler && !revealed.has(comment.id)}
            <button class="spoiler" onclick={() => reveal(comment.id)}>
              Спойлер — нажмите, чтобы показать
            </button>
          {:else}
            <p class="comment-text">{comment.message}</p>
          {/if}

          <div class="comment-actions">
            <div class="comment-tools">
              <button class="linkbtn small" onclick={() => startReply(comment)}>
                {replyTo && replyTo.commentId === comment.id ? 'Отмена' : 'Ответить'}
              </button>

              {#if comment.isOwn}
                <button class="linkbtn small" onclick={() => startEdit(comment)}>Изменить</button>
                {#if confirmDeleteId === comment.id}
                  <button class="linkbtn small danger" onclick={() => remove(comment)}>Удалить?</button>
                  <button class="linkbtn small" onclick={() => (confirmDeleteId = 0)}>Нет</button>
                {:else}
                  <button class="linkbtn small" onclick={() => remove(comment)}>Удалить</button>
                {/if}
              {/if}

              {#if comment.replies > 0}
                <button class="linkbtn small" onclick={() => toggleReplies(comment.id)}>
                  {replies[comment.id] ? 'Скрыть ответы' : `Ответы (${comment.replies})`}
                </button>
              {/if}

              {#if comment.isEdited}
                <span class="meta dim">изменён</span>
              {/if}
            </div>

            <div class="rating">
              <button
                class="vote-btn"
                class:active={comment.myVote === 1}
                onclick={() => voteFor(comment, 1)}
                aria-label="Понизить рейтинг"
                title="Понизить рейтинг"
              >
                <Icon name="chevron-down" size={17} />
              </button>

              <span
                class="vote-count"
                class:positive={comment.voteCount > 0}
                class:negative={comment.voteCount < 0}
              >{comment.voteCount}</span>

              <button
                class="vote-btn"
                class:active={comment.myVote === 2}
                onclick={() => voteFor(comment, 2)}
                aria-label="Повысить рейтинг"
                title="Повысить рейтинг"
              >
                <Icon name="chevron-up" size={17} />
              </button>
            </div>
          </div>

          {#if replyTo && replyTo.commentId === comment.id}
            <div class="reply-form">
              <p class="meta dim">Ответ для {replyTo.login}</p>
              <CommentComposer
                submitLabel="Отправить ответ"
                placeholder="Ваш ответ"
                onCancel={() => (replyTo = null)}
                onSubmit={submitReply}
              />
            </div>
          {/if}

          {#if replies[comment.id]}
            <ul class="replies">
              {#each replies[comment.id] as reply (reply.id)}
                <li class="comment reply" class:own={reply.isOwn}>
                  <div class="comment-avatar small">
                    {#if reply.author.avatar}
                      <img src={reply.author.avatar} alt="" loading="lazy" referrerpolicy="no-referrer" />
                    {/if}
                  </div>
                  <div class="comment-body">
                    <div class="comment-head">
                      <span class="comment-author">{reply.author.login}</span>
                      {#if reply.isOwn}
                        <span class="tag own-tag">вы</span>
                      {/if}
                      <span class="meta dim">{timeAgo(reply.timestamp)}</span>
                      {#if reply.isEdited}
                        <span class="meta dim">изменён</span>
                      {/if}
                    </div>

                    {#if editingId === reply.id}
                      <CommentComposer
                        initial={reply.message}
                        initialSpoiler={reply.isSpoiler}
                        submitLabel="Сохранить"
                        placeholder="Текст ответа"
                        onCancel={() => (editingId = 0)}
                        onSubmit={saveEdit}
                      />
                    {:else if isHidden(reply) && !revealedLow.has(reply.id)}
                      <button class="spoiler low-rating" onclick={() => revealLow(reply.id)}>
                        У комментария слишком низкий рейтинг. Нажмите, чтобы прочитать
                      </button>
                    {:else if reply.isSpoiler && !revealed.has(reply.id)}
                      <button class="spoiler" onclick={() => reveal(reply.id)}>
                        Спойлер — нажмите, чтобы показать
                      </button>
                    {:else}
                      <p class="comment-text">{reply.message}</p>
                    {/if}

                    <div class="comment-actions">
                      <div class="comment-tools">
                        {#if reply.isOwn}
                          <button class="linkbtn small" onclick={() => startEdit(reply)}>Изменить</button>
                          {#if confirmDeleteId === reply.id}
                            <button class="linkbtn small danger" onclick={() => remove(reply)}>Удалить?</button>
                            <button class="linkbtn small" onclick={() => (confirmDeleteId = 0)}>Нет</button>
                          {:else}
                            <button class="linkbtn small" onclick={() => remove(reply)}>Удалить</button>
                          {/if}
                        {/if}
                      </div>

                      <div class="rating">
                        <button
                          class="vote-btn"
                          class:active={reply.myVote === 1}
                          onclick={() => voteFor(reply, 1)}
                          aria-label="Понизить рейтинг"
                        >
                          <Icon name="chevron-down" size={15} />
                        </button>
                        <span
                          class="vote-count"
                          class:positive={reply.voteCount > 0}
                          class:negative={reply.voteCount < 0}
                        >{reply.voteCount}</span>
                        <button
                          class="vote-btn"
                          class:active={reply.myVote === 2}
                          onclick={() => voteFor(reply, 2)}
                          aria-label="Повысить рейтинг"
                        >
                          <Icon name="chevron-up" size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </li>
    {/each}
  </ul>

  {#if expanded}
    <div class="foot">
      {#if exhausted}
        <span class="meta dim">Больше нет</span>
      {:else}
        <button onclick={load} disabled={loading}>
          {loading ? 'Загрузка…' : 'Показать ещё'}
        </button>
      {/if}
      <span class="meta dim">загружено: {items.length}</span>
    </div>
  {/if}
</div>
