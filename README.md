# 我的影片網站

一頁式網站，列出 TikTok 帳號最近 7 天的影片，每 3 小時自動更新。

## 上線（GitHub Pages）
1. 建一個公開的 GitHub 儲存庫，把這個資料夾的檔案全部放進去（包含 `.github`），分支用 `main`。
2. 到 Settings > Pages，Source 選 **GitHub Actions**。
3. 檢查 `config.json`，存檔後會自動抓影片並發布。也可以到 Actions 頁手動執行。

## config.json
- `title`：網站名稱
- `days`：只顯示最近幾天的影片。填 `0` 就是全部顯示
- `tiktokAccounts`：TikTok 帳號，不含 `@`
- `rssFeeds`：TikTok 帳號的 RSS 網址，來自 `tiktok-rss` 儲存庫
- `channelNames`：帳號在網站上顯示的名稱
- `includePhotos`：要不要連圖文貼文也放進來
- `tiktokVideoUrls`：手動補影片用，例如 `https://www.tiktok.com/@帳號/video/數字`
- `youtubeChannelIds`：YouTube 頻道 ID，`UC` 開頭
- `pinned`：要放在「必看影片」的影片 ID，不受天數限制

## TikTok 官方 API（選用）
1. 在 Settings > Secrets and variables > Actions 新增 `TIKTOK_CLIENT_KEY` 和 `TIKTOK_CLIENT_SECRET`。
2. 用 TikTok 授權連結登入，回到網站後複製授權碼。
3. 到 Actions > 更新影片並發布 > Run workflow，貼上授權碼執行。

授權會加密存成 `tiktok-token.enc`，換了 Client secret 就要重新授權。沒有設定或 API 失敗時，會改讀公開的嵌入頁。

## 限制
- TikTok 新片是從公開的嵌入頁讀取，一次最多 10 支。這不是正式的資料介面，TikTok 改版或擋下 GitHub 的連線時就抓不到，網站會保留原本的清單。要長期穩定，得申請 TikTok 的 Display API。
- 上架日期是程式第一次看到影片的時間，通常會晚幾個小時以內。
- 「已觀看」只記在訪客自己的瀏覽器裡。
- 公開儲存庫若 60 天沒有任何活動，GitHub 會停用排程，到 Actions 頁重新啟用即可。

## 在自己電腦預覽
執行 `python3 -m http.server`，再開 http://localhost:8000 。直接點兩下 `index.html` 會讀不到影片清單。
