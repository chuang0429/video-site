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
- `includePhotos`：要不要連圖文貼文也放進來
- `tiktokVideoUrls`：手動補影片用，例如 `https://www.tiktok.com/@帳號/video/數字`
- `youtubeChannelIds`：YouTube 頻道 ID，`UC` 開頭
- `pinned`：要放在「必看影片」的影片 ID，不受天數限制

## 限制
- TikTok 新片是從公開的嵌入頁讀取，一次最多 10 支。這不是正式的資料介面，TikTok 改版或擋下 GitHub 的連線時就抓不到，網站會保留原本的清單。要長期穩定，得申請 TikTok 的 Display API。
- 上架日期是程式第一次看到影片的時間，通常會晚幾個小時以內。
- 「已觀看」只記在訪客自己的瀏覽器裡。
- 公開儲存庫若 60 天沒有任何活動，GitHub 會停用排程，到 Actions 頁重新啟用即可。

## 在自己電腦預覽
執行 `python3 -m http.server`，再開 http://localhost:8000 。直接點兩下 `index.html` 會讀不到影片清單。
