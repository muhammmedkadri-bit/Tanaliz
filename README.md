# Tanaliz — Paraşüt Cari Takip ve Risk Analiz Motoru

Paraşüt'ten dışa aktarılan **İşlem Dökümü (PDF)** ekstrelerini koordinat bazlı olarak ayrıştıran, satır-satır matematiksel mutabakat doğrulaması yapan, **Decimal tabanlı FIFO borç eritme** ve **10 üzerinden şeffaf risk puanlama** sunan çok kullanıcılı web uygulaması.

## Özellikler

- **Mutabakat Kilidi:** Her satırda `Önceki Bakiye + Borç - Alacak = Yeni Bakiye` ve alt toplam kontrolü yapılır. `0,01` birim sapma varsa sistem hatalı veriyi kaydetmez.
- **Paraşüt Hareket Sınıflandırması:** Satış Faturaları, Ödeme/Program Aktarımları, Müşteriden Tahsilatlar (hizmet/masraf mahsupları dahil), İskontolar ve `Fiş / Fatura` (alış/iade/garanti mahsubu) ayrı kırılımlarla raporlanır.
- **FIFO + Yaşlandırma (Aging) + Eksi Bakiye Desteği:** Eksiye düşen bakiyeler (müşteri avansı) sonraki faturaları `0 gün` gecikmeyle kapatır. Hem kapanan borçların ağırlıklı eritme süresi hem de açık borçların yaşı (`0-15`, `16-30`, `31-60`, `61-90`, `90+` gün) hesaplanır.
- **10 Üzerinden Şeffaf Puanlama (v3):** Aşağıdaki "Puanlama Sistemi" bölümüne bakın. Kredi risk limiti puanı etkilemez, ayrıca izlenir.
- **Çok Kullanıcılı Şirket Yapısı:** `admin`, `analyst` ve `viewer` rolleriyle tüm ekip aynı güncel cari havuzunu paylaşır. Aynı müşteriye yeni PDF yüklendiğinde mükerrer satırlar atlanır ve puan geçmişi kaydedilir.
- **Excel (.xlsx) Dışa Aktarım:** Her müşteri için 3 sayfalı özet, açık borçlar ve hareket dökümü indirilebilir.

## Puanlama Sistemi (v3 — bakiye bazlı)

Puan, faturaları ödemelerle eşleştiren FIFO yerine **cari hesabın tüm zamanlardaki günlük bakiye serisi ve gerçek tahsilatlar** üzerinden hesaplanır (`backend/app/core/balance.py`, `backend/app/core/scoring.py`). FIFO motoru yalnızca açık bakiye yaşlandırma tablosu için kalır.

**Gerçek ödeme sayılanlar:** Müşteriden Tahsilat ve alış faturaları (`Fiş / Fatura`). İskonto, iade ve garanti kayıtları bakiyeyi düşürür ama ödeme sayılmaz.

| Bileşen | Puan | Ölçtüğü şey |
|---|---|---|
| Bakiye Eritme Ortalaması | 50 | Tüm zamanlar ortalama bakiye ÷ günlük ortalama gerçek tahsilat: borç, müşterinin ödeme hızıyla ortalama kaç günde eriyor (≤35 gün tam puan). |
| Borç Yükü ve Tahsilat Oranı | 30 | Bugünkü bakiye ÷ aylık ortalama satış (≤1,15 ay ≈ 35 gün tam puan). |
| Ödeme Gücü | 20 | Ödemelerin, ödeme anındaki bakiyenin ortalama ne kadarını kapattığı. |

**Kategoriler (vade herkes için 35 gün):**
- **Kara Liste:** bakiye eritme ortalaması **45 gün ve üzeri** veya risk sınıfı D/E. Puan en fazla **4,99**; tavan 90 günde 2,99'a, 180 günde 0,99'a iner.
- **Riskli:** Kara Listede olmayan ve bakiye eritme ortalaması **36–44 gün** olan (puan en fazla 6,99), puanı 5,00–6,99 olan veya **Erimeyen Borçlanma** rozetli müşteriler. Kara Listedeki müşteriler Riskli sayfasında gösterilmez.
- **Geciken Müşteriler** sayfası bilgi amaçlıdır: açık bakiyesi olup son ödemesinin üzerinden 35 günden fazla geçenleri listeler, kategoriyi etkilemez.

Ödemeler arasında boşluk bırakan ama borcunu ortalamada hızlı eriten sadık müşteri cezalandırılmaz. Az hareketli müşteri de cezalandırılmaz: bir alış ve zamanında bir ödeme 10 puan alabilir.

**Notlar:** A ≥ 8,50 · B ≥ 7,00 · C ≥ 5,00 · D ≥ 3,00 · E < 3,00.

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
