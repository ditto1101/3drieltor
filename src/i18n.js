// English texts are the keys. Other languages are looked up; anything missing stays English.
const DICTS = { uz: () => import('./i18n/uz.js'), ru: () => import('./i18n/ru.js') };
export const LANGS = { en: 'English', uz: 'Oʻzbekcha', ru: 'Русский' };
const KEY = '3drieltor-lang';
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const asked = new URLSearchParams(location.search).get('lang');
export const lang = [asked, saved(), ...navigator.languages.map((l) => l.slice(0, 2))].find((l) => l in LANGS) ?? 'en';
let dict = {};
export async function loadLanguage() { document.documentElement.lang = lang; if (DICTS[lang]) dict = (await DICTS[lang]()).default; }
export const locale = () => ({ en: 'en-US', uz: 'uz-UZ', ru: 'ru-RU' }[lang]);
export function setLanguage(l) { try { localStorage.setItem(KEY, l); } catch { /* not remembered */ } const u = new URL(location.href); u.searchParams.delete('lang'); if (u.href !== location.href) location.replace(u); else location.reload(); }
export function t(text, vars) { let s = dict[text] ?? text; if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v); return s; }
