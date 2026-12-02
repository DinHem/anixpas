'use strict';

/**
 * Коллекции Anixart.
 *
 * Чтение открыто без токена (docs/next/api/06-collections.md §29):
 *   GET /collection/hub                    — витрина: weekly, my, recommended
 *   GET /collection/{id}                   — карточка
 *   GET /collection/{id}/releases/{page}   — релизы коллекции, полная модель
 *   POST /search/collections/{page}        — поиск по названию
 *
 * Запись (создание, обложка, релизы, избранное) — отдельным этапом, нужен токен.
 */

const anixart = require('./anixart.js');
const models = require('./models.js');

/**
 * Модель коллекции для интерфейса.
 * @param {any} raw
 */
function toCollection(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const id = Number(raw.id) || 0;
  if (!id) return null;

  const creator = raw.creator && typeof raw.creator === 'object' ? raw.creator : null;
  const preview = Array.isArray(raw.releases_preview) ? raw.releases_preview : [];

  return {
    id,
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    image: typeof raw.image === 'string' && raw.image.startsWith('https://') ? raw.image : '',
    releaseCount: Number(raw.release_count) || 0,
    commentCount: Number(raw.comment_count) || 0,
    favoritesCount: Number(raw.favorites_count) || 0,
    isFavorite: Boolean(raw.is_favorite),
    isPrivate: Boolean(raw.is_private),
    created: Number(raw.creation_date) || 0,
    updated: Number(raw.last_update_date) || 0,
    creator: creator
      ? {
          id: Number(creator.id) || 0,
          login: typeof creator.login === 'string' ? creator.login : '',
          avatar:
            typeof creator.avatar === 'string' && creator.avatar.startsWith('https://')
              ? creator.avatar
              : '',
        }
      : null,
    /** Постеры для коллажа, без загрузки самих релизов. */
    preview: preview
      .map((item) => (item && typeof item.image === 'string' ? item.image : ''))
      .filter(Boolean)
      .slice(0, 6),
  };
}

/**
 * Витрина коллекций.
 * @returns {Promise<{weekly: any[], my: any[], recommended: any[], myCount: number}>}
 */
async function getHub() {
  const json = await anixart.call('/collection/hub', { timeoutMs: 15_000 });

  const list = (value) => (Array.isArray(value) ? value.map(toCollection).filter(Boolean) : []);

  return {
    weekly: list(json.weekly),
    my: list(json.my),
    recommended: list(json.recommended),
    myCount: Number(json.my_count) || 0,
  };
}

/**
 * Карточка коллекции.
 * @param {number} id
 */
async function getCollection(id) {
  const json = await anixart.call(`/collection/${id}`, { timeoutMs: 15_000 });
  return toCollection(json.collection);
}

/**
 * Релизы коллекции — полная модель, как в каталоге.
 * @param {number} id
 * @param {number} page
 */
async function getReleases(id, page = 0) {
  const json = await anixart.call(`/collection/${id}/releases/${page}`, { timeoutMs: 15_000 });
  const content = Array.isArray(json.content) ? json.content : [];

  return {
    items: content.map(models.toReleaseListItem).filter(Boolean),
    total: Number(json.total_count) || 0,
  };
}

/**
 * Все коллекции с категорией.
 *
 * `sort` — это категория, а не сортировка:
 *   3 — популярные за неделю (2496), 2 — популярные (10974), 4 — новые (207).
 * Значение 0 отдаёт всё подряд без порядка (150 777, впереди мусор) — не используем.
 *
 * @param {number} sort
 * @param {number} page
 */
async function getAll(sort = 3, page = 0) {
  const json = await anixart.call(`/collection/all/${page}?sort=${sort}`, { timeoutMs: 15_000 });
  const content = Array.isArray(json.content) ? json.content : [];

  return {
    items: content.map(toCollection).filter(Boolean),
    total: Number(json.total_count) || 0,
  };
}

/**
 * Поиск коллекций по названию.
 * @param {string} query
 * @param {number} page
 */
async function search(query, page = 0) {
  const json = await anixart.call(`/search/collections/${page}`, {
    method: 'POST',
    body: { query, searchBy: 0 },
    timeoutMs: 15_000,
  });

  const content = Array.isArray(json.content) ? json.content : [];

  return {
    items: content.map(toCollection).filter(Boolean),
    total: Number(json.total_count) || 0,
  };
}

/**
 * Коллекции пользователя (свои — с токеном).
 * GET /collection/all/profile/{profileId}/{page}
 * @param {number} profileId @param {number} page
 */
async function byProfile(profileId, page = 0) {
  const json = await anixart.call(`/collection/all/profile/${profileId}/${page}`, {
    timeoutMs: 15_000,
  });
  const content = Array.isArray(json.content) ? json.content : [];

  return {
    items: content.map(toCollection).filter(Boolean),
    total: Number(json.total_count) || 0,
  };
}

/**
 * Избранные коллекции пользователя (вкладка «Коллекции» в закладках).
 * GET /collectionFavorite/all/{page} — требует токен.
 * @param {number} page
 */
async function favoriteAll(page = 0) {
  const json = await anixart.call(`/collectionFavorite/all/${page}`, { timeoutMs: 15_000 });
  const content = Array.isArray(json.content) ? json.content : [];

  return {
    items: content.map(toCollection).filter(Boolean),
    total: Number(json.total_count) || 0,
  };
}

module.exports = {
  getHub,
  getAll,
  getCollection,
  getReleases,
  search,
  byProfile,
  favoriteAll,
  toCollection,
};
