# 接上 Supabase：帳號登入

目標：`https://ehuang0124.github.io/personal/travel/map/` 右上角出現「帳號登入」。使用個人電子郵件與密碼登入後就能蓋章；邀請碼只在建立帳號時使用；訪客看得到全部戳章但不能改。每次登入都會寫進 Supabase，你可以看到是誰、什麼時候、用什麼裝置登入。

**既有專案升級（2026-12-20）：** 到 **SQL Editor** 貼上
[`20261220_next_stops.sql`](supabase/migrations/20261220_next_stops.sql) → **Run**（可重複執行，只新增 `next_stops` 表，不會動到既有戳章或帳號）。
套用後「下一站」清單（最多 10 站）才會存進帳號、跨裝置同步；沒套用前其他功能照常，下一站只留在這個瀏覽器。

**既有專案升級（2026-12-19）：** 到 **SQL Editor** 貼上
[`20261219_month_unknown.sql`](supabase/migrations/20261219_month_unknown.sql) → **Run**（可重複執行，不會動到既有戳章）。
套用後才能同步「不記得月份」（只有年份）的戳章；沒套用前其他戳章照常，只是只有年份的那枚會同步失敗。

**既有專案升級（2026-11-09）：** 到 **SQL Editor** 貼上
[`20261109_complete_signup_on_verify.sql`](supabase/migrations/20261109_complete_signup_on_verify.sql) → **Run**（可重複執行，不會動到既有帳號或戳章）。
套用後，旅人點開驗證信就會直接完成建立並登入，不必再輸入一次密碼和邀請碼。沒套用前頁面仍可用，只是維持舊流程。

**既有專案（先前）：** 目前專案已套用
[`20261106_require_verified_email.sql`](supabase/migrations/20261106_require_verified_email.sql)，也已開啟 **Confirm email**，不會刪除帳號或戳章。
專案已設好自訂 SMTP（Gmail），但認證資料不完整，寄信會失敗：
`POST /auth/v1/resend` 回 `500 Error sending confirmation email`，`auth.users.confirmation_sent_at` 仍會更新，
實際上沒有一封信寄出。請先照步驟 3 修正 SMTP User 與應用程式密碼。

正式部署前還需依序套用 [`20261106_stamp_guards.sql`](supabase/migrations/20261106_stamp_guards.sql) 與
[`20261107_verified_write_guards.sql`](supabase/migrations/20261107_verified_write_guards.sql)
（或重跑 [`supabase/setup.sql`](supabase/setup.sql)），新增旅伴和已驗證帳號的寫入保護；兩份 migration 都可重複執行。
既有自動確認帳號不會追補驗證；Auth 最低密碼長度仍須設為 **7**。

---

## 1. 建 Supabase 專案

1. <https://supabase.com/dashboard> → **New project**
2. Name：`travel map`；**Database Password**：按 Generate 存進密碼管理器
3. Region：離你近的；Plan：**Free** → **Create new project**
4. **Project Settings → Data API**：抄下 **Project URL** 與 **anon public** key

> anon key 是公開金鑰，會放進網頁；權限由 Postgres RLS 決定。
> **不要**用 `service_role`；`connect-supabase.cjs` 會直接拒絕它。

## 2. 建資料表與函式（1 分鐘）

左側 **SQL Editor → New query**，貼上 [`supabase/setup.sql`](supabase/setup.sql) 全文 → **Run**。
可重複執行。它會建立：

- `profiles`：每位旅人的名稱（只有通過通行碼才會建立）
- `stamps`、`custom_cities`：戳章與自訂城市
- `atlas_access`：通行碼的 bcrypt 雜湊（**沒有**明文）
- `atlas_logins`：誰登入了、時間、瀏覽器、IP
- `atlas_login_attempts`：失敗次數（15 分鐘內 8 次就暫時擋下）
- `atlas_signup_approvals`：寄出驗證信前已通過邀請碼的信箱與名字（**不存**邀請碼或密碼；7 天或換碼後失效）
- `atlas_prepare_signup()`（寄驗證信前驗證邀請碼）、`atlas_complete_signup()`（驗證連結回來時建立旅人資料並登入）
- `atlas_redeem_code()`（舊流程：驗證後再輸入邀請碼）、`atlas_login()`（既有帳號登入紀錄）、`atlas_rotate_code()`、`atlas_access_status()`
- `atlas_guard_stamp()`（戳章不能換人、不能填未來月份，同行者只能是已核准且允許被標記的旅人）
- `atlas_leave_stamp()`（被標記的人只能移除自己的標記，不能改動那筆到訪）

