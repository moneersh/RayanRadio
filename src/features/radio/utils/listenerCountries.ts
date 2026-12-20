import { getAllCountryCodes, getCountryName, isValidCountryCode, type CountryCode } from "vue3-flag-icons";
import { getAssetPath } from "../../../utils/assets";

export interface ListenerCountry {
  country: string;
  listeners: number;
  countryCode?: string;
}

export interface DisplayListenerCountry extends ListenerCountry {
  label: string;
  flag: string | null;
  flagCode: CountryCode | null;
  resolvedCountryCode: CountryCode | null;
}

const nameKey = (name: string) => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
const aliasKey = (name: string) => name.normalize("NFKC").toLowerCase()
  .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
  .replace(/\p{M}/gu, "").replace(/\s+/gu, " ").trim();
// Older public feeds supply names without ISO codes.
const codesByName = new Map(getAllCountryCodes()
  .filter(code => /^[a-z]{2}$/.test(code) && code !== "xx")
  .map(code => [nameKey(getCountryName(code)), code as CountryCode]));
codesByName.set("turkey", "tr");
codesByName.set("turkiye", "tr");
codesByName.set("thenetherlands", "nl");

const aliases = new Map<string, CountryCode>([
  ...["sy", "syria", "syrian arab republic", "سوريا", "سورية", "suwayda", "sweida", "as-suwayda", "السويداء"]
    .map(name => [name, "sy"] as [string, CountryCode]),
  ...["il", "israel", "isreal", "إسرائيل", "اسرائيل", "golan heights", "هضبة الجولان", "الجولان"]
    .map(name => [name, "il"] as [string, CountryCode]),
]);

/** Public labels and flags are aliases; provider rows and measurements stay unchanged. */
export function displayListenerCountry(country: ListenerCountry): DisplayListenerCountry {
  const code = typeof country.countryCode === "string" ? country.countryCode.trim().toLowerCase() : "";
  const suppliedCode = /^[a-z]{2}$/.test(code) && code !== "xx" && isValidCountryCode(code)
    ? code as CountryCode : null;
  const alias = suppliedCode === "sy" || suppliedCode === "il" ? suppliedCode : aliases.get(aliasKey(country.country));
  const resolvedCountryCode = alias || suppliedCode || codesByName.get(nameKey(country.country)) || null;
  const label = resolvedCountryCode === "sy" ? "Suwayda"
    : resolvedCountryCode === "il" ? "Golan Heights" : country.country;
  const druzeFlag = resolvedCountryCode === "sy" || resolvedCountryCode === "il";
  return {
    ...country,
    label,
    flag: druzeFlag ? getAssetPath("assets/flags/suwayda.svg") : null,
    flagCode: druzeFlag ? null : resolvedCountryCode,
    resolvedCountryCode,
  };
}
