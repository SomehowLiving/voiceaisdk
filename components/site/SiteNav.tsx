import Link from "next/link";
import s from "./site.module.css";
import { BrandMark, GithubIcon } from "./icons";
import { GITHUB_URL, ROUTES, SECURITY_URL, SITE_NAME } from "@/lib/site";

export function SiteNav({ active }: { active?: "blog" }) {
  return (
    <>
      <a href="#content" className={s.skipLink}>
        Skip to content
      </a>
      <header className={s.navBar}>
        <nav className={s.nav} aria-label="Primary">
          <Link className={s.brand} aria-label={`${SITE_NAME} home`} href="/">
            <BrandMark />
            <span>{SITE_NAME}</span>
          </Link>
          <div className={s.navLinks}>
            <Link href={ROUTES.docs}>Docs</Link>
            <Link href={ROUTES.providers}>Providers</Link>
            <Link href={ROUTES.blog} aria-current={active === "blog" ? "page" : undefined}>
              Blog
            </Link>
            <a href={SECURITY_URL} target="_blank" rel="noopener noreferrer">
              Security
            </a>
          </div>
          <a href={GITHUB_URL} className={s.navGithub} target="_blank" rel="noopener noreferrer">
            <GithubIcon />
            GitHub
          </a>
        </nav>
      </header>
    </>
  );
}
