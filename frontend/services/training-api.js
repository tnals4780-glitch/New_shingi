export async function api(path, {method = 'GET', data} = {}) {
  const json = data !== undefined && !(data instanceof FormData);
  const response = await fetch('/api' + path, {
    method, credentials: 'same-origin',
    headers: json ? {'Content-Type': 'application/json'} : undefined,
    body: json ? JSON.stringify(data) : data,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(typeof result.detail === 'string' ? result.detail :
      '입력값을 확인해 주세요. 요청을 처리하지 못했습니다.');
    error.status = response.status;
    throw error;
  }
  return result;
}
