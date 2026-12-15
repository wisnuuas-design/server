export function getAppBasePath(): string {
  if (typeof window === 'undefined') return '';
  const match = window.location.pathname.match(/^(\/serverol)(?:\/|$)/i);
  if (match) return match[1];
  const baseEnv = import.meta.env.BASE_URL || '/';
  if (baseEnv !== '/' && baseEnv !== './') {
    return baseEnv.replace(/\/+$/, '');
  }
  return '';
}

export function appUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path) || path.startsWith('data:')) return path;
  const base = getAppBasePath();
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${base}${clean}`;
}
