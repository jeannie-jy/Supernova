export function loginReturnPath(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u0020\u007f]/.test(value)
  ) return "/create";

  const target = new URL(value, "https://supernova.invalid");
  if (target.origin !== "https://supernova.invalid" || target.pathname.startsWith("//")) {
    return "/create";
  }
  return target.pathname + target.search + target.hash;
}
