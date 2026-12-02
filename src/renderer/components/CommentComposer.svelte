<script>
  /**
   * Форма комментария: поле, «Спойлер», «Правила», круглая кнопка отправки.
   *
   * Границы длины — серверные: 5–720 символов UTF-16 (эмодзи считается за 2,
   * поэтому считаем `String.length`, как Java на бэкенде).
   */
  import Icon from './Icon.svelte';
  import { untrack } from 'svelte';
  import { bridge } from '../lib/bridge.js';

  /**
   * @type {{
   *   initial?: string,
   *   initialSpoiler?: boolean,
   *   submitLabel?: string,
   *   placeholder?: string,
   *   onCancel?: (() => void)|null,
   *   onSubmit: (text: string, spoiler: boolean) => Promise<void>
   * }}
   */
  let {
    initial = '',
    initialSpoiler = false,
    submitLabel = 'Отправить',
    placeholder = 'Комментарий',
    onCancel = null,
    onSubmit,
  } = $props();

  const MIN_LENGTH = 5;
  const MAX_LENGTH = 720;

  /** Выжимка из официальных правил (anixart-app.com/rules), не копия текста. */
  const RULES = [
    'Спойлеры без пометки — отмечайте их кнопкой «Спойлер».',
    'Оскорбления и угрозы в адрес пользователей.',
    'Провокации на конфликты, споры на политические и религиозные темы.',
    'Призывы нарушать правила — в том числе «шуточные».',
    'Чрезмерная нецензурная лексика.',
    'Выпрашивание оценок и накрутка рейтинга комментариев.',
    'Флуд, оффтоп и спам.',
  ];
  const RULES_URL = 'https://anixart-app.com/rules';

  // untrack: начальный текст берём один раз, дальше поле живёт своей жизнью.
  let draft = $state(untrack(() => initial));
  let spoiler = $state(untrack(() => initialSpoiler));
  let busy = $state(false);
  let error = $state('');
  let rulesOpen = $state(false);

  /** @param {string} text */
  function canSend(text) {
    return text.trim().length >= MIN_LENGTH && text.length <= MAX_LENGTH;
  }

  async function send() {
    if (busy || !canSend(draft)) return;
    busy = true;
    error = '';

    try {
      await onSubmit(draft.trim(), spoiler);
      draft = '';
      spoiler = false;
      rulesOpen = false;
    } catch (err) {
      error = err && err.message ? err.message : 'Не удалось отправить';
    } finally {
      busy = false;
    }
  }

  /** @param {KeyboardEvent} e */
  function onKeydown(e) {
    // Ctrl+Enter отправляет — привычка из чатов, Enter оставляем для новой строки.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  }

  function openRulesLink() {
    bridge.openExternal(RULES_URL).catch(() => {});
  }
</script>

<form
  class="composer"
  onsubmit={(e) => {
    e.preventDefault();
    send();
  }}
>
  <textarea
    bind:value={draft}
    {placeholder}
    maxlength={MAX_LENGTH}
    rows="3"
    disabled={busy}
    onkeydown={onKeydown}
  ></textarea>

  <div class="composer-row">
    <button
      type="button"
      class="tool-btn"
      class:active={spoiler}
      onclick={() => (spoiler = !spoiler)}
      aria-pressed={spoiler}
      title="Пометить как спойлер"
    >
      <Icon name="eye" size={15} />
      Спойлер
    </button>

    <div class="rules-wrap">
      <button type="button" class="tool-btn" onclick={() => (rulesOpen = !rulesOpen)} aria-expanded={rulesOpen}>
        <Icon name="info" size={15} />
        Правила
      </button>

      {#if rulesOpen}
        <div class="rules-panel" role="dialog" aria-label="Правила комментариев">
          <p class="rules-heading">Запрещено</p>
          <ul>
            {#each RULES as rule}
              <li>{rule}</li>
            {/each}
          </ul>
          <p class="rules-foot">
            Это выжимка. Полный текст — в
            <button type="button" class="rules-link" onclick={openRulesLink}>Правилах сообщества</button>.
          </p>
        </div>
      {/if}
    </div>

    <span class="counter" class:bad={draft.length > 0 && draft.length < MIN_LENGTH}>
      {#if draft.length > 0 && draft.length < MIN_LENGTH}
        ещё {MIN_LENGTH - draft.length}
      {:else}
        {draft.length}/{MAX_LENGTH}
      {/if}
    </span>

    {#if onCancel}
      <button type="button" class="linkbtn small" onclick={onCancel} disabled={busy}>Отмена</button>
    {/if}

    <button
      type="submit"
      class="send-btn"
      disabled={busy || !canSend(draft)}
      aria-label={submitLabel}
      title={submitLabel}
    >
      {#if busy}
        <Icon name="clock" size={16} />
      {:else}
        <Icon name="chevron-up" size={18} />
      {/if}
    </button>
  </div>

  {#if error}
    <p class="err small-err">{error}</p>
  {/if}
</form>
