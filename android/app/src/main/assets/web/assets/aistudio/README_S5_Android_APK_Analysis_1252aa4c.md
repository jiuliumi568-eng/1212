# Trimble S5 / FT-Connect Android APK 調査資料
作成日: 2026-12-13

## 重要な結論

今回アップロードされた `split_config.arm64_v8a.apk` は、単なる設定ファイルではありません。Android ARM64向けのネイティブライブラリを含むAPK splitです。

内部に次のファイルが実在します。

- `libTrimble.Ssi.Driver.CarpoBased.Driver.SSeries.so`
- `libTrimble.Ssi.Driver.CarpoBased.TotalStation.so`
- `libTrimble.Ssi.Interfaces.TotalStation.so`
- `libTrimble.Ssi.CSWrapped.TotalStation.so`
- `libaot-FTConnect.dll.so`

これは、**Android ARM64向けのTrimble SSI S-SeriesドライバーがこのAPK内に含まれている**ことを示す強い直接証拠です。
以前の調査で「Android版S-Seriesドライバーの公開配布を確認できない」としていた点は、このAPKについては訂正が必要です。

ただし、これはドライバーの存在を示すもので、公開SDKとして第三者アプリから利用できるライセンス・API・初期化手順まで判明したわけではありません。

## 1. APKの性質

ファイル名: `split_config.arm64_v8a.apk`
主な内容: `lib/arm64-v8a/` 以下のネイティブ共有ライブラリ
このファイル単体は、通常の完全なアプリAPKではなく、Android App Bundleから配布されるABI別split APKの一部と考えられます。

このファイルには、アプリの全画面・全リソース・完全なマニフェストや、必ずしも全ての.NETアセンブリが含まれるわけではありません。AI StudioにAPKを直接読み込ませる形式ではありません。

## 2. S-Series / SSI関連ライブラリ

| ファイル | 読み取れる役割 |
|---|---|
| `libTrimble.Ssi.Driver.CarpoBased.Driver.SSeries.so` | S-Series専用ドライバー |
| `libTrimble.Ssi.Driver.CarpoBased.TotalStation.so` | Carpo系トータルステーション共通処理 |
| `libTrimble.Ssi.Interfaces.TotalStation.so` | Total Station用SSIインターフェース |
| `libTrimble.Ssi.CSWrapped.TotalStation.so` | C#/C++間のTotal Stationラッパー |
| `libTrimble.Ssi.DriverManagement.so` | ドライバー管理 |
| `libTrimble.Ssi.Driver.CarpoBased.Common.so` | Carpo共通ドライバー |
| `libaot-FTConnect.dll.so` | FTConnectの.NET AOTネイティブコード |

## 3. S-Seriesドライバー内で確認できたシンボル

`libTrimble.Ssi.Driver.CarpoBased.Driver.SSeries.so` から、以下のシンボル名を確認しました。

- `SSeries::SSeriesDriver`
- `SSeries::SSeriesSensor`
- `SSeriesSensor::connect`
- `SSeriesSensor::createConnectionParameter`
- `SensorBase::listSupportedInterfaces`
- `SensorBase::getInterface`
- `SensorBase::isInterfaceTypeSupported`
- `SensorBase::listSupportedConnectionTypes`
- `SensorBase::listSupportedConnectionParameterTypes`
- `CarpoTSSensorBase::disconnect`
- `CarpoTSSensorBase::enableTSInterfaces`

これらは、S-Series用ドライバーが接続、接続パラメータ、機能インターフェース列挙、切断を備えることを示します。

## 4. 測距・サーチ・追尾に関係するSSI内部クラス

`libTrimble.Ssi.Driver.CarpoBased.TotalStation.so` から、次のクラス名を確認しました。

- `SsiCarpoMeasurementBase`
- `SsiCarpoMeasurePointsBase`
- `SsiCarpoSearchAndMeasureBase`
- `SsiCarpoSearchBase`
- `SsiCarpoMultiTargetSearch`
- `SsiCarpoTrackingBase`
- `SsiCarpoTargetsBase`
- `SsiCarpoTargetAimingBase`
- `SsiCarpoServoBase`
- `SsiCarpoServoFocusBase`
- `SsiCarpoIdleAnglesBase`
- `SsiCarpoObservationSettingsCarpoTSBase`

また、以下の例外クラスも確認しました。

- `SSI::InvalidMeasurementException`
- `SSI::NoTargetException`
- `SSI::WrongTargetIdException`
- `SSI::TargetLostException`

