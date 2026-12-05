import Link from "next/link";
import { Icon, type IconName } from "./icons";

export default function FeatureLink({ href, icon, title, description, iconOnly = false }: {
  href: string;
  icon: IconName;
  title: string;
  description?: string;
  iconOnly?: boolean;
}) {
  return <Link className={`db-feature-link${iconOnly ? " db-feature-link-icon-only" : ""}`} href={href} aria-label={iconOnly ? title : undefined} title={iconOnly ? title : undefined}>
    <span className="db-link-icon"><Icon name={icon} size={iconOnly ? 20 : 22} filled={iconOnly}/></span>
    {!iconOnly && <>
      <span className="db-link-copy"><strong>{title}</strong>{description && <span className="db-link-description">{description}</span>}</span>
      <span className="db-link-arrow"><Icon name="next" size={16}/></span>
    </>}
  </Link>;
}
