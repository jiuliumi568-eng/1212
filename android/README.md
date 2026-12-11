# S5 FieldSurvey — Android Native (最新Sokurimo UI + Bluetooth SPP/BLE / FTConnect)

Trimble S5（トリンブルS5）ロボティックトータルステーションを Android 端末から制御するための **Android Kotlin プロジェクト**一式です。

## 特徴

- **最新UIをそのまま搭載**: Vite/React で構築された最新 Sokurimo ベース UI（白基調・現場マップ/CAD・電子野帳・縦横断観測・測設レーダー・点検/対辺・写真メモリンク等）を `WebViewAssetLoader` 経由でオフライン動作させます（国土地理院タイル等のオンライン地図も利用可能）。
- **Bluetooth Classic SPP / BLE GATT 両対応**:
  - Android 12+ (`BLUETOOTH_CONNECT` / `BLUETOOTH_SCAN`) と Android 11以下 (`ACCESS_FINE_LOCATION`) の実行時権限チェックと設定誘導
  - ペアリング済み一覧 + 周囲デバイス（Classic & BLE）の同時スキャン
  - Trimble S5 / Bluetoothシリアルアダプタ向けの **4段階 RFCOMM フォールバック接続**（Secure SPP → Insecure SPP → SDP UUID → RFCOMM Ch.1〜3）および **BLE GATT UART** (NUS / ISSC / HM-10互換) に対応
- **ネイティブファイル保存・カメラ**: SIMA / CSV の Android 端末保存（SAF / 共有シート）と現場カメラ撮影

## 主な構成ファイル

- `app/src/main/java/com/fieldsurvey/s5/MainActivity.kt`: `WebViewAssetLoader` + `AndroidS5Bridge`（Bluetooth/FTConnect/ファイル保存/カメラ連携）
- `app/src/main/java/com/fieldsurvey/s5/transport/S5Transport.kt`: `BluetoothSppTransport`（マルチフォールバック SPP + スキャン）、`BleS5Transport`（GATT UART）
- `app/src/main/AndroidManifest.xml`: Bluetooth / Location / Camera / Internet 権限と `FileProvider`
- `.github/workflows/build-android-apk.yml`: 最新 Web UI を自動ビルドして APK に同梱する GitHub Actions ワークフロー

## 実機インストール手順（GitHub Actions・推奨）

1. このリポジトリを **GitHub** にプッシュします。
2. GitHub リポジトリの **Actions** タブ → **Build Android APK (No Android Studio)** → **Run workflow** を実行します（プッシュ時は自動実行）。
3. 完了後、**Artifacts** の `S5FieldSurvey-debug-apk` をダウンロード・展開し、`app-debug.apk` を Android 端末で開いてインストールします。

## Android Studio でローカルビルドする場合

1. **Android Studio (Koala 2024.1.2 以降推奨)** で、リポジトリ全体ではなく **`android` フォルダ**（`settings.gradle.kts` がある階層）を開きます。
2. Android Studio の SDK Manager で **Android 15 (API 35)** と **JDK 17** が有効になっていることを確認し、Gradle Sync を実行します（`gradle/wrapper/gradle-wrapper.properties` により Gradle 8.9 が自動取得されます）。
3. Web UI を更新した場合は、プロジェクトルートで `npm install && npm run build` を実行し、`dist/` の中身を `android/app/src/main/assets/web/` にコピーしてから **Run** / **Build APK** を実行してください。
