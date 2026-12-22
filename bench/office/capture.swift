// Record only the single disposable window passed in by the office harness.
import Foundation
import CoreGraphics
import CoreMedia
import CoreImage
import ScreenCaptureKit

enum CaptureError: Error { case invalidArguments, unavailable, unexpectedWindow }

final class Frames: NSObject, SCStreamOutput, SCStreamDelegate {
    let directory: URL
    let context = CIContext(options: [.cacheIntermediates: false])
    let color = CGColorSpace(name: CGColorSpace.sRGB)!
    var index = 0
    var last: Data?

    init(_ path: URL) { directory = path }

    func stream(_ stream: SCStream, didStopWithError error: Error) { exit(2) }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, sample.isValid,
              let info = (CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false)
                  as? [[SCStreamFrameInfo: Any]])?.first,
              let status = info[.status] as? Int, status == SCFrameStatus.complete.rawValue,
              let image = sample.imageBuffer else { return }
        autoreleasepool {
            let source = CIImage(cvPixelBuffer: image)
            guard let jpeg = context.jpegRepresentation(of: source, colorSpace: color,
              options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.92]) else { exit(3) }
            guard jpeg != last else { return }
            let file = directory.appendingPathComponent("\(index).jpg")
            do { try jpeg.write(to: file, options: .withoutOverwriting) } catch { exit(4) }
            last = jpeg
            print(index)
            fflush(stdout)
            index += 1
        }
    }
}

@main struct Recorder {
    static func main() async throws {
        let args = CommandLine.arguments
        guard args.count == 4, let pid = Int32(args[1]), pid > 0,
              ["Ledger", "Settlement", "Manifest", "Audit", "Report", "bookmarks"].contains(args[2])
            else { throw CaptureError.invalidArguments }
        guard CGPreflightScreenCaptureAccess() else { throw CaptureError.unavailable }
        let browser = args[2] == "bookmarks"
        let list = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: false)
        let matching = list.windows.filter {
            guard let app = $0.owningApplication, app.processID == pid, $0.windowLayer == 0,
                  $0.frame.width > 400, $0.frame.height > 300, let title = $0.title else { return false }
            if browser {
                return app.bundleIdentifier == "com.google.Chrome" &&
                    (title.contains("书签") || title.localizedCaseInsensitiveContains("bookmarks"))
            }
            return app.bundleIdentifier == "org.libreoffice.script" && title.hasPrefix(args[2] + ".odt")
        }
        guard matching.count == 1, let window = matching.first else { throw CaptureError.unexpectedWindow }
        let settings = SCStreamConfiguration()
        settings.width = min(1760, Int(window.frame.width * 2))
        settings.height = Int(Double(settings.width) * window.frame.height / window.frame.width)
        settings.minimumFrameInterval = CMTime(value: 1, timescale: 10)
        settings.showsCursor = false
        settings.capturesAudio = false
        settings.ignoreShadowsSingleWindow = true
        settings.queueDepth = 3
        let sink = Frames(URL(fileURLWithPath: args[3], isDirectory: true))
        let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: window), configuration: settings, delegate: sink)
        try stream.addStreamOutput(sink, type: .screen, sampleHandlerQueue: DispatchQueue(label: "office.window"))
        try await stream.startCapture()
        _ = await Task.detached { readLine() }.value
        try await stream.stopCapture()
    }
}
