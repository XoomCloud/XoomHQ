import { webBrand } from "../brand";

export function WebWordmark({ size }: { size: "auth" | "sidebar" }) {
  const auth = size === "auth";
  const iconSize = auth ? 48 : 20;

  return (
    <span
      className={`inline-flex min-w-0 shrink items-center gap-2 font-semibold tracking-tight ${auth ? "text-2xl" : "text-body-sm"}`}
      data-testid="web-wordmark"
    >
      <img
        aria-hidden="true"
        alt=""
        className={`shrink-0 ${auth ? "rounded-xl" : "rounded-md"}`}
        src={webBrand.iconPath}
        width={iconSize}
        height={iconSize}
      />
      <span className="truncate">{webBrand.name}</span>
    </span>
  );
}
