import { useCallback, useEffect, useState } from 'react';

export type AppLocale =
  | 'zh-Hans'
  | 'zh-Hant'
  | 'en'
  | 'ja'
  | 'ko'
  | 'es'
  | 'pt-BR'
  | 'fr';

export interface LocaleOption {
  id: AppLocale;
  label: string;
  nativeLabel: string;
  englishLabel: string;
  shortLabel: string;
  intlLocale: string;
}

export const SUPPORTED_LOCALES: readonly LocaleOption[] = [
  { id: 'zh-Hans', label: '简体中文', nativeLabel: '简体中文', englishLabel: 'Simplified Chinese', shortLabel: '简中', intlLocale: 'zh-CN' },
  { id: 'zh-Hant', label: '繁體中文', nativeLabel: '繁體中文', englishLabel: 'Traditional Chinese', shortLabel: '繁中', intlLocale: 'zh-TW' },
  { id: 'en', label: 'English', nativeLabel: 'English', englishLabel: 'English', shortLabel: 'EN', intlLocale: 'en-US' },
  { id: 'ja', label: '日本語', nativeLabel: '日本語', englishLabel: 'Japanese', shortLabel: 'JA', intlLocale: 'ja-JP' },
  { id: 'ko', label: '한국어', nativeLabel: '한국어', englishLabel: 'Korean', shortLabel: 'KO', intlLocale: 'ko-KR' },
  { id: 'es', label: 'Español', nativeLabel: 'Español', englishLabel: 'Spanish', shortLabel: 'ES', intlLocale: 'es-ES' },
  { id: 'pt-BR', label: 'Português', nativeLabel: 'Português', englishLabel: 'Portuguese', shortLabel: 'PT', intlLocale: 'pt-BR' },
  { id: 'fr', label: 'Français', nativeLabel: 'Français', englishLabel: 'French', shortLabel: 'FR', intlLocale: 'fr-FR' },
] as const;

export const LOCALE_STORAGE_KEY = 'gzchart-locale-v1';

const LOCALE_META_MAP = new Map<AppLocale, LocaleOption>(
  SUPPORTED_LOCALES.map((opt) => [opt.id, opt])
);

const dictCache = new Map<AppLocale, Record<string, string>>();
const dictInflight = new Map<AppLocale, Promise<Record<string, string>>>();

function matchSupportedLocale(raw: unknown): AppLocale | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!lower) return null;
  if (
    lower === 'zh-hant' ||
    lower.startsWith('zh-hant-') ||
    lower === 'zh-tw' ||
    lower.startsWith('zh-tw-') ||
    lower === 'zh-hk' ||
    lower.startsWith('zh-hk-') ||
    lower === 'zh-mo' ||
    lower.startsWith('zh-mo-')
  ) {
    return 'zh-Hant';
  }
  if (
    lower === 'zh' ||
    lower === 'zh-hans' ||
    lower.startsWith('zh-hans-') ||
    lower === 'zh-cn' ||
    lower.startsWith('zh-cn-') ||
    lower === 'zh-sg' ||
    lower.startsWith('zh-sg-')
  ) {
    return 'zh-Hans';
  }
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja';
  if (lower === 'ko' || lower.startsWith('ko-')) return 'ko';
  if (lower === 'es' || lower.startsWith('es-')) return 'es';
  if (lower === 'pt' || lower.startsWith('pt-')) return 'pt-BR';
  if (lower === 'fr' || lower.startsWith('fr-')) return 'fr';
  return null;
}

export function detectSystemLocale(): AppLocale {
  if (typeof navigator === 'undefined') return 'en';
  const candidates: string[] = [];
  if (Array.isArray(navigator.languages)) {
    for (const tag of navigator.languages) {
      if (typeof tag === 'string') candidates.push(tag);
    }
  }
  if (typeof navigator.language === 'string') {
    candidates.push(navigator.language);
  }
  for (const tag of candidates) {
    const matched = matchSupportedLocale(tag);
    if (matched) return matched;
  }
  return 'en';
}

function normalizeLocale(raw: unknown): AppLocale {
  return matchSupportedLocale(raw) ?? 'en';
}

