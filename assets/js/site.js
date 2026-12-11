// Small helpers: phone menu, background video, news filters.
document.documentElement.classList.add('js');

(function () {
  // Links that leave this website open in a new tab (applies to every page and post automatically).
  // Links within the site, and email links, open as usual.
  var separate = (document.body.getAttribute('data-separate-sites') || '').split(',').filter(Boolean);
  document.querySelectorAll('a[href]').forEach(function (a) {
    if (!/^https?:/i.test(a.href)) return;
    var otherSite = separate.some(function (p) { return a.pathname.indexOf(p) === 0; });
    if (a.hostname === location.hostname && !otherSite) return;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  });

  // Phone menu
  var btn = document.querySelector('.menu-toggle');
  var nav = document.getElementById('site-nav');
  if (btn && nav) {
    btn.addEventListener('click', function () {
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!open));
      nav.classList.toggle('open', !open);
    });
  }

  // Hero background video
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var saveData = navigator.connection && navigator.connection.saveData;
  var pauseBtn = document.querySelector('.hero .pause, .hero-overlay .pause');
  var video = document.querySelector('.hero-video');
  var yt = document.querySelector('.hero-yt');

  if (video) {
    if (reduce) { video.removeAttribute('autoplay'); video.pause(); }
    if (pauseBtn) {
      pauseBtn.hidden = false;
      pauseBtn.addEventListener('click', function () {
        if (video.paused) { video.play(); pauseBtn.textContent = 'Pause'; }
        else { video.pause(); pauseBtn.textContent = 'Play'; }
      });
    }
  }

  // YouTube background: plays the list in _data/home.yml one after another.
  var player = null, list = [], idx = 0, timer = null, paused = false;
  var cap = document.querySelector('.hero-caption');
  var watch = document.querySelector('.hero-watch');
  try { list = JSON.parse((document.getElementById('hero-videos') || {}).textContent || '[]'); } catch (e) { list = []; }

  // Size the video to fill the header box (like a photo set to "cover"),
  // and slide it so the chosen part (focus: 0 = top, 100 = bottom) stays in view.
  function fitYT() {
    var f = yt && yt.querySelector('iframe');
    var v = list[idx];
    if (!f || !v) return;
    var parts = String(v.shape || '16:9').split(':');
    var a = parseFloat(parts[0]) / parseFloat(parts[1]) || 16 / 9;
    var focus = (v.focus === undefined ? 50 : parseFloat(v.focus)) / 100;
    var W = yt.clientWidth, H = yt.clientHeight;
    var w = Math.max(W, H * a), h = w / a;
    f.style.width = w + 'px';
    f.style.height = h + 'px';
    f.style.left = ((W - w) / 2) + 'px';
    f.style.top = ((H - h) * focus) + 'px';
  }
  window.addEventListener('resize', fitYT);

  function label(v) {
    if (cap) cap.textContent = 'Now playing: ' + (v.caption || '');
    if (watch) watch.href = 'https://www.youtube.com/watch?v=' + v.youtube + (v.start ? '&t=' + v.start + 's' : '');
  }
  function opts(v) {
    var o = { videoId: v.youtube, startSeconds: v.start || 0 };
    if (v.seconds) o.endSeconds = (v.start || 0) + v.seconds;
    return o;
  }
  function next() {
    if (!player) return;
    idx = (idx + 1) % list.length;
    var v = list[idx];
    var f = yt.querySelector('iframe');
    if (f) f.classList.remove('ready');
    label(v);
    fitYT();
    player.loadVideoById(opts(v));
  }

  function startYT() {
    var holder = document.createElement('div');
    yt.appendChild(holder);
    var v = list[0];
    label(v);
    function make() {
      player = new YT.Player(holder, {
        videoId: v.youtube,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { autoplay: 1, mute: 1, controls: 0, playsinline: 1, rel: 0, modestbranding: 1,
                      disablekb: 1, iv_load_policy: 3, fs: 0, start: v.start || 0 },
        events: {
          onReady: function (e) { e.target.mute(); e.target.loadVideoById(opts(v)); },
          onStateChange: function (e) {
            var f = yt.querySelector('iframe');
            if (e.data === YT.PlayerState.PLAYING && f) f.classList.add('ready');
            if (e.data === YT.PlayerState.ENDED && !paused) {
              if (list.length > 1) next();
              else { e.target.loadVideoById(opts(list[0])); }
            }
          },
          onError: function () { if (list.length > 1) next(); }
        }
      });
      var f = yt.querySelector('iframe');
      if (f) { f.tabIndex = -1; f.title = 'Background video'; }
      fitYT();
    }
    if (window.YT && window.YT.Player) { make(); return; }
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () { if (prev) prev(); make(); };
    var tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  }

  if (yt && list.length && !reduce && !saveData) {
    startYT();
    if (pauseBtn) {
      pauseBtn.hidden = false;
      pauseBtn.addEventListener('click', function () {
        if (!player || !player.getPlayerState) return;
        if (!paused) { paused = true; player.pauseVideo(); pauseBtn.textContent = 'Play'; }
        else { paused = false; player.playVideo(); pauseBtn.textContent = 'Pause'; }
      });
    }
  }

  // News page filters
  var filters = document.querySelectorAll('.filters button');
  if (filters.length) {
    filters.forEach(function (b) {
      b.addEventListener('click', function () {
        var tag = b.getAttribute('data-filter');
        filters.forEach(function (x) { x.classList.toggle('on', x === b); });
        document.querySelectorAll('.news-year').forEach(function (sec) {
          var any = false;
          sec.querySelectorAll('.news-row').forEach(function (row) {
            var show = !tag || (' ' + row.getAttribute('data-tags') + ' ').indexOf(' ' + tag + ' ') > -1;
            row.hidden = !show;
            if (show) any = true;
          });
          sec.hidden = !any;
        });
      });
    });
  }
})();
