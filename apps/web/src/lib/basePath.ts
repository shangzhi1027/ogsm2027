export const routerBasename = import.meta.env.BASE_URL;
const appPathPrefix = routerBasename.replace(/\/$/, '');

export function withBasePath(path: string): string {
  return `${appPathPrefix}${path}`;
}
