import AVFoundation
import Speech

// Choose only installed speech models. Never request a model download.
final class Transcriber {
    enum Failure: Error { case unavailable, conversion }
    let analyzer: SpeechAnalyzer
    let converter: AVAudioConverter
    let input: AsyncStream<AnalyzerInput>.Continuation
    let results: Task<Void, Error>

    static func installed(_ code: String) async -> (any SpeechModule)? {
        let locale = Locale(identifier: code.replacingOccurrences(of: "-", with: "_"))
        if SpeechTranscriber.isAvailable, await SpeechTranscriber.installedLocales.contains(locale) {
            return SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
        }
        if await DictationTranscriber.installedLocales.contains(locale) {
            return DictationTranscriber(locale: locale, preset: .progressiveShortDictation)
        }
        return nil
    }

    init(module: any SpeechModule, format: AVAudioFormat,
         onText: @escaping (String) -> Void, onError: @escaping () -> Void) async throws {
        guard let output = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module]),
              let converter = AVAudioConverter(from: format, to: output) else { throw Failure.unavailable }
        self.converter = converter
        converter.primeMethod = .none
        let (stream, input) = AsyncStream.makeStream(of: AnalyzerInput.self, bufferingPolicy: .bufferingOldest(64))
        self.input = input
        let analyzer = SpeechAnalyzer(modules: [module])
        self.analyzer = analyzer
        results = Task {
            var confirmed = ""
            func update(_ text: AttributedString, final: Bool) {
                let current = confirmed + String(text.characters)
                if final { confirmed = current }
                onText(current)
            }
            do {
                if let model = module as? SpeechTranscriber {
                    for try await part in model.results { update(part.text, final: part.isFinal) }
                } else if let model = module as? DictationTranscriber {
                    for try await part in model.results { update(part.text, final: part.isFinal) }
                }
            } catch {
                if !Task.isCancelled { onError() }
                throw error
            }
        }
        do { try await analyzer.start(inputSequence: stream) }
        catch { cancel(); throw error }
    }

    func append(_ buffer: AVAudioPCMBuffer) throws {
        let format = converter.outputFormat
        let count = ceil(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate)
        guard buffer.format == converter.inputFormat,
              let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count) + 32)
        else { throw Failure.conversion }
        var sent = false
        var error: NSError?
        let status = converter.convert(to: pcm, error: &error) { _, state in
            if sent { state.pointee = .noDataNow; return nil }
            sent = true
            state.pointee = .haveData
            return buffer
        }
        if status == .error { throw Failure.conversion }
        if pcm.frameLength > 0, case .dropped = input.yield(AnalyzerInput(buffer: pcm)) {
            throw Failure.conversion
        }
    }

    func finish() async throws {
        input.finish()
        try await analyzer.finalizeAndFinishThroughEndOfInput()
        try await results.value
    }

    func cancel() {
        input.finish()
        results.cancel()
        Task { await analyzer.cancelAndFinishNow() }
    }
}