function readStoredLocale(): AppLocale {
  if (typeof window === 'undefined') return 'en';
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (!raw) return detectSystemLocale();
    return matchSupportedLocale(raw) ?? detectSystemLocale();
  } catch {
    return detectSystemLocale();
  }
}

let currentLocale: AppLocale = readStoredLocale();
const listeners = new Set<(locale: AppLocale) => void>();

function applyDocumentLang(locale: AppLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = LOCALE_META_MAP.get(locale)?.intlLocale || 'zh-CN';
}

function notifyListeners(locale: AppLocale): void {
  for (const cb of Array.from(listeners)) {
    try {
      cb(locale);
    } catch {
      // ignore listener failure
    }
  }
}

async function importLocalePack(locale: AppLocale): Promise<Record<string, string>> {
  switch (locale) {
    case 'zh-Hant':
      return (await import('./locales/zh-Hant')).default;
    case 'ja':
      return (await import('./locales/ja')).default;
    case 'ko':
      return (await import('./locales/ko')).default;
    case 'es':
      return (await import('./locales/es')).default;
    case 'pt-BR':
      return (await import('./locales/pt-BR')).default;
    case 'fr':
      return (await import('./locales/fr')).default;
    default:
      return {};
  }
}

export async function loadLocaleDictionary(locale: AppLocale): Promise<Record<string, string>> {
  if (locale === 'zh-Hans' || locale === 'en') return {};
  const cached = dictCache.get(locale);
  if (cached) return cached;
  const inflight = dictInflight.get(locale);
  if (inflight) return inflight;
  const promise = importLocalePack(locale)
    .then((mod) => {
      dictCache.set(locale, mod || {});
      return mod || {};
    })
    .catch(() => {
      const empty: Record<string, string> = {};
      dictCache.set(locale, empty);
      return empty;
    })
    .finally(() => {
      dictInflight.delete(locale);
    });
  dictInflight.set(locale, promise);
  return promise;
}

applyDocumentLang(currentLocale);

if (currentLocale !== 'zh-Hans' && currentLocale !== 'en') {
  void loadLocaleDictionary(currentLocale).then(() => {
    notifyListeners(currentLocale);
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== LOCALE_STORAGE_KEY) return;
    const next = e.newValue ? (matchSupportedLocale(e.newValue) ?? detectSystemLocale()) : detectSystemLocale();
    if (next === currentLocale) return;
    currentLocale = next;
    applyDocumentLang(next);
    if (next !== 'zh-Hans' && next !== 'en' && !dictCache.has(next)) {
      void loadLocaleDictionary(next).then(() => {
        if (currentLocale === next) notifyListeners(next);
      });
    } else {
      notifyListeners(next);
    }
  });
}

export function getLocale(): AppLocale {
  return currentLocale;
}

export function getIntlLocale(locale: AppLocale = currentLocale): string {
  return LOCALE_META_MAP.get(locale)?.intlLocale || 'zh-CN';
}

export function setLocale(next: AppLocale): void {
  const normalized = normalizeLocale(next);
  const apply = () => {
    if (normalized === currentLocale && dictCache.has(normalized)) return;
    currentLocale = normalized;
    applyDocumentLang(normalized);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
    notifyListeners(normalized);
  };

  if (normalized === 'zh-Hans' || normalized === 'en' || dictCache.has(normalized)) {
    if (normalized === currentLocale) return;
    currentLocale = normalized;
    applyDocumentLang(normalized);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
    notifyListeners(normalized);
    return;
  }

  void loadLocaleDictionary(normalized).then(apply);
}

