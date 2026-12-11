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

  function startYT() {
    var id = yt.getAttribute('data-youtube');
    var f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + id +
      '?autoplay=1&mute=1&loop=1&playlist=' + id +
      '&controls=0&playsinline=1&rel=0&modestbranding=1&disablekb=1&iv_load_policy=3';
    f.title = 'Background video';
    f.allow = 'autoplay; encrypted-media; picture-in-picture';
    f.tabIndex = -1;
    f.addEventListener('load', function () { setTimeout(function () { f.classList.add('ready'); }, 1200); });
    yt.appendChild(f);
  }

  if (yt && !reduce && !saveData) {
    startYT();
    if (pauseBtn) {
      pauseBtn.hidden = false;
      pauseBtn.addEventListener('click', function () {
        if (yt.firstChild) { yt.innerHTML = ''; pauseBtn.textContent = 'Play'; }
        else { startYT(); pauseBtn.textContent = 'Pause'; }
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
