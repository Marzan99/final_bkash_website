# bKash Automation System — কীভাবে চালাবেন (Run Guide)

এই সিস্টেমের **৩টা অংশ**:

| অংশ | ফোল্ডার | কাজ |
|-----|---------|-----|
| 🖥️ Master Server | `src/` | Node.js + Express + Socket.io + MySQL. মূল ব্রেইন। |
| 🌐 Dashboard (Website) | `client/` | React + Vite. Operator এখান থেকে payout দেয়। |
| 📱 Android Agent | `android-agent-source/` | ফোনে বসে bKash *247# USSD চালায় + SMS forward করে। |

Payout এর পুরো যাত্রা:
```
Dashboard → Server (queue: PENDING) → Worker (dispatch) → Android app (USSD *247#) 
   → bKash SMS → Server webhook → Dashboard আপডেট (SUCCESS/FAILED)
```

---

## 0) যা লাগবে (Prerequisites)
- **Node.js** 18+ (`node -v` দিয়ে চেক করুন)
- **XAMPP** (MySQL/MariaDB চালু থাকতে হবে) — port 3306
- **Android ফোন** (আসল, রুট লাগে না) — শুধু app টেস্টের জন্য

---

## 1) Database সেটআপ (একবার)

XAMPP Control Panel এ **MySQL Start** করুন। তারপর project ফোল্ডারে (PowerShell):

**নতুন DB (প্রথমবার):**
```powershell
# schema + tables + trigger + default admin তৈরি করে
mysql -u root < db/schema.sql
```

**পুরনো DB আপগ্রেড করলে (PIN column যোগ করতে):**
```powershell
mysql -u root bkash_automation < db/migration-001-add-encrypted-pin.sql
```

