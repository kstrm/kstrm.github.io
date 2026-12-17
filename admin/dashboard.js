/* Site dashboard: add and edit news posts and publications.
   Everything is saved straight to the GitHub repository with the GitHub API,
   using a token that is kept only in this browser. GitHub Pages then rebuilds
   the site (about a minute). No server is involved. */
(function () {
  'use strict';

  var OWNER = 'kstrm';
  var REPO = 'kstrm.github.io';
  var BRANCH = 'master';
  var API = 'https://api.github.com';
  var PUBS_FILE = '_data/publications.yml';
  var PEOPLE_FILE = '_data/people.yml';
  var PERSON_MAX_SIDE = 1000;
  var CATEGORIES = ['News', 'People', 'Papers', 'Research', 'Outreach', 'Presentations', 'Video', 'Data', 'Experiments'];
  var LINK_LABELS = ['DOI', 'Data', 'Code', 'Data & Code', 'PDF', 'Video', 'Website'];
  var TOKEN_KEY = 'fsd-dashboard-token';
  var MAX_SIDE = 1600;

  var $ = function (id) { return document.getElementById(id); };
  var token = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '';
  var postFiles = null;       // [{name, path, sha}] from _posts
  var pubsText = null;        // raw publications.yml
  var pending = {};           // new photos: path -> {blob, url}
  var editingPost = null;     // {path} when editing an existing post
  var editingPaper = null;    // index of block when editing an existing paper
  var cover = '';             // chosen cover image path
  var paperImg = null;        // {path, blob?, url} picture for the newest-paper box

  // ------------------------------------------------------------ helpers
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function q(s) { return JSON.stringify(String(s)); } // YAML double-quoted string
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  // Dates and times on the site are in Blacksburg time, whatever computer is used
  function nyParts(d) {
    var o = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d || new Date()).forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  function todayStr() { var o = nyParts(); return o.year + '-' + o.month + '-' + o.day; }
  function slugify(s) {
    return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
      .split('-').slice(0, 10).join('-').slice(0, 70).replace(/-+$/, '') || 'post';
  }
  function b64FromText(t) {
    var bytes = new TextEncoder().encode(t), s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64FromBlob(blob) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(',')[1]); };
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
  }
  function toast(html, isErr) {
    var t = $('toast');
    t.className = 'toast' + (isErr ? ' err' : '');
    t.innerHTML = html + '<button class="x" aria-label="Close">×</button>';
    t.hidden = false;
    t.querySelector('.x').onclick = function () { t.hidden = true; };
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function busy(msg) { $('busy-msg').textContent = msg || ''; $('busy').hidden = !msg; }

  // ------------------------------------------------------------ GitHub API
  function gh(path, opts) {
    opts = opts || {};
    var headers = { 'Authorization': 'Bearer ' + token, 'Accept': opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store' })
      .then(function (r) {
        if (opts.allow404 && r.status === 404) return null;
        if (!r.ok) {
          return r.text().then(function (t) {
            var m = t; try { m = JSON.parse(t).message; } catch (e) {}
            var err = new Error(r.status === 401 ? 'GitHub did not accept the token (it may have expired). Sign out and connect again.' : 'GitHub said: ' + m + ' (' + r.status + ')');
            err.status = r.status; throw err;
          });
        }
        return opts.raw ? r.text() : (r.status === 204 ? null : r.json());
      });
  }
  var R = '/repos/' + OWNER + '/' + REPO;
  function readFile(path) { return gh(R + '/contents/' + encodeURI(path) + '?ref=' + BRANCH, { raw: true }); }
  function listDir(path) { return gh(R + '/contents/' + encodeURI(path) + '?ref=' + BRANCH, { allow404: true }).then(function (x) { return x || []; }); }

  // Save several files in one commit. files: [{path, text}|{path, blob}|{path, remove:true}]
  function commit(message, files, attempt) {
    attempt = attempt || 1;
    var head;
    return gh(R + '/git/ref/heads/' + BRANCH).then(function (ref) {
      head = ref.object.sha;
      return gh(R + '/git/commits/' + head);
    }).then(function (c) {
      return Promise.all(files.map(function (f) {
        if (f.remove) return Promise.resolve({ path: f.path, mode: '100644', type: 'blob', sha: null });
        var content = f.blob ? b64FromBlob(f.blob) : Promise.resolve(b64FromText(f.text));
        return content.then(function (b64) {
          return gh(R + '/git/blobs', { method: 'POST', body: { content: b64, encoding: 'base64' } });
        }).then(function (b) { return { path: f.path, mode: '100644', type: 'blob', sha: b.sha }; });
      })).then(function (tree) {
        return gh(R + '/git/trees', { method: 'POST', body: { base_tree: c.tree.sha, tree: tree } });
      });
    }).then(function (t) {
      return gh(R + '/git/commits', { method: 'POST', body: { message: message, tree: t.sha, parents: [head] } });
    }).then(function (nc) {
      return gh(R + '/git/refs/heads/' + BRANCH, { method: 'PATCH', body: { sha: nc.sha } }).then(function () { return nc; });
    }).catch(function (e) {
      if (attempt < 3 && (e.status === 409 || e.status === 422)) return commit(message, files, attempt + 1);
      throw e;
    });
  }

  // Wait for GitHub Pages to publish a page that contains some text
  function whenLive(url, text, cb) {
    var tries = 0;
    (function check() {
      tries++;
      fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 'v=' + Date.now(), { cache: 'no-store' }).then(function (r) {
        return r.ok ? r.text() : '';
      }).then(function (html) {
        var plain = new DOMParser().parseFromString(html, 'text/html').body.textContent || '';
        if (html && (!text || plain.indexOf(text) >= 0)) return cb(true);
        if (tries < 30) setTimeout(check, 10000); else cb(false);
      }).catch(function () { if (tries < 30) setTimeout(check, 10000); else cb(false); });
    })();
  }
  function liveToast(what, url, text) {
    var id = 'live-' + Date.now();
    toast('<b>Saved.</b> ' + what + ' The site is rebuilding: <span id="' + id + '">usually live in about a minute…</span>');
    whenLive(url, text, function (ok) {
      var el = $(id);
      if (el) el.innerHTML = ok ? 'it is live now. <a href="' + esc(url) + '" target="_blank">View it ↗</a>' : 'it is taking a while. <a href="https://github.com/' + OWNER + '/' + REPO + '/actions" target="_blank">Check the build on GitHub ↗</a>';
    });
  }

  // ------------------------------------------------------------ connect
  function showWho(login) {
    $('who').innerHTML = '<a href="/" target="_blank">View site ↗</a><span>Signed in as ' + esc(login) + '</span><button id="signout">Sign out</button>';
    $('signout').onclick = function () {
      localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); token = ''; location.reload();
    };
  }
  function start() {
    $('token-link').href = 'https://github.com/settings/personal-access-tokens/new?name=' + encodeURIComponent('Website dashboard') +
      '&description=' + encodeURIComponent('Lets the dashboard on kstrm.github.io/admin save posts and papers') +
      '&target_name=' + OWNER + '&expires_in=366&contents=write';
    if (!token) return show('connect');
    busy('Connecting…');
    Promise.all([gh('/user'), gh(R)]).then(function (r) {
      busy();
      if (!r[1].permissions || !r[1].permissions.push) throw new Error('This token can read the repository but not save to it. Give it "Contents: Read and write".');
      showWho(r[0].login);
      $('tabs').hidden = false;
      var h = location.hash.slice(1);
      show(['post', 'paper', 'posts', 'papers', 'people'].indexOf(h) >= 0 ? h : 'post');
    }).catch(function (e) {
      busy(); show('connect'); toast(esc(e.message), true);
    });
  }
  $('connect').onclick = function () {
    var t = $('token').value.trim();
    if (!t) return;
    token = t;
    (($('remember').checked) ? localStorage : sessionStorage).setItem(TOKEN_KEY, t);
    $('toast').hidden = true;
    start();
  };

  // ------------------------------------------------------------ tabs
  function show(name) {
    if (!token) name = 'connect';
    if (name === 'person' && !people) name = 'people';
    ['connect', 'post', 'paper', 'posts', 'papers', 'people', 'person'].forEach(function (v) { $('view-' + v).hidden = v !== name; });
    var tab = name === 'person' ? 'people' : name;
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    if (name !== 'connect' && name !== 'person' && location.hash.slice(1) !== name) history.replaceState(null, '', '#' + name);
    if (name === 'posts') loadPosts();
    if (name === 'papers') loadPapers();
    if (name === 'post') loadPostNames();
    if (name === 'people') loadPeople();
  }
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.onclick = function () { $('toast').hidden = true; show(b.dataset.tab); };
  });

  // ------------------------------------------------------------ posts: front matter
  function parseFront(text) {
    var m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!m) return { data: {}, extra: [], body: text };
    var data = {}, extra = [];
    m[1].split(/\r?\n/).forEach(function (line) {
      var kv = line.match(/^([A-Za-z_]+):\s*(.*)$/);
      if (!kv || ['title', 'date', 'categories', 'tags', 'status', 'image', 'video', 'excerpt', 'hide_from_feed'].indexOf(kv[1]) < 0) { extra.push(line); return; }
      var v = kv[2].trim();
      if (/^["\[]/.test(v)) { try { v = JSON.parse(v); } catch (e) { v = v.replace(/^"|"$/g, ''); } }
      else if (/^'.*'$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'");
      data[kv[1]] = v;
    });
    return { data: data, extra: extra, body: m[2].replace(/^\r?\n/, '') };
  }
  function buildPost(d, extra, body) {
    var L = ['---', 'title: ' + q(d.title), 'date: ' + d.date];
    var list = function (a) { return '[' + a.map(q).join(', ') + ']'; };
    if (d.categories.length) L.push('categories: ' + list(d.categories));
    if (d.tags.length) L.push('tags: ' + list(d.tags));
    if (d.status) L.push('status: ' + d.status);
    if (d.image) L.push('image: ' + d.image);
    if (d.video) L.push('video: ' + q(d.video));
    if (d.excerpt) L.push('excerpt: ' + q(d.excerpt));
    if (d.hide) L.push('hide_from_feed: true');
    (extra || []).forEach(function (l) { if (l.trim()) L.push(l); });
    L.push('---', '', '');
    return L.join('\n') + body.replace(/\s+$/, '') + '\n';
  }

  // ------------------------------------------------------------ post form
  var catBox = $('p-cats');
  CATEGORIES.forEach(function (c) {
    var l = document.createElement('label');
    l.innerHTML = '<input type="checkbox" value="' + c + '"> ' + c;
    catBox.appendChild(l);
  });
  function getCats() { return [].slice.call(catBox.querySelectorAll('input:checked')).map(function (i) { return i.value; }); }
  function setCats(list) {
    catBox.querySelectorAll('input').forEach(function (i) { i.checked = list.indexOf(i.value) >= 0; });
    list.forEach(function (c) { // keep categories that are not in the standard list
      if (CATEGORIES.indexOf(c) < 0 && !catBox.querySelector('input[value="' + CSS.escape(c) + '"]')) {
        var l = document.createElement('label'); l.className = 'custom';
        l.innerHTML = '<input type="checkbox" value="' + esc(c) + '" checked> ' + esc(c);
        catBox.appendChild(l);
      }
    });
  }

  function postFileName() {
    if (editingPost) return editingPost.path.split('/').pop();
    var base = ($('p-date').value || todayStr()) + '-' + slugify($('p-title').value || 'new-post');
    var name = base + '.md', n = 2;
    var names = (postFiles || []).map(function (f) { return f.name; });
    while (names.indexOf(name) >= 0) name = base + '-' + (n++) + '.md';
    return name;
  }
  function postUrl(name) {
    var m = name.match(/^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/);
    return m ? '/' + m[1] + '/' + m[2] + '/' + m[3] + '/' + m[4] + '/' : '/';
  }

  function resetPost() {
    editingPost = null; pending = {}; cover = '';
    $('post-form').reset();
    catBox.querySelectorAll('label.custom').forEach(function (l) { l.remove(); });
    setCats(['News']);
    $('p-date').value = todayStr();
    $('p-date').disabled = false;
    $('post-heading').textContent = 'New news post';
    $('post-save').textContent = 'Publish post';
    $('post-delete').hidden = true;
    $('p-active').disabled = true;
    postExtra = [];
    refreshPost();
  }
  var postExtra = [];
  $('post-reset').onclick = function () {
    if (!$('p-title').value && !$('p-body').value) return resetPost();
    if (confirm('Clear this form? Anything not published is lost.')) resetPost();
  };
  $('p-project').onchange = function () { $('p-active').disabled = !this.checked; if (!this.checked) $('p-active').checked = false; };

  function loadPostNames() {
    if (postFiles) return Promise.resolve(postFiles);
    return listDir('_posts').then(function (l) {
      postFiles = l.filter(function (f) { return /\.md$|\.markdown$|\.html$/.test(f.name); }).sort(function (a, b) { return a.name < b.name ? 1 : -1; });
      refreshPost();
      return postFiles;
    });
  }

  // Images used in the text (for the cover picker)
  function imagesInBody() {
    var out = [], re = /!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g, m, body = $('p-body').value;
    while ((m = re.exec(body))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
    return out;
  }
  function imgSrc(p) { return pending[p] ? pending[p].url : p; }
  function refreshCovers() {
    var imgs = imagesInBody();
    if (cover && imgs.indexOf(cover) < 0 && !(editingPost && editingPost.origCover === cover)) cover = '';
    if (!cover && imgs.length && !(editingPost && editingPost.noCover)) cover = imgs[0];
    var all = imgs.slice();
    if (cover && all.indexOf(cover) < 0) all.unshift(cover);
    var box = $('p-covers');
    if (!all.length) { box.innerHTML = '<p class="muted small">Add a photo and it shows up here.</p>'; return; }
    box.innerHTML = '<label title="No cover picture"><input type="radio" name="cover" value=""' + (cover ? '' : ' checked') + '><span class="none">None</span></label>' +
      all.map(function (p) {
        return '<label title="' + esc(p) + '"><input type="radio" name="cover" value="' + esc(p) + '"' + (p === cover ? ' checked' : '') + '><img src="' + esc(imgSrc(p)) + '" alt="">' + (pending[p] ? '<span class="new">new</span>' : '') + '</label>';
      }).join('');
    box.querySelectorAll('input').forEach(function (i) {
      i.onchange = function () { cover = i.value; if (editingPost) editingPost.noCover = !cover; };
    });
  }

  function refreshPost() {
    var title = $('p-title').value;
    $('pv-title').textContent = title || 'Title';
    $('pv-body').innerHTML = renderMarkdown($('p-body').value);
    var name = postFileName();
    $('p-url').textContent = location.host + postUrl(name);
    refreshCovers();
    var d = $('p-date').value;
    $('p-date').setCustomValidity(d > todayStr() ? 'Posts dated in the future do not show up until the site rebuilds after that date.' : '');
  }
  ['p-title', 'p-body', 'p-date'].forEach(function (id) { $(id).addEventListener('input', refreshPost); });

  // ---- text toolbar
  var body = $('p-body');
  function insertAtCursor(text, selectFrom, selectTo) {
    body.focus();
    var s = body.selectionStart, e = body.selectionEnd;
    body.setRangeText(text, s, e, 'end');
    if (selectFrom != null) body.setSelectionRange(s + selectFrom, s + selectTo);
    refreshPost();
  }
  function blockInsert(text) { // put on its own paragraph
    var s = body.selectionStart, before = body.value.slice(0, s), after = body.value.slice(body.selectionEnd);
    var pre = !before ? '' : /\n\n$/.test(before) ? '' : /\n$/.test(before) ? '\n' : '\n\n';
    var post = /^\n\n/.test(after) ? '' : /^\n/.test(after) ? '\n' : '\n\n';
    insertAtCursor(pre + text + post);
  }
  document.querySelectorAll('[data-md]').forEach(function (b) {
    b.onclick = function () {
      var s = body.selectionStart, e = body.selectionEnd, sel = body.value.slice(s, e);
      var kind = b.dataset.md;
      if (kind === 'bold') insertAtCursor('**' + (sel || 'bold text') + '**', 2, 2 + (sel || 'bold text').length);
      if (kind === 'italic') insertAtCursor('*' + (sel || 'italic text') + '*', 1, 1 + (sel || 'italic text').length);
      if (kind === 'heading') blockInsert('## ' + (sel || 'Heading'));
      if (kind === 'list') blockInsert((sel || 'First item\nSecond item').split('\n').map(function (l) { return '- ' + l.replace(/^[-*]\s+/, ''); }).join('\n'));
      if (kind === 'link') {
        var url = prompt('Link address (https://…)');
        if (!url) return;
        if (!/^(https?:|mailto:|\/)/.test(url)) url = 'https://' + url;
        body.setSelectionRange(s, e);
        insertAtCursor('[' + (sel || 'link text') + '](' + url + ')', 1, 1 + (sel || 'link text').length);
      }
    };
  });

  // ---- video
  function parseVideo(url) {
    url = String(url || '').trim();
    var m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (m) return { kind: 'youtube', id: m[1], url: 'https://www.youtube.com/watch?v=' + m[1] };
    m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (m) return { kind: 'vimeo', id: m[1], url: 'https://vimeo.com/' + m[1] };
    return null;
  }
  $('add-video').onclick = function () {
    var url = prompt('Paste a YouTube or Vimeo link');
    if (!url) return;
    var v = parseVideo(url);
    if (!v) return alert('That does not look like a YouTube or Vimeo link.');
    blockInsert('{% include ' + v.kind + '.html id="' + v.id + '" %}');
    if (!$('p-video').value) $('p-video').value = v.url;
  };

  // ---- photos
  $('add-photos').onclick = function () { $('photo-input').click(); };
  $('photo-input').onchange = function () {
    var files = [].slice.call(this.files);
    this.value = '';
    if (!files.length) return;
    var pos = body.selectionStart;
    busy('Preparing photos…');
    var d = new Date(), folder = 'assets/images/' + d.getFullYear() + '/' + pad(d.getMonth() + 1);
    listDir(folder).then(function (existing) {
      var taken = existing.map(function (f) { return f.name.toLowerCase(); }).concat(Object.keys(pending).map(function (p) { return p.split('/').pop().toLowerCase(); }));
      return files.reduce(function (chain, file) {
        return chain.then(function (lines) {
          return shrink(file).then(function (out) {
            var base = slugify(file.name.replace(/\.[^.]+$/, '')).slice(0, 50) || 'photo';
            var name = base + out.ext, n = 2;
            while (taken.indexOf(name) >= 0) name = base + '-' + (n++) + out.ext;
            taken.push(name);
            var path = '/' + folder + '/' + name;
            pending[path] = { blob: out.blob, url: URL.createObjectURL(out.blob) };
            lines.push('![](' + path + ')');
            return lines;
          }).catch(function () {
            alert('Could not read "' + file.name + '". If it is an iPhone HEIC photo, export it as JPEG first.');
            return lines;
          });
        });
      }, Promise.resolve([]));
    }).then(function (lines) {
      busy();
      if (!lines.length) return;
      body.focus(); body.setSelectionRange(pos, pos);
      blockInsert(lines.join('\n\n'));
    }).catch(function (e) { busy(); toast(esc(e.message), true); });
  };
  // Resize to at most 1600 px on the long side, like the rest of the site
  function shrink(file, maxSide) {
    maxSide = maxSide || MAX_SIDE;
    if (/gif|svg/.test(file.type)) return Promise.resolve({ blob: file, ext: file.type.indexOf('svg') >= 0 ? '.svg' : '.gif' });
    return new Promise(function (res, rej) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, maxSide / Math.max(w, h));
        var png = file.type === 'image/png';
        if (k === 1 && (file.type === 'image/jpeg' || png) && file.size < 600000) { URL.revokeObjectURL(u); return res({ blob: file, ext: png ? '.png' : '.jpg' }); }
        var c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        c.toBlob(function (b) { b ? res({ blob: b, ext: '.jpg' }) : rej(new Error('resize failed')); }, 'image/jpeg', 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(u); rej(new Error('unreadable')); };
      img.src = u;
    });
  }

  // ---- save post
  $('post-form').onsubmit = function (ev) {
    ev.preventDefault();
    var title = $('p-title').value.trim();
    if (!title) return;
    var date = $('p-date').value || todayStr();
    var time = '12:00:00';
    if (date === todayStr()) { var n = nyParts(new Date(Date.now() - 5 * 60000)); time = (n.year + '-' + n.month + '-' + n.day === date) ? n.hour + ':' + n.minute + ':' + n.second : '00:00:01'; }
    if (editingPost && editingPost.date && editingPost.date.slice(0, 10) === date) time = editingPost.date.slice(11) || time;
    var isProject = $('p-project').checked;
    var tags = (editingPost ? editingPost.tags : []).filter(function (t) { return t !== 'Project'; });
    if (isProject) tags.unshift('Project');
    var v = parseVideo($('p-video').value);
    var data = {
      title: title, date: date + ' ' + time, categories: getCats(), tags: tags,
      status: isProject && $('p-active').checked ? 'Active' : (isProject || !editingPost ? '' : editingPost.status || ''),
      image: cover, video: v ? v.url : $('p-video').value.trim(), excerpt: $('p-excerpt').value.trim().replace(/\s+/g, ' '), hide: $('p-hide').checked
    };
    var text = $('p-body').value;
    var name = postFileName(), path = '_posts/' + name;
    var files = [{ path: path, text: buildPost(data, postExtra, text) }];
    Object.keys(pending).forEach(function (p) {
      if (text.indexOf(p) >= 0 || cover === p) files.push({ path: p.slice(1), blob: pending[p].blob });
    });
    var wasEdit = !!editingPost;
    busy(files.length > 1 ? 'Uploading ' + (files.length - 1) + ' photo' + (files.length > 2 ? 's' : '') + ' and saving…' : 'Saving…');
    commit((wasEdit ? 'Update post: ' : 'New post: ') + title, files).then(function () {
      busy();
      postFiles = null;
      var url = location.origin + postUrl(name);
      resetPost();
      loadPostNames();
      liveToast(wasEdit ? 'Your changes to “' + esc(title) + '” are saved.' : '“' + esc(title) + '” is published.', url, wasEdit ? null : title);
    }).catch(function (e) { busy(); toast(esc(e.message), true); });
  };

  // ---- edit / delete existing post
  function editPost(path) {
    busy('Opening post…');
    readFile(path).then(function (text) {
      busy();
      resetPost();
      var p = parseFront(text), d = p.data;
      editingPost = { path: path, date: String(d.date || ''), tags: d.tags || [], status: d.status, origCover: d.image || '', noCover: !d.image };
      postExtra = p.extra;
      $('p-title').value = d.title || '';
      $('p-date').value = path.split('/').pop().slice(0, 10);
      $('p-date').disabled = true; // the date is part of the address; keep links working
      setCats(Array.isArray(d.categories) ? d.categories : d.categories ? [d.categories] : []);
      var tags = Array.isArray(d.tags) ? d.tags : [];
      editingPost.tags = tags;
      $('p-project').checked = tags.indexOf('Project') >= 0;
      $('p-active').disabled = !$('p-project').checked;
      $('p-active').checked = String(d.status || '').toLowerCase() === 'active';
      $('p-video').value = d.video || '';
      $('p-excerpt').value = d.excerpt || '';
      $('p-hide').checked = String(d.hide_from_feed) === 'true';
      $('p-body').value = p.body;
      cover = d.image || '';
      $('post-heading').textContent = 'Edit post';
      $('post-save').textContent = 'Save changes';
      $('post-delete').hidden = false;
      if (d.excerpt) $('post-form').querySelector('details').open = true;
      refreshPost();
      show('post');
    }).catch(function (e) { busy(); toast(esc(e.message), true); });
  }
  $('post-delete').onclick = function () {
    if (!editingPost) return;
    var title = $('p-title').value;
    if (!confirm('Delete “' + title + '” from the website? (It can be brought back from the GitHub history.)')) return;
    busy('Deleting…');
    commit('Delete post: ' + title, [{ path: editingPost.path, remove: true }]).then(function () {
      busy(); postFiles = null; resetPost(); show('posts');
      toast('<b>Deleted</b> “' + esc(title) + '”. The site updates in about a minute.');
    }).catch(function (e) { busy(); toast(esc(e.message), true); });
  };

  // ---- posts list
  function prettyName(name) {
    return name.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.\w+$/, '').replace(/-/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); });
  }
  function loadPosts() {
    postFiles = null;
    $('posts-list').innerHTML = '<li class="muted">Loading…</li>';
    loadPostNames().then(drawPosts).catch(function (e) { toast(esc(e.message), true); });
  }
  function drawPosts() {
    var f = $('posts-filter').value.toLowerCase();
    var rows = (postFiles || []).filter(function (p) { return !f || p.name.replace(/-/g, ' ').toLowerCase().indexOf(f) >= 0; });
    $('posts-list').innerHTML = rows.length ? rows.map(function (p) {
      return '<li><span class="date">' + p.name.slice(0, 10) + '</span><span class="what">' + esc(prettyName(p.name)) + '</span><span class="acts">' +
        '<a href="' + postUrl(p.name) + '" target="_blank">View</a><button data-edit="' + esc(p.path) + '">Edit</button></span></li>';
    }).join('') : '<li class="muted">No posts found.</li>';
    $('posts-list').querySelectorAll('[data-edit]').forEach(function (b) { b.onclick = function () { editPost(b.dataset.edit); }; });
  }
  $('posts-filter').oninput = drawPosts;

  // ------------------------------------------------------------ publications
  function splitPubs(text) {
    var lines = text.split('\n'), head = [], blocks = [], cur = null;
    lines.forEach(function (l) {
      if (/^- /.test(l)) { cur = [l]; blocks.push(cur); }
      else if (cur) cur.push(l);
      else head.push(l);
    });
    return { head: head, blocks: blocks.map(function (b) { while (b.length && !b[b.length - 1].trim()) b.pop(); return b; }) };
  }
  function joinPubs(parts) {
    var head = parts.head.slice();
    while (head.length && !head[head.length - 1].trim()) head.pop();
    return head.join('\n') + '\n\n' + parts.blocks.map(function (b) { return b.join('\n'); }).join('\n\n') + '\n';
  }
  function val(v) {
    v = v.trim();
    if (/^"/.test(v)) { try { return JSON.parse(v); } catch (e) { return v.replace(/^"|"$/g, ''); } }
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    return v;
  }
  function parsePub(block) {
    var p = { links: [] }, link = null;
    block.forEach(function (l) {
      var m;
      if ((m = l.match(/^-\s+(\w+):\s*(.*)$/)) || (m = l.match(/^  (\w+):\s*(.*)$/))) { if (m[1] !== 'links') p[m[1]] = val(m[2]); }
      else if ((m = l.match(/^\s+-\s+label:\s*(.*)$/))) { link = { label: val(m[1]), url: '' }; p.links.push(link); }
      else if ((m = l.match(/^\s+url:\s*(.*)$/)) && link) link.url = val(m[1]);
    });
    return p;
  }
  function buildPub(p) {
    var L = ['- year: ' + p.year, '  title: ' + q(p.title), '  authors: ' + q(p.authors), '  journal: ' + q(p.journal)];
    if (p.details) L.push('  details: ' + q(p.details));
    if (p.image) L.push('  image: ' + p.image);
    if (p.links.length) {
      L.push('  links:');
      p.links.forEach(function (k) { L.push('    - label: ' + q(k.label), '      url: ' + q(k.url)); });
    }
    return L;
  }

  // ---- paper form
  function addLinkRow(label, url) {
    var row = document.createElement('div');
    row.className = 'link-row';
    row.innerHTML = '<input class="lbl" list="link-labels" placeholder="Label" value="' + esc(label || '') + '"><input class="url" placeholder="https://…" value="' + esc(url || '') + '"><button type="button" title="Remove">×</button>';
    row.querySelector('button').onclick = function () { row.remove(); refreshPaper(); };
    row.addEventListener('input', refreshPaper);
    $('b-links').appendChild(row);
    refreshPaper();
  }
  var dl = document.createElement('datalist'); dl.id = 'link-labels';
  dl.innerHTML = LINK_LABELS.map(function (l) { return '<option value="' + esc(l) + '">'; }).join('');
  document.body.appendChild(dl);
  $('b-addlink').onclick = function () { addLinkRow('', ''); $('b-links').lastChild.querySelector('input').focus(); };

  function readPaper() {
    var links = [].slice.call($('b-links').children).map(function (r) {
      return { label: r.querySelector('.lbl').value.trim(), url: r.querySelector('.url').value.trim() };
    }).filter(function (k) { return k.label && k.url; });
    // The data and code boxes become buttons right after the DOI
    var data = normUrl($('b-data').value), code = normUrl($('b-code').value), extra = [];
    if (data && data === code) extra.push({ label: 'Data & Code', url: data });
    else {
      if (data) extra.push({ label: 'Data', url: data });
      if (code) extra.push({ label: 'Code', url: code });
    }
    extra = extra.filter(function (e) { return !links.some(function (k) { return k.url === e.url; }); });
    var at = 0;
    while (at < links.length && /^doi$/i.test(links[at].label)) at++;
    links.splice.apply(links, [at, 0].concat(extra));
    return { image: paperImg ? paperImg.path : '', year: $('b-year').value.trim(), title: $('b-title').value.trim(), authors: $('b-authors').value.trim(), journal: $('b-journal').value.trim(), details: $('b-details').value.trim(), links: links };
  }
  function setPaperImg(img) {
    paperImg = img;
    $('b-img-thumb').hidden = !img;
    if (img) $('b-img-thumb').src = img.url;
    $('b-img-remove').hidden = !img;
    $('b-img-pick').textContent = img ? 'Change picture' : 'Choose a picture';
  }
  $('b-img-pick').onclick = function () { $('b-img-input').click(); };
  $('b-img-remove').onclick = function () { setPaperImg(null); };
  $('b-img-input').onchange = function () {
    var file = this.files[0];
    this.value = '';
    if (!file) return;
    var o = nyParts(), folder = 'assets/images/' + o.year + '/' + o.month;
    busy('Preparing picture…');
    Promise.all([shrink(file), listDir(folder)]).then(function (r) {
      busy();
      var out = r[0], taken = r[1].map(function (f) { return f.name.toLowerCase(); });
      var base = slugify(file.name.replace(/\.[^.]+$/, '')).slice(0, 50) || 'paper';
      var name = base + out.ext, n = 2;
      while (taken.indexOf(name) >= 0) name = base + '-' + (n++) + out.ext;
      setPaperImg({ path: '/' + folder + '/' + name, blob: out.blob, url: URL.createObjectURL(out.blob) });
    }).catch(function () { busy(); alert('Could not read that picture. If it is an iPhone HEIC photo, export it as JPEG first.'); });
  };
  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (/^10\.\d{4,9}\//.test(u)) return 'https://doi.org/' + u;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u;
  }
  function refreshPaper() {
    var p = readPaper();
    $('pv-paper').innerHTML = '<span class="pub-title">' + esc(p.title || 'Title of the paper.') + '</span>' +
      '<span class="pub-cite">' + esc(p.authors || 'Authors') + ' <em>' + esc(p.journal || 'Journal') + '</em>' + (p.details ? ', ' + esc(p.details) : '') + (p.year ? ' (' + esc(p.year) + ')' : '') + '</span>' +
      (p.links.length ? '<span class="chips">' + p.links.map(function (k) { return '<a href="' + esc(k.url) + '" target="_blank">' + esc(k.label) + '</a>'; }).join('') + '</span>' : '');
  }
  ['b-title', 'b-authors', 'b-journal', 'b-year', 'b-details', 'b-data', 'b-code'].forEach(function (id) { $(id).addEventListener('input', refreshPaper); });

  function resetPaper() {
    editingPaper = null;
    $('paper-form').reset();
    $('b-links').innerHTML = '';
    setPaperImg(null);
    $('b-year').value = new Date().getFullYear();
    addLinkRow('DOI', '');
    $('paper-heading').textContent = 'New paper';
    $('paper-save').textContent = 'Publish paper';
    $('paper-delete').hidden = true;
    $('b-newspost-wrap').hidden = false;
    $('doi-msg').textContent = 'Works with a journal link, a DOI, or the paper\'s title. Everything below is filled in for you; check it, then publish.';
    refreshPaper();
  }
  $('paper-reset').onclick = resetPaper;

  // DOI lookup through Crossref (free, no key)
  function initials(given) {
    return String(given || '').split(/\s+/).filter(Boolean).map(function (part) {
      return part.split('-').map(function (x) { return x.replace(/\./g, '').charAt(0).toUpperCase() + '.'; }).join('-');
    }).join(' ');
  }
  function formatAuthors(list) {
    var names = (list || []).map(function (a) {
      if (!a.family) return a.name || '';
      var ini = initials(a.given), suf = a.suffix ? ' ' + a.suffix : '';
      return a.family + (ini ? ', ' + ini : '') + suf;
    }).filter(Boolean);
    if (names.length <= 1) return names.join('');
    if (names.length === 2) return names[0] + ' and ' + names[1];
    return names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
  }
  function stripTags(s) { var d = document.createElement('div'); d.innerHTML = s || ''; return d.textContent.replace(/\s+/g, ' ').trim(); }
  // Find a DOI in a link or text; otherwise null
  function findDoi(s) {
    try { s = decodeURIComponent(s); } catch (e) {}
    var m = String(s).match(/\b(10\.\d{4,9}\/[^\s?#"<>]+)/);
    if (!m) return null;
    return m[1].replace(/\/(full|abstract|pdf|epdf|meta|html|fulltext|summary)(\/.*)?$/i, '').replace(/\.(pdf|html?)$/i, '').replace(/[.,;)\]]+$/, '');
  }
  // Words that might be the title, taken from a link such as .../dip-angle-controls-on-plucking
  function titleFromUrl(u) {
    try { u = new URL(u); } catch (e) { return ''; }
    var parts = u.pathname.split('/').filter(function (x) { return /[a-z].*[-_].*[a-z]/i.test(x) && x.split(/[-_]/).length >= 4; });
    return parts.length ? decodeURIComponent(parts.sort(function (a, b) { return b.length - a.length; })[0]).replace(/\.\w+$/, '').replace(/[-_]+/g, ' ') : '';
  }
  function crossref(input) {
    var doi = findDoi(input);
    if (doi) {
      return fetch('https://api.crossref.org/works/' + encodeURIComponent(doi)).then(function (r) {
        if (r.ok) return r.json().then(function (j) { return { work: j.message, exact: true }; });
        if (r.status === 404) throw new Error('No paper was found for DOI ' + doi + '. Check the link, or paste the title instead.');
        throw new Error('The lookup failed (' + r.status + '). Try again in a moment.');
      });
    }
    var isUrl = /^https?:\/\//i.test(input.trim());
    var words = isUrl ? titleFromUrl(input) : input.trim();
    if (!words || words.split(/\s+/).length < 3) {
      return Promise.reject(new Error(isUrl ? 'That link does not include the paper\'s DOI. Paste the DOI (it starts with 10.) or the paper\'s title instead.' : 'Paste a link, a DOI, or the full title.'));
    }
    return fetch('https://api.crossref.org/works?rows=1&query.bibliographic=' + encodeURIComponent(words)).then(function (r) {
      if (!r.ok) throw new Error('The lookup failed (' + r.status + '). Try again in a moment.');
      return r.json();
    }).then(function (j) {
      var w = j.message.items && j.message.items[0];
      if (!w) throw new Error('No matching paper was found. Paste the DOI instead.');
      return { work: w, exact: false };
    });
  }
  $('doi-go').onclick = function () {
    var input = $('doi').value.trim();
    if (!input) return;
    $('doi-msg').textContent = 'Looking up…';
    $('doi-go').disabled = true;
    crossref(input).then(function (res) {
      var w = res.work;
      var title = stripTags((w.title || [''])[0]);
      if (title && !/[.?!]$/.test(title)) title += '.';
      var dp = (w['published-print'] || w['published-online'] || w.issued || w.created || {})['date-parts'];
      var det = '';
      if (w.volume) det = w.volume + (w.issue ? '(' + w.issue + ')' : '');
      var pg = w['article-number'] || w.page;
      if (pg) det += (det ? ':' : '') + pg;
      $('b-title').value = title;
      $('b-authors').value = formatAuthors(w.author || w.editor);
      $('b-journal').value = stripTags((w['container-title'] || [''])[0]) || stripTags(w.publisher || '');
      if (dp && dp[0] && dp[0][0]) $('b-year').value = dp[0][0];
      $('b-details').value = det;
      var doiUrl = 'https://doi.org/' + w.DOI;
      var rows = [].slice.call($('b-links').querySelectorAll('.link-row'));
      var doiRow = rows.filter(function (r) { return r.querySelector('.lbl').value.trim().toUpperCase() === 'DOI'; })[0];
      if (doiRow) doiRow.querySelector('.url').value = doiUrl; else addLinkRow('DOI', doiUrl);
      // Some journals register the dataset with the paper; use it if the data box is empty
      var rel = (w.relation && w.relation['is-supplemented-by']) || [];
      var found = !$('b-data').value && rel[0] && rel[0].id;
      if (found) $('b-data').value = rel[0]['id-type'] === 'doi' ? 'https://doi.org/' + rel[0].id : rel[0].id;
      $('doi-msg').textContent = res.exact ? 'Filled in' + (found ? ', including a data link the journal lists' : '') + '. Give it a quick check, then publish.'
        : 'Found the closest match by title. Make sure it is the right paper, then publish.';
      refreshPaper();
    }).catch(function (e) { $('doi-msg').textContent = e.message || 'The lookup failed.'; })
      .then(function () { $('doi-go').disabled = false; });
  };
  $('doi').addEventListener('paste', function () { setTimeout(function () { if (/^(https?:\/\/|10\.|doi:)/i.test($('doi').value.trim())) $('doi-go').click(); }, 0); });
  $('doi').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('doi-go').click(); } });

  $('paper-form').onsubmit = function (ev) {
    ev.preventDefault();
    var p = readPaper();
    if (!/^\d{4}$/.test(p.year)) return alert('Please give a four-digit year.');
    var wasEdit = editingPaper != null, makePost = !wasEdit && $('b-newspost').checked;
    busy('Saving…');
    readFile(PUBS_FILE).then(function (text) {
      var parts = splitPubs(text);
      if (wasEdit) {
        var old = parsePub(parts.blocks[editingPaper] || []);
        if (old.title !== editingPaperTitle) throw new Error('The publications list changed since you opened it. Open the paper again and redo the edit.');
        parts.blocks[editingPaper] = buildPub(p);
      } else parts.blocks.unshift(buildPub(p));
      var files = [{ path: PUBS_FILE, text: joinPubs(parts) }];
      if (paperImg && paperImg.blob) files.push({ path: paperImg.path.slice(1), blob: paperImg.blob });
      return commit((wasEdit ? 'Update paper: ' : 'New paper: ') + p.title, files);
    }).then(function () {
      busy(); pubsText = null;
      resetPaper();
      liveToast(wasEdit ? 'The paper is updated.' : 'The paper is added to Publications and the homepage.', location.origin + '/publications/', wasEdit ? null : p.title);
      if (makePost) startPaperPost(p);
    }).catch(function (e) { busy(); toast(esc(e.message), true); });
  };
  var editingPaperTitle = null;

  function startPaperPost(p) {
    resetPost();
    var doi = (p.links.filter(function (k) { return /doi/i.test(k.label); })[0] || p.links[0] || {}).url;
    $('p-title').value = 'New paper: ' + p.title.replace(/\.$/, '');
    setCats(['Papers']);
    $('p-body').value = 'Our paper “' + p.title.replace(/\.$/, '') + '” is out in *' + p.journal + '*' + (doi ? ': [read it here](' + doi + ')' : '') + '.\n\n';
    refreshPost();
    show('post');
    var t = $('toast'); // keep the success message visible
    t.hidden = false;
  }

  // ---- papers list
  function loadPapers() {
    $('papers-list').innerHTML = '<li class="muted">Loading…</li>';
    readFile(PUBS_FILE).then(function (t) { pubsText = t; drawPapers(); }).catch(function (e) { toast(esc(e.message), true); });
  }
  function drawPapers() {
    var f = $('papers-filter').value.toLowerCase();
    var parts = splitPubs(pubsText || '');
    var rows = parts.blocks.map(function (b, i) { var p = parsePub(b); p.i = i; return p; }).filter(function (p) {
      return !f || (p.title + ' ' + p.authors + ' ' + p.journal + ' ' + p.year).toLowerCase().indexOf(f) >= 0;
    });
    $('papers-list').innerHTML = rows.length ? rows.map(function (p) {
      return '<li><span class="date">' + esc(p.year) + (p.i === 0 ? '<br><small>newest</small>' : '') + '</span><span class="what">' + esc(p.title) + '<small>' + esc(p.authors) + ' · ' + esc(p.journal) + '</small></span><span class="acts"><button data-i="' + p.i + '">Edit</button></span></li>';
    }).join('') : '<li class="muted">No papers found.</li>';
    $('papers-list').querySelectorAll('[data-i]').forEach(function (b) { b.onclick = function () { editPaper(+b.dataset.i); }; });
  }
  $('papers-filter').oninput = drawPapers;
  function editPaper(i) {
    var p = parsePub(splitPubs(pubsText).blocks[i]);
    resetPaper();
    editingPaper = i; editingPaperTitle = p.title;
    $('b-title').value = p.title || ''; $('b-authors').value = p.authors || ''; $('b-journal').value = p.journal || '';
    $('b-year').value = p.year || ''; $('b-details').value = p.details || '';
    setPaperImg(p.image ? { path: p.image, url: p.image } : null);
    $('b-links').innerHTML = '';
    p.links.forEach(function (k) {
      var l = k.label.trim().toLowerCase();
      if (l === 'data' && !$('b-data').value) $('b-data').value = k.url;
      else if (l === 'code' && !$('b-code').value) $('b-code').value = k.url;
      else if ((l === 'data & code' || l === 'data and code') && !$('b-data').value && !$('b-code').value) { $('b-data').value = k.url; $('b-code').value = k.url; }
      else addLinkRow(k.label, k.url);
    });
    $('paper-heading').textContent = 'Edit paper';
    $('paper-save').textContent = 'Save changes';
    $('paper-delete').hidden = false;
    $('b-newspost-wrap').hidden = true;
    refreshPaper();
    show('paper');
  }
  $('paper-delete').onclick = function () {
    if (editingPaper == null) return;
    var title = $('b-title').value;
    if (!confirm('Delete “' + title + '” from the publications list?')) return;
    busy('Deleting…');
    readFile(PUBS_FILE).then(function (text) {
      var parts = splitPubs(text);
      if (parsePub(parts.blocks[editingPaper] || []).title !== editingPaperTitle) throw new Error('The publications list changed since you opened it. Open the paper again.');
      parts.blocks.splice(editingPaper, 1);
      return commit('Delete paper: ' + title, [{ path: PUBS_FILE, text: joinPubs(parts) }]);
    }).then(function () {
      busy(); resetPaper(); show('papers');
      toast('<b>Deleted</b> “' + esc(title) + '”. The site updates in about a minute.');
    }).catch(function (e) { busy(); toast(esc(e.message), true); });
  };

  // ------------------------------------------------------------ people
  // _data/people.yml is a list of sections (groups), each with a list of people.
  var peopleText = null;      // the file as it was when loaded (to spot changes made elsewhere)
  var people = null;          // {head: [comment lines], groups: [{group, people: [{name, role, photo, details, extra}]}]}
  var peopleDirty = 0;        // unpublished changes made on the list
  var peoplePending = {};     // new photos: path -> {blob, url}
  var editingPerson = null;   // {g, i} when editing someone already on the page
  var personPhoto = null;     // {path, url}

  function parsePeople(text) {
    var out = { head: [], groups: [] }, g = null, p = null, inDetails = false;
    text.replace(/\r/g, '').split('\n').forEach(function (l) {
      var m;
      if ((m = l.match(/^- group:\s*(.*)$/))) { g = { group: val(m[1]), people: [] }; out.groups.push(g); p = null; inDetails = false; }
      else if (!g) out.head.push(l);
      else if (/^\s+people:\s*$/.test(l)) { /* list starts */ }
      else if ((m = l.match(/^\s+- name:\s*(.*)$/))) { p = { name: val(m[1]), role: '', photo: '', details: [], extra: [] }; g.people.push(p); inDetails = false; }
      else if (p && /^\s+details:\s*$/.test(l)) inDetails = true;
      else if (p && inDetails && (m = l.match(/^\s+- (.*)$/))) p.details.push(String(val(m[1])));
      else if (p && (m = l.match(/^\s+(\w+):\s*(.*)$/))) {
        inDetails = false;
        if (m[1] === 'role' || m[1] === 'photo') p[m[1]] = String(val(m[2]));
        else p.extra.push([m[1], m[2]]); // keep anything else exactly as it was
      }
    });
    return out;
  }
  function buildPeople(d) {
    var head = d.head.slice();
    while (head.length && !head[head.length - 1].trim()) head.pop();
    var L = head.length ? head.concat(['']) : [];
    d.groups.forEach(function (g, gi) {
      if (gi) L.push('');
      L.push('- group: ' + q(g.group), '  people:');
      g.people.forEach(function (p) {
        L.push('    - name: ' + q(p.name), '      role: ' + q(p.role || ''));
        if (p.photo) L.push('      photo: ' + (/^[\w\/.\-]+$/.test(p.photo) ? p.photo : q(p.photo)));
        (p.extra || []).forEach(function (kv) { L.push('      ' + kv[0] + ': ' + kv[1]); });
        if (p.details.length) { L.push('      details:'); p.details.forEach(function (x) { L.push('        - ' + q(x)); }); }
      });
    });
    return L.join('\n') + '\n';
  }
  window.__people = { parse: parsePeople, build: buildPeople }; // for testing

  function pastGroupIndex(from) {
    var gs = people.groups, i;
    for (i = 0; i < gs.length; i++) if (i !== from && /past|former|alum/i.test(gs[i].group)) return i;
    return from === 0 ? Math.min(1, gs.length - 1) : 0;
  }
  function personImg(p) { return peoplePending[p.photo] ? peoplePending[p.photo].url : p.photo; }

  function loadPeople(force) {
    if (people && !force) return drawPeople();
    $('people-list').innerHTML = '<p class="muted">Loading…</p>';
    return readFile(PEOPLE_FILE).then(function (t) {
      peopleText = t; people = parsePeople(t); peopleDirty = 0; peoplePending = {};
      drawPeople();
    }).catch(function (e) { toast(esc(e.message), true); });
  }
  function drawPeople() {
    $('people-list').innerHTML = people.groups.map(function (g, gi) {
      return '<section class="pgroup"><h2>' + esc(g.group) + ' <small>' + g.people.length + '</small></h2><ul class="list people-rows">' +
        (g.people.length ? g.people.map(function (p, i) {
          return '<li>' + (p.photo ? '<img class="pthumb" src="' + esc(personImg(p)) + '" alt="" loading="lazy">' : '<span class="pthumb ph">' + esc(p.name.charAt(0)) + '</span>') +
            '<span class="what">' + esc(p.name) + '<small>' + esc(p.role) + '</small></span><span class="acts">' +
            '<button data-act="up" data-g="' + gi + '" data-i="' + i + '" title="Move up"' + (i ? '' : ' disabled') + '>↑</button>' +
            '<button data-act="down" data-g="' + gi + '" data-i="' + i + '" title="Move down"' + (i < g.people.length - 1 ? '' : ' disabled') + '>↓</button>' +
            '<button data-act="move" data-g="' + gi + '" data-i="' + i + '">' + (gi === 0 ? 'Mark as past member' : 'Move…') + '</button>' +
            '<button data-act="edit" data-g="' + gi + '" data-i="' + i + '">Edit</button></span></li>';
        }).join('') : '<li class="muted">Nobody here.</li>') + '</ul></section>';
    }).join('');
    $('people-list').querySelectorAll('[data-act]').forEach(function (b) {
      b.onclick = function () { personAction(b.dataset.act, +b.dataset.g, +b.dataset.i); };
    });
    $('people-bar').hidden = !peopleDirty;
    $('people-bar-msg').textContent = peopleDirty + ' change' + (peopleDirty > 1 ? 's' : '') + ' not published yet';
  }
  function personAction(act, gi, i) {
    var list = people.groups[gi].people;
    if (act === 'edit') return editPerson(gi, i);
    if (act === 'up' || act === 'down') {
      var j = act === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= list.length) return;
      var t = list[i]; list[i] = list[j]; list[j] = t;
      peopleDirty++; return drawPeople();
    }
    if (act === 'move') {
      var p = list[i], dlg = $('past-dialog');
      $('past-title').textContent = gi === 0 ? 'Mark ' + p.name + ' as a past member' : 'Move ' + p.name;
      $('past-group').innerHTML = people.groups.map(function (g, k) { return k === gi ? '' : '<option value="' + k + '">' + esc(g.group) + '</option>'; }).join('');
      $('past-group').value = String(pastGroupIndex(gi));
      $('past-role').value = gi === 0 ? pastRole(p.role) : p.role;
      dlg.returnValue = '';
      dlg.onclose = function () {
        if (dlg.returnValue !== 'ok') return;
        var to = +$('past-group').value;
        list.splice(i, 1);
        p.role = $('past-role').value.trim();
        people.groups[to].people.unshift(p); // newest first, like the rest of the page
        peopleDirty++; drawPeople();
      };
      dlg.showModal();
      $('past-role').select();
    }
  }
  // "PhD Student" -> "PhD 2026", the style used for past members
  function pastRole(role) {
    var y = nyParts().year, r = String(role || '');
    if (/ph\.?d/i.test(r)) return 'PhD ' + y;
    if (/\bm\.?s\b|master/i.test(r)) return 'MS ' + y;
    if (/undergrad|\bb\.?s\b/i.test(r)) return 'BS ' + y;
    return r;
  }
  $('people-undo').onclick = function () {
    if (confirm('Undo the changes on this list that are not published yet?')) loadPeople(true);
  };
  $('people-save').onclick = function () { publishPeople('Update people page', null); };

  // Save the whole people file (plus any new photos) in one commit
  function publishPeople(message, name) {
    busy('Saving…');
    return readFile(PEOPLE_FILE).then(function (now) {
      if (now !== peopleText) {
        var e = new Error('The People page was changed somewhere else since you opened it. Reload this page and make the change again.');
        throw e;
      }
      var text = buildPeople(people), files = [{ path: PEOPLE_FILE, text: text }];
      Object.keys(peoplePending).forEach(function (p) {
        if (text.indexOf(p) >= 0) files.push({ path: p.slice(1), blob: peoplePending[p].blob });
      });
      return commit(message, files).then(function () { return text; });
    }).then(function (text) {
      busy();
      peopleText = text; peopleDirty = 0; peoplePending = {};
      show('people');
      liveToast('The People page is updated.', location.origin + '/people/', name);
    }).catch(function (e) { busy(); toast(esc(e.message), true); });
  }

  // ---- person form
  function emailOf(details) {
    for (var i = 0; i < details.length; i++) {
      var m = details[i].match(/^\s*E-?mail:\s*(?:\[([^\]]+)\]\(mailto:[^)]*\)|<?([^\s<>]+@[^\s<>]+)>?)\s*$/i);
      if (m) return { i: i, email: m[1] || m[2] };
    }
    return null;
  }
  function fillGroupSelect(sel) {
    $('m-group').innerHTML = people.groups.map(function (g, k) { return '<option value="' + k + '">' + esc(g.group) + '</option>'; }).join('');
    $('m-group').value = String(sel);
  }
  function setPersonPhoto(ph) {
    personPhoto = ph;
    $('m-photo-thumb').hidden = !ph;
    if (ph) $('m-photo-thumb').src = ph.url;
    $('m-photo-remove').hidden = !ph;
    $('m-photo-pick').textContent = ph ? 'Change photo' : 'Choose a photo';
    refreshPerson();
  }
  function readPerson() {
    var details = $('m-details').value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var email = $('m-email').value.trim();
    if (email) details.unshift('Email: [' + email + '](mailto:' + email + ')');
    return { name: $('m-name').value.trim(), role: $('m-role').value.trim(), photo: personPhoto ? personPhoto.path : '', details: details };
  }
  function refreshPerson() {
    var p = readPerson();
    $('pv-person').innerHTML = (personPhoto ? '<img src="' + esc(personPhoto.url) + '" alt="">' : '<span class="ph">' + esc((p.name || '?').charAt(0)) + '</span>') +
      '<div><h3>' + esc(p.name || 'Name') + '</h3>' + (p.role ? '<span class="role">' + esc(p.role) + '</span>' : '') +
      (p.details.length ? '<ul>' + p.details.map(function (d) { return '<li>' + inline(d) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }
  ['m-name', 'm-role', 'm-email', 'm-details'].forEach(function (id) { $(id).addEventListener('input', function () { personFormDirty = true; refreshPerson(); }); });
  $('m-group').onchange = function () { personFormDirty = true; };
  var personFormDirty = false;

  function openPersonForm(p, gi) {
    $('person-form').reset();
    fillGroupSelect(gi);
    var d = (p ? p.details : []).slice(), em = emailOf(d);
    if (em) d.splice(em.i, 1);
    $('m-name').value = p ? p.name : '';
    $('m-role').value = p ? p.role : '';
    $('m-email').value = em ? em.email : '';
    $('m-details').value = d.join('\n');
    setPersonPhoto(p && p.photo ? { path: p.photo, url: personImg(p) } : null);
    $('person-heading').textContent = p ? 'Edit ' + p.name : 'Add a person';
    $('person-save').textContent = p ? 'Publish changes' : 'Add to the page';
    $('person-delete').hidden = !p;
    personFormDirty = false;
    show('person');
    if (!p) $('m-name').focus();
  }
  function editPerson(gi, i) { editingPerson = { g: gi, i: i }; openPersonForm(people.groups[gi].people[i], gi); }
  $('person-add').onclick = function () { editingPerson = null; openPersonForm(null, 0); };
  $('person-back').onclick = function () {
    if (personFormDirty && !confirm('Go back without saving this person?')) return;
    show('people');
  };
  $('m-link').onclick = function () {
    var ta = $('m-details'), s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e);
    var url = prompt('Link address (https://…)');
    if (!url) return;
    if (!/^(https?:|mailto:|\/)/.test(url)) url = 'https://' + url;
    var label = sel || 'Google Scholar';
    ta.focus(); ta.setRangeText('[' + label + '](' + url + ')', s, e, 'end');
    if (!sel) ta.setSelectionRange(s + 1, s + 1 + label.length);
    personFormDirty = true; refreshPerson();
  };

  $('m-photo-pick').onclick = function () { $('m-photo-input').click(); };
  $('m-photo-remove').onclick = function () { personFormDirty = true; setPersonPhoto(null); };
  $('m-photo-input').onchange = function () {
    var file = this.files[0];
    this.value = '';
    if (!file) return;
    var folder = 'assets/images/people';
    busy('Preparing photo…');
    Promise.all([shrink(file, PERSON_MAX_SIDE), listDir(folder)]).then(function (r) {
      busy();
      var out = r[0], taken = r[1].map(function (f) { return f.name.toLowerCase(); }).concat(Object.keys(peoplePending).map(function (p) { return p.split('/').pop(); }));
      var base = slugify($('m-name').value || file.name.replace(/\.[^.]+$/, '')).slice(0, 50) || 'person';
      var name = base + out.ext, n = 2;
      while (taken.indexOf(name) >= 0) name = base + '-' + (n++) + out.ext;
      var path = '/' + folder + '/' + name;
      peoplePending[path] = { blob: out.blob, url: URL.createObjectURL(out.blob) };
      personFormDirty = true;
      setPersonPhoto({ path: path, url: peoplePending[path].url });
    }).catch(function () { busy(); alert('Could not read that photo. If it is an iPhone HEIC photo, export it as JPEG first.'); });
  };

  $('person-form').onsubmit = function (ev) {
    ev.preventDefault();
    var p = readPerson();
    if (!p.name) return;
    var to = +$('m-group').value;
    if (editingPerson) {
      var old = people.groups[editingPerson.g].people[editingPerson.i];
      p.extra = old.extra || [];
      if (to === editingPerson.g) people.groups[to].people[editingPerson.i] = p;
      else { people.groups[editingPerson.g].people.splice(editingPerson.i, 1); people.groups[to].people.unshift(p); }
    } else {
      p.extra = [];
      // New people go at the end of the current group (after the professor), at the top of other sections
      if (to === 0) people.groups[0].people.push(p); else people.groups[to].people.unshift(p);
    }
    var wasEdit = !!editingPerson;
    editingPerson = null; personFormDirty = false;
    publishPeople((wasEdit ? 'Update person: ' : 'Add person: ') + p.name, wasEdit ? null : p.name);
  };
  $('person-delete').onclick = function () {
    if (!editingPerson) return;
    var p = people.groups[editingPerson.g].people[editingPerson.i];
    if (!confirm('Remove ' + p.name + ' from the People page? (To keep them as a past member, use “Mark as past member” instead.)')) return;
    people.groups[editingPerson.g].people.splice(editingPerson.i, 1);
    editingPerson = null; personFormDirty = false;
    publishPeople('Remove person: ' + p.name, null);
  };

  // ------------------------------------------------------------ preview (small Markdown renderer)
  function inline(s) {
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, function (_, alt, src) { return '<img src="' + esc(imgSrc(src.replace(/&amp;/g, '&'))) + '" alt="' + alt + '">'; });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2" target="_blank">$1</a>');
    s = s.replace(/&lt;(https?:\/\/[^&\s]+)&gt;/g, '<a href="$1" target="_blank">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    return s;
  }
  function renderMarkdown(md) {
    var out = [];
    md.replace(/\r/g, '').split(/\n\s*\n/).forEach(function (block) {
      block = block.replace(/^\n+|\n+$/g, '');
      if (!block.trim()) return;
      var m;
      if ((m = block.match(/^\{%\s*include\s+(youtube|vimeo)\.html\s+id="([^"]+)"[^%]*%\}$/))) {
        var src = m[1] === 'youtube' ? 'https://www.youtube-nocookie.com/embed/' + m[2] : 'https://player.vimeo.com/video/' + m[2];
        return out.push('<div class="video"><iframe src="' + esc(src) + '" allowfullscreen loading="lazy"></iframe></div>');
      }
      if ((m = block.match(/^(#{1,6})\s+(.*)$/))) return out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>');
      if (/^\s*[-*]\s+/.test(block)) return out.push('<ul>' + block.split('\n').map(function (l) { return '<li>' + inline(l.replace(/^\s*[-*]\s+/, '')) + '</li>'; }).join('') + '</ul>');
      if (/^\s*\d+\.\s+/.test(block)) return out.push('<ol>' + block.split('\n').map(function (l) { return '<li>' + inline(l.replace(/^\s*\d+\.\s+/, '')) + '</li>'; }).join('') + '</ol>');
      if (/^>/.test(block)) return out.push('<blockquote><p>' + inline(block.replace(/^>\s?/gm, '')) + '</p></blockquote>');
      if (/^<[a-z]/i.test(block)) return out.push('<p class="muted small">[HTML block, shown on the real page]</p>');
      if (/^!\[[^\]]*\]\([^)]+\)$/.test(block)) return out.push(inline(block));
      out.push('<p>' + inline(block).replace(/\n/g, ' ') + '</p>');
    });
    return out.join('\n') || '<p class="muted">The text of the post shows up here.</p>';
  }

  // ------------------------------------------------------------ go
  window.addEventListener('beforeunload', function (e) {
    if (Object.keys(pending).length || peopleDirty || personFormDirty || (!editingPost && $('p-body').value.trim() && !$('view-post').hidden)) { e.preventDefault(); e.returnValue = ''; }
  });
  resetPost();
  resetPaper();
  start();
})();
