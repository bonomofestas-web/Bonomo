// Shim de "next/link": navega pelo roteador interno; o href real (?ot=) permite abrir em nova aba.
import { forwardRef, type AnchorHTMLAttributes, type MouseEvent } from 'react';
import { browserHrefFor, useOtRouter } from './router';

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string;
  prefetch?: boolean | null;
  scroll?: boolean;
  replace?: boolean;
};

const Link = forwardRef<HTMLAnchorElement, Props>(function Link({ href, prefetch: _p, scroll: _s, replace, onClick, target, ...rest }, ref) {
  const router = useOtRouter();
  const external = /^(https?:|mailto:|tel:)/.test(href);
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || external || target === '_blank') return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    router.navigate(href, Boolean(replace));
  };
  return <a ref={ref} href={external ? href : browserHrefFor(href)} target={target} onClick={handle} {...rest} />;
});

export default Link;