> `mysql` কমান্ড না চিনলে XAMPP এর phpMyAdmin (http://localhost/phpmyadmin) খুলে
> `db/schema.sql` ফাইলের সব SQL কপি-পেস্ট করে চালাতে পারেন।

**Admin user নিশ্চিত করুন** (schema.sql এ default admin আছে, তবু reset করতে):
```powershell
node db/seed-admin.js
```
> লগইন: **username `admin` / password `admin123`** (প্রোডাকশনে অবশ্যই বদলান)

---

## 2) Environment (.env) চেক

`.env` ফাইল already সেট করা আছে। শুধু নিশ্চিত করুন এই ৩টা আছে:
```
JWT_SECRET=...(লম্বা random)
WEBHOOK_SECRET=...(random)
PIN_ENCRYPTION_KEY=...(ঠিক 64টা hex character — payout এর জন্য বাধ্যতামূলক)
```
নতুন key বানাতে চাইলে:
```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
> ⚠️ `PIN_ENCRYPTION_KEY` একবার সেট করার পর বদলাবেন না — বদলালে পুরনো queue এ থাকা PIN decrypt হবে না।

---

## 3) Server চালু করুন

Project root এ:
```powershell
npm install        # প্রথমবার শুধু
npm run dev        # অথবা: npm start
```
সফল হলে দেখবেন:
```
✅ MySQL connection pool initialized successfully
bKash Automation Master Server ... http://localhost:3000
```
চেক করুন: ব্রাউজারে http://localhost:3000/api/health → `{"success":true,...}`

---

## 4) Dashboard (Website) চালু করুন

**নতুন একটা** PowerShell টার্মিনালে:
```powershell
cd client
npm install        # প্রথমবার শুধু
npm run dev
```
খুলুন: **http://localhost:5173** → `admin / admin123` দিয়ে লগইন।

> Dashboard এর `/api` আর `/socket.io` অটো proxy হয় port 3000 এ (vite.config.js এ সেট করা)।

---

## 5) Android Agent app

👉 **`android_simulator/` ফোল্ডারটাই সম্পূর্ণ, ready Android Studio project** (package `com.bkash.agent`,
সব কোড + dependency বসানো, debug build ✅ পাস করেছে)।

**চালানোর নিয়ম:**
1. Android Studio খুলুন → **Open** → `f:\bkashnagad_website\android_simulator` ফোল্ডার সিলেক্ট করুন
2. Gradle sync শেষ হওয়া পর্যন্ত অপেক্ষা করুন (প্রথমবার একটু সময় নেবে)
3. ফোন USB দিয়ে লাগান (Developer Options + USB Debugging ON) — অথবা emulator
4. উপরের সবুজ **Run ▶️** বাটন চাপুন → app ফোনে install হবে

> `android-agent-source/` ফোল্ডারটা শুধু রেফারেন্স source (আলাদা করে দরকার নেই) —
> আসল project হলো `android_simulator/`।

App এ ৪টা field দিতে হবে:

| Field | মান |
|-------|-----|
| Server URL | `http://<আপনার-PC-IP>:3000` (যেমন `http://192.168.0.105:3000`) |
| Device ID | যেকোনো unique নাম, যেমন `DEVICE_001` |
| bKash Number | ঐ ফোনের bKash নম্বর, যেমন `01712345678` |
| JWT Token | নিচের কমান্ড দিয়ে বানান |

**ফোনের জন্য ১০ বছরের token বানান:**
```powershell
node tools/get-token.js
```
আউটপুট token টা কপি করে app এ পেস্ট করুন → **Connect** → **Accessibility Service ON** করুন
(bKash USSD auto চালানোর জন্য এটা বাধ্যতামূলক) → SMS/Call permission দিন।

> ফোন আর PC **একই WiFi** তে থাকতে হবে। PC এর IP পেতে: `ipconfig` (IPv4 Address)।

---

## 6) আসল ফোন ছাড়া টেস্ট (Device Simulator)

ফোন ছাড়াই একটা নকল device কানেক্ট করে queue → dispatch পুরো flow দেখতে:
```powershell
# আলাদা টার্মিনালে (server চালু থাকা অবস্থায়)
npm run device                 # default device
# অথবা নির্দিষ্ট নম্বর দিয়ে:
node tools/device-simulator.js DEVICE_001 01712345678
```
এরপর Dashboard এ ঐ নম্বর ONLINE দেখাবে → New Payout দিন → simulator PROCESS_PAYMENT পাবে।

---

## 7) পুরো Payout Flow টেস্ট (এই নতুন PIN ফিচারসহ)

1. Dashboard → **New Payout**
2. Sender (ONLINE device) সিলেক্ট করুন
3. **Receiver Number** দিন
4. **bKash PIN** দিন 👈 *(নতুন field — এই PIN টাই ফোনে USSD তে বসবে)*
5. **Amount** দিন → **Initiate Payout**
6. Transaction `PENDING` → worker `PROCESSING` করে ফোনে পাঠায় → ফোন *247# চালায়
7. bKash confirmation SMS এলে ফোন সেটা `/api/webhook/sms` এ পাঠায় → txn `SUCCESS`/`FAILED`
8. Dashboard এ real-time আপডেট দেখবেন

**PIN নিরাপত্তা:** PIN কখনো plaintext এ DB তে থাকে না — AES-256-GCM দিয়ে encrypt হয়ে থাকে,
dispatch এর সময় decrypt হয়ে শুধু ফোনে যায়, txn শেষ হলে DB থেকে মুছে যায়। log এও PIN আসে না।

---

## ⚡ প্রতিদিন চালানোর সংক্ষিপ্ত ধাপ
```
1. XAMPP → MySQL Start
2. Terminal 1:  npm run dev          (server, root এ)
3. Terminal 2:  cd client; npm run dev   (dashboard)
4. ব্রাউজার:    http://localhost:5173     (admin / admin123)
5. ফোনে app Connect (বা: npm run device দিয়ে সিমুলেটর)
```

---

## 🛠️ সমস্যা হলে (Troubleshooting)

| সমস্যা | সমাধান |
|--------|--------|
| `MySQL pool` error / server চালু হয় না | XAMPP এ MySQL চালু আছে? `.env` এর DB_USER/PASSWORD ঠিক? |
| Payout দিলে `PIN_ENCRYPTION_KEY invalid` | `.env` এ key ঠিক 64টা hex character কিনা দেখুন |
| Dashboard লগইন হয় না | `node db/seed-admin.js` চালান; server চালু আছে তো? |
| ফোন connect হয় না | একই WiFi? Server URL এ PC এর সঠিক IP + `:3000`? token সঠিক? |
| Payout `PENDING` এ আটকে থাকে | ঐ bKash নম্বরের device ONLINE আছে? না থাকলে queue অপেক্ষা করবে (এটাই স্বাভাবিক) |
| USSD ভুল কাজ করে | Accessibility Service ON আছে? bKash menu অন্যরকম হলে logcat (`UssdService` tag) দেখুন |
| Webhook কাজ করে না | ফোনের `.env`/prefs এ Server URL ঠিক? server লগে `SMS webhook received` আসছে? |

---

## 📌 গুরুত্বপূর্ণ নোট
- **Timeout হলে auto-retry হয় না** (নিরাপত্তার জন্য) — timeout মানেই TIMEOUT, operator নিজে দেখে আবার payout দেবেন। double-send এর ঝুঁকি এড়াতে।
- একই bKash নম্বরের payout গুলো **সিরিয়ালি** হয় (device BUSY থাকলে পরেরটা queue তে অপেক্ষা করে)।
- Production এ যাওয়ার আগে: admin password বদলান, `NODE_ENV=production`, `ALLOWED_ORIGINS` সেট করুন।
