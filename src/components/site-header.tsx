import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { getCategoryNavTree } from "@/lib/categories.server";
import { SearchBar } from "@/components/search-bar";
import { CartIconLink } from "@/components/cart-icon-link";
import { WishlistIconLink } from "@/components/wishlist-icon-link";
import { MobileCategoryMenu } from "@/components/mobile-category-menu";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getCurrentCustomerId } from "@/lib/customer/get-current-customer";
import { getCurrentLocale, getTr } from "@/i18n/tr.server";
import { translateCategoryTree } from "@/lib/sk-terms";

export async function SiteHeader() {
  const [rawCategories, customerId, tr, locale] = await Promise.all([
    getCategoryNavTree(),
    getCurrentCustomerId(),
    getTr(),
    getCurrentLocale(),
  ]);
  const categories = locale === "sk" ? translateCategoryTree(rawCategories) : rawCategories;

  return (
    <header className="sticky inset-x-0 top-0 z-30 w-full bg-ink">
      <div className="mx-auto flex max-w-(--page-max) flex-wrap items-center gap-4 px-4 py-3 sm:gap-8 xl:px-8">
        <div className="flex w-full items-center justify-between sm:contents">
          <Link href="/" className="flex shrink-0 items-center gap-2.5">
            <Image
              src="/logo.svg"
              alt="Gotrid Perfume"
              width={40}
              height={40}
              className="brightness-0 invert"
            />
            <span className="text-base font-semibold tracking-tight text-white">
              Gotrid Perfume
            </span>
          </Link>

          <div className="order-2 flex items-center gap-4 text-white sm:order-3 sm:ml-auto">
            <LanguageSwitcher />
            <Link
              href={customerId ? "/muj-ucet" : "/prihlaseni"}
              className="flex items-center gap-1.5 text-sm font-medium"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                className="h-5 w-5"
                aria-hidden
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M17.25 21v-1.5a3.75 3.75 0 0 0-3.75-3.75h-3A3.75 3.75 0 0 0 6.75 19.5V21M15 8.25a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
                />
              </svg>
              <span className="hidden sm:inline">{customerId ? tr("Můj účet") : tr("Přihlásit se")}</span>
            </Link>
            <WishlistIconLink />
            <CartIconLink />
          </div>
        </div>

        <div className="order-3 w-full sm:order-2 sm:w-auto sm:max-w-70 sm:flex-1">
          <SearchBar dark />
        </div>

        <MobileCategoryMenu categories={categories} />

        <nav className="order-4 hidden w-full flex-wrap justify-center gap-x-6 gap-y-2 border-t border-white/10 pt-3 text-sm sm:flex">
          {categories
            .filter((c) => !c.hidden)
            .map((category) => (
              <Link
                key={category.id}
                href={`/kategorie/${category.fullSlug}`}
                className="shrink-0 font-medium text-white/70 hover:text-white"
              >
                {category.name}
              </Link>
            ))}
          {locale !== "sk" && (
            <Link
              href="/magazin"
              className="shrink-0 border-l border-white/10 pl-5 font-medium text-white/70 hover:text-white"
            >
              {tr("Magazín")}
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
