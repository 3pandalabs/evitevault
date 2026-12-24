"use client";

import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";
import { storedRef, withPlayReferrer } from "@/lib/referral";

/**
 * A Google Play link that carries the stored referral code as the Play
 * install referrer (&referrer=ref%3DCODE, lib/referral.ts). The plain link is
 * in the HTML; the code is added at the moment of the click (left or middle),
 * so nothing re-renders.
 */
export function PlayStoreLink({
  href,
  children,
  ...rest
}: { href: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  const addReferrer = (e: MouseEvent<HTMLAnchorElement>) => {
    e.currentTarget.href = withPlayReferrer(href, storedRef());
  };
  return (
    <a href={href} onClick={addReferrer} onAuxClick={addReferrer} {...rest}>
      {children}
    </a>
  );
}