export function subscribeLocale(cb: (locale: AppLocale) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function t(zh: string, en: string, locale: AppLocale = currentLocale): string {
  if (locale === 'zh-Hans') return zh;
  if (locale === 'en') return en;
  const dict = dictCache.get(locale);
  if (dict && Object.prototype.hasOwnProperty.call(dict, en)) {
    return dict[en];
  }
  return en;
}

export function tf(
  zh: string,
  en: string,
  params: Record<string, string | number>,
  locale: AppLocale = currentLocale
): string {
  let out = t(zh, en, locale);
  for (const [k, v] of Object.entries(params)) {
    out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}

export function useLocale() {
  const [locale, setLocaleState] = useState<AppLocale>(() => getLocale());
  const [, setDictVersion] = useState(0);

  useEffect(() => {
    setLocaleState(getLocale());
    return subscribeLocale((next) => {
      setLocaleState(next);
      setDictVersion((v) => v + 1);
    });
  }, []);

  const changeLocale = useCallback((next: AppLocale) => {
    setLocale(next);
  }, []);

  const tr = useCallback(
    (zh: string, en: string) => t(zh, en, locale),
    [locale]
  );

  const trf = useCallback(
    (zh: string, en: string, params: Record<string, string | number>) =>
      tf(zh, en, params, locale),
    [locale]
  );

  return {
    locale,
    setLocale: changeLocale,
    isEn: locale === 'en',
    t: tr,
    tf: trf,
  };
}

const MARKET_LABEL_EN_MAP: Record<string, string> = {
  '全部': 'All',
  '全部来源': 'All Sources',
  '全部分类': 'All Categories',
  '加密货币': 'Crypto',
  '加密货币/市值': 'Crypto / Market Cap',
  '股票': 'Stocks',
  '股票/股票代币': 'Stocks / Tokens',
  '美股/股票合约': 'Stock Perpetuals',
  '股票代币': 'Stock Tokens',
  'ETF/传统金融': 'ETF / TradFi',
  'ETF/法币': 'ETF / Fiat',
  'ETF/债券/宏观': 'ETF / Bonds / Macro',
  '股指': 'Indices',
  '外汇': 'Forex',
  '贵金属': 'Metals',
  '贵金属/RWA': 'Metals / RWA',
  '原油/大宗': 'Commodities',
  'Binance 合约': 'Binance Futures',
  'Binance 现货': 'Binance Spot',
  'Binance 币本位': 'Binance Coin-M',
  'OKX 合约': 'OKX Futures',
  'OKX 现货': 'OKX Spot',
  'Bybit 合约': 'Bybit Futures',
  'Bybit 现货': 'Bybit Spot',
  '合约 · USD-M': 'Futures · USD-M',
  '合约 · 币本位': 'Futures · Coin-M',
  '现货 · Spot': 'Spot',
};

const MARKET_TERM_REPLACEMENTS: Partial<Record<AppLocale, Array<[RegExp, string]>>> = {
  'zh-Hant': [
    [/美股\/股票合約/g, '美股/股票合約'],
    [/Stock Perp/g, '股票永續'],
    [/Stock Token/g, '股票代幣'],
    [/Coin-M Perp/g, '幣本位永續'],
    [/Inverse Perp/g, '反向永續'],
    [/Perpetual/g, '永續合約'],
    [/Futures/g, '合約'],
    [/Spot/g, '現貨'],
    [/Crypto/g, '加密貨幣'],
    [/Metals/g, '貴金屬'],
    [/Commodities/g, '原油/大宗'],
    [/Indices/g, '股指'],
    [/Index/g, '股指'],
    [/Forex/g, '外匯'],
    [/Stocks/g, '股票'],
    [/Stock/g, '股票'],
  ],
  ja: [
    [/Stock Perp/g, '株式無期限'],
    [/Stock Token/g, '株式トークン'],
    [/Coin-M Perp/g, 'コイン担保無期限'],
    [/Inverse Perp/g, 'インバース無期限'],
    [/Perpetual/g, '無期限先物'],
    [/Futures/g, '先物'],
    [/Spot/g, '現物'],
    [/Crypto/g, '暗号資産'],
    [/Metals/g, '貴金属'],
    [/Commodities/g, 'コモディティ'],
    [/Indices/g, '指数'],
    [/Index/g, '指数'],
    [/Forex/g, '為替'],
    [/Stocks/g, '株式'],
    [/Stock/g, '株式'],
  ],
  ko: [
    [/Stock Perp/g, '주식 무기한'],
    [/Stock Token/g, '주식 토큰'],
    [/Coin-M Perp/g, '코인 마진 무기한'],
    [/Inverse Perp/g, '인버스 무기한'],
    [/Perpetual/g, '무기한 선물'],
    [/Futures/g, '선물'],
    [/Spot/g, '현물'],
    [/Crypto/g, '암호화폐'],
    [/Metals/g, '귀금속'],
    [/Commodities/g, '원자재'],
    [/Indices/g, '지수'],
    [/Index/g, '지수'],
    [/Forex/g, '외환'],
    [/Stocks/g, '주식'],
    [/Stock/g, '주식'],
  ],
  es: [
    [/Stock Perp/g, 'Perp. Acción'],
    [/Stock Token/g, 'Token Acción'],
    [/Coin-M Perp/g, 'Perp. Coin-M'],
    [/Inverse Perp/g, 'Perp. Inverso'],
    [/Perpetual/g, 'Perpetuo'],
    [/Futures/g, 'Futuros'],
    [/Spot/g, 'Spot'],
    [/Crypto/g, 'Cripto'],
    [/Metals/g, 'Metales'],
    [/Commodities/g, 'Materias primas'],
    [/Indices/g, 'Índices'],
    [/Index/g, 'Índice'],
    [/Forex/g, 'Divisas'],
    [/Stocks/g, 'Acciones'],
    [/Stock/g, 'Acción'],
  ],
  'pt-BR': [
    [/Stock Perp/g, 'Perp. Ação'],
    [/Stock Token/g, 'Token Ação'],
    [/Coin-M Perp/g, 'Perp. Coin-M'],
    [/Inverse Perp/g, 'Perp. Inverso'],
    [/Perpetual/g, 'Perpétuo'],
    [/Futures/g, 'Futuros'],
    [/Spot/g, 'À vista'],
    [/Crypto/g, 'Cripto'],
    [/Metals/g, 'Metais'],
    [/Commodities/g, 'Commodities'],
    [/Indices/g, 'Índices'],
    [/Index/g, 'Índice'],
    [/Forex/g, 'Forex'],
    [/Stocks/g, 'Ações'],
    [/Stock/g, 'Ação'],
  ],
  fr: [
    [/Stock Perp/g, 'Perp. Action'],
    [/Stock Token/g, 'Token Action'],
    [/Coin-M Perp/g, 'Perp. Coin-M'],
    [/Inverse Perp/g, 'Perp. Inverse'],
    [/Perpetual/g, 'Perpétuel'],
    [/Futures/g, 'Contrats'],
    [/Spot/g, 'Comptant'],
    [/Crypto/g, 'Crypto'],
    [/Metals/g, 'Métaux'],
    [/Commodities/g, 'Matières premières'],
    [/Indices/g, 'Indices'],
    [/Index/g, 'Indice'],
    [/Forex/g, 'Forex'],
    [/Stocks/g, 'Actions'],
    [/Stock/g, 'Action'],
  ],
};

function normalizeMarketLabelToEn(raw: string): string {
  if (MARKET_LABEL_EN_MAP[raw]) return MARKET_LABEL_EN_MAP[raw];
  return raw
    .replace(/美股\/股票合约/g, 'Stock Perp')
    .replace(/股票代币/g, 'Stock Token')
    .replace(/ETF\/传统金融/g, 'ETF / TradFi')
    .replace(/ETF\/法币/g, 'ETF / Fiat')
    .replace(/贵金属\/RWA/g, 'Metals / RWA')
    .replace(/原油\/大宗/g, 'Commodities')
    .replace(/永续合约/g, 'Perpetual')
    .replace(/币本位永续/g, 'Coin-M Perp')
    .replace(/反向永续/g, 'Inverse Perp')
    .replace(/合约/g, 'Futures')
    .replace(/现货/g, 'Spot')
    .replace(/贵金属/g, 'Metals')
    .replace(/加密货币/g, 'Crypto')
    .replace(/股指/g, 'Index')
    .replace(/外汇/g, 'Forex')
    .replace(/股票/g, 'Stock');
}

export function translateMarketLabel(raw?: string | null, locale: AppLocale = currentLocale): string {
  if (!raw) return '';
  if (locale === 'zh-Hans') return raw;
  const enVal = normalizeMarketLabelToEn(raw);
  if (locale === 'en') return enVal;
  const dict = dictCache.get(locale);
  if (dict && Object.prototype.hasOwnProperty.call(dict, enVal)) {
    return dict[enVal];
  }
  const rules = MARKET_TERM_REPLACEMENTS[locale];
  if (!rules) return enVal;
  let out = enVal;
  for (const [re, rep] of rules) {
    out = out.replace(re, rep);
  }
  return out;
}