これらは測距・ターゲット未検出・ターゲットID不一致・追尾対象喪失などを扱う内部処理が存在する証拠です。

## 5. TotalStation APIで確認できたイベント・データ

`libTrimble.Ssi.CSWrapped.TotalStation.so` から以下のイベント／リスナー名を確認しました。

- `IMeasurementStateChangedListener`
- `ISearchObservationsListener`
- `ITrackingStateChangedListener`
- `ITrackingObservationsListener`
- `ITurningStateChangedListener`
- `ITurnToStateChangedListener`
- `IServoFocusStateChangedListener`
- `IServoFocusChangedListener`
- `IIdleAnglesChangedListener`
- `IdleAnglesChangedEvent`
- `SphericalAngles::getHorizontalAngle`
- `SphericalAngles::getVerticalAngle`

これは、測定状態、サーチ結果、追尾状態、旋回状態、サーボフォーカス状態、水平角・鉛直角を扱うSSI APIの存在を示します。

## 6. Bluetooth接続関連

S-Seriesドライバー内に以下が確認できました。

- `ConnectionParameterBluetoothSettings`
- `ConnectionSettings`
- `ConnectionType`
- `SSeriesSensor::connect`
- `CarpoTSSensorBase::createRawLink`

したがって、このドライバーはBluetooth接続設定を扱うコードを含みます。
ただし、このsplit APKだけからS5で実際に使うべき全パラメータ値や接続シーケンスまでは確定できません。

## 7. Androidアプリ実装に向けた機能対応表

| 自作アプリで必要な機能 | APK内で確認できた手掛かり | 追加調査 |
|---|---|---|
| S5接続 | SSeriesSensor::connect / BluetoothSettings | 接続パラメータと初期化順序 |
| 角度取得 | IdleAngles / SphericalAngles | SSIメソッドと角度単位 |
| 距離測定 | SsiCarpoMeasurementBase / MeasurePoints | 測定設定、測定開始、結果オブジェクト |
| 自動対回 | Measurement / Face関連APIの追加調査 | 正反切替・観測シーケンス |
| 杭打ち | Servo / TurnTo / Measurement関連 | 座標→角度距離→旋回→誘導 |
| プリズムサーチ | SsiCarpoSearchBase / MultiTargetSearch | Search設定・結果・ターゲットID |
| 自動追尾 | SsiCarpoTrackingBase / Tracking listeners | 追尾開始停止・状態通知 |

## 8. AI Studioに渡す際の注意

Google AI StudioにはAPKそのものではなく、次のテキスト資料を渡してください。

- このREADME
- `*_strings.txt` の各ファイル
- 必要なら `S5_AIStudio_Implementation_Prompt.md`

AI Studioに依頼する際は、ネイティブライブラリのシンボル名を「実装済みAPIの完全な仕様」と誤認させないこと。
メソッドの引数・戻り値・呼び出し順序・ライセンス条件は、このファイルだけでは完全には分かりません。

また、FT-Connectのバイナリやコードをそのまま抽出して自作アプリに組み込むことは避け、正式に利用許諾されたTrimble SDKを使うか、確認できた公開APIに基づいて独自実装してください。

## 9. AI Studioに貼り付ける指示

添付の調査資料は、福井コンピュータ FT-ConnectのAndroid ARM64 split APKから抽出したネイティブライブラリ名・シンボル名の調査結果です。

最重要の確認事項は、`libTrimble.Ssi.Driver.CarpoBased.Driver.SSeries.so` が含まれていることです。これはAndroid ARM64向けS-Seriesドライバーの存在を示します。

現在開発中のAndroidアプリでは、Trimble S5へのBluetooth接続とモーター旋回は既に動作していますが、測距が正常に動作していません。

この資料を基に、次の順序で調査・実装計画を作成してください。

1. 現在のアプリのBluetooth接続処理と旋回処理を維持する。
2. SSIのTotalStationインターフェース、S-Seriesドライバー、Measurement関連APIの構造を整理する。
3. 測距開始・測定状態通知・測定結果取得に必要なAPIとデータ型を特定する。
4. 角度・斜距離・測定状態・測距エラーを別々に扱う。
5. Search、Tracking、Servo、TurnToの役割を整理する。
6. 根拠のないコマンド文字列やメソッド名を作らない。
7. この資料にない引数・戻り値・呼び出し順序は「未確認」と明記する。
8. FT-Connectの非公開コードやバイナリをコピーせず、正式なSDK/API利用条件を確認する。

まずコードを変更せず、測距が失敗している原因を調べるための不足情報と、必要なSDKファイルを一覧化してください。
