/* Minimal ES5-safe polyfills for legacy Kindle WebKit (pre-5.16.4) & modern browsers */
(function initPolyfills(root) {
  if (!Array.prototype.includes) {
    Array.prototype.includes = function (el, from) {
      return this.indexOf(el, from || 0) !== -1;
    };
  }
  if (!Array.prototype.find) {
    Array.prototype.find = function (fn) {
      for (var i = 0; i < this.length; i += 1) {
        if (fn(this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }
  if (!Array.prototype.findIndex) {
    Array.prototype.findIndex = function (fn) {
      for (var i = 0; i < this.length; i += 1) {
        if (fn(this[i], i, this)) return i;
      }
      return -1;
    };
  }
  if (!String.prototype.includes) {
    String.prototype.includes = function (s, pos) {
      return this.indexOf(s, pos || 0) !== -1;
    };
  }
  if (!String.prototype.startsWith) {
    String.prototype.startsWith = function (s, pos) {
      var p = pos || 0;
      return this.slice(p, p + s.length) === s;
    };
  }
  if (!String.prototype.endsWith) {
    String.prototype.endsWith = function (s) {
      return this.slice(this.length - s.length) === s;
    };
  }
  if (!String.prototype.padStart) {
    String.prototype.padStart = function (len, fill) {
      var str = String(this);
      var f = fill === undefined ? ' ' : String(fill);
      while (str.length < len && f.length > 0) str = f + str;
      return str.length > len ? str.slice(str.length - len) : str;
    };
  }
  if (!String.prototype.repeat) {
    String.prototype.repeat = function (n) {
      var out = '';
      for (var i = 0; i < n; i += 1) out += this;
      return out;
    };
  }
  if (!Object.assign) {
    Object.assign = function (target) {
      var to = Object(target);
      for (var i = 1; i < arguments.length; i += 1) {
        var src = arguments[i];
        if (src) {
          for (var k in src) {
            if (Object.prototype.hasOwnProperty.call(src, k)) to[k] = src[k];
          }
        }
      }
      return to;
    };
  }
  if (!Object.entries) {
    Object.entries = function (obj) {
      var keys = Object.keys(obj);
      var out = [];
      for (var i = 0; i < keys.length; i += 1) out.push([keys[i], obj[keys[i]]]);
      return out;
    };
  }
  if (!Object.fromEntries) {
    Object.fromEntries = function (iter) {
      var out = {};
      for (var i = 0; i < iter.length; i += 1) out[iter[i][0]] = iter[i][1];
      return out;
    };
  }
  if (typeof root.Promise !== 'function') {
    function MiniPromise(executor) {
      var self = this;
      self._state = 0;
      self._val = undefined;
      self._cbs = [];
      function settle(st, val) {
        if (self._state !== 0) return;
        if (st === 1 && val && typeof val.then === 'function') {
          val.then(function (v) { settle(1, v); }, function (e) { settle(2, e); });
          return;
        }
        self._state = st;
        self._val = val;
        setTimeout(function () {
          while (self._cbs.length) {
            var cb = self._cbs.shift();
            handle(cb);
          }
        }, 0);
      }
      function handle(cb) {
        if (self._state === 0) { self._cbs.push(cb); return; }
        var fn = self._state === 1 ? cb.onOk : cb.onErr;
        if (typeof fn !== 'function') {
          (self._state === 1 ? cb.resolve : cb.reject)(self._val);
          return;
        }
        try { cb.resolve(fn(self._val)); } catch (e) { cb.reject(e); }
      }
      self.then = function (onOk, onErr) {
        return new MiniPromise(function (resolve, reject) {
          handle({ onOk: onOk, onErr: onErr, resolve: resolve, reject: reject });
        });
      };
      self.catch = function (onErr) { return self.then(null, onErr); };
      try { executor(function (v) { settle(1, v); }, function (e) { settle(2, e); }); } catch (e) { settle(2, e); }
    }
    MiniPromise.resolve = function (v) { return new MiniPromise(function (res) { res(v); }); };
    MiniPromise.reject = function (e) { return new MiniPromise(function (_, rej) { rej(e); }); };
    MiniPromise.all = function (arr) {
      return new MiniPromise(function (res, rej) {
        var out = [];
        var rem = arr.length;
        if (rem === 0) return res(out);
        arr.forEach(function (p, i) {
          MiniPromise.resolve(p).then(function (v) {
            out[i] = v;
            rem -= 1;
            if (rem === 0) res(out);
          }, rej);
        });
      });
    };
    MiniPromise.race = function (arr) {
      return new MiniPromise(function (res, rej) {
        for (var i = 0; i < arr.length; i += 1) MiniPromise.resolve(arr[i]).then(res, rej);
      });
    };
    root.Promise = MiniPromise;
  }
  if (!root.Promise.allSettled) {
    root.Promise.allSettled = function (arr) {
      return root.Promise.all(
        arr.map(function (p) {
          return root.Promise.resolve(p).then(
            function (value) { return { status: 'fulfilled', value: value }; },
            function (reason) { return { status: 'rejected', reason: reason }; }
          );
        })
      );
    };
  }
  if (typeof root.fetch !== 'function' && typeof root.XMLHttpRequest === 'function') {
    root.fetch = function (url) {
      return new root.Promise(function (resolve, reject) {
        var xhr = new root.XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.onload = function () {
          var status = xhr.status === 0 ? 200 : xhr.status;
          var text = xhr.responseText || '';
          resolve({
            ok: status >= 200 && status < 300,
            status: status,
            text: function () { return root.Promise.resolve(text); },
            json: function () {
              try { return root.Promise.resolve(JSON.parse(text)); }
              catch (e) { return root.Promise.reject(e); }
            },
          });
        };
        xhr.onerror = function () { reject(new Error('XHR error')); };
        xhr.ontimeout = function () { reject(new Error('TIMEOUT')); };
        try { xhr.send(); } catch (e) { reject(e); }
      });
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
