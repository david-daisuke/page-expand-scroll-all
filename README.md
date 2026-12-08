# Page Expand & Scroll All

ワンクリックで Web ページ内の折りたたみ要素・アコーディオン・「続きを読む」を一斉展開し、最下部まで高速ステップスクロールして遅延読み込み（Lazy Load）を完了させたあと、先頭へ戻る **Manifest V3 完全準拠** の Google Chrome 拡張機能です。  
さらに、アイコンの再クリック（または右クリックメニュー）で **展開した要素とスクロール位置を元の状態に戻す（折りたたむ）機能** も備えています。

---

## 主な機能

- **ワンクリック全展開＆遅延読み込み完了**
  - ツールバーアイコンを 1 回クリックするだけで、ページ全体の展開から最下部までの遅延読み込み発火、再展開、先頭復帰までを自動実行します。
- **トグル式の「元に戻す」機能**
  - 展開後にアイコンをもう一度クリック（またはアイコンを右クリックしてメニューから選択）すると、開いた要素を折りたたみ、実行前のスクロール位置へ戻します。
- **視覚フィードバック（バッジ & トースト通知）**
  - 拡張機能アイコンのバッジ（`RUN` / `OK` / `UNDO` / `STOP` / `NONE` / `ERR`）と、ページ右下の半透明トースト通知で現在の状態がひと目で分かります。
- **Esc キーによる即時中断**
  - 実行中に `Escape` キーを押すと、スクロールや展開処理を安全に中断します。

---

## ファイル構成

```text
page-expand-scroll-all/
├── manifest.json       # Manifest V3 設定（activeTab, scripting, contextMenus, storage）
├── background.js       # Service Worker（アイコンクリック・右クリックメニュー・設定読込・バッジ制御）
├── content.js          # ページ注入スクリプト（展開・高速スクロール・状態保存＆復元・トースト）
├── options.html        # 設定画面 UI（最大スクロール時間 5秒〜180秒）
├── options.js          # 設定画面ロジック（chrome.storage.local 連携）
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

---

## 動作の仕組み

### 1. Service Worker とスクリプト注入（`background.js`）

- 拡張機能アイコンがクリック（`chrome.action.onClicked`）されると、現在のアクティブタブに対して `chrome.scripting.executeScript` で実行モード（`'toggle'` / `'expand'` / `'restore'`）を渡し、`content.js` を動的に注入・実行します。
- `chrome://` ページや Chrome ウェブストアなどスクリプト注入が禁止されているページでは、例外を捕捉してバッジに `ERR`（赤背景）を 2 秒間表示します。
- `chrome.runtime.onInstalled` でアイコンの右クリックメニュー（`contexts: ['action']`）に以下を登録します：
  - **全展開＆スクロールを実行**
  - **元の状態に戻す（折りたたむ）**
  - **設定（スクロール時間：5秒〜3分）**（`options.html` を開きます）

### 2. 全展開＆遅延読み込みフロー（`content.js`）

`content.js` は多重実行防止フラグ（`window.__pageExpandScrollAllRunning`）と状態オブジェクト（`window.__pageExpandScrollAllState`）を用いて安全に動作します。

1. **実行前状態の記録**
   - 実行開始時の `window.scrollX` / `window.scrollY`、拡張機能が新規に開いた `<details>` 要素、クリックしたトグル要素（および元々の `aria-expanded="false"` 有無）を記録します。
2. **スマート展開＆確認ループ（`smartExpandAndScroll`）**
   - **Shadow DOM 貫通探索（`querySelectorAllDeep`）**：Salesforce Lightning（LWC）などで多用される Open Shadow DOM 内部の `<details>`・`[aria-expanded="false"]`・`View More` ボタンも再帰的に検出します。
   - **内部スクロールコンテナの自動検出（`findBestScrollTarget`）**：`window` ではなく内部のスクロール領域（Salesforce Lightning の `.oneWorkspace`、`.uiScroller`、`.slds-modal__content` など `overflow-y: auto / scroll` のコンテナ）がスクロールする画面でも、アクティブなコンテナを自動判定して `scroll` イベントを発火しながらスクロールします（元に戻す際もそのコンテナのスクロール位置を復元します）。
   - **開始時の一斉展開**：閉じている `<details>` を `open = true` にし、`aria-expanded="false"` や展開キーワード（`続きを読む`, `もっと見る`, `さらに表示`, `さらに読み込む`, `以前のコメントを表示`, `View more`, `Load more`, `Show more`, `Show earlier` 等）に一致するボタンをクリックし、コンテンツが増えるか待機して確認します（`waitForContentGrowth`）。
   - **スクロール中の逐次検出**：コンテナ／ビューポート高さの 80%（最低 200px）ずつ・約 `180ms` 間隔でスクロールしながら、画面内に新しく現れた `View more` / `Load more` / `aria-expanded="false"` ボタンもその都度クリックして追加読み込みを待機します。
   - **最下部での追加読み込み検証**：最下部に到達したら、クリック可能な `div`/`span` を含むフルスキャンを実行して残りの `View more` 等を押し、`scrollHeight` または本文文字数が増えた場合はさらにスクロールを継続します。また、`IntersectionObserver` や Aura `uiScroller` の遅延読み込みを再発火させるため、最下部でわずかに上下スクロールしたうえで 2 回（350ms × 2）の増分確認を行ってから完了とします。
   - **無限スクロール対策（安全上限／設定可能）**：
     - 最大実行時間：**5 秒〜180 秒（最大 3 分）** の範囲で設定可能（標準：15 秒）。アイコン右クリック →「設定」または拡張機能の詳細画面からスライダー／プリセットで変更できます。
     - 最大スクロール回数：設定時間に応じて自動スケーリング（`Math.ceil(最大実行時間 / 180ms) + 100`、最低 35 回）
     - ユーザーによる `Escape` キー押下で即座にループを終了します。
