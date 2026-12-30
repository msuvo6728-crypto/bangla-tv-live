/* টিভি ঘর — app logic */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const byId = new Map(CHANNELS.map((c) => [c.id, c]));
  const STORAGE = { favs: 'tvghor:favs', last: 'tvghor:last' };
  const SVG_STAR = '<svg class="cat-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.68 5.43 6 .87-4.34 4.23 1.02 5.97L12 16.88 6.64 19.7l1.02-5.97L3.32 9.5l6-.87L12 3.2z"/></svg>';

  // Elements
  const player = $('#player');
  const poster = $('#poster');
  const posterLogoWrap = $('#posterLogoWrap');
  const posterLogo = $('#posterLogo');
  const posterName = $('#posterName');
  const playerCh = $('#playerCh');
  const loader = $('#loader');
  const loaderText = $('#loaderText');
  const errorEl = $('#playerError');
  const errText = $('#errText');
  const errYt = $('#errYt');
  const retryBtn = $('#retryBtn');

  const infoLogoWrap = $('#infoLogoWrap');
  const infoLogo = $('#infoLogo');
  const chName = $('#chName');
  const chEn = $('#chEn');
  const chCat = $('#chCat');
  const chDesc = $('#chDesc');
  const favToggle = $('#favToggle');
  const ytLink = $('#ytLink');
  const quickList = $('#quickList');

  const catsEl = $('#cats');
  const chGrid = $('#chGrid');
  const emptyEl = $('#empty');
  const emptyTitle = $('#emptyTitle');
  const emptyText = $('#emptyText');
  const emptyReset = $('#emptyReset');
  const countText = $('#countText');
  const searchInput = $('#searchInput');
  const clearSearch = $('#clearSearch');

  const favBtn = $('#favBtn');
  const favCount = $('#favCount');
  const shareBtn = $('#shareBtn');
  const shareChBtn = $('#shareChBtn');
  const toastEl = $('#toast');

  // State
  const state = {
    cat: 'all',
    query: '',
    favs: new Set(),
    currentId: null,
    playing: false,
  };

  // Playback state
  let hls = null;
  let iframeEl = null;
  let videoEl = null;
  let token = 0;
  let loaderTimer = null;
  let retryTimer = null;
  let toastTimer = null;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- Helpers ----------
  const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
  const toBn = (value) => String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);

  const esc = (value) => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const normalize = (value) => String(value || '').toLowerCase().trim().replace(/\s+/g, ' ');

  function storeGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function storeSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) { /* storage may be unavailable */ }
  }

  function getHashId() {
    const raw = location.hash.replace(/^#/, '');
    if (!raw) return '';
    const match = raw.match(/(?:^|&)ch=([^&]+)/);
    try {
      return decodeURIComponent(match ? match[1] : raw);
    } catch (_) {
      return '';
    }
  }

  function setHash(id) {
    try {
      history.replaceState(null, '', '#ch=' + encodeURIComponent(id));
    } catch (_) {
      try { location.hash = 'ch=' + encodeURIComponent(id); } catch (_e) { /* ignore */ }
    }
  }

  function shareUrl(id) {
    return location.href.split('#')[0] + '#ch=' + encodeURIComponent(id);
  }

  function ytChannelUrl(ch) {
    return 'https://www.youtube.com/channel/' + encodeURIComponent(ch.src) + '/live';
  }

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
  }

  function currentChannel() {
    return byId.get(state.currentId) || null;
  }

  function catCount(cat) {
    if (cat === 'all') return CHANNELS.length;
    if (cat === 'fav') return state.favs.size;
    return CHANNELS.filter((c) => c.cat === cat).length;
  }

  // ---------- Rendering: lists ----------
  function filterChannels() {
    const q = normalize(state.query);
    if (q) {
      return CHANNELS.filter((c) => normalize(c.bn + ' ' + c.en + ' ' + CAT_LABEL[c.cat] + ' ' + c.id).includes(q));
    }
    if (state.cat === 'fav') return CHANNELS.filter((c) => state.favs.has(c.id));
    if (state.cat === 'all') return CHANNELS;
    return CHANNELS.filter((c) => c.cat === state.cat);
  }

  function logoHtml(ch, cls) {
    const contain = ch.type === 'hls' ? ' contain' : '';
    return (
      '<span class="' + cls + contain + '">' +
        '<span class="logo-fb" aria-hidden="true">' + esc(ch.bn.charAt(0)) + '</span>' +
        '<img src="' + esc(ch.logo) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">' +
      '</span>'
    );
  }

  function renderCats() {
    const searching = !!normalize(state.query);
    catsEl.innerHTML = CATS.map((c) => {
      const active = !searching && state.cat === c.id;
      return (
        '<button class="cat' + (active ? ' active' : '') + '" type="button" role="tab" data-cat="' + c.id + '" aria-selected="' + active + '">' +
          (c.star ? SVG_STAR : '') +
          '<span>' + esc(c.bn) + '</span>' +
          '<span class="cat-n">' + toBn(catCount(c.id)) + '</span>' +
        '</button>'
      );
    }).join('');
  }

  function updateCats() {
    const searching = !!normalize(state.query);
    $$('.cat', catsEl).forEach((btn) => {
      const id = btn.dataset.cat;
      const active = !searching && state.cat === id;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
      const n = $('.cat-n', btn);
      if (n) n.textContent = toBn(catCount(id));
    });
  }

  function updateFavCount() {
    favCount.textContent = toBn(state.favs.size);
    favBtn.setAttribute('aria-label', 'প্রিয় চ্যানেল দেখুন (' + toBn(state.favs.size) + 'টি)');
  }

  function renderQuick() {
    quickList.innerHTML = CHANNELS.filter((c) => c.featured).map((c) => {
      const active = c.id === state.currentId;
      return (
        '<button class="quick-item' + (active ? ' active' : '') + '" type="button" data-ch="' + c.id + '" aria-pressed="' + active + '" title="' + esc(c.bn) + '">' +
          logoHtml(c, 'q-logo') +
          '<span>' + esc(c.bn) + '</span>' +
        '</button>'
      );
    }).join('');
  }

  function syncActive() {
    $$('[data-ch]').forEach((btn) => {
      const active = btn.dataset.ch === state.currentId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function renderGrid() {
    const list = filterChannels();
    const hasItems = list.length > 0;

    chGrid.innerHTML = list.map((c) => {
      const active = c.id === state.currentId;
      const fav = state.favs.has(c.id);
      const cls = 'ch-item' + (active ? ' active' : '') + (fav ? ' is-fav' : '');
      const label = c.bn + ' — ' + CAT_LABEL[c.cat] + (fav ? ' — প্রিয়' : '');
      return (
        '<button class="' + cls + '" type="button" data-ch="' + c.id + '" aria-pressed="' + active + '" aria-label="' + esc(label) + '">' +
          logoHtml(c, 'ch-logo') +
          '<span class="ch-text">' +
            '<span class="ch-bn">' + esc(c.bn) + '</span>' +
            '<span class="ch-en">' + esc(c.en) + '</span>' +
          '</span>' +
          '<span class="ch-corner" aria-hidden="true">' +
            '<span class="eq"><i></i><i></i><i></i></span>' +
            '<span class="fav-dot">★</span>' +
          '</span>' +
        '</button>'
      );
    }).join('');

    chGrid.hidden = !hasItems;
    emptyEl.hidden = hasItems;

    const q = state.query.trim();
    if (!hasItems) {
      if (q) {
        emptyTitle.textContent = 'কোনো চ্যানেল পাওয়া যায়নি';
        emptyText.textContent = '“' + q + '” নামে কোনো চ্যানেল নেই। বানান দেখে আবার চেষ্টা করুন, অথবা সব চ্যানেল দেখুন।';
        emptyReset.textContent = 'সব চ্যানেল দেখুন';
      } else if (state.cat === 'fav') {
        emptyTitle.textContent = state.favs.size ? 'কোনো চ্যানেল পাওয়া যায়নি' : 'প্রিয় তালিকা এখন খালি';
        emptyText.textContent = 'পছন্দের চ্যানেলের পাশের ★ বাটনে চাপ দিলে সেটি এখানে জমা থাকবে, পরে এক ট্যাপে খুলতে পারবেন।';
        emptyReset.textContent = 'সব চ্যানেল দেখুন';
      } else {
        emptyTitle.textContent = 'এই ক্যাটাগরিতে এখন কোনো চ্যানেল নেই';
        emptyText.textContent = 'অন্য ক্যাটাগরি থেকে দেখুন, অথবা সব চ্যানেল দেখুন।';
        emptyReset.textContent = 'সব চ্যানেল দেখুন';
      }
    }

    if (q) {
      countText.textContent = '“' + q + '” — ' + toBn(list.length) + 'টি ফলাফল';
    } else if (state.cat === 'fav') {
      countText.textContent = 'প্রিয় তালিকা — ' + toBn(list.length) + 'টি চ্যানেল';
    } else if (state.cat === 'all') {
      countText.textContent = toBn(list.length) + 'টি চ্যানেল';
    } else {
      countText.textContent = CAT_LABEL[state.cat] + ' — ' + toBn(list.length) + 'টি চ্যানেল';
    }
  }

  // ---------- Rendering: current channel ----------
  function syncFavButton(ch) {
    const fav = state.favs.has(ch.id);
    const label = fav ? 'প্রিয় তালিকা থেকে বাদ দিন' : 'প্রিয় তালিকায় যোগ করুন';
    favToggle.classList.toggle('on', fav);
    favToggle.setAttribute('aria-pressed', String(fav));
    favToggle.setAttribute('aria-label', label);
    favToggle.title = label;
  }

  function updateInfo(ch) {
    const isHls = ch.type === 'hls';

    infoLogoWrap.dataset.fb = ch.bn.charAt(0);
    infoLogoWrap.classList.toggle('contain', isHls);
    infoLogo.style.display = '';
    infoLogo.src = ch.logo;
    infoLogo.alt = ch.bn + ' লোগো';

    posterLogoWrap.dataset.fb = ch.bn.charAt(0);
    posterLogoWrap.classList.toggle('contain', isHls);
    posterLogo.style.display = '';
    posterLogo.src = ch.logo;

    posterName.textContent = ch.bn;
    poster.setAttribute('aria-label', ch.bn + ' লাইভ চালু করুন');
    playerCh.textContent = ch.bn;

    chName.textContent = ch.bn;
    chEn.textContent = ch.en;
    chCat.textContent = CAT_LABEL[ch.cat];
    chDesc.textContent = ch.desc;

    if (isHls) {
      ytLink.hidden = true;
      ytLink.removeAttribute('href');
      errYt.hidden = true;
      errYt.removeAttribute('href');
    } else {
      ytLink.hidden = false;
      ytLink.href = ytChannelUrl(ch);
      errYt.hidden = false;
      errYt.href = ytChannelUrl(ch);
    }

    syncFavButton(ch);
    document.title = ch.bn + ' LIVE — টিভি ঘর';
  }

  // ---------- Playback ----------
  function clearTimers() {
    if (loaderTimer) { clearTimeout(loaderTimer); loaderTimer = null; }
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  }

  function destroyMedia() {
    if (hls) {
      try { hls.destroy(); } catch (_) { /* ignore */ }
      hls = null;
    }
    if (iframeEl) {
      try { iframeEl.src = 'about:blank'; } catch (_) { /* ignore */ }
      iframeEl.remove();
      iframeEl = null;
    }
    if (videoEl) {
      try { videoEl.pause(); } catch (_) { /* ignore */ }
      videoEl.removeAttribute('src');
      try { videoEl.load(); } catch (_) { /* ignore */ }
      videoEl.remove();
      videoEl = null;
    }
  }

  function stopMedia() {
    token += 1;
    clearTimers();
    destroyMedia();
    loader.hidden = true;
    errorEl.hidden = true;
    poster.hidden = false;
    player.classList.remove('playing');
    state.playing = false;
  }

  function showLoader(message) {
    loaderText.textContent = message || 'চ্যানেল লোড হচ্ছে…';
    loader.hidden = false;
    errorEl.hidden = true;
  }

  function showError(message) {
    clearTimers();
    loader.hidden = true;
    errText.textContent = message || 'ইন্টারনেট সংযোগ ঠিক আছে কিনা দেখুন, অথবা আবার চেষ্টা করুন।';
    errorEl.hidden = false;
  }

  function mountYouTube(ch, my) {
    const iframe = document.createElement('iframe');
    iframe.className = 'media';
    iframe.src = 'https://www.youtube.com/embed/live_stream?channel=' + encodeURIComponent(ch.src) +
      '&autoplay=1&playsinline=1&rel=0&iv_load_policy=3';
    iframe.title = ch.bn + ' — লাইভ সম্প্রচার';
    iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen');
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('loading', 'eager');

    let loaded = false;
    iframe.addEventListener('load', () => {
      if (my !== token) return;
      loaded = true;
      clearTimeout(loaderTimer);
      loaderTimer = null;
      loader.hidden = true;
    });

    player.appendChild(iframe);
    iframeEl = iframe;

    loaderTimer = setTimeout(() => {
      if (my !== token || loaded) return;
      showError('YouTube থেকে সম্প্রচারটি লোড হতে বেশি সময় নিচ্ছে। আবার চেষ্টা করুন অথবা YouTube-এ সরাসরি দেখুন।');
    }, 16000);
  }

  function mountHls(ch, my, attempt) {
    const HlsLib = window.Hls;
    const video = document.createElement('video');
    video.className = 'media';
    video.controls = true;
    video.playsInline = true;
    video.autoplay = true;
    video.preload = 'auto';
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('aria-label', ch.bn + ' — লাইভ স্ট্রিম');
    player.appendChild(video);
    videoEl = video;

    let finished = false;

    const fail = (message) => {
      if (my !== token || finished) return;
      finished = true;
      showError(message);
    };

    const retry = () => {
      if (my !== token || finished) return;
      finished = true;
      clearTimers();
      if (attempt < 2) {
        showLoader('সংযোগ পুনরায় চেষ্টা করা হচ্ছে…');
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (my === token) startPlayback(attempt + 1);
        }, 1300);
      } else {
        showError('স্ট্রিমটিতে এখন সংযোগ করা যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।');
      }
    };

    video.addEventListener('playing', () => {
      if (my !== token) return;
      clearTimeout(loaderTimer);
      loaderTimer = null;
      loader.hidden = true;
    });

    if (HlsLib && HlsLib.isSupported && HlsLib.isSupported()) {
      const h = new HlsLib({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
        maxBufferLength: 24,
        manifestLoadingTimeOut: 12000,
        manifestLoadingMaxRetry: 1,
        levelLoadingTimeOut: 12000,
        fragLoadingTimeOut: 20000,
      });
      hls = h;
      let mediaRecovered = false;
      let manifestOk = false;

      h.on(HlsLib.Events.MANIFEST_PARSED, () => {
        if (my !== token) return;
        manifestOk = true;
        clearTimeout(loaderTimer);
        loaderTimer = null;
        loader.hidden = true;
        const p = video.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => { toast('ভিডিও চালাতে প্লে বাটনে চাপ দিন'); });
        }
      });

      h.on(HlsLib.Events.ERROR, (_event, data) => {
        if (my !== token || !data || !data.fatal) return;
        if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR && !mediaRecovered) {
          mediaRecovered = true;
          try { h.recoverMediaError(); } catch (_) { retry(); }
          return;
        }
        if (data.type === HlsLib.ErrorTypes.NETWORK_ERROR || data.type === HlsLib.ErrorTypes.MEDIA_ERROR) {
          retry();
          return;
        }
        fail('স্ট্রিমটি এখন পাওয়া যাচ্ছে না। কিছুক্ষণ পর আবার চেষ্টা করুন।');
      });

      h.loadSource(ch.src);
      h.attachMedia(video);

      loaderTimer = setTimeout(() => {
        if (my !== token || manifestOk) return;
        retry();
      }, 16000);
      return;
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = ch.src;
      video.addEventListener('loadedmetadata', () => {
        if (my !== token) return;
        clearTimeout(loaderTimer);
        loaderTimer = null;
        loader.hidden = true;
        const p = video.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      });
      video.addEventListener('error', () => retry());
      loaderTimer = setTimeout(() => {
        if (my !== token) return;
        retry();
      }, 16000);
      return;
    }

    fail('আপনার ব্রাউজারে এই স্ট্রিম চালানোর সুবিধা নেই। অনুগ্রহ করে Chrome বা Samsung Internet ব্যবহার করুন।');
  }

  function startPlayback(attempt = 0) {
    const ch = currentChannel();
    if (!ch) return;

    stopMedia();
    const my = token;

    poster.hidden = true;
    player.classList.add('playing');
    state.playing = true;
    showLoader(attempt > 0 ? 'আবার চেষ্টা করা হচ্ছে…' : 'চ্যানেল লোড হচ্ছে…');

    if (ch.type === 'youtube') {
      mountYouTube(ch, my);
    } else {
      mountHls(ch, my, attempt);
    }
  }

  function selectChannel(id, options = {}) {
    const ch = byId.get(id);
    if (!ch) return;

    const { play = false, updateUrl = true } = options;

    stopMedia();
    state.currentId = id;
    poster.hidden = false;
    player.classList.remove('playing');
    state.playing = false;

    updateInfo(ch);
    syncActive();

    if (updateUrl) setHash(id);
    if (state.cat === 'fav' && !state.favs.has(id)) {
      // keep the current player; just make sure the list reflects favourites
      renderGrid();
    }
    storeSet(STORAGE.last, id);

    if (play) startPlayback(0);
  }

  // ---------- Favourites ----------
  function toggleFavorite(id) {
    const ch = byId.get(id);
    if (!ch) return;
    const isFav = state.favs.has(id);

    if (isFav) {
      state.favs.delete(id);
      toast(ch.bn + ' প্রিয় তালিকা থেকে বাদ দেওয়া হয়েছে');
    } else {
      state.favs.add(id);
      toast(ch.bn + ' প্রিয় তালিকায় যোগ হয়েছে ★');
    }

    storeSet(STORAGE.favs, Array.from(state.favs));
    updateFavCount();
    syncFavButton(ch);
    updateCats();

    if (!normalize(state.query) && state.cat === 'fav') {
      renderGrid();
    } else {
      $$('.ch-item').forEach((btn) => {
        if (btn.dataset.ch === id) btn.classList.toggle('is-fav', state.favs.has(id));
      });
    }
    syncActive();
  }

  // ---------- Sharing ----------
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* fall through */ }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    area.remove();
    return ok;
  }

  async function shareCurrent() {
    const ch = currentChannel();
    if (!ch) return;
    const url = shareUrl(ch.id);
    const data = {
      title: ch.bn + ' LIVE — টিভি ঘর',
      text: ch.bn + ' সরাসরি দেখুন — টিভি ঘর',
      url,
    };

    if (navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const ok = await copyText(url);
    if (ok) {
      toast('লিংক কপি হয়েছে — সবাইকে পাঠিয়ে দিন!');
    } else {
      toast('লিংক কপি করা যায়নি: ' + url);
    }
  }

  // ---------- UI events ----------
  function clearSearchState(focus) {
    state.query = '';
    searchInput.value = '';
    clearSearch.hidden = true;
    if (focus) searchInput.focus();
  }

  function resetToAll() {
    clearSearchState(false);
    state.cat = 'all';
    renderGrid();
    updateCats();
    chGrid.scrollTop = 0;
  }

  function showFavourites() {
    clearSearchState(false);
    state.cat = 'fav';
    renderGrid();
    updateCats();
    chGrid.scrollTop = 0;
    if (window.matchMedia('(max-width: 1020px)').matches) {
      const target = $('#channels');
      if (target) target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function handleChannelClick(event) {
    const btn = event.target.closest('[data-ch]');
    if (!btn) return;
    const id = btn.dataset.ch;
    if (id === state.currentId) {
      if (state.playing) {
        if (!errorEl.hidden) startPlayback(0);
        return;
      }
      selectChannel(id, { play: true, updateUrl: true });
      return;
    }
    selectChannel(id, { play: true, updateUrl: true });
  }

  // Images fall back to the letter underneath if the logo fails.
  [infoLogo, posterLogo].forEach((img) => {
    img.addEventListener('error', () => { img.style.display = 'none'; });
    img.addEventListener('load', () => { img.style.display = ''; });
  });

  chGrid.addEventListener('click', handleChannelClick);
  quickList.addEventListener('click', handleChannelClick);
  poster.addEventListener('click', () => startPlayback(0));
  retryBtn.addEventListener('click', () => startPlayback(0));

  favToggle.addEventListener('click', () => {
    if (state.currentId) toggleFavorite(state.currentId);
  });
  shareChBtn.addEventListener('click', shareCurrent);
  shareBtn.addEventListener('click', shareCurrent);
  favBtn.addEventListener('click', showFavourites);

  catsEl.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-cat]');
    if (!btn) return;
    state.cat = btn.dataset.cat;
    clearSearchState(false);
    renderGrid();
    updateCats();
    chGrid.scrollTop = 0;
  });

  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    clearSearch.hidden = !state.query;
    renderGrid();
    updateCats();
    chGrid.scrollTop = 0;
  });

  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && searchInput.value) {
      event.preventDefault();
      clearSearchState(true);
      renderGrid();
      updateCats();
    }
  });

  clearSearch.addEventListener('click', () => {
    clearSearchState(true);
    renderGrid();
    updateCats();
  });

  emptyReset.addEventListener('click', resetToAll);

  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    const t = event.target;
    const tag = t && t.tagName ? t.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || (t && t.isContentEditable)) return;
    event.preventDefault();
    searchInput.focus();
  });

  window.addEventListener('hashchange', () => {
    const id = getHashId();
    if (id && byId.has(id) && id !== state.currentId) {
      selectChannel(id, { play: false, updateUrl: false });
    }
  });

  window.addEventListener('online', () => {
    if (state.playing && !errorEl.hidden) startPlayback(0);
  });

  // ---------- Init ----------
  function init() {
    // Load valid favourites
    const storedFavs = storeGet(STORAGE.favs, []);
    if (Array.isArray(storedFavs)) {
      storedFavs.forEach((id) => { if (byId.has(id)) state.favs.add(id); });
    }

    const yearEl = $('#year');
    if (yearEl) yearEl.textContent = toBn(new Date().getFullYear());

    renderQuick();
    renderCats();
    renderGrid();
    updateFavCount();

    const hashId = getHashId();
    let initialId = CHANNELS[0].id;
    if (hashId && byId.has(hashId)) {
      initialId = hashId;
    } else {
      const last = storeGet(STORAGE.last, null);
      if (typeof last === 'string' && byId.has(last)) initialId = last;
    }

    selectChannel(initialId, { play: false, updateUrl: true });
    renderQuick();
    renderGrid();
    syncActive();

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      });
    }
  }

  init();
})();
