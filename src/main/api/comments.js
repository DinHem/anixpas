'use strict';

/**
 * Комментарии к релизу.
 *
 * Чтение:
 *   GET /release/comment/all/{releaseId}/{page}?sort=…
 *   GET /release/comment/replies/{commentId}/{page}?sort=0
 *
 * Запись (нужен токен, всё проверено живыми запросами 02.12.2026,
 * см. docs/next/api/04-comments.md §19):
 *   POST /release/comment/add/{releaseId}   {message, spoiler, parentCommentId, replyToProfileId}
 *   POST /release/comment/edit/{commentId}  {message, spoiler}
 *   GET  /release/comment/delete/{commentId}
 *   GET  /release/comment/vote/{commentId}/{vote}   vote: 2 плюс, 1 минус
 *
 * Ловушки API:
 *  - это РЕЙТИНГ, а не лайки: vote_count уходит в минус, likes_count — его дубль;
 *  - повтор тем же голосом снимает голос, значение 0 сервер не принимает (код 1);
 *  - в теле add/edit только camelCase: `parent_comment_id` сервер молча игнорирует
 *    и создаёт обычный комментарий верхнего уровня;
 *  - глубина ответов — один уровень: ответ на ответ даёт код 3;
 *  - длина сообщения 5–720 символов UTF-16 (эмодзи = 2);
 *  - без токена add/vote отвечают пустым телом 200, а не {code:401}.
 */

const anixart = require('./anixart.js');
const auth = require('../auth.js');

/** Сколько символов сообщения отдаём — защита от гигантских текстов. */
const MAX_MESSAGE = 5000;

/** Допустимые границы ввода на стороне сервера. */
const MIN_LENGTH = 5;
const MAX_LENGTH = 720;

/**
 * Приводит комментарий к тонкой модели.
 * @param {any} raw
 * @param {number} [myProfileId] — чтобы отметить свои комментарии
 */
function toComment(raw, myProfileId = 0) {
  if (!raw || typeof raw !== 'object') return null;

  const profile = raw.profile || {};
  const profileId = Number(profile.id) || 0;
  const vote = Number(raw.vote);

  return {
    id: Number(raw.id) || 0,
    author: {
      id: profileId,
      login: typeof profile.login === 'string' ? profile.login : 'Неизвестный',
      avatar: typeof profile.avatar === 'string' && profile.avatar.startsWith('https://')
        ? profile.avatar
        : '',
      badge: typeof profile.badge_name === 'string' ? profile.badge_name : '',
      badgeUrl:
        typeof profile.badge_url === 'string' && profile.badge_url.startsWith('https://')
          ? profile.badge_url
          : '',
    },
    message:
      typeof raw.message === 'string' ? raw.message.slice(0, MAX_MESSAGE) : '',
    timestamp: Number(raw.timestamp) || 0,
    /** Рейтинг комментария: может быть отрицательным. */
    voteCount: Number(raw.vote_count) || 0,
    /** Мой голос: 0 нет, 1 минус, 2 плюс. */
    myVote: vote === 1 || vote === 2 ? vote : 0,
    /**
     * `can_like: false` приходит, когда голос уже стоит, — это НЕ запрет.
     * Свой комментарий тоже можно оценивать (проверено).
     */
    canVote: raw.can_like !== false,
    replies: Number(raw.reply_count) || 0,
    isSpoiler: Boolean(raw.is_spoiler),
    isEdited: Boolean(raw.is_edited),
    isDeleted: Boolean(raw.is_deleted),
    isReply: Boolean(raw.is_reply),
    parentId: Number(raw.parent_comment_id) || 0,
    isOwn: myProfileId > 0 && profileId === myProfileId,
    episode: Number(raw.posted_at_episode) || 0,
  };
}

/** Идентификатор текущего пользователя или 0. */
async function myProfileId() {
  const status = await auth.getStatus();
  const id = status && status.profile ? Number(status.profile.id) : 0;
  return Number.isInteger(id) && id > 0 ? id : 0;
}

/**
 * Комментарии релиза.
 * @param {number} releaseId
 * @param {number} page
 * @param {0|2} sort — 0 новые, 2 по рейтингу
 */
async function getComments(releaseId, page = 0, sort = 0) {
  const json = await anixart.call(
    `/release/comment/all/${releaseId}/${page}?sort=${sort === 2 ? 2 : 0}`,
    { timeoutMs: 15_000 }
  );

  const me = await myProfileId();
  const list = Array.isArray(json.content) ? json.content : [];
  return {
    items: list.map((raw) => toComment(raw, me)).filter(Boolean),
    total: Number(json.total_count) || 0,
    pages: Number(json.total_page_count) || 0,
  };
}

/**
 * Ответы на комментарий.
 * @param {number} commentId
 * @param {number} page
 */
async function getReplies(commentId, page = 0) {
  const json = await anixart.call(
    `/release/comment/replies/${commentId}/${page}?sort=0`,
    { timeoutMs: 15_000 }
  );

  const me = await myProfileId();
  const list = Array.isArray(json.content) ? json.content : [];
  return {
    items: list.map((raw) => toComment(raw, me)).filter(Boolean),
    total: Number(json.total_count) || 0,
  };
}

/**
 * Голос за комментарий: 2 — плюс, 1 — минус.
 * Повтор того же значения = снятие голоса (решает сервер, см. шапку модуля).
 * @param {number} commentId
 * @param {1|2} vote
 */
async function voteComment(commentId, vote) {
  const value = vote === 1 ? 1 : 2;
  await anixart.call(`/release/comment/vote/${commentId}/${value}`, { timeoutMs: 10_000 });
  return { vote: value };
}

/**
 * Создание комментария или ответа.
 * @param {number} releaseId
 * @param {{ message: string, spoiler?: boolean, parentCommentId?: number, replyToProfileId?: number }} data
 */
async function addComment(releaseId, data) {
  const body = {
    message: String(data.message),
    spoiler: Boolean(data.spoiler),
  };

  // Только camelCase: snake_case сервер игнорирует и создаёт обычный комментарий.
  if (Number.isInteger(data.parentCommentId) && data.parentCommentId > 0) {
    body.parentCommentId = data.parentCommentId;
  }
  if (Number.isInteger(data.replyToProfileId) && data.replyToProfileId > 0) {
    body.replyToProfileId = data.replyToProfileId;
  }

  const json = await anixart.call(`/release/comment/add/${releaseId}`, {
    method: 'POST',
    body,
    timeoutMs: 15_000,
  });

  const me = await myProfileId();
  return json && json.comment ? toComment(json.comment, me) : null;
}

/**
 * Правка своего комментария.
 * @param {number} commentId
 * @param {{ message: string, spoiler?: boolean }} data
 */
async function editComment(commentId, data) {
  const json = await anixart.call(`/release/comment/edit/${commentId}`, {
    method: 'POST',
    body: {
      message: String(data.message),
      spoiler: Boolean(data.spoiler),
    },
    timeoutMs: 15_000,
  });

  return json && json.comment ? toComment(json.comment) : null;
}

/**
 * Удаление своего комментария.
 * @param {number} commentId
 */
async function deleteComment(commentId) {
  await anixart.call(`/release/comment/delete/${commentId}`, { timeoutMs: 10_000 });
  return true;
}

module.exports = {
  getComments,
  getReplies,
  voteComment,
  addComment,
  editComment,
  deleteComment,
  toComment,
  MIN_LENGTH,
  MAX_LENGTH,
};
