(function () {
  'use strict';

  const script = document.currentScript;

  if (!script) {
    console.error('OneWay Bot: Could not find widget script.');
    return;
  }

  const url = new URL(script.src);
  const orgId = url.searchParams.get('org');

  if (!orgId) {
    console.error('OneWay Bot: Missing org parameter.');
    return;
  }

  const API_BASE = url.origin + '/chat-api';

  /*

    Welcome message.

    Loaded from the public bot config endpoint below;
    this default is only used until/if it responds.

  */

  let welcomeMessage =
    'Hi! How can I help you today?';

  const sessionKey = 'onewaybot_session_' + orgId;
  const welcomeDismissedKey = 'onewaybot_welcome_dismissed_' + orgId;

  function readStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // The widget can still run when browser storage is unavailable.
    }
  }

  let sessionId = readStorage(sessionKey);

  if (!sessionId) {
    sessionId =
      window.crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : 'session_' +
          Date.now() +
          '_' +
          Math.random().toString(36).slice(2);

    writeStorage(sessionKey, sessionId);
  }

  /* =========================
     STYLES
  ========================= */

  const style = document.createElement('style');

  style.textContent = `
    /* The widget lives inside arbitrary host pages: it must not
       inherit their box model or form-element styling. Everything
       below is scoped to the widget's own ids. */
    #onewaybot-window,
    #onewaybot-window *,
    #onewaybot-window *::before,
    #onewaybot-window *::after,
    #onewaybot-launcher,
    #onewaybot-launcher * {
      box-sizing: border-box;
    }

    #onewaybot-window button,
    #onewaybot-window input {
      font-family: inherit;
      margin: 0;
    }

    #onewaybot-launcher,
    #onewaybot-window {
      --onewaybot-spacing: 24px;
      --onewaybot-button-size: 72px;
      /* Host pages can reserve space for fixed navigation or consent banners. */
      --onewaybot-bottom: calc(
        var(--onewaybot-spacing) + env(safe-area-inset-bottom, 0px) + var(--onewaybot-bottom-offset, 0px)
      );
      --onewaybot-right: calc(var(--onewaybot-spacing) + env(safe-area-inset-right, 0px));
    }

    #onewaybot-launcher {
      position: fixed;
      right: var(--onewaybot-right);
      bottom: var(--onewaybot-bottom);
      left: calc(var(--onewaybot-spacing) + env(safe-area-inset-left, 0px));
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 12px;
      pointer-events: none;
      z-index: 2147483646;
    }

    #onewaybot-launcher button {
      font: inherit;
      cursor: pointer;
      margin: 0;
    }

    #onewaybot-button {
      width: var(--onewaybot-button-size);
      height: var(--onewaybot-button-size);
      display: block;
      border: 0;
      border-radius: 50%;
      background: transparent;
      padding: 0;
      pointer-events: auto;
      box-shadow: 0 8px 28px rgba(0, 0, 0, .12), 0 2px 6px rgba(0, 0, 0, .05);
      animation: onewaybot-launcher-in 300ms ease-out both;
      transition: transform 600ms ease, box-shadow 600ms ease;
    }

    #onewaybot-button > svg {
      display: block;
      width: 100%;
      height: 100%;
    }

    #onewaybot-button > img {
      display: block;
      width: 100%;
      height: 100%;
      border-radius: inherit;
      background: white;
      object-fit: contain;
    }

    #onewaybot-button .compass {
      transform-box: fill-box;
      transform-origin: center;
      transition: transform 600ms ease;
    }

    #onewaybot-button .onewaybot-chat-badge {
      fill: var(--onewaybot-teal, #047857);
    }

    @media (hover: hover) {
      #onewaybot-button:hover {
        transform: translateY(-4px);
        box-shadow: 0 12px 32px rgba(0, 0, 0, .16), 0 3px 8px rgba(0, 0, 0, .07);
      }

      #onewaybot-button:hover .compass {
        transform: rotate(45deg);
      }
    }

    #onewaybot-welcome {
      position: relative;
      width: max-content;
      max-width: min(320px, 100%);
      background: #ffffff;
      border: 1px solid #e7ecea;
      border-radius: 16px 16px 4px 16px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, .08);
      pointer-events: auto;
      animation: onewaybot-welcome-in 300ms ease-out both;
    }

    #onewaybot-welcome[hidden] {
      display: none;
    }

    #onewaybot-welcome-open {
      display: block;
      width: 100%;
      max-height: calc(100vh - var(--onewaybot-bottom) - var(--onewaybot-button-size) - 24px);
      max-height: calc(100dvh - var(--onewaybot-bottom) - var(--onewaybot-button-size) - 24px);
      overflow-y: auto;
      overflow-wrap: anywhere;
      padding: 14px 44px 14px 18px;
      border: 0;
      border-radius: inherit;
      background: transparent;
      text-align: left;
    }

    #onewaybot-welcome-message,
    #onewaybot-welcome-name {
      display: block;
      white-space: pre-line;
    }

    #onewaybot-welcome-message {
      color: var(--onewaybot-teal-dark, #064e3b);
      font-size: 14px;
      font-weight: 600;
      line-height: 1.4;
    }

    #onewaybot-welcome-name {
      margin-top: 4px;
      color: #4b5563;
      font-size: 12px;
      font-weight: 400;
      line-height: 1.4;
    }

    #onewaybot-welcome-dismiss {
      position: absolute;
      top: 8px;
      right: 8px;
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: #4b5563;
    }

    #onewaybot-welcome-dismiss:hover {
      background: #eef3f1;
    }

    #onewaybot-launcher button:focus-visible {
      outline: 2px solid var(--onewaybot-teal, #047857);
      outline-offset: 3px;
    }

    #onewaybot-welcome-open:focus-visible {
      outline-offset: -3px;
    }

    @keyframes onewaybot-launcher-in {
      from { opacity: 0; scale: .92; }
      to { opacity: 1; scale: 1; }
    }

    @keyframes onewaybot-welcome-in {
      from { opacity: 0; translate: 0 8px; }
      to { opacity: 1; translate: none; }
    }

    @media (prefers-reduced-motion: reduce) {
      #onewaybot-button,
      #onewaybot-button .compass,
      #onewaybot-welcome {
        animation: none;
        transition: none;
        transform: none;
      }

      #onewaybot-button:hover,
      #onewaybot-button:hover .compass {
        transform: none;
      }
    }

    #onewaybot-window {
      position: fixed;

      --onewaybot-window-bottom: calc(var(--onewaybot-bottom) + var(--onewaybot-button-size) + 12px);
      right: var(--onewaybot-right);
      bottom: var(--onewaybot-window-bottom);

      width: 360px;
      height: 520px;

      /* Never wider or taller than the viewport it sits in. */
      max-width: calc(100vw - var(--onewaybot-right) - var(--onewaybot-spacing) - env(safe-area-inset-left, 0px));
      max-height: calc(100vh - var(--onewaybot-window-bottom) - 20px);

      background: #ffffff;

      border-radius: 16px;

      overflow: hidden;

      /* Scrolling inside the widget must not chain to the host page. */
      overscroll-behavior: contain;

      box-shadow: 0 10px 40px rgba(0, 0, 0, .25);

      display: none;
      flex-direction: column;

      z-index: 2147483647;

      font-family:
        Arial,
        Helvetica,
        sans-serif;
    }

    @supports (height: 100dvh) {
      #onewaybot-window {
        max-height: calc(100dvh - var(--onewaybot-window-bottom) - 20px);
      }
    }

    /* =========================
       HEADER
    ========================= */

    #onewaybot-header {
      padding: 10px 8px 10px 18px;

      background: #6366f1;

      color: #ffffff;

      display: flex;

      justify-content: space-between;
      align-items: center;

      gap: 10px;

      min-width: 0;

      flex-shrink: 0;
    }

    /* The bot name carries its own size: inheriting the host page's
       font-size made it render small on some sites. A long name
       truncates instead of pushing the close button out. */
    #onewaybot-title {
      font-size: 17px;

      font-weight: 700;

      line-height: 1.2;

      letter-spacing: .01em;

      flex: 1;

      min-width: 0;

      white-space: nowrap;

      overflow: hidden;

      text-overflow: ellipsis;
    }

    #onewaybot-close {
      width: 44px;
      height: 44px;

      min-width: 44px;

      flex: 0 0 44px;

      display: flex;
      align-items: center;
      justify-content: center;

      background: transparent;

      border: 0;
      border-radius: 10px;

      color: #ffffff;

      cursor: pointer;

      padding: 0;
    }

    #onewaybot-close:hover,
    #onewaybot-close:active {
      background: rgba(255, 255, 255, .18);
    }

    #onewaybot-close:focus-visible {
      outline: 2px solid rgba(255, 255, 255, .85);
      outline-offset: 2px;
    }

    #onewaybot-close svg {
      display: block;

      width: 20px;
      height: 20px;

      flex-shrink: 0;
    }

    /* =========================
       MESSAGES AREA
    ========================= */

    #onewaybot-messages {
      flex: 1;

      min-width: 0;
      min-height: 0;

      overflow-y: auto;
      overflow-x: hidden;

      overscroll-behavior: contain;

      padding: 14px;

      background: #f7f7f7;

      display: flex;
      flex-direction: column;
    }

    /* =========================
       MESSAGE BUBBLE
    ========================= */

    .onewaybot-message {
      max-width: 82%;

      min-width: 0;

      padding: 9px 11px;

      margin: 0 0 8px 0;

      border-radius: 12px;

      line-height: 1.4;

      font-size: 14px;

      word-break: break-word;

      overflow-wrap: anywhere;
    }

    .onewaybot-message:last-child {
      margin-bottom: 0;
    }

    /* USER */

    .onewaybot-user {
      margin-left: auto;
      margin-right: 0;

      background: #6366f1;

      color: #ffffff;

      border-bottom-right-radius: 3px;

      white-space: pre-wrap;
    }

    /* BOT */

    .onewaybot-bot {
      margin-left: 0;
      margin-right: auto;

      background: #ffffff;

      color: #222222;

      border: 1px solid #eeeeee;

      border-bottom-left-radius: 3px;
    }

    /* =========================
       MARKDOWN
    ========================= */

    .onewaybot-bot p {
      margin: 0 0 5px 0;

      padding: 0;
    }

    .onewaybot-bot p:last-child {
      margin-bottom: 0;
    }

    .onewaybot-bot strong {
      font-weight: 700;
    }

    .onewaybot-bot em {
      font-style: italic;
    }

    /* HEADINGS */

    .onewaybot-bot h1,
    .onewaybot-bot h2,
    .onewaybot-bot h3 {
      margin: 6px 0 4px 0;

      padding: 0;

      line-height: 1.3;
    }

    .onewaybot-bot h1 {
      font-size: 19px;
    }

    .onewaybot-bot h2 {
      font-size: 17px;
    }

    .onewaybot-bot h3 {
      font-size: 15px;
    }

    /* LISTS */

    .onewaybot-bot ul,
    .onewaybot-bot ol {
      margin: 3px 0 5px 18px;

      padding: 0;
    }

    .onewaybot-bot li {
      margin: 0 0 2px 0;

      padding: 0;
    }

    /* LINKS */

    .onewaybot-bot a {
      color: #4f46e5;

      text-decoration: underline;
    }

    /* INLINE CODE */

    .onewaybot-bot code {
      background: #f1f1f1;

      padding: 2px 5px;

      border-radius: 4px;

      font-size: 13px;
    }

    /* CODE BLOCK */

    .onewaybot-bot pre {
      background: #18181b;

      color: #ffffff;

      padding: 9px;

      margin: 5px 0;

      border-radius: 8px;

      overflow-x: auto;

      font-size: 12px;

      line-height: 1.4;
    }

    .onewaybot-bot pre code {
      background: transparent;

      padding: 0;

      color: inherit;
    }

    /* BLOCKQUOTE */

    .onewaybot-bot blockquote {
      margin: 5px 0;

      padding-left: 9px;

      border-left: 3px solid #6366f1;

      color: #555555;
    }

    /* =========================
       INPUT
    ========================= */

    #onewaybot-input-area {
      display: flex;

      min-width: 0;

      flex-shrink: 0;

      padding: 9px;

      border-top: 1px solid #dddddd;

      background: #ffffff;
    }

    #onewaybot-input {
      flex: 1;

      min-width: 0;

      border: 1px solid #dddddd;

      border-radius: 10px;

      padding: 9px 10px;

      outline: none;

      font-size: 14px;

      font-family: inherit;
    }

    #onewaybot-input:focus {
      border-color: #6366f1;
    }

    #onewaybot-send {
      margin-left: 7px;

      /* Explicit width: a host page's global button rule must not
         stretch the send button. */
      width: auto;

      border: 0;

      border-radius: 10px;

      padding: 0 15px;

      background: #6366f1;

      color: #ffffff;

      cursor: pointer;

      font-size: 14px;

      /* A custom label (e.g. a longer translation) must never push
         the input off the composer bar. */
      white-space: nowrap;

      flex-shrink: 0;

      min-width: 0;

      max-width: 45%;

      overflow: hidden;

      text-overflow: ellipsis;
    }

    #onewaybot-send:disabled {
      opacity: .6;

      cursor: not-allowed;
    }

    /* =========================
       MOBILE
    ========================= */

    /* On phones the chat takes the full screen: no margins to
       overflow past, the close button always visible at the top,
       and the composer always reachable at the bottom. */
    @media (max-width: 480px) {

      #onewaybot-window {
        top: 0;
        right: 0;
        bottom: auto;
        left: 0;

        width: 100%;

        max-width: 100%;

        height: 100vh;
        height: 100dvh;

        max-height: none;

        border-radius: 0;
      }

      #onewaybot-header {
        padding-top: calc(10px + env(safe-area-inset-top, 0px));
        padding-right: calc(8px + env(safe-area-inset-right, 0px));
        padding-left: calc(18px + env(safe-area-inset-left, 0px));
      }

      #onewaybot-input-area {
        padding-bottom: calc(9px + env(safe-area-inset-bottom, 0px));
        padding-right: calc(9px + env(safe-area-inset-right, 0px));
        padding-left: calc(9px + env(safe-area-inset-left, 0px));
      }

      /* 16px input text stops iOS Safari auto-zooming on focus. */
      #onewaybot-input {
        font-size: 16px;
      }

      #onewaybot-launcher {
        --onewaybot-spacing: 16px;
        --onewaybot-button-size: 62px;
      }
    }
  `;

  document.head.appendChild(style);

  /* =========================
     LAUNCHER
  ========================= */

  const launcher = document.createElement('div');
  launcher.id = 'onewaybot-launcher';

  const welcome = document.createElement('div');
  welcome.id = 'onewaybot-welcome';
  welcome.hidden = true;
  welcome.innerHTML = `
    <button id="onewaybot-welcome-open" type="button" aria-controls="onewaybot-window">
      <span id="onewaybot-welcome-message"></span>
      <span id="onewaybot-welcome-name">OneWay Bot</span>
    </button>
    <button id="onewaybot-welcome-dismiss" type="button" aria-label="Dismiss welcome message">
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true" focusable="false">
        <path d="m4 4 8 8m0-8-8 8"/>
      </svg>
    </button>
  `;

  const welcomeOpen = welcome.querySelector('#onewaybot-welcome-open');
  const welcomeDismiss = welcome.querySelector('#onewaybot-welcome-dismiss');
  const welcomeText = welcome.querySelector('#onewaybot-welcome-message');
  const welcomeName = welcome.querySelector('#onewaybot-welcome-name');
  welcomeText.textContent = welcomeMessage;

  const button = document.createElement('button');
  button.id = 'onewaybot-button';
  button.type = 'button';
  button.setAttribute('aria-label', 'Chat with AI');
  button.setAttribute('aria-controls', 'onewaybot-window');
  button.setAttribute('aria-expanded', 'false');
  if (typeof onewaybotLogo === 'string') {
    const image = document.createElement('img');
    image.alt = '';
    image.src = 'data:image/webp;base64,' + onewaybotLogo;
    button.appendChild(image);
  } else {
    button.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72" aria-hidden="true" focusable="false">
      <circle cx="36" cy="36" r="35.5" fill="#FFFFFF" stroke="#E7ECEA"/>
      <svg x="11" y="11" width="50" height="50" viewBox="0 0 200 200">
        <g class="compass" fill="none" stroke="#B68B2D" stroke-width="3.2" stroke-linecap="square">
          <circle cx="100" cy="100" r="97"/>
          <circle cx="100" cy="100" r="80"/>
          <path id="onewaybot-compass-ticks"
            d="M100 16V3
               M123.3 13.1L125.1 6.3
               M145 22.1L148.5 16
               M163.6 36.4L168.6 31.4
               M177.9 55L184 51.5
               M186.9 76.7L193.7 74.9"/>
          <use href="#onewaybot-compass-ticks" transform="rotate(90 100 100)"/>
          <use href="#onewaybot-compass-ticks" transform="rotate(180 100 100)"/>
          <use href="#onewaybot-compass-ticks" transform="rotate(270 100 100)"/>
          <g stroke="#D9A93B" stroke-width="3.8">
            <polygon points="136.8,63.2 112.4,94 95.1,104.9 106,87.6"/>
            <polygon points="136.8,136.8 106,112.4 95.1,95.1 112.4,106"/>
            <polygon points="63.2,136.8 87.6,106 104.9,95.1 94,112.4"/>
            <polygon points="63.2,63.2 94,87.6 104.9,104.9 87.6,94"/>
            <polygon points="100,26 105.5,85 100,107 94.5,85"/>
            <polygon points="174,100 115,105.5 93,100 115,94.5"/>
            <polygon points="100,174 94.5,115 100,93 105.5,115"/>
            <polygon points="26,100 85,94.5 107,100 85,105.5"/>
            <circle cx="100" cy="100" r="4" fill="#D9A93B"/>
          </g>
        </g>
      </svg>
      <g class="onewaybot-chat-badge">
        <circle cx="58" cy="58" r="12.5" stroke="#FFFFFF" stroke-width="2.5"/>
        <path fill="#FFFFFF"
          d="M58 51.5c-5 0-8.5 2.9-8.5 6.5
             0 2 1 3.6 2.8 4.8L51 66l4.8-1.8
             q1.1.3 2.2.3c5 0 8.5-2.9 8.5-6.5
             s-3.5-6.5-8.5-6.5Z"/>
        <circle cx="54.5" cy="58" r="1.1"/>
        <circle cx="58" cy="58" r="1.1"/>
        <circle cx="61.5" cy="58" r="1.1"/>
      </g>
    </svg>
    `;
  }

  launcher.append(welcome, button);

  const welcomeTimer = readStorage(welcomeDismissedKey) === '1'
    ? null
    : setTimeout(() => { welcome.hidden = false; }, 4000);

  function hideWelcome() {
    clearTimeout(welcomeTimer);
    welcome.hidden = true;
  }

  /* =========================
     CHAT WINDOW
  ========================= */

  const chat = document.createElement('div');

  chat.id = 'onewaybot-window';
  chat.setAttribute('role', 'dialog');
  chat.setAttribute('aria-labelledby', 'onewaybot-title');

  chat.innerHTML = `
    <div id="onewaybot-header">

      <span id="onewaybot-title">OneWay Bot</span>

      <button
        id="onewaybot-close"
        type="button"
        aria-label="Close chat"
      ><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M5 5l14 14M19 5L5 19"/></svg></button>

    </div>

    <div id="onewaybot-messages"></div>

    <div id="onewaybot-input-area">

      <input
        id="onewaybot-input"
        type="text"
        placeholder="Type a message..."
        autocomplete="off"
      />

      <button id="onewaybot-send" type="button">
        Send
      </button>

    </div>
  `;

  document.body.appendChild(launcher);
  document.body.appendChild(chat);

  const title = chat.querySelector('#onewaybot-title');

  const messages =
    document.getElementById(
      'onewaybot-messages'
    );

  const input =
    document.getElementById(
      'onewaybot-input'
    );

  const send =
    document.getElementById(
      'onewaybot-send'
    );

  const close =
    document.getElementById(
      'onewaybot-close'
    );

  /* =========================
     LOAD BOT SETTINGS
  ========================= */

  (async () => {

    try {

      const response =
        await fetch(
          API_BASE +
            '/api/chat/config/' +
            encodeURIComponent(orgId)
        );

      if (!response.ok) return;

      const data =
        await response.json();

      if (data.welcomeMessage) {
        welcomeMessage =
          data.welcomeMessage;
        welcomeText.textContent = welcomeMessage;
      }

      if (data.botName) {
        title.textContent = data.botName;
        welcomeName.textContent = data.botName;
      }

      /*
        Custom composer text (Settings -> Chat widget text).
        Applied ONLY through DOM properties — never innerHTML —
        so a stored value can never be parsed as markup.
      */

      if (data.sendButtonText) {
        send.textContent =
          data.sendButtonText;
      }

      if (data.inputPlaceholder) {
        input.placeholder =
          data.inputPlaceholder;
      }

    } catch {
      // Keep defaults.
    }

  })();

  /* =========================
     ESCAPE HTML
  ========================= */

  function escapeHtml(text) {

    const div =
      document.createElement('div');

    div.textContent = text;

    return div.innerHTML;
  }

  /* =========================
     MARKDOWN RENDERER
  ========================= */

  function renderMarkdown(text) {

    if (!text) {
      return '';
    }

    let source = String(text);

    /*
      Normalize line endings.
    */

    source = source.replace(
      /\r\n/g,
      '\n'
    );

    source = source.replace(
      /\r/g,
      '\n'
    );

    /*
      Remove excessive blank lines.

      3+ newlines become only
      one blank line.
    */

    source = source.replace(
      /\n{3,}/g,
      '\n\n'
    );

    let html =
      escapeHtml(source);

    /*
      CODE BLOCKS
    */

    html = html.replace(
      /```([\s\S]*?)```/g,
      '<pre><code>$1</code></pre>'
    );

    /*
      INLINE CODE
    */

    html = html.replace(
      /`([^`\n]+)`/g,
      '<code>$1</code>'
    );

    /*
      BOLD
    */

    html = html.replace(
      /\*\*(.+?)\*\*/g,
      '<strong>$1</strong>'
    );

    html = html.replace(
      /__(.+?)__/g,
      '<strong>$1</strong>'
    );

    /*
      ITALIC
    */

    html = html.replace(
      /(?<!\*)\*([^*\n]+)\*(?!\*)/g,
      '<em>$1</em>'
    );

    html = html.replace(
      /(?<!_)_([^_\n]+)_(?!_)/g,
      '<em>$1</em>'
    );

    /*
      HEADINGS
    */

    html = html.replace(
      /^### (.+)$/gm,
      '<h3>$1</h3>'
    );

    html = html.replace(
      /^## (.+)$/gm,
      '<h2>$1</h2>'
    );

    html = html.replace(
      /^# (.+)$/gm,
      '<h1>$1</h1>'
    );

    /*
      LINKS
    */

    html = html.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );

    /*
      BULLET LISTS

      Convert consecutive bullet
      lines into one UL.
    */

    const lines =
      html.split('\n');

    const output = [];

    let inList = false;
    let listType = null;

    function closeList() {

      if (!inList) {
        return;
      }

      output.push(
        listType === 'ol'
          ? '</ol>'
          : '</ul>'
      );

      inList = false;
      listType = null;
    }

    for (
      let i = 0;
      i < lines.length;
      i++
    ) {

      let line =
        lines[i].trim();

      /*
        Completely empty lines.

        Ignore them instead of
        creating huge gaps.
      */

      if (!line) {

        closeList();

        continue;
      }

      /*
        Unordered list
      */

      const unordered =
        line.match(
          /^[-*+]\s+(.+)$/
        );

      if (unordered) {

        if (
          !inList ||
          listType !== 'ul'
        ) {

          closeList();

          output.push('<ul>');

          inList = true;

          listType = 'ul';
        }

        output.push(
          '<li>' +
          unordered[1] +
          '</li>'
        );

        continue;
      }

      /*
        Ordered list
      */

      const ordered =
        line.match(
          /^\d+\.\s+(.+)$/
        );

      if (ordered) {

        if (
          !inList ||
          listType !== 'ol'
        ) {

          closeList();

          output.push('<ol>');

          inList = true;

          listType = 'ol';
        }

        output.push(
          '<li>' +
          ordered[1] +
          '</li>'
        );

        continue;
      }

      /*
        Close list before
        normal content.
      */

      closeList();

      /*
        Blockquote
      */

      if (
        line.startsWith('&gt; ')
      ) {

        output.push(
          '<blockquote>' +
          line.substring(6) +
          '</blockquote>'
        );

        continue;
      }

      /*
        Already-rendered HTML
      */

      if (
        line.startsWith('<h1>') ||
        line.startsWith('<h2>') ||
        line.startsWith('<h3>') ||
        line.startsWith('<pre>') ||
        line.startsWith('<blockquote>')
      ) {

        output.push(line);

        continue;
      }

      /*
        Normal paragraph.

        Only ONE paragraph element.
      */

      output.push(
        '<p>' +
        line +
        '</p>'
      );
    }

    closeList();

    return output.join('');
  }

  /* =========================
     ADD MESSAGE
  ========================= */

  function addMessage(
    text,
    type
  ) {

    const div =
      document.createElement('div');

    div.className =
      'onewaybot-message ' +
      (
        type === 'user'
          ? 'onewaybot-user'
          : 'onewaybot-bot'
      );

    /*
      USER MESSAGE

      Keep exactly the user's text.
      No Markdown rendering.
      No generated paragraphs.
    */

    if (type === 'user') {

      div.textContent =
        String(text || '');

    }

    /*
      BOT MESSAGE

      Render Markdown.
    */

    else {

      div.innerHTML =
        renderMarkdown(text);
    }

    messages.appendChild(div);

    messages.scrollTop =
      messages.scrollHeight;

    return div;
  }

  /* =========================
     STREAMING MESSAGE
  ========================= */

  /*
    The SSE path renders into ONE growing bot bubble.

    First delta creates the bubble; every later delta replaces its
    innerHTML with the Markdown-rendered text, so the answer "types"
    into place and the final formatting is identical to the
    non-streamed addMessage output.

    streamingBubble is reset per question in sendUserMessage, and the
    "Typing..." indicator is removed as soon as real text arrives (it
    would otherwise sit below the answer for the whole stream).
  */

  let streamingBubble = null;

  let activeLoading = null;

  function updateStreamingMessage(text) {

    if (activeLoading) {

      activeLoading.remove();

      activeLoading = null;
    }

    if (!streamingBubble) {

      streamingBubble =
        addMessage('', 'bot');
    }

    streamingBubble.innerHTML =
      renderMarkdown(text);

    messages.scrollTop =
      messages.scrollHeight;

    return streamingBubble;
  }

  function appendContact(message, contact) {
    if (!contact || typeof contact.label !== 'string' ||
        !/^(?:https:\/\/|mailto:[^?]+$|tel:\+\d+$)/.test(contact.href)) return;
    const link = document.createElement('a');
    link.href = contact.href;
    link.textContent = contact.label;
    if (link.protocol === 'https:') {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    message.append(document.createElement('br'), link);
    messages.scrollTop = messages.scrollHeight;
  }

  /* =========================
     MOBILE KEYBOARD (visualViewport)

     On phones, opening the keyboard shrinks the VISUAL viewport
     without changing the layout viewport, so a 100dvh window can
     lose its header or composer behind the keyboard (worst on iOS
     Safari). While the chat is open on a small screen, sync the
     window to the visual viewport; clear the inline styles again
     on close so the stylesheet rules take back over.
  ========================= */

  const mobileQuery = window.matchMedia('(max-width: 480px)');

  let vvListening = false;

  function syncToVisualViewport() {

    const vv = window.visualViewport;

    if (!vv || !mobileQuery.matches) return;

    chat.style.height = vv.height + 'px';

    chat.style.top = vv.offsetTop + 'px';
  }

  function startViewportSync() {

    if (!window.visualViewport || vvListening) return;

    if (!mobileQuery.matches) return;

    vvListening = true;

    window.visualViewport.addEventListener('resize', syncToVisualViewport);

    window.visualViewport.addEventListener('scroll', syncToVisualViewport);

    syncToVisualViewport();
  }

  function stopViewportSync() {

    if (window.visualViewport && vvListening) {

      window.visualViewport.removeEventListener('resize', syncToVisualViewport);

      window.visualViewport.removeEventListener('scroll', syncToVisualViewport);
    }

    vvListening = false;

    chat.style.height = '';

    chat.style.top = '';
  }

  /* =========================
     OPEN CHAT
  ========================= */

  function openChat() {

    hideWelcome();
    button.setAttribute('aria-expanded', 'true');
    chat.style.display = 'flex';

    startViewportSync();

    if (
      !messages.dataset.welcome
    ) {

      messages.dataset.welcome = '1';

      addMessage(
        welcomeMessage,
        'bot'
      );
    }

    input.focus();
  }

  /* =========================
     CLOSE CHAT
  ========================= */

  function closeChat() {

    stopViewportSync();

    chat.style.display = 'none';
    button.setAttribute('aria-expanded', 'false');
    button.focus({ preventScroll: true });
  }

  /* =========================
     SEND MESSAGE
  ========================= */

  async function sendMessage() {

    const message =
      input.value.trim();

    if (!message) {
      return;
    }

    /*
      Clear input immediately.
    */

    input.value = '';

    sendUserMessage(message);
  }

  /*
    Shared sender.

    Used by the input box and by messages handed
    over from the page itself (the hero "ask" bar).
  */

  async function sendUserMessage(message) {

    /*
      Each question gets its own answer bubble.
    */

    streamingBubble = null;

    send.disabled = true;

    input.disabled = true;

    /*
      User message.
    */

    addMessage(
      message,
      'user'
    );

    /*
      Loading message.
    */

    const loading =
      addMessage(
        'Typing...',
        'bot'
      );

    activeLoading =
      loading;

    try {

      /*
        SSE streaming: ask for an event stream and push tokens into the
        bubble as they arrive — first token typically lands in ~200-400ms
        instead of waiting out the whole completion.

        On `done` the server echoes sessionId + the full reply; tool turns
        and any non-SSE server fall back to the classic JSON path below.
      */

      const response =
        await fetch(
          API_BASE + '/api/chat',
          {
            method: 'POST',

            headers: {
              'Content-Type':
                'application/json',
              Accept:
                'text/event-stream, application/json'
            },

            body: JSON.stringify({
              orgId: orgId,

              sessionId:
                sessionId,

              message:
                message,

              channel:
                'widget',

              stream: true
            })
          }
        );

      const contentType =
        response.headers.get(
          'content-type'
        ) || '';

      if (
        response.ok &&
        contentType.indexOf(
          'text/event-stream'
        ) !== -1 &&
        response.body &&
        typeof response.body.getReader ===
          'function'
      ) {

        const reader =
          response.body.getReader();
        const decoder =
          new TextDecoder();
        let buffer = '';
        let replyText = '';
        let serverSession =
          sessionId;

        while (true) {
          const chunk =
            await reader.read();
          if (chunk.done) {
            break;
          }

          buffer +=
            decoder.decode(
              chunk.value,
              { stream: true }
            );

          const events =
            buffer.split('\n\n');
          buffer = events.pop();

          for (const evt of events) {
            for (const line of evt.split(
              '\n'
            )) {
              if (
                line.indexOf('data:') !==
                0
              ) {
                continue;
              }

              let payload;
              try {
                payload = JSON.parse(
                  line
                    .slice(5)
                    .trim()
                );
              } catch (e) {
                continue;
              }

              if (payload.sessionId) {
                serverSession =
                  payload.sessionId;
              }

              if (payload.error) {
                loading.remove();
                addMessage(
                  payload.error,
                  'bot'
                );
                return;
              }

              if (payload.delta) {
                replyText +=
                  payload.delta;
                updateStreamingMessage(
                  replyText
                );
              }

              if (payload.done) {
                loading.remove();
                if (
                  payload.reply &&
                  payload.reply !==
                    replyText
                ) {
                  replyText =
                    payload.reply;
                  updateStreamingMessage(
                    replyText
                  );
                }
                if (streamingBubble) appendContact(streamingBubble, payload.contact);
                if (
                  serverSession !==
                    sessionId &&
                  serverSession
                ) {
                  sessionId =
                    serverSession;
                  if (
                    typeof persistSessionId ===
                    'function'
                  ) {
                    persistSessionId(
                      sessionId
                    );
                  }
                }
                return;
              }
            }
          }
        }

        /*
          Stream ended without a done event — keep whatever arrived.
        */
        loading.remove();
        if (replyText) {
          updateStreamingMessage(
            replyText
          );
        } else {
          addMessage(
            'Sorry, I could not generate a response.',
            'bot'
          );
        }
        return;
      }

      /*
        Fallback: classic JSON exchange.
      */

      const data =
        await response.json();

      loading.remove();

      if (!response.ok) {

        addMessage(
          data.error ||
            'Sorry, something went wrong.',
          'bot'
        );

        return;
      }

      const reply = addMessage(
        data.reply ||
          'Sorry, I could not generate a response.',
        'bot'
      );
      appendContact(reply, data.contact);

    } catch (error) {

      console.error(
        'OneWay Bot:',
        error
      );

      loading.remove();

      addMessage(
        'Unable to connect to the chatbot. Please try again.',
        'bot'
      );

    } finally {

      send.disabled = false;

      input.disabled = false;

      input.focus();
    }
  }

  /* =========================
     PAGE -> WIDGET BRIDGE

     The landing page can hand questions over to
     the widget (hero search bar). Because the
     widget loads lazily, the page queues texts
     on window.__onewayBotPending and dispatches
     an 'onewaybot:flush' event; this drains the
     queue at boot and on every flush afterwards.

     On a handed-over message the widget plays a
     short chime and opens the chat window so
     the user sees the question land live.
  ========================= */

  /*
    Two-tone notification chime (E6 -> G6 sine
    notes with a soft attack/decay envelope).
    Synthesized with Web Audio, so there is no
    audio file to download and nothing to
    autoplay-block beyond the user gesture that
    triggered it.
  */

  function playChime() {

    try {

      const AudioCtx =
        window.AudioContext ||
        window.webkitAudioContext;

      if (!AudioCtx) {
        return;
      }

      const ctx = new AudioCtx();

      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      function note(
        frequency,
        startAt,
        duration,
        peak
      ) {

        const osc =
          ctx.createOscillator();

        const gain =
          ctx.createGain();

        osc.type = 'sine';

        osc.frequency.setValueAtTime(
          frequency,
          startAt
        );

        gain.gain.setValueAtTime(
          0.0001,
          startAt
        );

        gain.gain.exponentialRampToValueAtTime(
          peak,
          startAt + 0.025
        );

        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          startAt + duration
        );

        osc.connect(gain);

        gain.connect(ctx.destination);

        osc.start(startAt);

        osc.stop(startAt + duration + 0.05);
      }

      /*
        E6 then G6, the second note a
        little louder and longer — a
        friendly "doorbell" feel.
      */

      note(1318.5, ctx.currentTime, 0.28, 0.14);

      note(
        1568,
        ctx.currentTime + 0.13,
        0.4,
        0.18
      );

      const longest =
        ctx.currentTime + 0.13 + 0.4 + 0.05;

      setTimeout(function () {
        ctx.close();
      }, 800);

    } catch {
      // Sound is best-effort only.
    }
  }

  async function flushPending() {

    const queue =
      window.__onewayBotPending;

    if (!queue || !queue.length) {
      return;
    }

    window.__onewayBotPending = [];

    /*
      Chime + open the chat immediately, so the user
      hears and sees their question land in the
      conversation (openChat also adds the welcome
      message if the chat was never opened).
    */

    playChime();

    openChat();

    for (const text of queue) {

      await sendUserMessage(text);
    }
  }

  window.addEventListener(
    'onewaybot:flush',
    flushPending
  );

  // Drain anything the page queued before this script loaded.

  flushPending();

  /* =========================
     EVENTS
  ========================= */

  button.addEventListener(
    'click',
    openChat
  );

  welcomeOpen.addEventListener('click', openChat);
  welcomeDismiss.addEventListener('click', () => {
    writeStorage(welcomeDismissedKey, '1');
    hideWelcome();
    button.focus({ preventScroll: true });
  });

  close.addEventListener(
    'click',
    closeChat
  );

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && chat.style.display === 'flex') {
      event.preventDefault();
      closeChat();
    }
  });

  send.addEventListener(
    'click',
    sendMessage
  );

  input.addEventListener(
    'keydown',
    function (event) {

      if (
        event.key === 'Enter'
      ) {

        event.preventDefault();

        sendMessage();
      }
    }
  );

})();
