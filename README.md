# 公開 TFT 資料擷取器

這是稜鏡棋室使用的獨立公開資料擷取程式，程式庫為 `sunny20030925-cell/prismatic-tactics-data`。標準公開 GitHub runner 已在 **2026-12-15 08:45 台北時間**首次完成全部公開來源擷取並提交 `data/current.json`；同批資料於 **08:48** 通過棋室六表驗證、正式發布及指定批次的獨立回讀。實際證據記錄在本頁下方，之後每輪仍須通過相同來源與完整性檢查。

公開內容限擷取程式、已公開的棋子／裝備／增幅裝置識別字典，以及重新擷取的公開統計。此程式不需要個人戰績、MetaTFT 帳號或棋室寫入密鑰。

## 來源與資料範圍

統計與原站評級只取自 [MetaTFT 公開頁面](https://www.metatft.com/comps) 已渲染的可見 DOM。每輪重新讀取陣容、過渡路線、英雄、道具及增幅裝置；保留頁面全部可見列、原始評級、名單、星數、格位、熱門裝備與熱門持有者順序，不重算或猜測 MetaTFT 的分級公式。神器由棋室從同批完整道具來源派生，不另外混入別批資料。

每輪核對 Ranked、當期小版本、Last 7 Days 及三個頁面的實際勾選牌位。鐵牌至菁英各自擷取，另外擷取翡翠以上與所有已知牌位兩份來源合併榜。增幅裝置是頁面明示的 `Set 19 · MetaTFT Esports Team` 編輯評級，沒有勝率或統計分母；不把它冒充成同範圍的勝率統計。

`requirements.json` 只供識別、分類與效果對照。每輪日期、數值、分母、排名、DOM 獨立筆數及必要的別名 tooltip 都重新觀察。Seraphine 的過渡盤面保留 Indie、Rising Star、Superstar 原始鍵與 trait 證據，泛用最終頭像不被當成確切形態。未知身分、同盤重複實體或新補丁必須先審查，不能拿舊值補齊。

## 三日存檔與七天榜單

台北時間每三天為一期。每期先核對五份來源與神器子集，保留真實版本、日期選項、取樣時間、分母、陣容、站位與過渡盤面。資料齊全後保存到 `data/archive/<小版本>/<應採集日期>.json`，並重新讀取核對。檔名代表排程日期，補抓的實際時間以 `capture.startedAt`、`capture.finishedAt` 和各表的時間為準。即使範圍涵蓋漏掉的週期，延後補抓的彙總仍可能包含之後的場次，無法反推出過去特定時刻的數值。

同版同一期只保留第一份通過資料檢查的檔案。既有每日檢查在本期缺檔時會再嘗試，正常存檔後就等下一期。每份檔案的 `summary` 記錄三日範圍、各表筆數、是否補抓及能否涵蓋整版。`archive-only` 禁止匯入正式榜。資料只有各頁彙總，無逐場識別碼，重疊期間不加總，也不平均各期的勝率。

每次額外擷取和非預設牌位使用 `data/archive/<小版本>/ranks/<批次>/<牌位>.json`。台北 2026-12-27 額外批次不移動 12/29 及 1/1 的例行日期。每日曲線、三日主檔、完整小版本另存，重疊樣本不得加總。

`data/current.json` 保留翡翠以上的最新核對候選。其他十一組各用 `data/ranks/<牌位>/current.json`。每份都是單一來源的同小版本近七天快照。棋室依序檢查新鮮度、六表、全量測試和正式讀回。下列整版涵蓋計算只決定能否用於整版，不影響獨立的七天快照。

只有錫柯的號角、能量聖杯、蘭頓之兆三件特殊裝備，在正場次、選用率顯示為 0.0%、等待與重查仍沒有持有者、列索引與來源圖示識別碼一致時，保留空清單並標示「來源未提供持有者」。其他欄位仍須完整。

### 逐日補件

同一工作流程會從 [MetaTFT Trends](https://www.metatft.com/trends) 的 Ranked／Emerald+ 圖表另存日期欄。一般選取排程前的三個日曆日，隔日補抓時納入排程當天。依圖表日期與小版本核對各個資料點，保留棋子、道具和羈絆的原始數字與獨立校驗碼。圖表沒有證明日界或最終結算時間，不能據此推算逐場結果或當時的陣容榜。

每個日期的檔案位置是 `data/archive/<小版本>/daily/<圖表日期>.json`。同日檔案只寫一次。既有檢查只重試缺件，不把逐日數字和三日存檔相加，也不變更全期候選。特殊道具缺少熱門持有者時，會在三日存檔標示原因並禁止發布。

## 整個小補丁的涵蓋證明

唯一不由頁面 DOM 取得的資料是 [MetaTFT 公開小補丁資訊](https://api-hc.metatft.com/tft-stat-api/patch)。開始與完成擷取時，各做一次普通匿名 GET，記錄實際回應中的 `patch`、`b_patch_version`、精確 `start` 與取得時間。兩次補丁及起點必須一致，且與頁面實際顯示的補丁一致。來源拒絕、schema 改變或時間不合法就停止，不用公告日期代替。

每次採集先讀取英雄、裝備及陣容頁的日期選單，保留三頁都能實際選取且標籤明確的選項。優先使用整版選項，其次選共同最長的日期範圍。對頁面顯示的 `Last N Days`，同時考慮滾動 N 天與包含當天的 N 個日曆日。以下計算取兩者較晚的下界。

```text
rollingLowerBound        = observationTime - N × 24 hours
latestCalendarLowerBound = observationTime - (N - 1) × 24 hours
conservativeLowerBound   = max(rollingLowerBound, latestCalendarLowerBound)
wholePatchCovered        = exactPatchStart >= conservativeLowerBound
```

每個統計頁面核對實際選擇的條件，完成封裝時再以真實完成時間重新驗算。因此過程中補丁更換、日期跨越台北午夜、或覆蓋有效期剛好到期，都不能發布。

已觀察到的 `19.1c` 精確起點為 `2026-12-09T04:01:30.447Z`。依上述保守證明，Last 7 Days 最晚可在 **2026-12-15 12:01:30.447 台北時間**通過；再晚 1 毫秒就不足以證明涵蓋整個小補丁。**2026-12-17 若仍是 19.1c，必須回報 `WINDOW_COVERAGE_INSUFFICIENT` 並保留最後完整輸出。** 這是來源可選範圍的限制，排程不會自動消除它。若來源改版，`scope.json` 與身分／機制字典也需重新審查；程式不會偷偷選回舊補丁。

若上一次同版資料有更早的精確起點，日期選項也必須涵蓋該時間。保留這筆較早的證據只用來排除不完整的範圍。發布時仍然必須有本輪的兩筆版本證據。涵蓋期不足就只保存當期觀測及保留正式候選，由下次例行更新重新查驗。

## 完整性與失敗行為

英雄與道具表依 DOM 的獨立總數逐段捲動，按照原始列索引累積；缺列、重複身分、捲動重疊列變動、分母不明或來源條件改變都會停止。Artifact 圖框不當成裝備，特殊道具只有一至四名熱門持有者時保留真實數量。增幅裝置的表格與分級清單逐一交叉核對身分、評級、稀有度及獨立筆數。

陣容完整性使用 `countMethod: rendered-row-id-census`：先獨立逐段捲動 `.CompListContainer`，等待每個來源 row shell 的可見標題載入，抵達最後來源列與頁尾，取得穩定、無重複的原始 `row_ID` 名單。逐 ID 讀取完整陣容與 4／5／6／7 等過渡盤面後，再做第二次完整 DOM ID census；開始名單、完成名單、實際陣容與路線的 ID 集合必須完全相同。這是獨立 DOM 清點，**不是來源自報總筆數**，也沒有把擷取結果的長度當預期筆數或硬編碼 43。

公開 UI 的 `ClosedCompCount` 經實際關閉單張卡片驗證，是「已展開卡片數」，不能當全表總數。它只在最後交叉核對：所有 census ID 展開後，可見展開數也必須與 census 相同。證據保留兩次原始 ID 名單、捲動頁尾、穩定次數、實際時間及最後展開數。

只有五份原始來源完整、同輪日期與範圍相符後，才原子替換 `data/current.json`。任何失敗都保留原檔位元內容；不重新標記舊快照日期。首次執行失敗時沒有新快照可發布。遇到 HTTP 拒絕、登入、人機驗證或存取限制就停止，不處理 CAPTCHA、不更換代理、不修改指紋或重試來繞過限制。

產物介面為 `schemaVersion: 1`、`collectorVersion: 2`，包含：

- 台北擷取日期、實際開始與完成時間、補丁與明示條件。
- 五份原始來源 `sources`，以及各來源獨立筆數 `independentCounts`。
- 以 `JSON.stringify(sources)` 計算的 SHA-256。
- 開始與完成的公開補丁回應、各頁條件與 DOM 證據、完成時重新計算的涵蓋證明。
- 固定狀態 `collected-awaiting-site-cross-validation`。

這個狀態表示等待棋室再驗證，並不代表網站已更新。棋室端須重新驗算 hash、日期、新鮮度、補丁範圍、身分及六表完整性，發布後再獨立回讀。

## 排程與免費執行界線

`.github/workflows/refresh.yml` 只允許 **公開 repository + 標準 `ubuntu-24.04` GitHub-hosted runner**；若程式庫變成 private，job 在配置 runner 前跳過。不使用 larger runners、付費 API、TinyFish、試用點數、Actions artifact、cache、Packages 或額外付費儲存。依 [GitHub 官方計費說明](https://docs.github.com/en/billing/concepts/product-billing/github-actions)，公開程式庫的標準 hosted runner 可免費使用；larger runner 不適用此免費條件。

首次實跑發現 `ubuntu-latest` 已指向 Ubuntu 26.04，固定的 Playwright 1.56.1 不支援該系統。現在把標準 runner 固定為 Ubuntu 24.04，符合 [Playwright 1.56.1 官方系統需求](https://github.com/microsoft/playwright/blob/v1.56.1/docs/src/intro-js.md#system-requirements)，安裝與完整擷取均已由真實 runner 通過；沒有升級瀏覽器套件或轉用收費 runner。

每日 UTC 04:30（台北 12:30）只先做日期檢查。以 **2026-12-14 台北日期**為相位，每三天例行擷取，新一期到期前缺檔才補抓，例如 12/17、12/20、12/23。這保留既有棋室 **13:34** 匯入時間，在來源資料符合要求時預留執行空間。GitHub 排程可能延後，不能承諾精確準點；棋室的新鮮度檢查仍須獨立通過。手動執行與程式碼 push 可觸發驗收擷取，`data/current.json` 自身的 commit 不會觸發再次擷取。

成果以普通 Git JSON 存在此專用公開程式庫，工作流程只提交獨立存檔和通過來源檢查的候選。擷取端不保存棋室的寫入授權，不能直接發布棋室。`package.json` 的 `private: true` 只防止誤發 npm 套件；GitHub 程式庫本身必須是 public。

## 已完成的離線驗證

每次採集前執行 `npm test`，由 `verify-tests.mjs` 執行所有測試並核對結果。測試總數不足、未通過、跳過、取消、待辦或缺少摘要都會停止採集。離線測試通過不代表即時來源符合要求。

## 實際擷取驗收與匯入邊界

[首次完整成功的 Actions run](https://github.com/sunny20030925-cell/prismatic-tactics-data/actions/runs/49431767510) 使用標準 Ubuntu 24.04 runner，41 個純測試、公開 DOM 擷取及 Git 提交步驟均成功。實際擷取從 `2026-12-15T08:44:29.786+08:00` 到 `2026-12-15T08:45:45.304+08:00`，產出 [不可變的原始快照](https://github.com/sunny20030925-cell/prismatic-tactics-data/blob/0b4689537122b26406273efebc350623aad4e208/data/current.json)。

| 來源 | 筆數 |
| --- | ---: |
| 陣容 | 43 |
| 過渡路線 | 43 |
| 英雄 | 94 |
| 道具 | 146 |
| 增幅裝置 | 360 |

開始與結束 DOM census、實際陣容與路線 ID 集合已獨立回讀核對，展開數 43、過渡盤面 172。`JSON.stringify(sources)` 的 SHA-256 重新計算後相同：`6c47bbb23116121f8f7650a78abf5c476b8e5789d859400405d966c91db13bbc`。整小補丁涵蓋證明也已以真實完成時間重算核對。此成功沒有更改 capture 日期或填入先前統計。

同一份 GitHub 產物經 `native-ingest.cjs` 於 `2026-12-15T08:48:05.733+08:00` 正式發布，回讀批次為 `r_5d64c0417b80b171fb18618b9d8f1590a5c192a5`，快照為 `s_f8cffcd9f53bb98659b323bebe391102d6cfaf52`。六表均 complete、missing 為空、沒有 error 或 fallback；正式資料指向同一 run 與 snapshot，43／94／146／360 筆、172 個過渡盤面、32 件神器及各自分母全部相符。可在 [正式棋室](https://prismatic-tactics-board.hushedarmadillo8.chatgpt.site/) 查看。

## 原生連接匯入

`native-ingest.cjs` 不使用 Node、檔案系統、HTTP 或瀏覽器；由既有 ChatGPT GitHub 與棋室連接執行。背景任務固定載入已審查的 commit 與 blob SHA，不能從可變的 main 載入執行程式。模組只讀一次 `main/data/current.json`，驗證公開庫、真實同日且兩小時內來源、SHA-256、完整 DOM census、分母與整補丁涵蓋證據，再循序提交五份原始表，從同批 items 派生 artifacts，最後發布並回讀確切 run。

匯入時，沿用同一個批次呼叫 `finalize_refresh`。收到 `testing` 後核對進度並繼續，收到 `rebuilding` 只接受從零開始的重測。每批重查新鮮度。中斷後，以同一份尚未過期的資料重新進入，可從上次完成的批次接續。遇到阻擋、進度異常或缺少驗收證據就停止，修正問題後才可再驗收。完成時回讀該批驗收、快照與六表紀錄。

入口為 `runNativeIngest({tools, onProgress})`，正式執行不傳測試時鐘。`published` 是本輪發布，`unchanged` 是新抓資料通過檢查但內容未變，`already_current` 是同份 capture 已處理；後兩者不重寫舊快照的顯示日期。例行執行不需 `gh auth login`、使用者電腦、瀏覽器擴充或公開的棋室寫入密鑰，也不需重新部署網站。這條路徑使用棋室既有 stage_source 模式，未啟用 `PUBLIC_CAPTURE_URL`。

每次發布仍須實際來源允許存取且整小補丁範圍有效。來源拒絕、補丁超出已審查模型或範圍不足時保留最後完整快照與具體失敗原因。完整小補丁超出來源最大可見時間窗的限制仍存在，不能因這次端到端成功就宣稱無條件永久可更新。尚未發生的未來排程，也不當成已執行的驗收結果。

### 2027-01-01 分榜樣本驗收

近七天榜單逐頁打開牌位選單，核對模式、版本、期間、勾選成員及頁面樣本，完整讀取後再開一次。每頁前後及實際擷取的分母必須完全相同，時間須落在當次採集內。三頁的原始證據一起納入內容雜湊。任一頁缺證據、選項或樣本變動均拒絕。英雄和裝備列仍各用該頁場次驗算選用率。三榜各用自己的樣本，分別顯示、不加總。沒有分頁重讀證據的歷史資料沿用原跨頁檢核。
