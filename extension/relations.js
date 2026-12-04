(() => {
  const users = new Map();

  function sendUsers(handles) {
    try {
      let selectedHandles;
      if (handles) {
        selectedHandles = [...handles];
      } else {
        selectedHandles = [...users.keys()];
      }
      const entries = selectedHandles.map((handle) => {
        const relation = users.get(handle);
        if (relation) {
          return { handle, ...relation };
        }
        return { handle };
      });
      window.postMessage({ source: 'usof-rel', users: entries }, location.origin);
    } catch {}
  }

  function readUsers(payload) {
    const changedHandles = new Set();
    try {
      const pending = [payload];
      while (pending.length) {
        const value = pending.pop();
        try {
          if (!value || typeof value !== 'object') continue;
          let legacy = {};
          if (value.legacy && typeof value.legacy === 'object') {
            legacy = value.legacy;
          }
          let core = {};
          if (value.core && typeof value.core === 'object') {
            core = value.core;
          }
          let handle;
          if (typeof legacy.screen_name === 'string') {
            handle = legacy.screen_name;
          } else {
            handle = core.screen_name;
          }
          if (typeof handle === 'string' && handle) {
            const key = handle.toLowerCase();
            let relation = {};
            const existing = users.get(key);
            if (existing) {
              relation = { ...existing };
            }
            let perspectives = {};
            if (value.relationship_perspectives && typeof value.relationship_perspectives === 'object') {
              perspectives = value.relationship_perspectives;
            }
            let following;
            if (Object.prototype.hasOwnProperty.call(perspectives, 'following')) {
              if (typeof perspectives.following === 'boolean') {
                following = perspectives.following;
              }
            } else if (Object.prototype.hasOwnProperty.call(legacy, 'following')) {
              following = legacy.following;
            }
            let followedBy;
            if (Object.prototype.hasOwnProperty.call(perspectives, 'followed_by')) {
              if (typeof perspectives.followed_by === 'boolean') {
                followedBy = perspectives.followed_by;
              }
            } else if (Object.prototype.hasOwnProperty.call(legacy, 'followed_by')) {
              followedBy = legacy.followed_by;
            }
            if (typeof following === 'boolean') {
              relation.following = following;
            }
            if (typeof followedBy === 'boolean') {
              relation.followedBy = followedBy;
            }
            users.set(key, relation);
            changedHandles.add(key);
          }
          for (const child of Object.values(value)) {
            if (child && typeof child === 'object') pending.push(child);
          }
        } catch {}
      }
    } catch {}
    sendUsers(changedHandles);
  }

  function isGraphqlUrl(url) {
    try {
      return typeof url === 'string' && url.includes('/i/api/graphql/');
    } catch {
      return false;
    }
  }

  function requestUrl(input) {
    try {
      if (typeof input === 'string') return input;
      if (input instanceof URL) return input.href;
      if (input && typeof input.url === 'string') return input.url;
      return '';
    } catch {
      return '';
    }
  }

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const responsePromise = originalFetch.apply(this, args);
    if (!isGraphqlUrl(requestUrl(args[0]))) return responsePromise;
    try {
      return responsePromise.then((response) => {
        try {
          const responseClone = response.clone();
          responseClone.json().then((payload) => {
            try {
              readUsers(payload);
            } catch {}
          }, () => {});
        } catch {}
        return response;
      });
    } catch {
      return responsePromise;
    }
  };

  try {
    const originalOpen = XMLHttpRequest.prototype.open;
    const originalSend = XMLHttpRequest.prototype.send;
    const xhrUrls = new WeakMap();
    const hookedXhrs = new WeakSet();
    XMLHttpRequest.prototype.open = function (method, url, ...args) {
      try {
        xhrUrls.delete(this);
      } catch {}
      const result = originalOpen.call(this, method, url, ...args);
      try {
        let targetUrl = '';
        if (typeof url === 'string') {
          targetUrl = url;
        } else if (url instanceof URL) {
          targetUrl = url.href;
        }
        xhrUrls.set(this, targetUrl);
      } catch {}
      return result;
    };
    XMLHttpRequest.prototype.send = function (...args) {
      try {
        if (!hookedXhrs.has(this)) {
          this.addEventListener('load', () => {
            try {
              if (!isGraphqlUrl(xhrUrls.get(this))) return;
              let payload;
              if (this.responseType === 'json') {
                payload = this.response;
              } else if (!this.responseType || this.responseType === 'text') {
                payload = JSON.parse(this.responseText);
              } else {
                return;
              }
              readUsers(payload);
            } catch {}
          });
          hookedXhrs.add(this);
        }
      } catch {}
      return originalSend.apply(this, args);
    };
  } catch {}

  window.addEventListener('message', (event) => {
    try {
      if (event.source !== window || event.data?.source !== 'usof-rel-ask') return;
      sendUsers();
    } catch {}
  });
})();
