# Google AI Studio用：Trimble S5 Android SSI測距解析指示

添付の `README_S5_Android_APK_Analysis.md` と `*_strings.txt` を根拠資料として使用してください。

## 開発状況
- AndroidアプリからTrimble S5へのBluetooth接続は動作している。
- 左右・上下のモーター旋回は動作している。
- 測距が正常に動作しない。
- Windows PCを中継せず、Android端末からS5を直接操作したい。

## 重要な発見
調査対象のAndroid ARM64 split APKには、次のネイティブライブラリが含まれていた。
- `libTrimble.Ssi.Driver.CarpoBased.Driver.SSeries.so`
- `libTrimble.Ssi.Driver.CarpoBased.TotalStation.so`
- `libTrimble.Ssi.Interfaces.TotalStation.so`
- `libTrimble.Ssi.CSWrapped.TotalStation.so`
- `libaot-FTConnect.dll.so`

また、測距関連の内部クラス名として `SsiCarpoMeasurementBase`、`SsiCarpoMeasurePointsBase`、`SsiCarpoSearchAndMeasureBase`、追尾関連として `SsiCarpoTrackingBase`、サーチ関連として `SsiCarpoSearchBase` が確認されている。

## 作業指示
まず現行プロジェクトを読み、Bluetooth接続と旋回の実装を変更せずに、測距処理の実装状況を追跡する。

次の項目を報告すること。
1. 現在の測距コマンド／API呼び出し箇所
2. 送信データと受信データのログ出力箇所
3. 測距開始後の非同期待機・状態通知の実装
4. 測距結果のパースと単位変換
5. プリズム／ノンプリズム設定とターゲット設定
6. S5用SSI測距APIを利用できる可能性と、不足しているSDK/APIファイル
7. 実装を進めるために必要な追加資料

## 禁止事項
- 資料にないTrimbleコマンドを推測で生成しない。
- Leica GSIや他メーカーのコマンドをS5に送らない。
- FT-Connectの非公開バイナリやコードをコピーして組み込まない。
- 既に動いているBluetooth接続・旋回処理を変更しない。
- 未確認のAPI引数、戻り値、呼び出し順序を事実として扱わない。

最初の回答ではコードを変更せず、現状分析と不足情報の一覧だけを提示する。