## 3. 開啟帳號服務

1. **Authentication → Emails → SMTP Settings**：設定可寄給一般旅人的自訂 SMTP。
   預設寄信服務只能寄給專案團隊成員，且有嚴格寄信上限；不是一般訪客註冊的正式方案。
   SMTP 供應商、寄件網域及憑證請在後台設定，**不要放進網站或聊天**。

   目前設定為 Gmail（`smtp.gmail.com`、port `587`、寄件者 `ehuang0124@gmail.com`、寄件者名稱 `Postcard Room`）。
   Gmail 不接受 Google 帳號密碼，也不接受 `@` 前面那一段當使用者名稱；任一項不對就會出現

   ```
   POST /auth/v1/resend  →  500 {"code":500,"error_code":"unexpected_failure","msg":"Error sending confirmation email"}
   ```

   Google 端的原因是 `535-5.7.8 Username and Password not accepted`（帳號有兩步驟驗證卻送一般密碼時是 `534-5.7.9`）。
   修正後兩個欄位要長這樣：

   | 欄位 | 正確值 |
   | --- | --- |
   | **SMTP User** | 完整信箱 `ehuang0124@gmail.com`（不是 `ehuang0124`） |
   | **SMTP Password** | Google 帳號 → 安全性 → 兩步驟驗證 → **應用程式密碼** 產生的 16 碼，中間不加空格 |
   | **SMTP Host／Port** | `smtp.gmail.com`／`587` |
   | **Sender email** | `ehuang0124@gmail.com`（需與登入帳號相同，否則 Gmail 會改寫寄件者） |

   應用程式密碼在改過 Google 密碼、關閉兩步驟驗證或久未使用後會失效，要重新產生一次。
   Gmail 個人帳號每天約 500 封、Auth 每封之間至少 60 秒（`smtp_max_frequency`）；
   要寄給較多旅人時換成 Resend／SES／Postmark 等服務，並驗證自己的寄件網域（SPF、DKIM）。
2. **Authentication → Sign In / Providers → Email**：開啟 Email 與 **Confirm email**。目前專案已開啟 Confirm email；新專案請先設定 SMTP、部署新版網頁，再啟用確認信。
   新版在確認信未啟用時會拒絕建立帳號，避免繞過驗證。
3. **Authentication → URL Configuration**：允許 `https://ehuang0124.github.io/personal/travel/map/` 作為 Redirect URL。
4. **Authentication → Settings → Password security**：最低密碼長度設為 **7**。

註冊時先在資料庫驗證邀請碼，再寄驗證信；旅人點擊連結回到地圖，就會建立旅人資料、自動登入並解鎖蓋章。
驗證連結在別的裝置開啟時，回到原本的裝置用電子郵件和密碼登入即可完成。密碼和邀請碼不會由頁面或資料庫以明文儲存。未驗證的註冊可能暫留在 Auth Users，
但不會產生公開旅人資料或戳章；如有大量垃圾註冊，另需考慮 CAPTCHA、限流及定期清理未確認帳號。

**Authentication → URL Configuration → Redirect URLs**：加入

```
https://ehuang0124.github.io/personal/travel/map/
```

「忘記密碼」寄出的信會回到這個網址（頁面會自動切到「重設密碼」）。
本機測試時，把同一個路徑的 `http://localhost:<port>/personal/travel/map/` 也加進去。
重設密碼信也使用步驟 3 設定的自訂 SMTP；預設服務無法寄給一般旅人。

## 4. 把兩個值寫進網站

```sh
node scripts/connect-supabase.cjs --url https://<ref>.supabase.co --key <anon key> --check
```

`--check` 會實際連線並逐項說明：

```
連線檢查
  auth          OK
  Email 登入    已開啟
  確認信        已開啟
  通行碼        已設定
  資料表 stamps OK
```

沒過的那一項就是下一個要按的按鈕。

## 5. 設定通行碼（也可以隨時換）

Supabase → **SQL Editor → New query**：

```sql
select public.atlas_rotate_code('你的通行碼');
```

