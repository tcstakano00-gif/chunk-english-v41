# 復旧手順

1. ArtifactsからZIPと SHA256SUMS.txt を取得し、同じディレクトリで `sha256sum -c SHA256SUMS.txt` を実行する。
2. `unzip -t` で各ZIPを検査し、開発保管用ZIPを新規ディレクトリに展開する。その中で `sha256sum -c SHA256SUMS.txt` を実行する。
3. Git上で復旧する場合は記録されたコミットを取得し、developから作業ブランチを作成する。展開物と比較後、必要なファイルのみ復旧する。公開ブランチやPagesの設定を操作しない。
4. `python3 tests/static-check.py` と `npm ci --prefix tests` を実行する。testsへ移動し、`npx playwright install --with-deps chromium webkit` と `npx playwright test` を実行する。承認済みの手段で検証し、結果を記録する。
5. 利用者の端末データを復旧する際は設定からバックアップをダウンロードして保管し、同一プロジェクト形式のJSONを復元する。復元確認は既存記録を置き換える。記録が見えない場合はまず公開先のURLと利用していたSafari/PWAの保存領域を照合する。
