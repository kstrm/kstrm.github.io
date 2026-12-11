// Small helpers: phone menu, background video, news filters.
document.documentElement.classList.add('js');

(function () {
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

  // YouTube background: uses the IFrame API so it can start at a set time
  // and jump back to that time when the video ends.
  var player = null;
  // Size the video to fill the header box (like a photo set to "cover"),
  // and slide it so the chosen part (data-focus, 0 = top, 100 = bottom) stays in view.
  function fitYT() {
    var f = yt && yt.querySelector('iframe');
    if (!f) return;
    var parts = (yt.getAttribute('data-shape') || '16:9').split(':');
    var a = parseFloat(parts[0]) / parseFloat(parts[1]) || 16 / 9;
    var focus = parseFloat(yt.getAttribute('data-focus') || '50') / 100;
    var W = yt.clientWidth, H = yt.clientHeight;
    var w = Math.max(W, H * a), h = w / a;
    f.style.width = w + 'px';
    f.style.height = h + 'px';
    f.style.left = ((W - w) / 2) + 'px';
    f.style.top = ((H - h) * focus) + 'px';
  }
  window.addEventListener('resize', fitYT);
  function startYT() {
    var id = yt.getAttribute('data-youtube');
    var start = parseInt(yt.getAttribute('data-start') || '0', 10) || 0;
    var holder = document.createElement('div');
    yt.appendChild(holder);
    function make() {
      player = new YT.Player(holder, {
        videoId: id,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { autoplay: 1, mute: 1, controls: 0, playsinline: 1, rel: 0, modestbranding: 1,
                      disablekb: 1, iv_load_policy: 3, start: start, fs: 0 },
        events: {
          onReady: function (e) { e.target.mute(); e.target.seekTo(start, true); e.target.playVideo(); },
          onStateChange: function (e) {
            if (e.data === YT.PlayerState.PLAYING) { var f = yt.querySelector('iframe'); if (f) f.classList.add('ready'); }
            if (e.data === YT.PlayerState.ENDED) { e.target.seekTo(start, true); e.target.playVideo(); }
          }
        }
      });
      var f = yt.querySelector('iframe');
      if (f) { f.tabIndex = -1; f.title = 'Background video'; }
      fitYT();
    }
    if (window.YT && window.YT.Player) { make(); return; }
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () { if (prev) prev(); make(); };
    if (!document.getElementById('yt-api')) {
      var tag = document.createElement('script');
      tag.id = 'yt-api';
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }

  if (yt && !reduce && !saveData) {
    startYT();
    if (pauseBtn) {
      pauseBtn.hidden = false;
      pauseBtn.addEventListener('click', function () {
        if (!player || !player.getPlayerState) return;
        if (player.getPlayerState() === YT.PlayerState.PLAYING) { player.pauseVideo(); pauseBtn.textContent = 'Play'; }
        else { player.playVideo(); pauseBtn.textContent = 'Pause'; }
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