- 至少 6 個字元；只存 bcrypt 雜湊，資料庫與 repo 都看不到明文。
- 換碼只影響之後建立帳號；已核准帳號仍用自己的電子郵件與密碼登入，不必再輸入邀請碼。
  已經登入的裝置也保持登入（它們有自己的 session），
  要讓某台裝置徹底失效，到 **Authentication → Users** 刪掉那個使用者。
- 這個函式只有 dashboard 的 postgres 角色能執行，公開 API 不能呼叫。

## 6. 部署與驗收

1. commit & push → GitHub Pages 重新建置
2. 開 <https://ehuang0124.github.io/personal/travel/map/>
   - 右上角是 **帳號登入**
   - 第一次：輸入電子郵件、超過 6 字元的密碼、邀請碼和名字 → 收驗證信並點擊連結 → 回到地圖時已登入、可以蓋章
   - 右上角點自己的名字：只看到名字、同步狀態、足跡、「個人資料與設定」和登出；改名字、重設密碼、旅伴設定都在 `profile/` 頁面
   - 沒收到信可重寄並檢查垃圾郵件；在不同瀏覽器點開驗證信也可繼續
   - 之後：在「登入」頁面只用相同電子郵件與密碼登入，其他裝置也會回到同一份紀錄
   - 忘記密碼：在「登入」頁面按「忘記密碼？」→ 填電子郵件 → 到信箱打開連結 → 設定新密碼，再用新密碼登入
   - 蓋完章時，到訪紀錄右側會先顯示「待同步」，後端確認後才變成「已同步」；拒絕寫入時顯示「未同步」與「重試」
   - 無痕視窗不登入 → 看得到所有戳章，但按「蓋章」只會跳出登入視窗
   - 畫面不會出現任何儲存位置或同步的說明文案（也不會出現專案位址或後端名稱；原因見 repo 根目錄 `skill.md`）；錯誤訊息也一律不含設定細節（原因請看瀏覽器 console 或 Network 面板）
3. **Table Editor → `atlas_logins`**：每一列就是一次登入

## 7. 看誰登入過

**Table Editor → `atlas_logins`**，或 SQL Editor：

```sql
select created_at, display_name, user_agent, ip
from public.atlas_logins
order by created_at desc
limit 50;
```

| 欄位 | 意思 |
| --- | --- |
| `created_at` | 登入時間（UTC） |
| `display_name` | 登入時填的名字 |
| `user_agent` | 瀏覽器／裝置字串 |
| `ip` | 連線位址（Supabase 轉送的 `x-forwarded-for`） |
| `user_id` | 對應 `profiles.id` 與 `Authentication → Users` |

`atlas_logins`、`atlas_access`、`atlas_login_attempts` 都開了 RLS 且沒有任何 policy，
所以公開 API 讀不到；只有 dashboard 看得到。

## 疑難排解

畫面上的訊息一律不含後端細節；診斷時請開瀏覽器 console 或 Network 面板，對照下表。