3. **最終確認＆先頭復帰**
   - ループ完了後、取りこぼし防止の最終展開チェックを行い、`window.scrollTo({ top: 0, behavior: 'instant' })` でページ先頭へ戻ります。

### 3. 誤クリック防止の安全ルール

意図しないページ遷移や破壊的操作を防ぐため、クリック前に以下のフィルタを適用しています：

- **外部・別ページ遷移リンクの除外（`isNavigatingLink`）**  
  要素自身または祖先 `<a>` タグの `href` が空文字・`#`・`javascript:` 以外（`https://...` や `/...` などの実リンク）の場合は絶対にクリックしません。
- **危険キーワード・メニュー操作の除外（`DANGER_KEYWORDS` / `aria-haspopup`）**  
  `aria-haspopup="true"` / `"menu"` のドロップダウンボタンや、テキスト・`aria-label`・`title`・`value` に以下のキーワードを含む要素はクリックしません：  
  `削除`, `退会`, `解約`, `購入`, `決済`, `送信`, `ログアウト`, `閉じる`, `アクション`, `メニュー`, `Delete`, `Remove`, `Logout`, `Buy`, `Submit`, `Close`, `More actions`, `Show actions`, `Show more actions`
- **二重クリック防止**  
  1 回の展開サイクル内でクリックした要素を `WeakSet` で管理し、ステップ 1 とステップ 3 の間で同じ要素を重複クリックしないようにしています。
- **無効化・非表示要素の除外**  
  `disabled` / `aria-disabled="true"` や、サイズ 0・`display: none`・`visibility: hidden`・`opacity: 0` の要素はスキップします。

### 4. 「元に戻す」仕組み（`restorePreviousState`）

展開後のページでアイコンを再クリック（または右クリックメニューから「元の状態に戻す」を実行）すると、記録された状態を使って以下を実行します：

1. 拡張機能が開いた `<details>` 要素のみを `open = false` に戻します（元々開いていた `<details>` には触れません）。
2. 展開時にクリックしたトグル要素を **逆順** に走査し、現在 `aria-expanded="true"` になっている要素、またはテキストが折りたたみキーワード（`折りたたむ`, `少なく表示`, `一部を表示`, `元に戻す`, `非表示`, `Show less`, `Read less`, `See less`, `Collapse`, `Hide`）に変化した要素のみを再クリックして閉じます。  
   ※「もっと見る」「Load more」など追加読み込みボタンを誤って再クリックしてさらに読み込んでしまうことを防ぐため、折りたたみ可能な状態が確認できた要素のみを対象にしています。
3. 実行開始時に保存した `initialScrollX` / `initialScrollY` へ即時スクロールして元の位置に戻ります。

---

## バッジ表示一覧

| バッジ | 背景色 | 意味 |
| :--- | :--- | :--- |
| `RUN` | 青 | 全展開・スクロールを実行中 |
| `OK` | 緑 | 展開・読み込み完了（2 秒後に自動消去） |
| `UNDO` | 紫 | 元の状態へ復元完了（2 秒後に自動消去） |
| `STOP` | 橙 | `Esc` キーで中断（2 秒後に自動消去） |
| `NONE` | 灰 | 元に戻す履歴がない状態（1.5 秒後に自動消去） |
| `ERR` | 赤 | `chrome://` 等スクリプト注入不可ページ（2 秒後に自動消去） |

---

## インストール方法（Chrome への読み込み）

1. このリポジトリをクローンまたはダウンロードします。
2. Google Chrome で `chrome://extensions/` を開きます。
3. 右上の **「デベロッパー モード」** をオンにします。
4. **「パッケージ化されていない拡張機能を読み込む」** をクリックし、本フォルダ（`page-expand-scroll-all`）を選択します。
5. ツールバーにアイコンをピン留めすると、ワンクリックで利用できます。
