const API_BASE = import.meta.env.VITE_API_URL || '/api';

const TOKEN_KEY = 'wallet_auth_token';
const EXPIRES_KEY = 'wallet_auth_expires_at';
const USER_KEY = 'wallet_auth_user';

let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function getStoredSession() {
  const token = localStorage.getItem(TOKEN_KEY);
  const expiresRaw = localStorage.getItem(EXPIRES_KEY);
  const userRaw = localStorage.getItem(USER_KEY);

  const expiresAt = expiresRaw ? Number(expiresRaw) : null;
  let user = null;
  try {
    user = userRaw ? JSON.parse(userRaw) : null;
  } catch {
    user = null;
  }

  return { token, expiresAt, user };
}

export function saveStoredSession({ token, expiresAt, user }) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (expiresAt) localStorage.setItem(EXPIRES_KEY, String(expiresAt));
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(EXPIRES_KEY);
  localStorage.removeItem(USER_KEY);
}

async function apiRequest(path, { method = 'GET', body, auth = true, handleAuthExpiry = true } = {}) {
  const headers = {
    'Content-Type': 'application/json',
  };

  if (auth) {
    const { token } = getStoredSession();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (
    response.status === 401 &&
    handleAuthExpiry &&
    (data.code === 'SESSION_EXPIRED' || data.code === 'INVALID_TOKEN' || data.code === 'AUTH_REQUIRED' || data.code === 'USER_NOT_FOUND')
  ) {
    clearStoredSession();
    if (unauthorizedHandler) {
      unauthorizedHandler(data.code === 'SESSION_EXPIRED');
    }
  }

  if (!response.ok) {
    const error = new Error(data.error || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.code = data.code;
    error.data = data;
    throw error;
  }

  return data;
}

export const authApi = {
  register(payload) {
    return apiRequest('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
      handleAuthExpiry: false,
    });
  },
  login(payload) {
    return apiRequest('/auth/login', {
      method: 'POST',
      body: payload,
      auth: false,
      handleAuthExpiry: false,
    });
  },
  me() {
    return apiRequest('/auth/me', { method: 'GET', auth: true, handleAuthExpiry: true });
  },
};

export const pinApi = {
  status() {
    return apiRequest('/pin/status', { method: 'GET', auth: true, handleAuthExpiry: true });
  },
  set(pin) {
    return apiRequest('/pin/set', { method: 'POST', body: { pin }, auth: true, handleAuthExpiry: true });
  },
  change(oldPin, newPin) {
    return apiRequest('/pin/change', {
      method: 'PUT',
      body: { oldPin, newPin },
      auth: true,
      handleAuthExpiry: true,
    });
  },
  verify(pin) {
    return apiRequest('/pin/verify', {
      method: 'POST',
      body: { pin },
      auth: true,
      handleAuthExpiry: true,
    });
  },
};

export const walletApi = {
  summary() {
    return apiRequest('/wallet/summary', {
      method: 'GET',
      auth: true,
      handleAuthExpiry: true,
    });
  },
  addMoney({ amount, note }) {
    return apiRequest('/wallet/add-money', {
      method: 'POST',
      body: { amount, note },
      auth: true,
      handleAuthExpiry: true,
    });
  },
  statement({ type = 'All', startDate = '', endDate = '', page = 1 } = {}) {
    const params = new URLSearchParams();
    if (type) params.set('type', type);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    params.set('page', String(page));
    return apiRequest(`/wallet/statement?${params.toString()}`, {
      method: 'GET',
      auth: true,
      handleAuthExpiry: true,
    });
  },
};
