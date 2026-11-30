// Shim de "next/navigation" para o OpenTask rodando dentro do F5 (Vite).
import { useOtRouter } from './router';

export class NotFoundError extends Error {
  constructor() { super('Página não encontrada'); this.name = 'NotFoundError'; }
}
export class RedirectError extends Error {
  href: string;
  constructor(href: string) { super('Redirecionando'); this.name = 'RedirectError'; this.href = href; }
}

export function notFound(): never {
  throw new NotFoundError();
}
export function redirect(href: string): never {
  throw new RedirectError(href);
}

type NavOptions = { scroll?: boolean };
export function useRouter() {
  const r = useOtRouter();
  return {
    push: (href: string, _opts?: NavOptions) => r.navigate(href, false),
    replace: (href: string, _opts?: NavOptions) => r.navigate(href, true),
    refresh: () => r.refresh(),
    back: () => window.history.back(),
    prefetch: (_href: string) => {},
  };
}
export function usePathname(): string {
  return useOtRouter().pathname;
}
export function useSearchParams(): URLSearchParams {
  return useOtRouter().searchParams;
}
