import SwiftUI
import UniformTypeIdentifiers

@main
struct EnglishJourneyApp: App {
    var body: some Scene {
        WindowGroup {
            if let content = try? LearningContent.load() {
                PracticeView(content: content)
            } else {
                Text("教材を読み込めませんでした。")
            }
        }
    }
}

struct PracticeView: View {
    let content: LearningContent
    @StateObject private var practice = SpeechPractice()
    @Environment(\.scenePhase) private var scenePhase
    @State private var selected = 1
    @State private var recordedTarget = ""
    @State private var showAudioPicker = false
    @State private var selectionError = ""
    private var current: LearningContent.Chunk? { content.chunks.first { $0.id == selected } }

    var body: some View {
        Form {
            Section("発音練習") {
                Picker("チャンク", selection: $selected) {
                    ForEach(content.chunks) { chunk in
                        Text(chunk.en).tag(chunk.id)
                    }
                }.disabled(practice.phase != .idle)
                if let current {
                    Text(current.en).font(.title2)
                    Text(current.ja)
                }
            }
            Section("録音") {
                if practice.phase == .idle {
                    Button("録音する") {
                        recordedTarget = current?.en ?? ""
                        Task { await practice.start() }
                    }.disabled(current == nil)
                } else if practice.phase == .recording {
                    Button("録音を止めて認識する") { practice.stop() }
                } else {
                    ProgressView(practice.phase == .preparing ? "準備中" : "端末内で認識中")
                }
                if practice.phase != .idle { Button("中断") { practice.cancel() } }
                if !practice.message.isEmpty { Text(practice.message) }
            }
            Section("保存済み音声の比較") {
                Button("Really? のボイスメモを選ぶ") { showAudioPicker = true }
                    .disabled(practice.phase != .idle)
                if !selectionError.isEmpty { Text(selectionError) }
            }
            if let heard = practice.transcript, !content.words(heard).isEmpty {
                Section("認識結果") {
                    Text(recordedTarget)
                    Text(heard)
                    Text("英文一致度 \(content.score(target: recordedTarget, heard: heard)) / 100")
                    Text("英文一致度は発音の正誤を判定しません。").font(.footnote)
                }
            }
        }
        .fileImporter(isPresented: $showAudioPicker, allowedContentTypes: [.audio]) { result in
            switch result {
            case .success(let url):
                selectionError = ""
                recordedTarget = "Really?"
                Task { await practice.compareSavedAudio(url) }
            case .failure:
                selectionError = "音声ファイルを開けませんでした。"
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { practice.cancel() }
        }
    }
}
