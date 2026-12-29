import type { AnchorHTMLAttributes } from "react";
import { Link as RouterLink } from "react-router-dom";

/** Router link that takes `href`, so components read like plain anchors. */
export function Link({ href, ...rest }: { href: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <RouterLink to={href} {...rest} />;
}
