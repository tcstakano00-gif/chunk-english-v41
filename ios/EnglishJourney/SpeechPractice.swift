import AVFoundation
import Speech
import SwiftUI

@MainActor
final class SpeechPractice: ObservableObject {
    enum Phase { case idle, preparing, recording, recognizing }

    @Published private(set) var phase = Phase.idle
    @Published private(set) var message = ""
    @Published private(set) var transcript: String?
    private var recorder: AVAudioRecorder?
    private var recognition: SFSpeechRecognitionTask?
    private var recordingURL: URL?
    private var session = UUID()
    private var meter: Timer?
    private var watchdog: Task<Void, Never>?
    private var peakAverage: Float = -160

    func start() async {
        guard phase == .idle else { return }
        let token = UUID()
        session = token
        phase = .preparing
        transcript = nil
        message = ""
        let microphoneAllowed = await AVAudioApplication.requestRecordPermission()
        guard session == token else { return }
        guard microphoneAllowed else { finish("マイクの許可が必要です。"); return }
        let speechAllowed = await speechAuthorization()
        guard session == token else { return }
        guard speechAllowed == .authorized else { finish("音声認識の許可が必要です。"); return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(token.uuidString + ".caf")
        recordingURL = url
        do {
            try AVAudioSession.sharedInstance().setCategory(.record, mode: .measurement)
            try AVAudioSession.sharedInstance().setActive(true)
            let capture = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000,
                AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16,
            ])
            capture.isMeteringEnabled = true
            recorder = capture
            guard capture.record() else { finish("録音を開始できませんでした。"); return }
            peakAverage = -160
            phase = .recording
            meter = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.sample(token) }
            }
            watchdog = Task {
                try? await Task.sleep(for: .seconds(8))
                if !Task.isCancelled, session == token { stop() }
            }
        } catch {
            finish("録音を開始できませんでした。")
        }
    }

    func stop() {
        guard phase == .recording, let url = recordingURL else { return }
        sample(session)
        recorder?.stop()
        recorder = nil
        meter?.invalidate()
        meter = nil
        watchdog?.cancel()
        try? AVAudioSession.sharedInstance().setActive(false)
        guard peakAverage >= -65 else { finish("発話が確認できませんでした。"); return }
        recognize(url)
    }

    func compareSavedAudio(_ source: URL) async {
        guard phase == .idle else { return }
        let token = UUID()
        session = token
        phase = .preparing
        transcript = nil
        message = ""

        let speechAllowed = await speechAuthorization()
        guard session == token else { return }
        guard speechAllowed == .authorized else {
            finish("音声認識の許可が必要です。")
            return
        }

        let hasAccess = source.startAccessingSecurityScopedResource()
        defer { if hasAccess { source.stopAccessingSecurityScopedResource() } }
        let extensionName = source.pathExtension.lowercased()
        guard ["m4a", "wav", "caf"].contains(extensionName) else {
            finish("m4a、WAV、CAFの音声を選んでください。")
            return
        }
        let copy = FileManager.default.temporaryDirectory
            .appendingPathComponent(token.uuidString)
            .appendingPathExtension(extensionName)
        recordingURL = copy
        do {
            let size = try source.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size > 0, size <= 2 * 1024 * 1024 else {
                finish("2 MB以下の音声を選んでください。")
                return
            }
            try FileManager.default.copyItem(at: source, to: copy)
            let audio = try AVAudioFile(forReading: copy)
            let duration = Double(audio.length) / audio.processingFormat.sampleRate
            guard duration > 0, duration <= 12 else {
                finish("12秒以内の音声を選んでください。")
                return
            }
            recognize(copy)
        } catch {
            finish("音声ファイルを読み込めませんでした。")
        }
    }

    private func speechAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
        await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
    }

    private func recognize(_ url: URL) {
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US")),
              recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
            finish("この端末では端末内英語認識を利用できません。")
            return
        }
        let request = SFSpeechURLRecognitionRequest(url: url)
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = false
        phase = .recognizing
        let token = session
        watchdog = Task {
            try? await Task.sleep(for: .seconds(15))
            if !Task.isCancelled, session == token { finish("音声認識がタイムアウトしました。") }
        }
        recognition = recognizer.recognitionTask(with: request) { [weak self] result, error in
            let final = result?.isFinal == true ? result?.bestTranscription.formattedString : nil
            let failed = error != nil
            Task { @MainActor in
                guard let self, self.session == token else { return }
                if let final {
                    self.transcript = final
                    self.finish("")
                } else if failed {
                    self.finish("音声を文字に変換できませんでした。")
                }
            }
        }
    }

    func cancel() { if phase != .idle { finish("中断しました。") } }

    private func sample(_ token: UUID) {
        guard session == token, let recorder else { return }
        recorder.updateMeters()
        peakAverage = max(peakAverage, recorder.averagePower(forChannel: 0))
    }

    private func finish(_ text: String) {
        session = UUID()
        watchdog?.cancel()
        watchdog = nil
        meter?.invalidate()
        meter = nil
        recorder?.stop()
        recorder = nil
        recognition?.cancel()
        recognition = nil
        if let recordingURL { try? FileManager.default.removeItem(at: recordingURL) }
        recordingURL = nil
        try? AVAudioSession.sharedInstance().setActive(false)
        phase = .idle
        message = text
    }
}
