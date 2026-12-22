import Link from "next/link";

/**
 * Pager for the admin lists. The old one printed every page number in one
 * non-wrapping row, which ran off the edge of a phone screen as soon as there
 * were more than ~8 pages and could not be scrolled by thumb. This one shows
 * big Previous / Next buttons, "Strana X z N", and a short window of numbers
 * (first, last, and two either side of the current page) that wraps.
 * On a computer (sm and up) it shows the original compact row with every page number.
 */
export function AdminPager({
  basePath,
  params,
  page,
  totalPages,
}: {
  basePath: string;
  params?: Record<string, string>;
  page: number;
  totalPages: number;
}) {
  if (totalPages <= 1) return null;

  const current = Math.min(Math.max(1, page), totalPages);
  const hrefFor = (p: number) =>
    `${basePath}?${new URLSearchParams({ ...(params ?? {}), page: String(p) })}`;

  // 1 … c-2 c-1 c c+1 c+2 … N, with the gaps shown as an ellipsis.
  const wanted = new Set<number>([1, totalPages]);
  for (let p = current - 2; p <= current + 2; p++)
    if (p >= 1 && p <= totalPages) wanted.add(p);
  const sorted = [...wanted].sort((a, b) => a - b);
  const items: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) items.push("gap");
    items.push(p);
  });

  const stepClass =
    "flex min-h-11 flex-1 items-center justify-center rounded border border-line px-4 text-sm font-medium sm:flex-none";
  const disabledClass = "pointer-events-none opacity-40";

  return (
    <>
      <nav
        aria-label="Stránkování"
        className="hidden flex-wrap justify-center gap-2 sm:flex"
      >
        {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
          <Link
            key={p}
            href={hrefFor(p)}
            aria-current={p === current ? "page" : undefined}
            className={`rounded px-3 py-1 text-sm ${p === current ? "bg-ink text-white" : "border border-line"}`}
          >
            {p}
          </Link>
        ))}
      </nav>
      <nav
        aria-label="Stránkování"
        className="flex flex-col items-center gap-3 sm:hidden"
      >
        <div className="flex w-full max-w-md items-stretch gap-2">
          {current > 1 ? (
            <Link href={hrefFor(current - 1)} className={stepClass}>
              ‹ Předchozí
            </Link>
          ) : (
            <span
              className={`${stepClass} ${disabledClass}`}
              aria-disabled="true"
            >
              ‹ Předchozí
            </span>
          )}
          {current < totalPages ? (
            <Link href={hrefFor(current + 1)} className={stepClass}>
              Další ›
            </Link>
          ) : (
            <span
              className={`${stepClass} ${disabledClass}`}
              aria-disabled="true"
            >
              Další ›
            </span>
          )}
        </div>
        <p className="text-xs text-accent-2">
          Strana {current} z {totalPages}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {items.map((item, i) =>
            item === "gap" ? (
              <span key={`gap-${i}`} className="px-1 text-sm text-accent-2">
                …
              </span>
            ) : (
              <Link
                key={item}
                href={hrefFor(item)}
                aria-current={item === current ? "page" : undefined}
                className={`flex min-h-11 min-w-11 items-center justify-center rounded px-3 text-sm ${
                  item === current ? "bg-ink text-white" : "border border-line"
                }`}
              >
                {item}
              </Link>
            ),
          )}
        </div>
      </nav>
    </>
  );
}
