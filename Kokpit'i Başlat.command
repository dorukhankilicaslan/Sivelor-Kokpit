#!/bin/bash
# Sivelor Kokpit — Mac'te çift tıklayarak başlatma.
# İlk çalıştırmada bağımlılıkları kurar ve derler; sonra tarayıcıda açar.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js bulunamadı. https://nodejs.org adresinden LTS sürümünü kurup tekrar deneyin."
  read -n 1 -s -r -p "Kapatmak için bir tuşa basın..."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "İlk kurulum: bağımlılıklar yükleniyor..."
  npm install --no-audit --no-fund || exit 1
fi

if [ ! -d dist ] || [ -n "$(find src index.html -newer dist -print -quit 2>/dev/null)" ]; then
  echo "Derleniyor..."
  npm run build || exit 1
fi

echo "Kokpit açılıyor: http://localhost:4173  (kapatmak için bu pencerede Ctrl+C)"
npx vite preview --port 4173 --open
