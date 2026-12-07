# Sivelor Kokpit (standalone)

`sivelor-monorepo` içindeki panelin **Workspace / Kokpit** araçlarının bağımsız, yerel kopyası.
Supabase'e, giriş yapmaya ya da internete ihtiyaç duymaz; her şey tarayıcıda, bu bilgisayarda çalışır.

## Araçlar
- **Montaj** (imposition)
- **Barkod** (barkod ve QR)
- **Numara** (vektör numaratör ve PDF üzerine numaralandırma)
- **Renk** (CMYK skala)
- **Kesim** (diecut, 2D ve 3D önizleme)
- **Stüdyo** (Diecut Studio, şablon düzenleme)

## Mac'te çalıştırma
Gereken tek şey **Node.js** (LTS): https://nodejs.org

**Kolay yol:** Klasördeki `Kokpit'i Başlat.command` dosyasına çift tıkla.
İlk açılışta bağımlılıkları kurar (1-2 dakika), sonra tarayıcıda http://localhost:4173 açılır.
Mac ilk seferde "tanımlanamayan geliştirici" uyarısı verirse dosyaya sağ tıklayıp **Aç** de.

**Terminalden:**
```bash
npm install
npm start        # derler ve http://localhost:4173 adresinde açar
npm run dev      # geliştirme modu (kod değişince anında yenilenir)
```

## Panelden farkları
- Giriş ve rol kontrolü yok; Stüdyo dahil bütün araçlar açık.
- Diecut şablonları Supabase yerine tarayıcının yerel deposunda (localStorage) tutulur.
  Koddaki parametrik şablonlar her zaman listede. Panelin veritabanındaki ek şablonları
  Stüdyo'daki JSON "Aktar/Yükle" ile tek tek taşıyabilirsin.
- PDF.js worker'ı pakete dahil; internet olmadan da çalışır.
- Panelde zaten kapalı olan Prepress ve Puzzle araçları alınmadı.

## Yapı
- `src/Workspace.tsx`: kokpit kabuğu (sol menü)
- `src/tools/`: araçlar (panelden kopyalandı)
- `src/lib/`: ortak sabitler, prepress yardımcıları, print-job store, yerel şablon deposu
- `src/shims/`: `next/dynamic` ve `next/navigation` için küçük yerel karşılıklar

## Online demo (GitHub Pages)
`.github/workflows/pages.yml`, `main` (veya `kokpit-standalone`) branch'ine her push'ta uygulamayı derleyip
GitHub Pages'e yayınlar. Depoda **Settings → Pages → Source = GitHub Actions** seçili olmalı.

Canlı demo: https://dorukhankilicaslan.github.io/Sivelor-Kokpit/
