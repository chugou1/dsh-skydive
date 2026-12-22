import AVFoundation
import Foundation
import Speech

// Feed the same converter and incremental transcriber used by the panel at
// audio speed, without creating a microphone input or playing any sound.
final class Sample {
    let start = DispatchTime.now().uptimeNanoseconds
    var first: UInt64?
    var text = ""
    var count = 0
    var elapsed: UInt64 { (DispatchTime.now().uptimeNanoseconds - start) / 1_000_000 }

    func receive(_ value: String) {
        if first == nil { first = elapsed }
        count += 1
        text = value
    }
}

@main struct Probe {
    static func main() async throws {
        let path = URL(fileURLWithPath: CommandLine.arguments[1])
        let file = try AVAudioFile(forReading: path)
        let lang = CommandLine.arguments[2]
        guard let module = await Transcriber.installed(lang) else { throw Transcriber.Failure.unavailable }
        let sample = Sample()
        let stream = try await Transcriber(module: module, format: file.processingFormat,
                                           onText: sample.receive, onError: {})
        let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 1024)!
        while file.framePosition < file.length {
            try file.read(into: buffer)
            try stream.append(buffer)
            let deadline = UInt64(Double(file.framePosition) / file.processingFormat.sampleRate * 1e9)
            let elapsed = DispatchTime.now().uptimeNanoseconds - sample.start
            if deadline > elapsed { try await Task.sleep(nanoseconds: deadline - elapsed) }
        }
        try await stream.finish()
        guard let first = sample.first else { throw Transcriber.Failure.unavailable }
        let row: [String: Any] = ["locale": lang, "text": CommandLine.arguments[3], "recognized": sample.text,
            "firstMs": first, "totalMs": sample.elapsed, "updates": sample.count,
            "audioMs": Int(Double(file.length) / file.processingFormat.sampleRate * 1000)]
        let encoded = try JSONSerialization.data(withJSONObject: row, options: [.sortedKeys])
        print(String(decoding: encoded, as: UTF8.self))
    }
}
