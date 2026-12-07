// next/navigation yerine tarayıcı URL'sini okuyan minimal karşılık.
export function useSearchParams() {
  return new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '')
}
