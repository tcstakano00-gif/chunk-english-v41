# English Journey v4.2.5 β iPhone試作

MacにXcodeとXcodeGenを用意し、このディレクトリで `xcodegen generate` を実行します。生成された EnglishJourney.xcodeproj を開き、Signing & Capabilities で自分のTeamと固有のBundle IDを設定し、iOS 17以降のiPhoneへインストールします。端末でマイクと音声認識を許可してください。

チャンクを選び、録音して認識結果と英文一致度を表示する一画面の試作です。Apple Speechの端末内認識を要求し、利用できない端末では通知します。録音は一時ファイルで、処理・中断時に削除します。Web版のWhisperとの速度・精度比較に使います。Whisperをネイティブに組み込む場合は端末メモリ・モデル容量・ライセンスを比較して設計します。

LearningContent.jsonはWeb版の100チャンク、519例文と採点用の短縮形を抽出した資料です。試作画面ではチャンクを使用します。配信先に学習履歴や設定を転送する機能はありません。次工程ではPWAの既存バックアップ形式を読み取り、端末内の履歴モデルへ検証して取り込む方式を検討します。

生成元を更新したらリポジトリのルートで `python3 ios/export-content.py` を実行します。ネイティブ用ZIPには生成済みJSONが同梱されています。
