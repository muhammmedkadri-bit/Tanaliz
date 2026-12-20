# Tanaliz — Paraşüt Cari Takip ve Risk Analiz Motoru

Paraşüt'ten dışa aktarılan **İşlem Dökümü (PDF)** ekstrelerini koordinat bazlı olarak ayrıştıran, satır-satır matematiksel mutabakat doğrulaması yapan, **Decimal tabanlı FIFO borç eritme** ve **10 üzerinden şeffaf risk puanlama** sunan çok kullanıcılı web uygulaması.

## Özellikler

- **Mutabakat Kilidi:** Her satırda `Önceki Bakiye + Borç - Alacak = Yeni Bakiye` ve alt toplam kontrolü yapılır. `0,01` birim sapma varsa sistem hatalı veriyi kaydetmez.
- **Paraşüt Hareket Sınıflandırması:** Satış Faturaları, Ödeme/Program Aktarımları, Müşteriden Tahsilatlar (hizmet/masraf mahsupları dahil), İskontolar ve `Fiş / Fatura` (alış/iade/garanti mahsubu) ayrı kırılımlarla raporlanır.
- **FIFO + Yaşlandırma (Aging) + Eksi Bakiye Desteği:** Eksiye düşen bakiyeler (müşteri avansı) sonraki faturaları `0 gün` gecikmeyle kapatır. Hem kapanan borçların ağırlıklı eritme süresi hem de açık borçların yaşı (`0-15`, `16-30`, `31-60`, `61-90`, `90+` gün) hesaplanır.
- **10 Üzerinden Şeffaf Puanlama (v2):** Aşağıdaki "Puanlama Sistemi" bölümüne bakın. Kredi risk limiti puanı etkilemez, ayrıca izlenir.
- **Çok Kullanıcılı Şirket Yapısı:** `admin`, `analyst` ve `viewer` rolleriyle tüm ekip aynı güncel cari havuzunu paylaşır. Aynı müşteriye yeni PDF yüklendiğinde mükerrer satırlar atlanır ve puan geçmişi kaydedilir.
- **Excel (.xlsx) Dışa Aktarım:** Her müşteri için 3 sayfalı özet, açık borçlar ve hareket dökümü indirilebilir.

## Puanlama Sistemi (v2)

Puanlamanın ana kavramı **vadeden sonraki gecikme günüdür**. Paraşüt PDF'lerindeki vade alanı genelde fatura günüyle aynı olduğundan varsayılan vade **30 gün** kabul edilir (`backend/app/core/scoring.py` → `VARSAYILAN_VADE_GUN`). Her bileşen ayrı bir soruyu cevaplar; aynı kusur birden fazla kez cezalandırılmaz.

| Bileşen | Puan | Ölçtüğü şey |
|---|---|---|
| Ödeme Dakikliği | 35 | Kapanan + açık borçlarda tutar ağırlıklı ortalama gecikme. Eski olaylar 180 günlük yarı-ömürle hafifler; kendini düzelten müşteri ödüllendirilir. |
| Vadesi Geçmiş Açık Borç | 25 | Şu an vadesi geçmiş borcun büyüklüğü (açık borç veya aylık ciroya oranla) ve gecikme şiddeti. Vadesi gelmemiş borç cezalandırılmaz. |
| Borç Yükü | 20 | Açık bakiye ÷ son 12 ayın ortalama aylık cirosu (≤1 ay tam puan, 6+ ay sıfır). |
| Ödeme Davranışı | 20 | Vadesi geçmiş borç varken son tahsilattan geçen süre (10) + ödemelerin bakiyeyi kapatma gücü (10). |

**Veri güveni:** 8 borç hareketinden az veride, *yüksek* ham puan nötr 5,00'a doğru çekilir (az veriyle A alınamaz). Kötü puan yukarı çekilmez; az hareket kötü davranışı gizleyemez.

**Tavan kuralları** (uyarılarda gerekçesiyle gösterilir):
- Açık borcun %30'undan fazlası vadeden 90+ gün sonra hâlâ ödenmemişse en fazla **4,99 (D)**.
- Vadesi geçmiş borç varken 120+ gündür tahsilat yoksa en fazla **2,99 (E)**.

**Notlar:** A ≥ 8,50 · B ≥ 7,00 · C ≥ 5,00 · D ≥ 3,00 · E < 3,00. Tüm eğriler parçalı doğrusaldır; eşik sınırlarında keskin sıçrama yoktur.

## Hızlı Başlangıç (Lokal)

### 1. Tek Port Üzerinden Çalıştırma (Backend + Build Edilmiş Frontend)
```bash
cd backend
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Tarayıcıdan `http://127.0.0.1:8000` adresini açın; ilk açılışta **İlk Yönetici Kurulumu** ekranı gelecektir.

### 2. Geliştirme Modu (Backend + Vite Dev Server)
Terminal 1 (Backend):
```bash
cd backend
.venv/bin/uvicorn app.main:app --reload --port 8000
```
Terminal 2 (Frontend):
```bash
cd frontend
npm run dev
```
Tarayıcıdan `http://localhost:5173` adresine gidin.

## Buluta Deploy (Render + Neon PostgreSQL)

1. [Neon](https://neon.tech) üzerinde ücretsiz bir PostgreSQL projesi oluşturup `Connection String` (`postgresql://...`) adresini kopyalayın.
2. Bu projeyi kendi özel (**Private**) GitHub reponuza gönderin (`.gitignore` gereği `*.pdf` müşteri ekstreleri ve lokal veritabanları repoya dahil edilmez).
3. [Render](https://render.com) panelinden **New -> Blueprint** seçip GitHub reponuzu bağlayın (`render.yaml` otomatik algılanır).
4. Kurulum ekranında `DATABASE_URL` alanına Neon bağlantı adresinizi yapıştırıp **Deploy** deyin.

## Buluta Deploy (Docker Compose / VPS)

1. `.env.example` dosyasını `.env` olarak kopyalayıp güçlü şifreler girin:
   ```bash
   cp .env.example .env
   ```
2. Docker Compose ile PostgreSQL + Uygulama konteynerini başlatın:
   ```bash
   docker compose up -d --build
   ```
   Railway / Render / Fly.io gibi PaaS platformlarında ise doğrudan kök dizindeki `Dockerfile` kullanılıp `DATABASE_URL` (PostgreSQL) ve `JWT_SECRET_KEY` ortam değişkenlerinin tanımlanması yeterlidir.

## Testleri Çalıştırma

```bash
backend/.venv/bin/pytest -v backend/app/tests
```
