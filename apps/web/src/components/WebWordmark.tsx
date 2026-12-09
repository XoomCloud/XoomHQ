import { webBrand } from "../brand";

export function WebWordmark({ size }: { size: "auth" | "sidebar" }) {
  if (size === "auth") {
    return (
      <img
        alt={webBrand.name}
        className="h-auto w-52 max-w-full"
        data-testid="web-wordmark"
        src={webBrand.wordmarkPath}
        width={620}
        height={207}
      />
    );
  }

  return (
    <span
      className="inline-flex min-w-0 shrink items-center gap-2 text-body-sm font-semibold tracking-tight"
      data-testid="web-wordmark"
    >
      <img
        aria-hidden="true"
        alt=""
        className="shrink-0 rounded-md"
        src={webBrand.iconPath}
        width={20}
        height={20}
      />
      <span className="truncate">{webBrand.name}</span>
    </span>
  );
}
