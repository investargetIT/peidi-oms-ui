/** 当前登录人姓名（钉钉姓名），用于业务员端固定 salesman 参数 */
export function getCurrentUsername(): string {
  try {
    return JSON.parse(localStorage.getItem('user-check') || '{}')?.username || '';
  } catch {
    return '';
  }
}

/** 文件大小展示 */
export function formatFileSize(size?: number): string {
  if (!size && size !== 0) return '-';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/** 触发浏览器下载 Blob */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** 从 blob 里解析后端 JSON 错误（批量下载出错时后端返回的是 JSON 不是 ZIP） */
export async function parseBlobError(blob: Blob): Promise<string> {
  try {
    const text = await blob.text();
    const json = JSON.parse(text);
    return json?.msg || json?.message || '下载失败';
  } catch {
    return '下载失败';
  }
}

/** 从 Content-Disposition 解析文件名（形如 attachment; filename="xx.zip"） */
export function parseFileNameFromDisposition(disposition?: string): string | undefined {
  if (!disposition) return undefined;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      /* ignore */
    }
  }
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return match?.[1];
}

/** 打开预签名下载地址（异步拿到 URL 后 window.open 易被拦截，用 a 标签更稳） */
export function openDownloadUrl(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.click();
}
