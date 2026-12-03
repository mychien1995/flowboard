const TOKEN_KEY = 'flowboard.token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  let payload = body;

  if (body && !(body instanceof FormData)) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const token = getToken();
  if (token) finalHeaders.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: finalHeaders,
      body: payload,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Is it running?', 0);
  }

  const data = await response.json().catch(() => null);

  if (response.status === 401 && !path.startsWith('/auth/login')) {
    setToken(null);
    window.dispatchEvent(new Event('flowboard:unauthorized'));
  }

  if (!response.ok) {
    throw new ApiError(
      data?.error || `Request failed (${response.status})`,
      response.status
    );
  }

  return data;
}

export const api = {
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: { username, password } }),
  me: () => request('/auth/me'),
  health: () => request('/health'),
  changePassword: (currentPassword, newPassword) =>
    request('/auth/password', {
      method: 'PUT',
      body: { currentPassword, newPassword },
    }),
  listTasks: () => request('/tasks'),
  listColumnTasks: (status, offset, limit) =>
    request(
      `/tasks?status=${encodeURIComponent(status)}&offset=${offset}&limit=${limit}`
    ),
  createTask: (task) => request('/tasks', { method: 'POST', body: task }),
  updateTask: (id, task) =>
    request(`/tasks/${id}`, { method: 'PUT', body: task }),
  deleteTask: (id) => request(`/tasks/${id}`, { method: 'DELETE' }),
  deleteTasksByStatus: (status) =>
    request(`/tasks?status=${encodeURIComponent(status)}`, {
      method: 'DELETE',
    }),
  reorderTasks: (status, ids) =>
    request('/tasks/reorder', { method: 'PUT', body: { status, ids } }),
  uploadAttachment: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return request('/uploads', { method: 'POST', body: formData });
  },
};
