import { webBrand } from "../brand";

export function WebWordmark({ size }: { size: "auth" | "sidebar" }) {
  return (
    <span className="inline-flex min-w-0 shrink items-center" data-testid="web-wordmark">
      <img
        className={size === "auth" ? "h-auto w-48 max-w-full" : "h-auto w-24 max-w-full"}
        src={webBrand.wordmarkPath}
        alt={webBrand.name}
        width={960}
        height={224}
      />
    </span>
  );
}
