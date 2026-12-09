export type TranslationDirection = { sourceLanguage: "zh"; targetLanguage: "en" } | { sourceLanguage: "en"; targetLanguage: "zh" };

type TranslationPlan = TranslationDirection | "notation" | "unsupported" | "undetermined";

const toEnglish: TranslationDirection = { sourceLanguage: "zh", targetLanguage: "en" };
const toChinese: TranslationDirection = { sourceLanguage: "en", targetLanguage: "zh" };

export async function planTranslation(text: string): Promise<TranslationPlan> {
  const normalized = text.normalize("NFKC");
  const hanCount = normalized.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latinCount = normalized.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const isFormula = /^[A-Za-z0-9\s()[\]{}.,^_+=*/-]+$/u.test(normalized)
    && !/[A-Za-z]{2}/.test(normalized) && /[0-9=+*/^_]/u.test(normalized);
  if (!/\p{L}/u.test(normalized) || isFormula) return "notation";
  if (!hanCount && !latinCount) return "unsupported";

  const mostlyHan = hanCount > 0 && hanCount * 2 >= latinCount;
  if ((mostlyHan || latinCount < 6) && /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(normalized)) {
    return "unsupported";
  }

  const { eld } = await import("eld/small");
  const detected = eld.detect(normalized);
  const reliable = detected.isReliable();
  if (mostlyHan && (!reliable || detected.language === "zh" || detected.language === "en")) return toEnglish;
  if (detected.language === "zh" && hanCount && reliable) return toEnglish;
  if (detected.language === "en" && latinCount) return toChinese;

  const scores = detected.getScores();
  const englishScore = scores.en ?? 0;
  // Short English technical terms can rank close to other Latin-script languages.
  const bestScore = scores[detected.language] ?? 0;
  if (latinCount && englishScore >= 0.55 && bestScore - englishScore <= 0.12) return toChinese;
  return reliable ? "unsupported" : "undetermined";
}
