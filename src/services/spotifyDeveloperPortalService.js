const axios = require('axios');

class SpotifyDeveloperPortalService {
  constructor(options = {}) {
    this.baseUrl = 'https://developer.spotify.com/api';
    this.token = options.token || process.env.SPOTIFY_DEV_PORTAL_TOKEN || '';
    this.defaultClientId = options.clientId || process.env.SPOTIFY_DEV_PORTAL_CLIENT_ID || '';
    this.debug = process.env.SPOTIFY_DEV_PORTAL_DEBUG === 'true';
    const poolEnv = process.env.SPOTIFY_DEV_PORTAL_CLIENT_ID_POOL || '';
    this.clientIdPool = (options.clientIdPool || poolEnv)
      .toString()
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }

  setToken(token) {
    this.token = token || '';
  }

  setClientId(clientId) {
    this.defaultClientId = clientId || '';
  }

  setClientIdPool(clientIds) {
    if (Array.isArray(clientIds)) {
      this.clientIdPool = clientIds.filter(Boolean);
    } else if (typeof clientIds === 'string') {
      this.clientIdPool = clientIds
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    } else {
      this.clientIdPool = [];
    }
  }

  getHeaders() {
    if (!this.token) {
      throw new Error('Spotify Developer Portal token not configured');
    }
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.token}`,
    };
  }

  logDebug(...args) {
    if (this.debug) {
      console.log('[SpotifyDevPortal]', ...args);
    }
  }

  async listUsers(clientId = null) {
    const cid = clientId || this.defaultClientId;
    if (!cid) throw new Error('Client ID is required');
    const url = `${this.baseUrl}/s4d/warp/clients/${cid}/users`;
    this.logDebug('GET', url);
    const res = await axios.get(url, { headers: this.getHeaders() });
    const data = res.data;
    const isArray = Array.isArray(data);
    const length = isArray ? data.length : (Array.isArray(data?.items) ? data.items.length : (Array.isArray(data?.users) ? data.users.length : (Array.isArray(data?.data) ? data.data.length : 0)));
    this.logDebug('LIST_USERS_RESPONSE_TYPE', isArray ? 'array' : typeof data);
    this.logDebug('LIST_USERS_COUNT', length);
    if (isArray && data.length > 0) {
      this.logDebug('LIST_USERS_SAMPLE', data[0]);
    } else if (Array.isArray(data?.items) && data.items.length > 0) {
      this.logDebug('LIST_USERS_SAMPLE', data.items[0]);
    } else if (Array.isArray(data?.users) && data.users.length > 0) {
      this.logDebug('LIST_USERS_SAMPLE', data.users[0]);
    } else if (Array.isArray(data?.data) && data.data.length > 0) {
      this.logDebug('LIST_USERS_SAMPLE', data.data[0]);
    }
    return data;
  }

  async createUser({ clientId = null, name, email }) {
    const cid = clientId || this.defaultClientId;
    if (!cid) throw new Error('Client ID is required');
    if (!name || !email) throw new Error('Name and email are required');
    const url = `${this.baseUrl}/ws4d/warp/clients/${cid}/users`;
    const payload = { name, email, clientId: cid };
    this.logDebug('POST', url, payload);
    const res = await axios.post(url, payload, { headers: this.getHeaders() });
    return res.data;
  }

  async deleteUser({ clientId = null, id }) {
    const cid = clientId || this.defaultClientId;
    if (!cid) throw new Error('Client ID is required');
    if (!id) throw new Error('User ID is required');
    const url = `${this.baseUrl}/ws4d/warp/clients/${cid}/users/id/${id}`;
    this.logDebug('DELETE', url);
    const res = await axios.delete(url, { headers: this.getHeaders() });
    return res.data;
  }

  async findUserInPool(email, clientIds = null) {
    const pool = (Array.isArray(clientIds) ? clientIds : this.clientIdPool).filter(Boolean);
    const target = email.toLowerCase();
    const sources = pool.length > 0 ? pool : [this.defaultClientId].filter(Boolean);
    for (const cid of sources) {
      try {
        const users = await this.listUsers(cid);
        let list = [];
        if (Array.isArray(users)) list = users;
        else if (Array.isArray(users?.items)) list = users.items;
        else if (Array.isArray(users?.users)) list = users.users;
        else if (Array.isArray(users?.data)) list = users.data;
        const exists = list.find(u => {
          const uEmail = (u?.email || u?.user?.email || u?.profile?.email || u?.emails?.primary || (Array.isArray(u?.emails) ? u.emails[0] : null) || '').toString().toLowerCase();
          return uEmail === target;
        });
        if (exists) {
          return { exists: true, clientId: cid, user: exists };
        }
      } catch (err) {
        this.logDebug('FIND_USER_IN_POOL_ERROR', cid, err.response?.data || err.message);
      }
    }
    return { exists: false };
  }

  async createUserWithPool({ name, email, clientIds = null }) {
    const pool = (Array.isArray(clientIds) ? clientIds : this.clientIdPool).filter(Boolean);
    const sources = pool.length > 0 ? pool : [this.defaultClientId].filter(Boolean);
    if (sources.length === 0) {
      throw new Error('No client IDs available');
    }
    let lastError = null;
    for (const cid of sources) {
      try {
        const created = await this.createUser({ clientId: cid, name, email });
        return { clientId: cid, data: created };
      } catch (err) {
        const e = err.response?.data || {};
        const msg = (e.message || err.message || '').toString();
        const code = e.code;
        const limitReached = code === 8 || msg.includes("You can't add more than 5 users");
        if (limitReached) {
          this.logDebug('POOL_SKIP_LIMIT', cid, code, msg);
          lastError = err;
          continue;
        }
        lastError = err;
      }
    }
    throw lastError || new Error('Failed to create user across client ID pool');
  }
}

module.exports = new SpotifyDeveloperPortalService();
module.exports.SpotifyDeveloperPortalService = SpotifyDeveloperPortalService;
