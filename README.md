# Bento Trainer

外国人スタッフ向けの注文聞き取りトレーニングPWAです。現在は、ほっともっと公式サイトの沖縄県メニューから取得した全171商品の出題、ランダム3択、商品別音声、正誤判定に対応しています。出題の目安はお弁当70%、おかずのみ15%、サイド10%、イベント用5%で、お弁当の中ではNEW商品を約40%にしています。間違えた商品は同じ区分内で出題されやすくなります。

## いちばん簡単な使い方

スタッフが使う場合は、iPhoneだけで使います。

1. 管理者からもらったアプリのURLをiPhone Safariで開きます。
2. Safariの共有ボタンから「ホーム画面に追加」を押します。
3. 次回からホーム画面のBento Trainerを押して使います。

一度ホーム画面に追加した後は、PCを起動していなくても使えます。

Macの `かんたん起動.command` は開発・確認用です。実際のスタッフ利用では使いません。

## インストール方法

特別なインストールは不要です。HTML/CSS/JavaScriptのみで動作します。

1. このフォルダをそのままWebサーバーに置きます。
2. `index.html` を開きます。
3. iPhone Safariで使う場合は、GitHub PagesなどHTTPSで配信してください。

## ネットなしで実行する方法

Mac上で確認するだけなら、`index.html` をダブルクリックしてブラウザで直接開けます。`file://` で開いた場合は、`data/menu-data.js` の内蔵メニューデータを使うため、Webサーバーなしでも起動します。

注意:

- 画像と音声は `images/` と `sounds/` から読み込みます。フォルダ構成は崩さずに配布してください。
- iPhone単体でZIP内のHTMLを直接実行する方法はSafariの制限で安定しません。
- iPhoneで完全オフライン利用したい場合は、一度GitHub PagesなどHTTPSのURLからホーム画面に追加し、Service Workerでキャッシュされた後に使ってください。
- 同じWi-FiでMacからスマホへ見せる場合は、下のローカルIP URLを使います。この場合、インターネットは不要ですが、Wi-Fi接続は必要です。

## スマホ実機で確認する方法

Macでローカルサーバーを起動している場合、同じWi-Fiにつないだスマホから以下のURLを開きます。`<MacのローカルIP>` はMacで確認したアドレスに置き換えてください。

```text
http://<MacのローカルIP>:8000/
```

注意:

- スマホ側で `http://127.0.0.1:8000/` を開いてもMacにはつながりません。
- ローカルIPのHTTP配信では、PWAのホーム画面追加やオフライン動作が制限される場合があります。
- ホーム画面追加とオフライン利用まで確認する場合は、GitHub PagesなどHTTPS環境で公開してください。

## GitHub Pages公開方法

1. GitHubで新しいリポジトリを作成します。
2. このプロジェクト内のファイルをすべてアップロードします。
3. GitHubの `Settings` から `Pages` を開きます。
4. `Deploy from a branch` を選び、公開するブランチを指定します。
5. 表示されたURLをiPhone Safariで開きます。

## 画像追加方法

商品画像は `images/` に配置します。

現在使う画像:

- `images/hm_*.jpg`

画像と商品名は、ほっともっと公式サイトの沖縄県メニューから取得しています。

取得元:

- `https://www.hottomotto.com/menu_list/index/47`

メニューを更新するには、PowerShellで `./tools/update-menu.ps1` を実行して差分を確認し、`./tools/update-menu.ps1 -Apply` で反映します。商品データ、追加商品の画像・音声、オフライン用一覧が更新されます。アプリを配布する前に `APP_VERSION`、HTMLのスクリプトURL、`CACHE_NAME` を同じ新しい番号に変更してください。

仮画像を本番画像に差し替える場合は、同じファイル名で上書きしてください。

## 音声追加方法

音声はWAVまたはMP3形式で `sounds/` に配置します。iPhone Safariでの確認を優先する場合は、現在のようにWAVを使うと扱いやすいです。

現在使う音声:

- `sounds/hm_*.wav`

追加した商品には「商品名のみ」と「商品名お願いします」の2種類の合成音声を入れています。以前から掲載されている商品には1種類のみのものもあります。本番用の録音や別音声が用意できたら、同じファイル名で差し替えるか、`data/menu.json` の `voices` に追加してください。

将来追加する例:

- `sounds/chicken.mp3`
- `sounds/nanban_bento.mp3`

音声を追加したら、対応する商品の `voices` にパスを追加します。

## menu.json追加方法

商品データは `data/menu.json` に配列で追加します。

```json
{
  "id": "sample_item",
  "name": "サンプル弁当",
  "image": "images/sample_item.jpg",
  "voices": [
    "sounds/sample_item.mp3"
  ],
  "aliases": [
    "サンプル"
  ]
}
```

商品を増やす場合は、同じ形式のデータを配列に追加します。アプリは `menu.json` からランダムに1商品を正解として選び、他の商品から選択肢を作ります。

## PWAについて

`manifest.json` と `service-worker.js` を実装済みです。GitHub PagesなどHTTPS環境で開くと、iPhone Safariの共有メニューからホーム画面に追加できます。

オフライン動作のため、主要ファイル、画像、音声をService Workerでキャッシュします。画像や音声を追加した場合は、`service-worker.js` の `CACHE_FILES` にも追加してください。