| 畫面上出現 | 原因 | 解法 |
| --- | --- | --- |
| 「電子郵件或個人密碼不正確。」 | 帳號或密碼錯誤 | 檢查輸入；首次使用請切換至「建立帳號」。忘記密碼請按「忘記密碼？」寄出重設信 |
| 「重設密碼的信已寄出」但沒收到 | 頁面網址不在 Redirect URLs、寄信服務未設定或額度用完 | 回到步驟 3 加入 Redirect URLs、檢查 SMTP 與垃圾信件匣 |
| 「目前無法寄出重設密碼的信，請稍後再試。」 | 同上，或電子郵件格式不對 | 先在欄位填入完整電子郵件；再檢查 Redirect URLs 與寄信設定 |
| 「這個信件連結已失效或已經用過。」 | 連結逾時（預設 1 小時）、已點過一次，或之後又申請了新的信（只有最新一封有效） | 重新寄送，並打開最新的那封信 |
| 「這個重設連結已失效。」 | 重設頁面停太久，session 已過期 | 按「忘記密碼？」重寄 |
| 「新密碼不能和目前的密碼相同」 | 設了和原本一樣的密碼 | 換一組新密碼 |
| 「無法更新密碼，請稍後再試。」 | 其他 Auth 錯誤 | 看 console 的 `password could not be updated` |
| 某筆紀錄一直顯示「未同步」 | 寫入被拒（RLS、規則、離線） | 按「重試」；仍失敗就查看 console，確認 `setup.sql` 完整執行 |
| 「這個電子郵件已註冊」 | 重複註冊 | 切換至「登入」，使用原密碼登入 |
| 「帳號尚未完成建立，請切換至『建立帳號』並輸入邀請碼。」 | Auth 帳號有建立，但邀請碼未通過 | 切換至「建立帳號」，使用同一電子郵件、密碼與正確邀請碼重試 |
| 「密碼太短，請換一組超過 6 個字元的密碼。」 | 密碼少於 7 字元 | 使用至少 7 字元；Auth → Settings → Password security 的最低長度設為 7 |
| 「通行碼不正確。」 | 輸入錯，或剛換過碼 | 重輸一次；忘了就重新執行步驟 5 |
| 「嘗試次數太多，請稍後再試。」 | 同一 IP 15 分鐘內錯 8 次 | 等 15 分鐘，或到 SQL Editor 刪掉 `atlas_login_attempts` 的紀錄 |
| 「目前還不能建立帳號，請聯絡網站擁有者。」 | `atlas_access` 沒有資料、註冊被關閉，或確認信未啟用 | 擁有者請重跑步驟 3–5 |
| 「請先點擊驗證信中的連結」 | 信箱尚未驗證 | 查看收件匣／垃圾郵件或按「重寄驗證信」；確認 SMTP 可寄給該地址 |
| 「驗證信暫時無法寄出」 | SMTP 或寄信限制 | 依步驟 3 檢查 SMTP User 是否為完整信箱、密碼是否為 Gmail 應用程式密碼（`535-5.7.8`），再確認寄信額度 |
| 按「重寄驗證信」沒報錯但收不到信 | 寄信其實失敗；`confirmation_sent_at` 有更新不代表信已送出 | Auth log 找 `Error sending confirmation email`，回 500 就是 SMTP 被拒，照步驟 3 修 |
| 「登入服務暫時無法使用，請稍後再試。」 | 沒跑 `setup.sql`，或只跑了一半、金鑰貼錯 | 重跑整份 `setup.sql`；檢查步驟 4 的 anon key |
| 「網路連線似乎有問題，請檢查網路後再試。」 | 網路，或 `supabaseUrl` 打錯 | 檢查 `config.js` 的網址與網路連線 |
| 「登入或註冊太頻繁，請稍後再試。」 | 短時間嘗試太多次 | 稍後再試 |
| 「同步暫時無法完成，請稍後再試。」 | 離線、RLS 拒絕寫入，或設定缺漏 | 重新登入；確認 `setup.sql` 完整執行；細節見 console |
| 換裝置沒同步 | 沒登入，或剛好離線 | 登入後會自動補同步 |

## 登入／建立帳號 Tab

- 點選 Tab 或使用左右方向鍵、Home／End 切換；登入只要電子郵件與密碼。
- 建立帳號才顯示名字與邀請碼。再次點選同一個 Tab 不會清空正在填的表單；真正切換時清除密碼與邀請碼。
- 按 Enter、手機鍵盤送出或密碼管理器的表單提交都走相同流程，不會只關閉視窗。
- 邀請碼錯誤時，在寄信前就擋下，視窗留在「建立帳號」。
- 驗證信寄出後不建立公開資料；點擊連結即完成建立並登入。在別的裝置點開時，回來用電子郵件與密碼登入即可。
- 尚未套用 `20261109_complete_signup_on_verify.sql` 的專案維持舊流程：點擊連結後以相同電子郵件、密碼及邀請碼完成建立。

## 舊版裝置帳號

舊版的隨機裝置帳號不再用來登入，先前儲存的明文裝置密碼會被移除。
既有 session 不會自動撤銷；既有戳章也不會刪除。新電子郵件帳號有新的 user id，
不會因為名字相同就取得舊帳號的戳章。需要保留舊帳號時，請網站擁有者先在
**Authentication → Users** 確認舊 user id，透過管理端安全地更新該帳號的電子郵件與密碼；
不要公開或分享密碼。若直接建立新帳號，舊戳章仍公開可讀，但不屬於新帳號。

## 想改回本機模式

```sh
node scripts/connect-supabase.cjs --disconnect
```

兩個值清空後，頁面回到「本機通行碼」（`config.js` 的 `localGate`）模式：戳章只存在各瀏覽器、
沒有登入紀錄、也不能跨裝置同步。`localGate` 可以一直留著，雲端模式不會用到它。
