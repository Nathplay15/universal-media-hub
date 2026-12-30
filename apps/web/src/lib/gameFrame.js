/*
 * Programme du cadre d'un jeu (voir emulator.ts). Il tourne dans une page isolée : pas de stockage, pas de réseau,
 * aucun accès à l'app ni à ses comptes. Tout passe par un seul canal de messages, ouvert par l'app au départ.
 * Lu tel quel (?raw) : rester en JavaScript simple.
 */
(function () {
  'use strict';
  // Vieilles versions d'Android : le pont vers les fonctions du téléphone est visible dans tous les cadres
  try { Object.defineProperty(window, 'androidBridge', { value: undefined }); } catch (e) { /* pas de pont */ }

  /** Les réglages du programme (touches) sont gardés par l'app ; une page isolée n'a pas de stockage */
  function memory(start, changed) {
    var m = new Map(Object.entries(start));
    return {
      getItem: function (k) { return m.has(String(k)) ? m.get(String(k)) : null; },
      setItem: function (k, v) { m.set(String(k), String(v)); changed(String(k), String(v)); },
      removeItem: function (k) { m.delete(String(k)); },
      clear: function () { m.clear(); },
      key: function (i) { return Array.from(m.keys())[i] || null; },
      get length() { return m.size; },
    };
  }
  function define(name, value) {
    Object.defineProperty(window, name, { value: value, configurable: true });
  }
  function url(blob) { return blob ? URL.createObjectURL(blob) : undefined; }
  async function bytes(blob) { return new Uint8Array(await blob.arrayBuffer()); }

  window.addEventListener('message', function first(e) {
    if (e.source !== window.parent || !e.data || e.data.umh !== 'game' || !e.ports[0]) return;
    window.removeEventListener('message', first);
    start(e.data, e.ports[0]).catch(function (err) { e.ports[0].postMessage({ failed: String((err && err.message) || err) }); });
  });

  async function start(o, port) {
    var SAVES = '/data/saves';
    define('localStorage', memory(o.settings, function (k, v) { port.postMessage({ setting: [k, v] }); }));
    define('indexedDB', undefined);
    // Le programme demande sa dernière version sur Internet : il n'y a pas accès, autant répondre tout de suite
    var fetchHere = window.fetch.bind(window);
    window.fetch = function (u, i) { return /^(blob|data):/.test(String(u)) ? fetchHere(u, i) : Promise.reject(new TypeError('hors ligne')); };
    var open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u) { return open.call(this, m, /^(blob|data):/.test(String(u)) ? u : 'data:,', true); };
    window.addEventListener('unhandledrejection', function (e) { e.preventDefault(); });

    if (o.css) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url(o.css);
      document.head.prepend(link);
    }
    await new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = url(o.js);
      s.onload = ok;
      s.onerror = function () { no(new Error('#engine')); };
      document.head.append(s);
    });

    // Sauvegardes : un dossier en mémoire, rempli et relu par l'app
    var old = new Set();
    window.EJS_GameManager.prototype.mountFileSystems = async function () {
      this.mkdir('/data');
      this.mkdir(SAVES);
      for (var f of o.files) {
        if (f.path.indexOf(SAVES + '/') !== 0 || f.path.indexOf('..') >= 0) continue;
        this.writeFile(f.path, new Uint8Array(f.data));
        if (f.old) old.add(f.path);
      }
    };
    var extra = {};
    for (var b of o.bios) extra['/' + b.name] = await bytes(b.data);
    var paths = {};
    for (var n in o.paths) paths[n] = url(o.paths[n]);

    var emu;
    await new Promise(function (ok, no) {
      window.EmulatorJS.prototype.startGameError = function (m) { no(new Error(String(m))); };
      var config = {
        gameUrl: new File([o.rom], o.name), dataPath: '', system: o.system, startOnLoad: true, filePaths: paths, threads: false,
        disableDatabases: true, volume: 1, externalFiles: extra, backgroundColor: '#000', color: '#a452fe',
      };
      if (o.words) { config.language = o.language; config.langJson = o.words; }
      emu = new window.EmulatorJS('#game', config);
      emu.touch = o.touch;
      emu.rewindEnabled = !!o.rewind;
      emu.on('start', ok);
    });

    var gm = emu.gameManager;
    var FS = gm.FS;
    var paused = false;
    var wanted = o.touch;
    function showPad() { if (emu.virtualGamepad) emu.virtualGamepad.style.display = wanted ? '' : 'none'; }
    // Le programme recache les commandes un quart de seconde après avoir mesuré l'écran
    setTimeout(showPad, 400);

    function copy(x) { return x && x.length ? new Uint8Array(x) : null; }
    function list(dir) {
      var out = [];
      FS.readdir(dir).forEach(function (name) {
        if (name === '.' || name === '..') return;
        var p = dir + '/' + name;
        if (FS.isDir(FS.stat(p).mode)) out = out.concat(list(p));
        else out.push(p);
      });
      return out;
    }
    var base = function (p) { return p.split('/').pop().replace(/\.[^.]*$/, ''); };
    var does = {
      save: function () { return copy(gm.getSaveFile()); },
      putSave: function (data) {
        FS.writeFile(gm.getSaveFilePath(), new Uint8Array(data));
        gm.loadSaveFiles();
        gm.restart();
      },
      state: function () { return gm.supportsStates() ? copy(gm.getState()) : null; },
      putState: function (data) { gm.loadState(new Uint8Array(data)); },
      /** Tout ce que ce jeu a enregistré ; les restes d'autres jeux (ancien rangement commun) ne sont pas repris */
      files: function () {
        gm.saveSaveFiles();
        var mine = base(gm.getSaveFilePath());
        return list(SAVES).filter(function (p) { return !old.has(p) || base(p) === mine; }).map(function (p) { return { path: p, data: new Uint8Array(FS.readFile(p)) }; });
      },
      pause: function () { if (!paused) emu.pause(); paused = true; },
      resume: function () { if (paused) emu.play(); paused = false; },
      restart: function () { gm.restart(); },
      fast: function (on) { gm.toggleFastForward(on ? 1 : 0); },
      controls: function () { if (emu.controlMenu) emu.controlMenu.style.display = ''; },
      touchPad: function (on) { wanted = on; showPad(); },
      /** Image du jeu, prise pendant qu'il tourne (sinon elle n'arrive jamais : on n'attend pas plus d'une seconde) */
      shot: function () {
        return Promise.race([gm.screenshot().then(copy), new Promise(function (ok) { setTimeout(ok, 1000, null); })]);
      },
      rewind: function (on) { if (emu.rewindEnabled) gm.functions.toggleRewind(on ? 1 : 0); },
      cheats: function (codes) {
        gm.resetCheat();
        codes.forEach(function (c, i) { gm.setCheat(i, 1, c); });
      },
      /** Bouton d'un téléphone qui sert de manette */
      press: function (p) { gm.simulateInput(p[0], p[1], p[2]); },
    };
    port.onmessage = function (e) {
      var id = e.data.id;
      function answer(out, error) {
        var give = [];
        if (out instanceof Uint8Array) give.push(out.buffer);
        else if (Array.isArray(out)) out.forEach(function (f) { give.push(f.data.buffer); });
        port.postMessage({ id: id, out: out === undefined ? null : out, error: error }, give);
      }
      var out = null;
      var error;
      try {
        out = Object.prototype.hasOwnProperty.call(does, e.data.do) ? does[e.data.do](e.data.arg) : null;
      } catch (x) { error = String((x && x.message) || x); }
      if (out && typeof out.then === 'function') out.then(answer, function (x) { answer(null, String((x && x.message) || x)); });
      else answer(out, error);
    };
    window.addEventListener('keydown', function (e) {
      if (['Escape', 'GoBack', 'BrowserBack'].indexOf(e.key) < 0) return;
      e.preventDefault();
      port.postMessage({ menu: true });
    }, true);

    // Manettes : seuls les changements partent vers l'app
    var last = '';
    setInterval(function () {
      var pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
      var on = [];
      pads.forEach(function (g) {
        g.buttons.forEach(function (x, i) { if (x.pressed) on.push('b' + i); });
        if (g.axes[1] < -0.6) on.push('b12');
        if (g.axes[1] > 0.6) on.push('b13');
      });
      var now = pads.length + ':' + on.join();
      if (now !== last) port.postMessage({ pads: pads.length, on: on });
      last = now;
    }, 60);
    port.postMessage({ ready: true });
  }
})();
