// Runs inside each game before its own scripts (added by sw.js).
// All games share one website address, so their localStorage would mix (RPG Maker MV saves
// are always called "RPG File1" etc.). This gives every game its own private save space.
(function () {
  var m = /\/play\/([^/]+)\//.exec(location.pathname);
  if (!m) return;
  var prefix = 'pp:' + m[1] + ':';
  var ls;
  try { ls = window.localStorage; } catch (e) { return; }
  var S = Storage.prototype;
  var get = S.getItem, set = S.setItem, remove = S.removeItem, keyAt = S.key, clear = S.clear;

  function ownKeys(store) {
    var keys = [];
    for (var i = 0; i < store.length; i++) {
      var k = keyAt.call(store, i);
      if (k && k.indexOf(prefix) === 0) keys.push(k);
    }
    return keys;
  }
  S.getItem = function (k) { return get.call(this, this === ls ? prefix + k : k); };
  S.setItem = function (k, v) { return set.call(this, this === ls ? prefix + k : k, v); };
  S.removeItem = function (k) { return remove.call(this, this === ls ? prefix + k : k); };
  S.key = function (i) {
    if (this !== ls) return keyAt.call(this, i);
    var k = ownKeys(this)[i];
    return k === undefined ? null : k.slice(prefix.length);
  };
  S.clear = function () {
    if (this !== ls) return clear.call(this);
    var store = this;
    ownKeys(store).forEach(function (k) { remove.call(store, k); });
  };

  // No long-press menus or text selection while playing.
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  var style = document.createElement('style');
  style.textContent = 'html,body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;}';
  (document.head || document.documentElement).appendChild(style);
})();
