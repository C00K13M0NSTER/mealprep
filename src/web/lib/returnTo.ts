const KEY = 'mealprep.returnTo';

const isAppPath = (path: string | null): path is string => !!path && path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/login');

/** Remembers the page someone wanted to open before the login got in the way (e.g. a shared recipe link). */
export function rememberReturnTo(path: string): void {
  if (isAppPath(path) && path !== '/') sessionStorage.setItem(KEY, path);
}

/** The remembered page, once. Null when there is none. */
export function takeReturnTo(): string | null {
  const path = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return isAppPath(path) ? path : null;
}
